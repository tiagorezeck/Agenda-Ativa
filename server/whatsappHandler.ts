import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

export interface WhatsAppRuntimeConfig {
  engineUrl: string;
  webhookUrl: string;
  antiSpamDelayMs: number;
  humanPauseMinutes: number;
  // 4 gatilhos automáticos confirmados
  autoConfirmBooking: boolean;
  templateConfirmBooking: string;
  autoReminder24h: boolean;
  templateReminder24h: string;
  autoReminder30min: boolean;
  templateReminder30min: string;
  autoNoShowRebook: boolean;
  templateNoShowRebook: string;
  autoCancelNotice: boolean;
  templateCancelNotice: string;
  // IA Tira-Dúvidas
  aiQaEnabled: boolean;
  aiSystemContext: string;
  aiTone: 'amigavel' | 'profissional' | 'direto';
}

export interface PendingWhatsAppMessage {
  id: string;
  phone: string;
  leadName?: string;
  text: string;
  reason: string;
  idempotencyKey?: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export const DEFAULT_WHATSAPP_CONFIG: WhatsAppRuntimeConfig = {
  engineUrl: '',
  webhookUrl: '',
  antiSpamDelayMs: 2500,
  humanPauseMinutes: 60,
  autoConfirmBooking: true,
  templateConfirmBooking:
    'Olá, {{nome}}! Seu agendamento para *{{evento}}* está confirmado para o dia *{{data}}* às *{{hora}}*. Qualquer dúvida, é só responder por aqui!',
  autoReminder24h: true,
  templateReminder24h:
    'Oi, {{nome}}! Passando para lembrar do seu agendamento de *{{evento}}* amanhã (*{{data}}*) às *{{hora}}*. Te esperamos!',
  autoReminder30min: true,
  templateReminder30min:
    'Olá, {{nome}}! Faltam cerca de 30 minutos para o seu horário em *{{evento}}* (às *{{hora}}*). Até já!',
  autoNoShowRebook: true,
  templateNoShowRebook:
    'Oi, {{nome}}! Vimos que você não conseguiu comparecer em *{{evento}}* ({{data}} às {{hora}}). Liberamos sua vaga para remarcar quando ficar melhor: {{link_remarcacao}}',
  autoCancelNotice: true,
  templateCancelNotice:
    'Olá, {{nome}}. Confirmamos o cancelamento do seu agendamento em *{{evento}}* ({{data}} às {{hora}}). Quando quiser escolher uma nova data, acesse: {{link_remarcacao}}',
  aiQaEnabled: false,
  aiSystemContext:
    'Somos a equipe do Agenda Ativa. Ajude o lead com dúvidas sobre agendamentos, horários, endereço, cursos/eventos disponíveis e como remarcar ou cancelar. Nunca invente preços ou datas que não foram informados; quando não souber, diga que um consultor vai responder em breve.',
  aiTone: 'amigavel'
};

const DATA_ROOT = process.env.VERCEL ? '/tmp' : process.cwd();
const CONFIG_FILE = path.join(DATA_ROOT, 'whatsapp-config.json');
const PENDING_FILE = path.join(DATA_ROOT, 'whatsapp-pending-queue.json');

let memoryConfig: WhatsAppRuntimeConfig | null = null;
let memoryPending: PendingWhatsAppMessage[] | null = null;

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (raw.trim()) return JSON.parse(raw) as T;
    }
  } catch {
    // fallback silencioso em ambientes serverless somente-leitura
  }
  return fallback;
}

function writeJsonFileSafe(filePath: string, data: unknown): void {
  try {
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch {
    // Em serverless somente leitura, mantém estado em memória
  }
}

function loadConfig(): WhatsAppRuntimeConfig {
  if (!memoryConfig) {
    const disk = readJsonFile<Partial<WhatsAppRuntimeConfig>>(CONFIG_FILE, {});
    memoryConfig = {
      ...DEFAULT_WHATSAPP_CONFIG,
      ...disk
    };
  }
  return memoryConfig;
}

function saveConfig(patch: Partial<WhatsAppRuntimeConfig>): WhatsAppRuntimeConfig {
  const current = loadConfig();
  const next: WhatsAppRuntimeConfig = {
    ...current,
    ...patch
  };
  memoryConfig = next;
  writeJsonFileSafe(CONFIG_FILE, next);
  return next;
}

function loadPendingQueue(): PendingWhatsAppMessage[] {
  if (!memoryPending) {
    memoryPending = readJsonFile<PendingWhatsAppMessage[]>(PENDING_FILE, []);
  }
  return memoryPending;
}

function savePendingQueue(list: PendingWhatsAppMessage[]): void {
  memoryPending = list.slice(-200);
  writeJsonFileSafe(PENDING_FILE, memoryPending);
}

function getEffectiveEngineSecret(): string {
  return (process.env.WHATSAPP_ENGINE_SECRET || '').trim();
}

function isBlockedPrivateHost(hostname: string, allowLocalDev: boolean): boolean {
  const host = hostname.toLowerCase();
  // Sempre bloqueia endereços de metadados de nuvem
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.startsWith('169.254.')
  ) {
    return true;
  }

  if (allowLocalDev) {
    return false;
  }

  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return true;
  }

  return false;
}

export function validateEngineUrl(raw: string): { valid: boolean; url?: string; error?: string } {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return { valid: false, error: 'URL do Motor WhatsApp não configurada.' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'A URL do Motor WhatsApp deve usar HTTP ou HTTPS.' };
    }
    const isProdCloud = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
    if (isBlockedPrivateHost(parsed.hostname, !isProdCloud)) {
      return {
        valid: false,
        error: 'Informe uma URL pública válida (ex: domínio ngrok ou Railway).'
      };
    }
    return { valid: true, url: parsed.origin + parsed.pathname.replace(/\/+$/, '') };
  } catch {
    return { valid: false, error: 'URL do Motor WhatsApp inválida.' };
  }
}

function getEffectiveEngineUrl(): { url: string; source: 'env' | 'runtime' | 'none'; error?: string } {
  const envUrl = (process.env.WHATSAPP_ENGINE_URL || '').trim();
  if (envUrl) {
    const check = validateEngineUrl(envUrl);
    if (check.valid && check.url) return { url: check.url, source: 'env' };
    return { url: '', source: 'env', error: check.error };
  }
  const runtimeUrl = (loadConfig().engineUrl || '').trim();
  if (runtimeUrl) {
    const check = validateEngineUrl(runtimeUrl);
    if (check.valid && check.url) return { url: check.url, source: 'runtime' };
    return { url: '', source: 'runtime', error: check.error };
  }
  return { url: '', source: 'none' };
}

async function callEngine(
  endpointPath: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data?: any; offline?: boolean; error?: string }> {
  const resolved = getEffectiveEngineUrl();
  if (!resolved.url) {
    return {
      ok: false,
      status: 503,
      offline: true,
      error:
        resolved.error ||
        'Motor WhatsApp não configurado. Informe a URL (ngrok ou Railway) nas configurações do módulo.'
    };
  }

  const secret = getEffectiveEngineSecret();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'ngrok-skip-browser-warning': 'true'
  };
  if (secret) {
    headers['x-whatsapp-secret'] = secret;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 15_000);

  try {
    const target = `${resolved.url}${endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`}`;
    const response = await fetch(target, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
    clearTimeout(timer);

    const text = await response.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      if (text.trim().startsWith('<')) {
        return {
          ok: false,
          status: 502,
          offline: true,
          error: 'O endereço informado retornou HTML em vez da API do Motor WhatsApp. Verifique se o motor e o ngrok estão ligados.'
        };
      }
      parsed = { raw: text };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsed,
        offline: response.status === 502 || response.status === 503 || response.status === 504,
        error: parsed?.error || parsed?.message || `Motor WhatsApp retornou erro ${response.status}.`
      };
    }

    return { ok: true, status: response.status, data: parsed };
  } catch (err: any) {
    clearTimeout(timer);
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: 503,
      offline: true,
      error: isAbort
        ? 'Tempo limite ao conectar ao Motor WhatsApp. Verifique se o computador/Railway está ligado.'
        : 'Não foi possível alcançar o Motor WhatsApp (offline).'
    };
  }
}

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

function verifyWebhookSecret(reqHeaders: Record<string, string | string[] | undefined>): boolean {
  const expected = getEffectiveEngineSecret();
  if (!expected) return true;
  const raw = reqHeaders['x-whatsapp-secret'];
  const provided = Array.isArray(raw) ? raw[0] : String(raw || '');
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function normalizePhoneSimple(raw: string): string {
  let digits = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  return digits;
}

function enqueueOfflineMessage(item: Omit<PendingWhatsAppMessage, 'id' | 'createdAt' | 'attempts'>) {
  const queue = loadPendingQueue();
  if (item.idempotencyKey && queue.some((q) => q.idempotencyKey === item.idempotencyKey)) {
    return queue.find((q) => q.idempotencyKey === item.idempotencyKey)!;
  }
  const rec: PendingWhatsAppMessage = {
    ...item,
    id: `pend_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    createdAt: new Date().toISOString(),
    attempts: 0
  };
  queue.push(rec);
  savePendingQueue(queue);
  return rec;
}

async function flushPendingQueue(): Promise<{ sent: number; failed: number; remaining: number }> {
  const queue = loadPendingQueue();
  if (queue.length === 0) return { sent: 0, failed: 0, remaining: 0 };

  let sent = 0;
  let failed = 0;
  const remaining: PendingWhatsAppMessage[] = [];

  for (const item of queue) {
    const res = await callEngine('/send', {
      method: 'POST',
      body: {
        phone: item.phone,
        text: item.text,
        origin: 'automation',
        leadName: item.leadName,
        idempotencyKey: item.idempotencyKey
      }
    });

    if (res.ok) {
      sent += 1;
    } else if (res.offline) {
      remaining.push({ ...item, lastError: res.error });
    } else {
      item.attempts += 1;
      item.lastError = res.error;
      failed += 1;
      if (item.attempts < 3) {
        remaining.push(item);
      }
    }
  }

  savePendingQueue(remaining);
  return { sent, failed, remaining: remaining.length };
}

// ============================================================================
// Handler Universal (Express + Vercel Serverless)
// ============================================================================

export async function handleWhatsAppRequest(
  req: {
    method?: string;
    url?: string;
    body?: any;
    headers: Record<string, string | string[] | undefined>;
  },
  res: {
    status: (code: number) => any;
    json: (payload: any) => any;
    setHeader?: (key: string, value: string) => void;
  },
  subPathRaw: string
) {
  res.setHeader?.('Cache-Control', 'no-store');
  const method = (req.method || 'GET').toUpperCase();
  const subPath = `/${String(subPathRaw || '').replace(/^\/+/, '').replace(/\/+$/, '')}`;
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  // GET /api/whatsapp/status
  if (method === 'GET' && subPath === '/status') {
    const resolved = getEffectiveEngineUrl();
    const pendingCount = loadPendingQueue().length;
    if (!resolved.url) {
      return res.status(200).json({
        ok: true,
        configured: false,
        engineOnline: false,
        connected: false,
        status: 'unconfigured',
        engineSource: resolved.source,
        pendingQueueCount: pendingCount,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        secretConfigured: Boolean(getEffectiveEngineSecret()),
        error: resolved.error || null
      });
    }

    const r = await callEngine('/status', { timeoutMs: 8000 });
    if (!r.ok) {
      return res.status(200).json({
        ok: true,
        configured: true,
        engineOnline: false,
        connected: false,
        status: 'offline',
        engineSource: resolved.source,
        engineUrl: resolved.url,
        pendingQueueCount: pendingCount,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        secretConfigured: Boolean(getEffectiveEngineSecret()),
        error: r.error
      });
    }

    return res.status(200).json({
      ok: true,
      configured: true,
      engineOnline: true,
      engineSource: resolved.source,
      engineUrl: resolved.url,
      pendingQueueCount: pendingCount,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      secretConfigured: Boolean(getEffectiveEngineSecret()),
      ...r.data
    });
  }

  // POST /api/whatsapp/connect
  if (method === 'POST' && subPath === '/connect') {
    const r = await callEngine('/connect', { method: 'POST', timeoutMs: 20_000 });
    return res.status(r.ok ? 200 : r.status).json(r.ok ? r.data : { ok: false, error: r.error });
  }

  // POST /api/whatsapp/logout
  if (method === 'POST' && subPath === '/logout') {
    const r = await callEngine('/logout', { method: 'POST', timeoutMs: 15_000 });
    return res.status(r.ok ? 200 : r.status).json(r.ok ? r.data : { ok: false, error: r.error });
  }

  // POST /api/whatsapp/send
  if (method === 'POST' && subPath === '/send') {
    const phone = normalizePhoneSimple(String(body.phone || ''));
    const text = String(body.text || '').trim();
    const origin = body.origin === 'ai' || body.origin === 'automation' ? body.origin : 'human';
    const queueIfOffline = Boolean(body.queueIfOffline);
    const reason = typeof body.reason === 'string' ? body.reason : 'Automação';
    const leadName = typeof body.leadName === 'string' ? body.leadName : undefined;
    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined;

    if (!phone || !text) {
      return res.status(400).json({ ok: false, error: 'Informe telefone e texto da mensagem.' });
    }

    const r = await callEngine('/send', {
      method: 'POST',
      body: { phone, text, origin, leadName, idempotencyKey }
    });

    if (r.ok) {
      return res.status(200).json({ ok: true, queuedOffline: false, ...r.data });
    }

    if (r.offline && queueIfOffline) {
      const queued = enqueueOfflineMessage({
        phone,
        leadName,
        text,
        reason,
        idempotencyKey
      });
      return res.status(202).json({
        ok: true,
        queuedOffline: true,
        pendingItem: queued,
        message: 'Motor WhatsApp offline. Mensagem salva na fila de pendentes.'
      });
    }

    return res.status(r.status).json({ ok: false, offline: Boolean(r.offline), error: r.error });
  }

  // Fila de pendentes (offline)
  if (method === 'GET' && subPath === '/pending') {
    return res.status(200).json({ ok: true, pending: loadPendingQueue() });
  }

  if (method === 'POST' && subPath === '/pending/flush') {
    const summary = await flushPendingQueue();
    return res.status(200).json({ ok: true, ...summary, pending: loadPendingQueue() });
  }

  if (method === 'DELETE' && subPath.startsWith('/pending/')) {
    const id = decodeURIComponent(subPath.slice('/pending/'.length));
    const next = loadPendingQueue().filter((p) => p.id !== id);
    savePendingQueue(next);
    return res.status(200).json({ ok: true, pending: next });
  }

  // GET /api/whatsapp/chats
  if (method === 'GET' && subPath === '/chats') {
    const r = await callEngine('/chats', { timeoutMs: 10_000 });
    if (!r.ok) {
      return res.status(200).json({ ok: false, offline: Boolean(r.offline), chats: [], error: r.error });
    }
    return res.status(200).json(r.data);
  }

  // POST /api/whatsapp/chats/:phone/toggle-bot
  if (method === 'POST' && /^\/chats\/[^/]+\/toggle-bot$/.test(subPath)) {
    const phone = decodeURIComponent(subPath.split('/')[2] || '');
    const safePhone = normalizePhoneSimple(phone);
    if (!safePhone) {
      return res.status(400).json({ ok: false, error: 'Telefone inválido.' });
    }
    const r = await callEngine(`/chats/${encodeURIComponent(safePhone)}/toggle-bot`, {
      method: 'POST',
      body: { paused: body.paused, minutes: body.minutes }
    });
    return res.status(r.ok ? 200 : r.status).json(r.ok ? r.data : { ok: false, error: r.error });
  }

  // POST /api/whatsapp/toggle-bot (alias compatível com prompt)
  if (method === 'POST' && subPath === '/toggle-bot') {
    const safePhone = normalizePhoneSimple(String(body.phone || ''));
    if (!safePhone) {
      return res.status(400).json({ ok: false, error: 'Informe o telefone do contato.' });
    }
    const r = await callEngine(`/chats/${encodeURIComponent(safePhone)}/toggle-bot`, {
      method: 'POST',
      body: { paused: body.paused, minutes: body.minutes }
    });
    return res.status(r.ok ? 200 : r.status).json(r.ok ? r.data : { ok: false, error: r.error });
  }

  // GET /api/whatsapp/chats/:phone
  if (method === 'GET' && subPath.startsWith('/chats/')) {
    const phone = decodeURIComponent(subPath.slice('/chats/'.length));
    const safePhone = normalizePhoneSimple(phone);
    if (!safePhone) {
      return res.status(400).json({ ok: false, error: 'Telefone inválido.' });
    }
    const r = await callEngine(`/chats/${encodeURIComponent(safePhone)}`, { timeoutMs: 10_000 });
    return res.status(r.ok ? 200 : r.status).json(r.ok ? r.data : { ok: false, error: r.error });
  }

  // GET / POST /api/whatsapp/reminders
  if (method === 'GET' && subPath === '/reminders') {
    const r = await callEngine('/reminders', { timeoutMs: 10_000 });
    if (!r.ok) {
      return res.status(200).json({ ok: false, offline: Boolean(r.offline), reminders: [], error: r.error });
    }
    return res.status(200).json(r.data);
  }

  if (method === 'POST' && subPath === '/reminders') {
    const r = await callEngine('/reminders', { method: 'POST', body, timeoutMs: 10_000 });
    return res.status(r.ok ? 200 : r.status).json(r.ok ? r.data : { ok: false, offline: Boolean(r.offline), error: r.error });
  }

  // GET / POST /api/whatsapp/config
  if (method === 'GET' && subPath === '/config') {
    const cfg = loadConfig();
    const resolved = getEffectiveEngineUrl();
    return res.status(200).json({
      ok: true,
      config: {
        ...cfg,
        engineUrl: resolved.source === 'env' ? resolved.url : cfg.engineUrl
      },
      engineUrlLockedByEnv: resolved.source === 'env',
      secretConfigured: Boolean(getEffectiveEngineSecret()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY)
    });
  }

  if (method === 'POST' && subPath === '/config') {
    const patch: Partial<WhatsAppRuntimeConfig> = {};

    if (typeof body.engineUrl === 'string') {
      const clean = body.engineUrl.trim();
      if (clean !== '') {
        const check = validateEngineUrl(clean);
        if (!check.valid) {
          return res.status(400).json({ ok: false, error: check.error });
        }
        patch.engineUrl = check.url;
      } else {
        patch.engineUrl = '';
      }
    }

    if (typeof body.webhookUrl === 'string') {
      const cleanWh = body.webhookUrl.trim();
      if (cleanWh !== '') {
        const checkWh = validateEngineUrl(cleanWh);
        if (!checkWh.valid) {
          return res.status(400).json({ ok: false, error: 'URL de webhook inválida.' });
        }
        patch.webhookUrl = checkWh.url;
      } else {
        patch.webhookUrl = '';
      }
    }

    if (typeof body.antiSpamDelayMs === 'number') {
      patch.antiSpamDelayMs = Math.min(60_000, Math.max(500, Math.round(body.antiSpamDelayMs)));
    }
    if (typeof body.humanPauseMinutes === 'number') {
      patch.humanPauseMinutes = Math.min(1440, Math.max(0, Math.round(body.humanPauseMinutes)));
    }

    const boolFields: Array<keyof WhatsAppRuntimeConfig> = [
      'autoConfirmBooking',
      'autoReminder24h',
      'autoReminder30min',
      'autoNoShowRebook',
      'autoCancelNotice',
      'aiQaEnabled'
    ];
    for (const f of boolFields) {
      if (typeof body[f] === 'boolean') {
        (patch as any)[f] = body[f];
      }
    }

    const strFields: Array<keyof WhatsAppRuntimeConfig> = [
      'templateConfirmBooking',
      'templateReminder24h',
      'templateReminder30min',
      'templateNoShowRebook',
      'templateCancelNotice',
      'aiSystemContext'
    ];
    for (const f of strFields) {
      if (typeof body[f] === 'string') {
        (patch as any)[f] = body[f].slice(0, 4000);
      }
    }

    if (body.aiTone === 'amigavel' || body.aiTone === 'profissional' || body.aiTone === 'direto') {
      patch.aiTone = body.aiTone;
    }

    const saved = saveConfig(patch);

    // Sincroniza parâmetros operacionais com o microserviço se estiver online
    const syncRes = await callEngine('/config', {
      method: 'POST',
      timeoutMs: 5000,
      body: {
        antiSpamDelayMs: saved.antiSpamDelayMs,
        humanPauseMinutes: saved.humanPauseMinutes,
        ...(saved.webhookUrl ? { webhookUrl: saved.webhookUrl } : {})
      }
    });

    return res.status(200).json({
      ok: true,
      config: saved,
      syncedWithEngine: syncRes.ok
    });
  }

  // POST /api/whatsapp/webhook (mensagens recebidas do /whatsapp-engine)
  if (method === 'POST' && subPath === '/webhook') {
    if (!verifyWebhookSecret(req.headers)) {
      return res.status(401).json({ ok: false, error: 'Assinatura x-whatsapp-secret inválida.' });
    }

    const phone = normalizePhoneSimple(String(body.phone || ''));
    const text = String(body.text || '').trim();
    const senderName = String(body.name || 'Cliente').trim();
    const botPaused = Boolean(body.botPaused);
    const recentMessages = Array.isArray(body.recentMessages) ? body.recentMessages.slice(-10) : [];

    if (!phone || !text) {
      return res.status(400).json({ ok: false, error: 'Payload de webhook incompleto.' });
    }

    const cfg = loadConfig();
    if (!cfg.aiQaEnabled || botPaused) {
      return res.status(200).json({ ok: true, replied: false, reason: botPaused ? 'bot_paused' : 'ai_disabled' });
    }

    const ai = getGenAIClient();
    if (!ai) {
      return res.status(200).json({ ok: true, replied: false, reason: 'gemini_key_missing' });
    }

    try {
      const toneGuide =
        cfg.aiTone === 'profissional'
          ? 'Use tom educado, cordial e profissional.'
          : cfg.aiTone === 'direto'
            ? 'Use tom objetivo, curto e direto ao ponto.'
            : 'Use tom acolhedor, natural e amigável, como um atendente humano no WhatsApp.';

      const historyText = recentMessages
        .map((m: any) => `${m.fromMe ? 'Equipe' : senderName}: ${String(m.text || '').slice(0, 400)}`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Histórico recente com ${senderName}:\n${historyText || `${senderName}: ${text}`}\n\nResponda à última mensagem do cliente de forma curta (1 a 3 frases, sem markdown pesado, pronto para WhatsApp).`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: `${cfg.aiSystemContext}\n\n${toneGuide}\nResponda sempre em português do Brasil. Não invente informações não fornecidas. Se o cliente pedir para falar com humano, avise educadamente que um atendente vai continuar por aqui.`
        }
      });

      const replyText = (response.text || '').trim();
      if (!replyText) {
        return res.status(200).json({ ok: true, replied: false, reason: 'empty_ai_reply' });
      }

      const sendRes = await callEngine('/send', {
        method: 'POST',
        body: {
          phone,
          text: replyText,
          origin: 'ai',
          leadName: senderName
        }
      });

      return res.status(200).json({
        ok: true,
        replied: sendRes.ok,
        replyText,
        error: sendRes.ok ? undefined : sendRes.error
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        error: err?.message || 'Erro ao gerar resposta automática com Gemini.'
      });
    }
  }

  // POST /api/whatsapp/ai/radar — Agente de IA que lê conversas e encontra repick / novas oportunidades
  if (method === 'POST' && subPath === '/ai/radar') {
    const ai = getGenAIClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY não configurada no servidor. Configure nos Secrets do ambiente para ativar o Radar de IA.'
      });
    }

    const conversations = Array.isArray(body.conversations) ? body.conversations.slice(0, 25) : [];
    const availableEvents = Array.isArray(body.availableEvents) ? body.availableEvents.slice(0, 20) : [];
    const businessContext = typeof body.businessContext === 'string'
      ? body.businessContext
      : loadConfig().aiSystemContext;

    if (conversations.length === 0) {
      return res.status(400).json({ ok: false, error: 'Nenhuma conversa enviada para análise.' });
    }

    const compactConversations = conversations.map((c: any) => ({
      phone: String(c.phone || ''),
      name: String(c.name || c.phone || 'Lead'),
      crmStage: String(c.crmStage || 'SEM_CARD'),
      bookingStatus: String(c.bookingStatus || 'DESCONHECIDO'),
      eventName: String(c.eventName || ''),
      lossReason: String(c.lossReason || ''),
      notes: String(c.notes || '').slice(0, 300),
      messages: Array.isArray(c.messages)
        ? c.messages.slice(-15).map((m: any) => ({
            who: m.fromMe ? 'EQUIPE' : 'LEAD',
            text: String(m.text || '').slice(0, 350),
            at: String(m.timestamp || '')
          }))
        : []
    }));

    const eventsSummary = availableEvents
      .map((e: any) => `- ${e.nome}${e.produto_nome ? ` (Produto: ${e.produto_nome})` : ''}${e.descricao ? `: ${String(e.descricao).slice(0, 140)}` : ''}`)
      .join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Contexto da empresa:\n${businessContext}\n\nEventos/cursos ativos:\n${eventsSummary || '(nenhum listado)'}\n\nConversas e contexto de CRM para analisar:\n${JSON.stringify(compactConversations)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Você é um agente comercial especialista em CRM, recuperação de leads (repick) e identificação de novas oportunidades (cross-sell/upsell/outro curso ou evento compatível com o perfil do lead). Analise cada conversa e retorne apenas oportunidades reais e acionáveis em português do Brasil. Sugira mensagens curtas, naturais e prontas para enviar no WhatsApp.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              resumoGeral: {
                type: Type.STRING,
                description: 'Resumo executivo em 1 a 2 frases do lote analisado.'
              },
              oportunidades: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    phone: { type: Type.STRING },
                    leadName: { type: Type.STRING },
                    categoria: {
                      type: Type.STRING,
                      description: 'Use exatamente um destes: REPICK, NOVA_OPORTUNIDADE, LEAD_QUENTE, RISCO_CANCELAMENTO'
                    },
                    prioridade: {
                      type: Type.STRING,
                      description: 'Use exatamente um destes: ALTA, MEDIA, BAIXA'
                    },
                    titulo: { type: Type.STRING, description: 'Título curto da oportunidade (até 8 palavras).' },
                    justificativa: { type: Type.STRING, description: 'Por que essa oportunidade existe com base na conversa.' },
                    ofertaSugerida: { type: Type.STRING, description: 'Evento/curso ou ação recomendada.' },
                    mensagemSugerida: { type: Type.STRING, description: 'Mensagem pronta e natural para enviar no WhatsApp.' },
                    resumoCrm: { type: Type.STRING, description: 'Frase curta para registrar no histórico do CRM.' }
                  },
                  required: [
                    'phone',
                    'leadName',
                    'categoria',
                    'prioridade',
                    'titulo',
                    'justificativa',
                    'mensagemSugerida',
                    'resumoCrm'
                  ]
                }
              }
            },
            required: ['resumoGeral', 'oportunidades']
          }
        }
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      return res.status(200).json({
        ok: true,
        analyzedAt: new Date().toISOString(),
        resumoGeral: parsed.resumoGeral || '',
        oportunidades: Array.isArray(parsed.oportunidades) ? parsed.oportunidades : []
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        error: err?.message || 'Erro ao executar análise de oportunidades com Gemini.'
      });
    }
  }

  // POST /api/whatsapp/ai/summarize — Resumo rápido de uma conversa para salvar no CRM
  if (method === 'POST' && subPath === '/ai/summarize') {
    const ai = getGenAIClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY não configurada no servidor.'
      });
    }

    const leadName = String(body.leadName || 'Lead').trim();
    const messages = Array.isArray(body.messages) ? body.messages.slice(-30) : [];
    if (messages.length === 0) {
      return res.status(400).json({ ok: false, error: 'Não há mensagens para resumir.' });
    }

    const transcript = messages
      .map((m: any) => `${m.fromMe ? 'Equipe' : leadName}: ${String(m.text || '').slice(0, 400)}`)
      .join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Resuma em até 3 linhas objetivas o que foi falado com ${leadName}, destacando interesse, objeções e próximo passo sugerido:\n\n${transcript}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: 'Você resume conversas de WhatsApp para registro no CRM em português do Brasil. Seja objetivo e claro, sem markdown excessivo.'
        }
      });

      return res.status(200).json({
        ok: true,
        summary: (response.text || '').trim()
      });
    } catch (err: any) {
      return res.status(502).json({
        ok: false,
        error: err?.message || 'Erro ao gerar resumo da conversa.'
      });
    }
  }

  return res.status(404).json({ ok: false, error: `Rota WhatsApp não encontrada: ${subPath}` });
}
