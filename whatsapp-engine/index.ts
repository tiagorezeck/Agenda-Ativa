import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import pino from 'pino';
import QRCode from 'qrcode';
import { Boom } from '@hapi/boom';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
  type proto
} from '@whiskeysockets/baileys';

dotenv.config();

const PORT = Number(process.env.PORT) || 3001;
const ENGINE_SECRET = (process.env.WHATSAPP_ENGINE_SECRET || '').trim();
const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR || './data');
const AUTH_DIR = path.join(DATA_DIR, 'auth_info');
const CHATS_FILE = path.join(DATA_DIR, 'chats.json');
const REMINDERS_FILE = path.join(DATA_DIR, 'reminders.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const LID_MAP_FILE = path.join(DATA_DIR, 'lid_map.json');
const SENT_KEYS_FILE = path.join(DATA_DIR, 'sent_keys.json');

fs.mkdirSync(AUTH_DIR, { recursive: true });

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: undefined
});

// ============================================================================
// Tipos & Persistência Atômica em Disco (JSON)
// ============================================================================

type MessageOrigin = 'client' | 'human' | 'ai' | 'automation';

interface ChatMessage {
  id: string;
  phone: string;
  text: string;
  fromMe: boolean;
  origin: MessageOrigin;
  timestamp: string;
  senderName?: string;
}

interface ChatRecord {
  phone: string;
  jid?: string;
  name: string;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
  botPausedManual: boolean;
  botPausedUntil?: string | null;
  messages: ChatMessage[];
}

interface ReminderRecord {
  id: string;
  agendamentoId: string;
  leadId?: string;
  eventoId?: string;
  phone: string;
  leadName?: string;
  type: '24h' | '30min' | 'custom';
  scheduledFor: string; // ISO string
  message: string;
  status: 'pending' | 'sent' | 'cancelled' | 'failed';
  error?: string;
  createdAt: string;
  sentAt?: string;
}

interface EngineConfig {
  antiSpamDelayMs: number;
  humanPauseMinutes: number;
  webhookUrl: string;
}

interface QueueJob {
  id: string;
  phone: string;
  text: string;
  origin: MessageOrigin;
  leadName?: string;
  idempotencyKey?: string;
  resolve: (result: { ok: boolean; jid?: string; messageId?: string; error?: string }) => void;
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch (err) {
    logger.warn({ filePath, err }, 'Falha ao ler JSON local; usando padrão');
    return fallback;
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

let chatsStore: Record<string, ChatRecord> = readJsonSafe(CHATS_FILE, {});
let remindersStore: ReminderRecord[] = readJsonSafe(REMINDERS_FILE, []);
let lidToPhone: Record<string, string> = readJsonSafe(LID_MAP_FILE, {});
let sentKeysStore: Record<string, string> = readJsonSafe(SENT_KEYS_FILE, {});
let engineConfig: EngineConfig = {
  antiSpamDelayMs: Number(process.env.ANTI_SPAM_DELAY_MS) || 2500,
  humanPauseMinutes: Number(process.env.HUMAN_PAUSE_MINUTES) || 60,
  webhookUrl: (
    process.env.AGENDA_ATIVA_WEBHOOK_URL ||
    process.env.SALEAD_WEBHOOK_URL ||
    ''
  ).trim(),
  ...readJsonSafe<Partial<EngineConfig>>(CONFIG_FILE, {})
};

const MAX_MESSAGES_PER_CHAT = 400;

function persistChats() {
  writeJsonAtomic(CHATS_FILE, chatsStore);
}

function persistReminders() {
  writeJsonAtomic(REMINDERS_FILE, remindersStore);
}

function persistLidMap() {
  writeJsonAtomic(LID_MAP_FILE, lidToPhone);
}

function persistConfig() {
  writeJsonAtomic(CONFIG_FILE, engineConfig);
}

function persistSentKeys() {
  // Mantém no máximo as últimas 2000 chaves de idempotência
  const entries = Object.entries(sentKeysStore);
  if (entries.length > 2000) {
    sentKeysStore = Object.fromEntries(entries.slice(entries.length - 1500));
  }
  writeJsonAtomic(SENT_KEYS_FILE, sentKeysStore);
}

// ============================================================================
// Normalização de Telefone Brasileiro (DDI 55, 9º dígito e @lid)
// ============================================================================

function normalizePhoneBR(raw: string): string {
  const stripped = String(raw || '').split('@')[0].split(':')[0];
  let digits = stripped.replace(/\D/g, '');
  if (!digits) return '';

  // Remove zeros à esquerda (ex: 011999998888)
  digits = digits.replace(/^0+/, '');

  // Se vier 10 ou 11 dígitos (DDD + número BR), prefixa DDI 55
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }

  return digits;
}

function buildBrCandidates(rawPhone: string): string[] {
  const norm = normalizePhoneBR(rawPhone);
  if (!norm) return [];
  const candidates = new Set<string>([norm]);

  // Para celulares BR (DDI 55 + DDD 2 dígitos + 8 ou 9 dígitos)
  if (norm.startsWith('55') && norm.length === 13 && norm[4] === '9') {
    // Tenta também sem o 9º dígito
    candidates.add(`${norm.slice(0, 4)}${norm.slice(5)}`);
  } else if (norm.startsWith('55') && norm.length === 12) {
    // Tenta também com o 9º dígito
    candidates.add(`${norm.slice(0, 4)}9${norm.slice(4)}`);
  }

  return Array.from(candidates);
}

function isBotPaused(chat?: ChatRecord): boolean {
  if (!chat) return false;
  if (chat.botPausedManual) return true;
  if (chat.botPausedUntil) {
    const until = Date.parse(chat.botPausedUntil);
    if (!Number.isNaN(until) && until > Date.now()) {
      return true;
    }
  }
  return false;
}

function applyHumanPause(phone: string, minutes?: number) {
  const norm = normalizePhoneBR(phone);
  if (!norm) return;
  const mins = minutes ?? engineConfig.humanPauseMinutes;
  if (mins <= 0) return;

  const existing = chatsStore[norm];
  if (!existing) return;
  existing.botPausedUntil = new Date(Date.now() + mins * 60_000).toISOString();
  persistChats();
}

function appendMessageToStore(params: {
  phone: string;
  jid?: string;
  name?: string;
  text: string;
  fromMe: boolean;
  origin: MessageOrigin;
  id?: string;
  timestamp?: string;
}): ChatMessage {
  const norm = normalizePhoneBR(params.phone);
  const nowIso = params.timestamp || new Date().toISOString();
  const msgId = params.id || `msg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  if (!chatsStore[norm]) {
    chatsStore[norm] = {
      phone: norm,
      jid: params.jid,
      name: params.name || norm,
      lastMessage: params.text,
      lastMessageAt: nowIso,
      unreadCount: params.fromMe ? 0 : 1,
      botPausedManual: false,
      botPausedUntil: null,
      messages: []
    };
  }

  const chat = chatsStore[norm];
  const alreadyExists = chat.messages.some((m) => m.id === msgId);
  if (alreadyExists) {
    return chat.messages.find((m) => m.id === msgId)!;
  }

  const message: ChatMessage = {
    id: msgId,
    phone: norm,
    text: params.text,
    fromMe: params.fromMe,
    origin: params.origin,
    timestamp: nowIso,
    senderName: params.name
  };

  chat.messages.push(message);
  if (chat.messages.length > MAX_MESSAGES_PER_CHAT) {
    chat.messages = chat.messages.slice(chat.messages.length - MAX_MESSAGES_PER_CHAT);
  }
  if (params.jid) chat.jid = params.jid;
  if (params.name && (!chat.name || chat.name === norm) && !params.fromMe) {
    chat.name = params.name;
  }
  chat.lastMessage = params.text;
  chat.lastMessageAt = nowIso;
  if (!params.fromMe) {
    chat.unreadCount = (chat.unreadCount || 0) + 1;
  } else if (params.origin === 'human') {
    chat.unreadCount = 0;
  }

  persistChats();
  return message;
}

// ============================================================================
// Estado da Conexão Baileys
// ============================================================================

type ConnectionStatus = 'disconnected' | 'connecting' | 'qr' | 'connected';

let sock: WASocket | null = null;
let connectionStatus: ConnectionStatus = 'disconnected';
let currentQrDataUrl: string | null = null;
let connectedPhone: string | null = null;
let connectedName: string | null = null;
let lastError: string | null = null;
let reconnectTimer: NodeJS.Timeout | null = null;
let manualDisconnect = false;

// Guarda IDs enviados pelo próprio motor para não confundir IA/automação com mensagem humana do celular
const engineSentMessageIds = new Set<string>();

function extractTextFromMessage(msg: proto.IMessage | null | undefined): string {
  if (!msg) return '';
  if (msg.conversation) return msg.conversation;
  if (msg.extendedTextMessage?.text) return msg.extendedTextMessage.text;
  if (msg.imageMessage?.caption) return `[Imagem] ${msg.imageMessage.caption}`;
  if (msg.imageMessage) return '[Imagem recebida]';
  if (msg.videoMessage?.caption) return `[Vídeo] ${msg.videoMessage.caption}`;
  if (msg.videoMessage) return '[Vídeo recebido]';
  if (msg.audioMessage) return '[Áudio recebido]';
  if (msg.documentMessage?.fileName) return `[Arquivo] ${msg.documentMessage.fileName}`;
  if (msg.documentMessage) return '[Documento recebido]';
  if (msg.buttonsResponseMessage?.selectedDisplayText) {
    return msg.buttonsResponseMessage.selectedDisplayText;
  }
  if (msg.listResponseMessage?.title) {
    return msg.listResponseMessage.title;
  }
  if (msg.templateButtonReplyMessage?.selectedDisplayText) {
    return msg.templateButtonReplyMessage.selectedDisplayText;
  }
  return '';
}

async function resolveTargetJid(rawPhone: string): Promise<{ jid: string; normalizedPhone: string } | null> {
  if (!sock || connectionStatus !== 'connected') return null;

  const candidates = buildBrCandidates(rawPhone);
  for (const candidate of candidates) {
    try {
      const results = await sock.onWhatsApp(`${candidate}@s.whatsapp.net`);
      const match = results?.find((r) => r?.exists);
      if (match?.jid) {
        return {
          jid: match.jid,
          normalizedPhone: normalizePhoneBR(match.jid) || candidate
        };
      }
    } catch (err) {
      logger.warn({ candidate, err }, 'Falha ao validar número em onWhatsApp');
    }
  }

  // Fallback caso já tenhamos JID salvo para o contato (incluindo @lid)
  const norm = normalizePhoneBR(rawPhone);
  if (norm && chatsStore[norm]?.jid) {
    return { jid: chatsStore[norm].jid!, normalizedPhone: norm };
  }

  return null;
}

async function dispatchInboundWebhook(payload: {
  phone: string;
  name: string;
  text: string;
  messageId: string;
  timestamp: string;
  botPaused: boolean;
  recentMessages: Array<{ fromMe: boolean; origin: MessageOrigin; text: string; timestamp: string }>;
}) {
  const targetUrl = (engineConfig.webhookUrl || '').trim();
  if (!targetUrl) return;

  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true'
    };
    if (ENGINE_SECRET) {
      headers['x-whatsapp-secret'] = ENGINE_SECRET;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    await fetch(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timer);
  } catch (err) {
    logger.warn({ err, targetUrl }, 'Falha ao enviar webhook de entrada para o Agenda Ativa');
  }
}

async function startWhatsAppSocket() {
  if (sock && (connectionStatus === 'connecting' || connectionStatus === 'connected' || connectionStatus === 'qr')) {
    return;
  }

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  manualDisconnect = false;
  connectionStatus = 'connecting';
  lastError = null;
  currentQrDataUrl = null;

  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    const instance = makeWASocket({
      version,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' }))
      },
      browser: ['Agenda Ativa', 'Chrome', '1.0.0'],
      markOnlineOnConnect: false,
      syncFullHistory: false
    });

    sock = instance;

    instance.ev.on('creds.update', saveCreds);

    instance.ev.on('contacts.upsert', (contacts) => {
      let changed = false;
      for (const c of contacts) {
        const lid = (c as unknown as { lid?: string }).lid;
        if (lid && c.id && c.id.endsWith('@s.whatsapp.net')) {
          const phone = normalizePhoneBR(c.id);
          if (phone) {
            lidToPhone[lid] = phone;
            changed = true;
          }
        }
      }
      if (changed) persistLidMap();
    });

    instance.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          currentQrDataUrl = await QRCode.toDataURL(qr, {
            width: 300,
            margin: 2,
            color: { dark: '#111111', light: '#ffffff' }
          });
          connectionStatus = 'qr';
        } catch (err) {
          logger.error({ err }, 'Erro ao gerar dataURL do QR Code');
        }
      }

      if (connection === 'open') {
        connectionStatus = 'connected';
        currentQrDataUrl = null;
        lastError = null;
        const userJid = instance.user?.id || '';
        connectedPhone = normalizePhoneBR(userJid) || null;
        connectedName = instance.user?.name || null;
        logger.info({ connectedPhone, connectedName }, 'WhatsApp conectado com sucesso');
        processOutboundQueue().catch(() => {});
      }

      if (connection === 'close') {
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        sock = null;
        currentQrDataUrl = null;
        connectedPhone = null;
        connectedName = null;
        connectionStatus = 'disconnected';

        if (loggedOut) {
          lastError = 'Sessão desconectada no celular. Clique em Conectar para ler um novo QR Code.';
          try {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
            fs.mkdirSync(AUTH_DIR, { recursive: true });
          } catch {}
          return;
        }

        if (!manualDisconnect) {
          lastError = `Conexão interrompida (código ${statusCode || 'desconhecido'}). Reconectando...`;
          reconnectTimer = setTimeout(() => {
            startWhatsAppSocket().catch(() => {});
          }, 5000);
        }
      }
    });

    instance.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        try {
          const remoteJid = msg.key.remoteJid || '';
          if (!remoteJid || remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') {
            continue; // Ignora grupos e status
          }

          const remoteJidAlt = (msg.key as unknown as { remoteJidAlt?: string }).remoteJidAlt || '';
          let phone = '';

          if (remoteJid.endsWith('@lid')) {
            if (remoteJidAlt && remoteJidAlt.endsWith('@s.whatsapp.net')) {
              phone = normalizePhoneBR(remoteJidAlt);
              if (phone) {
                lidToPhone[remoteJid] = phone;
                persistLidMap();
              }
            } else if (lidToPhone[remoteJid]) {
              phone = lidToPhone[remoteJid];
            } else {
              phone = normalizePhoneBR(remoteJid);
            }
          } else {
            phone = normalizePhoneBR(remoteJid);
          }

          if (!phone) continue;

          const text = extractTextFromMessage(msg.message).trim();
          if (!text) continue;

          const msgId = msg.key.id || `wa_${Date.now()}`;
          const fromMe = Boolean(msg.key.fromMe);
          const tsSeconds = Number(msg.messageTimestamp || 0);
          const timestamp = tsSeconds > 0
            ? new Date(tsSeconds * 1000).toISOString()
            : new Date().toISOString();

          // Se foi enviada pelo próprio motor (IA ou automação ou chat CRM), não duplica nem pausa à toa
          if (fromMe && engineSentMessageIds.has(msgId)) {
            engineSentMessageIds.delete(msgId);
            continue;
          }

          if (fromMe) {
            // Resposta manual enviada direto pelo celular -> pausa automática da IA
            appendMessageToStore({
              phone,
              jid: remoteJid,
              text,
              fromMe: true,
              origin: 'human',
              id: msgId,
              timestamp
            });
            applyHumanPause(phone);
            continue;
          }

          const senderName = msg.pushName || chatsStore[phone]?.name || phone;
          appendMessageToStore({
            phone,
            jid: remoteJid,
            name: senderName,
            text,
            fromMe: false,
            origin: 'client',
            id: msgId,
            timestamp
          });

          const chat = chatsStore[phone];
          const recentMessages = (chat?.messages || []).slice(-12).map((m) => ({
            fromMe: m.fromMe,
            origin: m.origin,
            text: m.text,
            timestamp: m.timestamp
          }));

          dispatchInboundWebhook({
            phone,
            name: senderName,
            text,
            messageId: msgId,
            timestamp,
            botPaused: isBotPaused(chat),
            recentMessages
          }).catch(() => {});
        } catch (err) {
          logger.warn({ err }, 'Erro ao processar mensagem recebida');
        }
      }
    });
  } catch (err: any) {
    connectionStatus = 'disconnected';
    lastError = err?.message || 'Erro ao iniciar conexão WhatsApp.';
    logger.error({ err }, 'Falha ao iniciar socket Baileys');
  }
}

// ============================================================================
// Fila Anti-Spam de Envio
// ============================================================================

const outboundQueue: QueueJob[] = [];
let isProcessingQueue = false;
let lastSentAt = 0;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueueSend(params: {
  phone: string;
  text: string;
  origin: MessageOrigin;
  leadName?: string;
  idempotencyKey?: string;
}): Promise<{ ok: boolean; jid?: string; messageId?: string; error?: string }> {
  if (params.idempotencyKey && sentKeysStore[params.idempotencyKey]) {
    return Promise.resolve({
      ok: true,
      messageId: sentKeysStore[params.idempotencyKey]
    });
  }

  return new Promise((resolve) => {
    outboundQueue.push({
      id: `job_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      ...params,
      resolve
    });
    processOutboundQueue().catch(() => {});
  });
}

async function processOutboundQueue() {
  if (isProcessingQueue) return;
  if (!sock || connectionStatus !== 'connected') return;

  isProcessingQueue = true;
  try {
    while (outboundQueue.length > 0) {
      if (!sock || connectionStatus !== 'connected') break;

      const job = outboundQueue.shift()!;
      const elapsed = Date.now() - lastSentAt;
      const delay = Math.max(500, engineConfig.antiSpamDelayMs || 2500);
      if (lastSentAt > 0 && elapsed < delay) {
        await sleep(delay - elapsed);
      }

      if (!sock || connectionStatus !== 'connected') {
        outboundQueue.unshift(job);
        break;
      }

      try {
        const target = await resolveTargetJid(job.phone);
        if (!target) {
          job.resolve({
            ok: false,
            error: `Número ${job.phone} não encontrado no WhatsApp.`
          });
          continue;
        }

        const sent = await sock.sendMessage(target.jid, { text: job.text });
        const sentId = sent?.key?.id || `out_${Date.now()}`;
        engineSentMessageIds.add(sentId);
        // Limpa cache de IDs enviados após 2 minutos
        setTimeout(() => engineSentMessageIds.delete(sentId), 120_000);

        lastSentAt = Date.now();

        appendMessageToStore({
          phone: target.normalizedPhone,
          jid: target.jid,
          name: job.leadName,
          text: job.text,
          fromMe: true,
          origin: job.origin,
          id: sentId
        });

        if (job.origin === 'human') {
          applyHumanPause(target.normalizedPhone);
        }

        if (job.idempotencyKey) {
          sentKeysStore[job.idempotencyKey] = sentId;
          persistSentKeys();
        }

        job.resolve({ ok: true, jid: target.jid, messageId: sentId });
      } catch (err: any) {
        logger.warn({ err, phone: job.phone }, 'Erro ao enviar mensagem pela fila');
        job.resolve({ ok: false, error: err?.message || 'Erro ao enviar mensagem.' });
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}

// ============================================================================
// Agendador Único de Lembretes com Trava Atômica
// ============================================================================

let isProcessingReminders = false;

async function tickReminders() {
  if (isProcessingReminders) return;
  if (!sock || connectionStatus !== 'connected') return;

  isProcessingReminders = true;
  try {
    const now = Date.now();
    const due = remindersStore.filter((r) => {
      if (r.status !== 'pending') return false;
      const targetMs = Date.parse(r.scheduledFor);
      if (Number.isNaN(targetMs)) return false;
      // Ignora lembretes vencidos há mais de 3 horas para não enviar aviso atrasado
      if (now - targetMs > 3 * 60 * 60_000) {
        r.status = 'cancelled';
        r.error = 'Expirado antes do envio';
        return false;
      }
      return targetMs <= now;
    });

    if (due.length === 0) {
      return;
    }

    for (const rem of due) {
      // Marca imediatamente como processando/enviado antes de aguardar para evitar duplicidade
      const idempKey = `rem_${rem.agendamentoId}_${rem.type}_${rem.scheduledFor}`;
      const result = await enqueueSend({
        phone: rem.phone,
        text: rem.message,
        origin: 'automation',
        leadName: rem.leadName,
        idempotencyKey: idempKey
      });

      if (result.ok) {
        rem.status = 'sent';
        rem.sentAt = new Date().toISOString();
        rem.error = undefined;
      } else {
        rem.status = 'failed';
        rem.error = result.error;
      }
      persistReminders();
    }
  } finally {
    isProcessingReminders = false;
  }
}

setInterval(() => {
  tickReminders().catch(() => {});
}, 30_000);

// ============================================================================
// Servidor Express & Autenticação por x-whatsapp-secret
// ============================================================================

const app = express();
app.use(express.json({ limit: '5mb' }));

function verifySecret(req: Request, res: Response, next: NextFunction) {
  if (!ENGINE_SECRET) {
    return next();
  }
  const provided = String(req.headers['x-whatsapp-secret'] || '').trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(ENGINE_SECRET);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ ok: false, error: 'Segredo x-whatsapp-secret inválido ou ausente.' });
  }
  return next();
}

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'agenda-ativa-whatsapp-engine',
    status: connectionStatus,
    timestamp: new Date().toISOString()
  });
});

app.use(verifySecret);

app.get('/status', (_req, res) => {
  const pendingReminders = remindersStore.filter((r) => r.status === 'pending').length;
  res.json({
    ok: true,
    status: connectionStatus,
    connected: connectionStatus === 'connected',
    phone: connectedPhone,
    name: connectedName,
    qrCode: currentQrDataUrl,
    lastError,
    queueLength: outboundQueue.length,
    pendingReminders,
    totalChats: Object.keys(chatsStore).length,
    config: engineConfig
  });
});

app.post('/connect', async (_req, res) => {
  await startWhatsAppSocket();
  res.json({
    ok: true,
    status: connectionStatus,
    qrCode: currentQrDataUrl
  });
});

app.post('/logout', async (_req, res) => {
  manualDisconnect = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    if (sock) {
      await sock.logout().catch(() => {});
      sock.end(undefined);
    }
  } catch {}
  sock = null;
  connectionStatus = 'disconnected';
  currentQrDataUrl = null;
  connectedPhone = null;
  connectedName = null;
  lastError = null;
  try {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    fs.mkdirSync(AUTH_DIR, { recursive: true });
  } catch {}
  res.json({ ok: true, status: 'disconnected' });
});

app.post('/send', async (req, res) => {
  const { phone, text, origin = 'human', leadName, idempotencyKey } = req.body || {};
  const cleanPhone = normalizePhoneBR(String(phone || ''));
  const cleanText = String(text || '').trim();

  if (!cleanPhone || !cleanText) {
    return res.status(400).json({ ok: false, error: 'Informe telefone e texto da mensagem.' });
  }

  if (connectionStatus !== 'connected') {
    return res.status(503).json({
      ok: false,
      offline: true,
      error: 'WhatsApp não está conectado. Leia o QR Code primeiro.'
    });
  }

  const safeOrigin: MessageOrigin =
    origin === 'ai' || origin === 'automation' || origin === 'human' ? origin : 'human';

  const result = await enqueueSend({
    phone: cleanPhone,
    text: cleanText,
    origin: safeOrigin,
    leadName: typeof leadName === 'string' ? leadName : undefined,
    idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined
  });

  if (!result.ok) {
    return res.status(400).json(result);
  }
  return res.json(result);
});

app.get('/chats', (_req, res) => {
  const list = Object.values(chatsStore)
    .map((c) => ({
      phone: c.phone,
      name: c.name,
      lastMessage: c.lastMessage,
      lastMessageAt: c.lastMessageAt,
      unreadCount: c.unreadCount || 0,
      botPaused: isBotPaused(c),
      botPausedManual: c.botPausedManual,
      botPausedUntil: c.botPausedUntil || null,
      messageCount: c.messages.length
    }))
    .sort((a, b) => Date.parse(b.lastMessageAt || '0') - Date.parse(a.lastMessageAt || '0'));

  res.json({ ok: true, chats: list });
});

app.get('/chats/:phone', (req, res) => {
  const candidates = buildBrCandidates(req.params.phone);
  let chat: ChatRecord | undefined;
  for (const c of candidates) {
    if (chatsStore[c]) {
      chat = chatsStore[c];
      break;
    }
  }

  if (!chat) {
    return res.json({
      ok: true,
      chat: {
        phone: normalizePhoneBR(req.params.phone),
        name: normalizePhoneBR(req.params.phone),
        lastMessage: '',
        lastMessageAt: '',
        unreadCount: 0,
        botPaused: false,
        botPausedManual: false,
        botPausedUntil: null,
        messages: []
      }
    });
  }

  if (chat.unreadCount > 0) {
    chat.unreadCount = 0;
    persistChats();
  }

  return res.json({
    ok: true,
    chat: {
      ...chat,
      botPaused: isBotPaused(chat)
    }
  });
});

app.post('/chats/:phone/toggle-bot', (req, res) => {
  const norm = normalizePhoneBR(req.params.phone);
  if (!norm) {
    return res.status(400).json({ ok: false, error: 'Telefone inválido.' });
  }

  const { paused, minutes } = req.body || {};
  if (!chatsStore[norm]) {
    chatsStore[norm] = {
      phone: norm,
      name: norm,
      lastMessage: '',
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
      botPausedManual: false,
      botPausedUntil: null,
      messages: []
    };
  }

  const chat = chatsStore[norm];
  const nextPaused = typeof paused === 'boolean' ? paused : !isBotPaused(chat);

  if (nextPaused) {
    if (typeof minutes === 'number' && minutes > 0) {
      chat.botPausedManual = false;
      chat.botPausedUntil = new Date(Date.now() + minutes * 60_000).toISOString();
    } else {
      chat.botPausedManual = true;
      chat.botPausedUntil = null;
    }
  } else {
    chat.botPausedManual = false;
    chat.botPausedUntil = null;
  }

  persistChats();
  return res.json({
    ok: true,
    phone: norm,
    botPaused: isBotPaused(chat),
    botPausedManual: chat.botPausedManual,
    botPausedUntil: chat.botPausedUntil
  });
});

app.get('/reminders', (_req, res) => {
  res.json({
    ok: true,
    reminders: remindersStore.slice().sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor))
  });
});

app.post('/reminders', (req, res) => {
  const { action = 'upsert', agendamentoId, leadId, eventoId, phone, leadName, reminders } = req.body || {};
  const keyId = String(agendamentoId || leadId || '').trim();

  if (!keyId) {
    return res.status(400).json({ ok: false, error: 'Informe agendamentoId ou leadId.' });
  }

  // Cancela lembretes pendentes anteriores deste agendamento
  for (const existing of remindersStore) {
    if (existing.agendamentoId === keyId && existing.status === 'pending') {
      existing.status = 'cancelled';
    }
  }

  if (action === 'cancel') {
    persistReminders();
    return res.json({ ok: true, action: 'cancelled', agendamentoId: keyId });
  }

  const normPhone = normalizePhoneBR(String(phone || ''));
  if (!normPhone || !Array.isArray(reminders)) {
    persistReminders();
    return res.status(400).json({ ok: false, error: 'Informe phone e lista de reminders.' });
  }

  const created: ReminderRecord[] = [];
  for (const item of reminders) {
    const scheduledMs = Date.parse(String(item?.scheduledFor || ''));
    const text = String(item?.message || '').trim();
    if (Number.isNaN(scheduledMs) || !text) continue;
    // Só agenda lembretes no futuro
    if (scheduledMs <= Date.now()) continue;

    const rec: ReminderRecord = {
      id: `rem_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      agendamentoId: keyId,
      leadId: typeof leadId === 'string' ? leadId : undefined,
      eventoId: typeof eventoId === 'string' ? eventoId : undefined,
      phone: normPhone,
      leadName: typeof leadName === 'string' ? leadName : undefined,
      type: item.type === '24h' || item.type === '30min' ? item.type : 'custom',
      scheduledFor: new Date(scheduledMs).toISOString(),
      message: text,
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    remindersStore.push(rec);
    created.push(rec);
  }

  // Limpa lembretes antigos (mais de 30 dias) já concluídos/cancelados
  const cutoff = Date.now() - 30 * 24 * 60 * 60_000;
  remindersStore = remindersStore.filter(
    (r) => r.status === 'pending' || Date.parse(r.createdAt) >= cutoff
  );

  persistReminders();
  return res.json({ ok: true, action: 'upserted', createdCount: created.length, created });
});

app.get('/config', (_req, res) => {
  res.json({ ok: true, config: engineConfig });
});

app.post('/config', (req, res) => {
  const { antiSpamDelayMs, humanPauseMinutes, webhookUrl } = req.body || {};
  if (typeof antiSpamDelayMs === 'number' && antiSpamDelayMs >= 500 && antiSpamDelayMs <= 60_000) {
    engineConfig.antiSpamDelayMs = Math.round(antiSpamDelayMs);
  }
  if (typeof humanPauseMinutes === 'number' && humanPauseMinutes >= 0 && humanPauseMinutes <= 1440) {
    engineConfig.humanPauseMinutes = Math.round(humanPauseMinutes);
  }
  if (typeof webhookUrl === 'string') {
    engineConfig.webhookUrl = webhookUrl.trim();
  }
  persistConfig();
  return res.json({ ok: true, config: engineConfig });
});

app.listen(PORT, '0.0.0.0', () => {
  logger.info({ port: PORT, dataDir: DATA_DIR }, 'Motor WhatsApp (Agenda Ativa) iniciado');

  // Se já existe sessão salva em disco, reconecta automaticamente sem pedir novo QR
  const hasCreds = fs.existsSync(path.join(AUTH_DIR, 'creds.json'));
  if (hasCreds) {
    logger.info('Sessão anterior encontrada em ./data/auth_info — reconectando...');
    startWhatsAppSocket().catch(() => {});
  }
});
