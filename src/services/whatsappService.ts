import type { AgendamentoEntity, EventoEntity, LeadEntity } from '../types/database';
import { buildPublicEventPath } from './driveSyncService';

export interface WhatsAppConfig {
  engineUrl: string;
  webhookUrl: string;
  antiSpamDelayMs: number;
  humanPauseMinutes: number;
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
  aiQaEnabled: boolean;
  aiSystemContext: string;
  aiTone: 'amigavel' | 'profissional' | 'direto';
}

export interface WhatsAppStatusResponse {
  ok: boolean;
  configured: boolean;
  engineOnline: boolean;
  connected: boolean;
  status: 'unconfigured' | 'offline' | 'disconnected' | 'connecting' | 'qr' | 'connected';
  engineSource?: 'env' | 'runtime' | 'none';
  engineUrl?: string;
  phone?: string | null;
  name?: string | null;
  qrCode?: string | null;
  lastError?: string | null;
  queueLength?: number;
  pendingReminders?: number;
  pendingQueueCount?: number;
  totalChats?: number;
  geminiConfigured?: boolean;
  secretConfigured?: boolean;
  error?: string | null;
}

export interface WhatsAppChatSummary {
  phone: string;
  name: string;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
  botPaused: boolean;
  botPausedManual: boolean;
  botPausedUntil: string | null;
  messageCount: number;
}

export interface WhatsAppMessage {
  id: string;
  phone: string;
  text: string;
  fromMe: boolean;
  origin: 'client' | 'human' | 'ai' | 'automation';
  timestamp: string;
  senderName?: string;
}

export interface WhatsAppChatDetail extends WhatsAppChatSummary {
  messages: WhatsAppMessage[];
}

export interface WhatsAppPendingMessage {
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

export interface WhatsAppReminder {
  id: string;
  agendamentoId: string;
  leadId?: string;
  eventoId?: string;
  phone: string;
  leadName?: string;
  type: '24h' | '30min' | 'custom';
  scheduledFor: string;
  message: string;
  status: 'pending' | 'sent' | 'cancelled' | 'failed';
  error?: string;
  createdAt: string;
  sentAt?: string;
}

export type RadarCategoria =
  | 'REPICK'
  | 'NOVA_OPORTUNIDADE'
  | 'LEAD_QUENTE'
  | 'RISCO_CANCELAMENTO';

export interface RadarOpportunity {
  phone: string;
  leadName: string;
  categoria: RadarCategoria;
  prioridade: 'ALTA' | 'MEDIA' | 'BAIXA';
  titulo: string;
  justificativa: string;
  ofertaSugerida?: string;
  mensagemSugerida: string;
  resumoCrm: string;
}

const LOCAL_CONFIG_CACHE_KEY = 'agenda_ativa_whatsapp_config_cache';
const SENT_AUTOMATIONS_KEY = 'agenda_ativa_whatsapp_sent_keys';
export const OPEN_WHATSAPP_CHAT_EVENT = 'agenda_ativa_open_whatsapp_chat';
export const ENABLE_WHATSAPP_MODULE = false;

export const DEFAULT_LOCAL_WHATSAPP_CONFIG: WhatsAppConfig = {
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
    'Somos a equipe do Agenda Ativa. Ajude o lead com dúvidas sobre agendamentos, horários, endereço, cursos/eventos disponíveis e como remarcar ou cancelar.',
  aiTone: 'amigavel'
};

export function openWhatsAppChatInApp(phone: string, leadName?: string): void {
  if (typeof window === 'undefined') return;
  const clean = normalizePhoneForCompare(phone);
  if (!clean) return;
  window.dispatchEvent(
    new CustomEvent(OPEN_WHATSAPP_CHAT_EVENT, {
      detail: { phone: clean, leadName: leadName || '' }
    })
  );
}

export function normalizePhoneForCompare(raw?: string): string {
  let digits = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  return digits;
}

export function phonesMatchBR(a?: string, b?: string): boolean {
  const na = normalizePhoneForCompare(a);
  const nb = normalizePhoneForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // Compara DDD + últimos 8 dígitos (cobre variação do 9º dígito brasileiro)
  const tailA = na.length >= 10 ? na.slice(-8) : na;
  const tailB = nb.length >= 10 ? nb.slice(-8) : nb;
  const dddA = na.startsWith('55') && na.length >= 12 ? na.slice(2, 4) : '';
  const dddB = nb.startsWith('55') && nb.length >= 12 ? nb.slice(2, 4) : '';
  if (dddA && dddB && dddA !== dddB) return false;
  return tailA.length >= 8 && tailA === tailB;
}

function getCachedConfig(): WhatsAppConfig {
  if (typeof localStorage === 'undefined') return DEFAULT_LOCAL_WHATSAPP_CONFIG;
  try {
    const raw = localStorage.getItem(LOCAL_CONFIG_CACHE_KEY);
    if (raw) {
      return { ...DEFAULT_LOCAL_WHATSAPP_CONFIG, ...JSON.parse(raw) };
    }
  } catch {}
  return DEFAULT_LOCAL_WHATSAPP_CONFIG;
}

function setCachedConfig(cfg: WhatsAppConfig) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_CONFIG_CACHE_KEY, JSON.stringify(cfg));
  } catch {}
}

function hasSentAutomationKey(key: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(SENT_AUTOMATIONS_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, number>;
    return Boolean(map[key]);
  } catch {
    return false;
  }
}

function markSentAutomationKey(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(SENT_AUTOMATIONS_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    map[key] = Date.now();
    const keys = Object.keys(map);
    if (keys.length > 1000) {
      keys.sort((a, b) => map[a] - map[b]);
      for (const oldKey of keys.slice(0, keys.length - 800)) {
        delete map[oldKey];
      }
    }
    localStorage.setItem(SENT_AUTOMATIONS_KEY, JSON.stringify(map));
  } catch {}
}

function formatDateBr(isoDate: string): string {
  const parts = String(isoDate || '').split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function renderWhatsAppTemplate(
  template: string,
  vars: {
    nome?: string;
    evento?: string;
    data?: string;
    hora?: string;
    link_remarcacao?: string;
    protocolo?: string;
  }
): string {
  const firstName = (vars.nome || 'Visitante').trim().split(/\s+/)[0] || 'Visitante';
  return String(template || '')
    .replace(/\{\{\s*nome\s*\}\}/gi, firstName)
    .replace(/\{\{\s*nome_completo\s*\}\}/gi, (vars.nome || 'Visitante').trim())
    .replace(/\{\{\s*evento\s*\}\}/gi, vars.evento || 'Evento')
    .replace(/\{\{\s*pagina\s*\}\}/gi, vars.evento || 'Evento')
    .replace(/\{\{\s*data\s*\}\}/gi, vars.data || '')
    .replace(/\{\{\s*hora\s*\}\}/gi, vars.hora || '')
    .replace(/\{\{\s*protocolo\s*\}\}/gi, vars.protocolo || '')
    .replace(/\{\{\s*link_remarcacao\s*\}\}/gi, vars.link_remarcacao || '');
}

function buildPublicRebookUrl(slug?: string, faseAtual?: number): string {
  const path = buildPublicEventPath(slug, undefined, faseAtual);
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${path}`;
  }
  return path;
}

function parseSaoPauloDateTimeIso(dataYmd: string, horaHm: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataYmd)) return null;
  const cleanHora = /^\d{2}:\d{2}/.test(horaHm) ? horaHm.slice(0, 5) : '09:00';
  const ms = Date.parse(`${dataYmd}T${cleanHora}:00-03:00`);
  return Number.isNaN(ms) ? null : ms;
}

async function apiJson<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/whatsapp${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {})
    }
  });
  const data = await res.json().catch(() => ({ ok: false, error: `Erro HTTP ${res.status}` }));
  return data as T;
}

export const whatsappApi = {
  getStatus: () => apiJson<WhatsAppStatusResponse>('/status'),
  connect: () => apiJson<{ ok: boolean; status?: string; qrCode?: string | null; error?: string }>('/connect', { method: 'POST' }),
  logout: () => apiJson<{ ok: boolean; error?: string }>('/logout', { method: 'POST' }),

  getConfig: async () => {
    const res = await apiJson<{
      ok: boolean;
      config?: WhatsAppConfig;
      engineUrlLockedByEnv?: boolean;
      secretConfigured?: boolean;
      geminiConfigured?: boolean;
      error?: string;
    }>('/config');
    if (res.ok && res.config) {
      setCachedConfig(res.config);
    }
    return res;
  },

  saveConfig: async (patch: Partial<WhatsAppConfig>) => {
    const res = await apiJson<{
      ok: boolean;
      config?: WhatsAppConfig;
      syncedWithEngine?: boolean;
      error?: string;
    }>('/config', {
      method: 'POST',
      body: JSON.stringify(patch)
    });
    if (res.ok && res.config) {
      setCachedConfig(res.config);
    }
    return res;
  },

  sendMessage: (payload: {
    phone: string;
    text: string;
    origin?: 'human' | 'ai' | 'automation';
    leadName?: string;
    queueIfOffline?: boolean;
    reason?: string;
    idempotencyKey?: string;
  }) =>
    apiJson<{ ok: boolean; queuedOffline?: boolean; messageId?: string; offline?: boolean; error?: string }>('/send', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  getChats: () =>
    apiJson<{ ok: boolean; offline?: boolean; chats: WhatsAppChatSummary[]; error?: string }>('/chats'),

  getChatDetail: (phone: string) =>
    apiJson<{ ok: boolean; chat?: WhatsAppChatDetail; error?: string }>(
      `/chats/${encodeURIComponent(normalizePhoneForCompare(phone))}`
    ),

  toggleBot: (phone: string, paused?: boolean, minutes?: number) =>
    apiJson<{ ok: boolean; botPaused?: boolean; botPausedManual?: boolean; botPausedUntil?: string | null; error?: string }>(
      '/toggle-bot',
      {
        method: 'POST',
        body: JSON.stringify({ phone: normalizePhoneForCompare(phone), paused, minutes })
      }
    ),

  getPending: () => apiJson<{ ok: boolean; pending: WhatsAppPendingMessage[] }>('/pending'),
  flushPending: () =>
    apiJson<{ ok: boolean; sent: number; failed: number; remaining: number; pending: WhatsAppPendingMessage[] }>(
      '/pending/flush',
      { method: 'POST' }
    ),
  deletePending: (id: string) =>
    apiJson<{ ok: boolean; pending: WhatsAppPendingMessage[] }>(`/pending/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  getReminders: () =>
    apiJson<{ ok: boolean; offline?: boolean; reminders: WhatsAppReminder[]; error?: string }>('/reminders'),

  upsertReminders: (payload: {
    agendamentoId: string;
    leadId?: string;
    eventoId?: string;
    phone: string;
    leadName?: string;
    reminders: Array<{ type: '24h' | '30min' | 'custom'; scheduledFor: string; message: string }>;
  }) =>
    apiJson<{ ok: boolean; createdCount?: number; error?: string }>('/reminders', {
      method: 'POST',
      body: JSON.stringify({ action: 'upsert', ...payload })
    }),

  cancelReminders: (agendamentoId: string) =>
    apiJson<{ ok: boolean; error?: string }>('/reminders', {
      method: 'POST',
      body: JSON.stringify({ action: 'cancel', agendamentoId })
    }),

  runOpportunityRadar: (payload: {
    conversations: Array<{
      phone: string;
      name: string;
      crmStage?: string;
      bookingStatus?: string;
      eventName?: string;
      lossReason?: string;
      notes?: string;
      messages: Array<{ fromMe: boolean; text: string; timestamp: string }>;
    }>;
    availableEvents: Array<{ nome: string; produto_nome?: string; descricao?: string }>;
    businessContext?: string;
  }) =>
    apiJson<{
      ok: boolean;
      analyzedAt?: string;
      resumoGeral?: string;
      oportunidades?: RadarOpportunity[];
      error?: string;
    }>('/ai/radar', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  summarizeConversation: (payload: {
    leadName: string;
    messages: Array<{ fromMe: boolean; text: string; timestamp: string }>;
  }) =>
    apiJson<{ ok: boolean; summary?: string; error?: string }>('/ai/summarize', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
};

// ============================================================================
// Gatilhos Automáticos de Ciclo de Vida do Agendamento (não bloqueantes)
// ============================================================================

async function fetchActiveConfigSafe(): Promise<WhatsAppConfig | null> {
  try {
    const res = await whatsappApi.getConfig();
    if (res.ok && res.config) {
      return res.config;
    }
  } catch {
    // fallback para cache local
  }
  const cached = getCachedConfig();
  return cached.engineUrl ? cached : null;
}

function buildRemindersForBooking(
  cfg: WhatsAppConfig,
  agendamento: AgendamentoEntity,
  vars: { nome: string; evento: string; data: string; hora: string; link_remarcacao: string; protocolo: string }
): Array<{ type: '24h' | '30min'; scheduledFor: string; message: string }> {
  const eventMs = parseSaoPauloDateTimeIso(agendamento.data_agendamento, agendamento.hora_inicio);
  if (!eventMs) return [];

  const list: Array<{ type: '24h' | '30min'; scheduledFor: string; message: string }> = [];
  const now = Date.now();

  if (cfg.autoReminder24h && cfg.templateReminder24h.trim()) {
    const t24 = eventMs - 24 * 60 * 60_000;
    if (t24 > now) {
      list.push({
        type: '24h',
        scheduledFor: new Date(t24).toISOString(),
        message: renderWhatsAppTemplate(cfg.templateReminder24h, vars)
      });
    }
  }

  if (cfg.autoReminder30min && cfg.templateReminder30min.trim()) {
    const t30 = eventMs - 30 * 60_000;
    if (t30 > now) {
      list.push({
        type: '30min',
        scheduledFor: new Date(t30).toISOString(),
        message: renderWhatsAppTemplate(cfg.templateReminder30min, vars)
      });
    }
  }

  return list;
}

export async function triggerBookingConfirmedWhatsApp(params: {
  agendamento: AgendamentoEntity;
  lead?: LeadEntity;
  evento?: EventoEntity;
  isReschedule?: boolean;
}): Promise<void> {
  if (!ENABLE_WHATSAPP_MODULE) return;
  if (typeof window === 'undefined') return;
  const phone = normalizePhoneForCompare(params.lead?.whatsapp);
  if (!phone) return;

  const cfg = await fetchActiveConfigSafe();
  if (!cfg) return;

  const vars = {
    nome: params.lead?.nome || 'Visitante',
    evento: params.evento?.nome || 'Evento',
    data: formatDateBr(params.agendamento.data_agendamento),
    hora: params.agendamento.hora_inicio,
    protocolo: params.agendamento.protocolo,
    link_remarcacao: buildPublicRebookUrl(params.evento?.slug, params.evento?.fase_atual)
  };

  const key = params.isReschedule
    ? `resched_${params.agendamento.id_agendamento}_${params.agendamento.data_agendamento}_${params.agendamento.hora_inicio}`
    : `confirm_${params.agendamento.id_agendamento}`;

  if (cfg.autoConfirmBooking && cfg.templateConfirmBooking.trim() && !hasSentAutomationKey(key)) {
    const text = renderWhatsAppTemplate(cfg.templateConfirmBooking, vars);
    const r = await whatsappApi
      .sendMessage({
        phone,
        text,
        origin: 'automation',
        leadName: params.lead?.nome,
        queueIfOffline: true,
        reason: params.isReschedule ? 'Confirmação de remarcação' : 'Confirmação de agendamento',
        idempotencyKey: key
      })
      .catch(() => ({ ok: false }));
    if (r.ok) {
      markSentAutomationKey(key);
    }
  }

  const reminders = buildRemindersForBooking(cfg, params.agendamento, vars);
  if (reminders.length > 0) {
    await whatsappApi
      .upsertReminders({
        agendamentoId: params.agendamento.id_agendamento,
        leadId: params.lead?.id_lead,
        eventoId: params.evento?.id_evento,
        phone,
        leadName: params.lead?.nome,
        reminders
      })
      .catch(() => {});
  } else if (params.isReschedule) {
    await whatsappApi.cancelReminders(params.agendamento.id_agendamento).catch(() => {});
  }
}

export async function triggerBookingCancelledWhatsApp(params: {
  agendamento: AgendamentoEntity;
  lead?: LeadEntity;
  evento?: EventoEntity;
}): Promise<void> {
  if (!ENABLE_WHATSAPP_MODULE) return;
  if (typeof window === 'undefined') return;
  await whatsappApi.cancelReminders(params.agendamento.id_agendamento).catch(() => {});

  const phone = normalizePhoneForCompare(params.lead?.whatsapp);
  if (!phone) return;

  const cfg = await fetchActiveConfigSafe();
  if (!cfg || !cfg.autoCancelNotice || !cfg.templateCancelNotice.trim()) return;

  const key = `cancel_${params.agendamento.id_agendamento}_${params.agendamento.data_agendamento}_${params.agendamento.hora_inicio}`;
  if (hasSentAutomationKey(key)) return;

  const text = renderWhatsAppTemplate(cfg.templateCancelNotice, {
    nome: params.lead?.nome || 'Visitante',
    evento: params.evento?.nome || 'Evento',
    data: formatDateBr(params.agendamento.data_agendamento),
    hora: params.agendamento.hora_inicio,
    protocolo: params.agendamento.protocolo,
    link_remarcacao: buildPublicRebookUrl(params.evento?.slug, params.evento?.fase_atual)
  });

  const r = await whatsappApi
    .sendMessage({
      phone,
      text,
      origin: 'automation',
      leadName: params.lead?.nome,
      queueIfOffline: true,
      reason: 'Aviso de cancelamento',
      idempotencyKey: key
    })
    .catch(() => ({ ok: false }));

  if (r.ok) {
    markSentAutomationKey(key);
  }
}

export async function triggerBookingNoShowWhatsApp(params: {
  agendamento: AgendamentoEntity;
  lead?: LeadEntity;
  evento?: EventoEntity;
}): Promise<void> {
  if (!ENABLE_WHATSAPP_MODULE) return;
  if (typeof window === 'undefined') return;
  await whatsappApi.cancelReminders(params.agendamento.id_agendamento).catch(() => {});

  const phone = normalizePhoneForCompare(params.lead?.whatsapp);
  if (!phone) return;

  const key = `noshow_${params.agendamento.id_agendamento}`;
  if (hasSentAutomationKey(key)) return;

  const cfg = await fetchActiveConfigSafe();
  if (!cfg || !cfg.autoNoShowRebook || !cfg.templateNoShowRebook.trim()) return;

  const text = renderWhatsAppTemplate(cfg.templateNoShowRebook, {
    nome: params.lead?.nome || 'Visitante',
    evento: params.evento?.nome || 'Evento',
    data: formatDateBr(params.agendamento.data_agendamento),
    hora: params.agendamento.hora_inicio,
    protocolo: params.agendamento.protocolo,
    link_remarcacao: buildPublicRebookUrl(params.evento?.slug, params.evento?.fase_atual)
  });

  const r = await whatsappApi
    .sendMessage({
      phone,
      text,
      origin: 'automation',
      leadName: params.lead?.nome,
      queueIfOffline: true,
      reason: 'Convite de remarcação (não compareceu)',
      idempotencyKey: key
    })
    .catch(() => ({ ok: false }));

  if (r.ok) {
    markSentAutomationKey(key);
  }
}
