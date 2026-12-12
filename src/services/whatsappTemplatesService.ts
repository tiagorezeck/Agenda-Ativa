import { storage } from './storageService';
import { formatarDataBR, gerarCodigoAleatorio, normalizarDataIso, normalizarHoraHHMM } from '../utils/formatters';

export interface WhatsAppQuickTemplate {
  id: string;
  titulo: string;
  texto: string;
  ordem: number;
}

export interface WhatsAppLeadContext {
  nome?: string;
  whatsapp?: string;
  evento?: string;
  edicao?: string;
  fase?: number;
  data?: string;
  hora?: string;
  aluno?: string;
  escola?: string;
}

export const WHATSAPP_TEMPLATES_CONFIG_KEY = 'WHATSAPP_TEMPLATES_JSON';
const LOCAL_TEMPLATES_STORAGE_KEY = 'agenda_ativa_whatsapp_quick_templates_v1';

export const WHATSAPP_TEMPLATE_VARIABLES: Array<{ token: string; label: string; example: string }> = [
  { token: '{{nome}}', label: 'Primeiro nome', example: 'Maria' },
  { token: '{{nome_completo}}', label: 'Nome completo', example: 'Maria Silva' },
  { token: '{{evento}}', label: 'Nome do evento', example: 'Aluno Nota 10' },
  { token: '{{edicao}}', label: 'Edição do evento', example: 'Colégio CEI' },
  { token: '{{fase}}', label: 'Fase atual', example: 'Fase 1' },
  { token: '{{data}}', label: 'Data agendada', example: '17/03/2026' },
  { token: '{{hora}}', label: 'Horário', example: '14:00' },
  { token: '{{aluno}}', label: 'Aluno ganhador', example: 'João Pedro' },
  { token: '{{escola}}', label: 'Escola / Local', example: 'Colégio CEI' }
];

export const DEFAULT_WHATSAPP_QUICK_TEMPLATES: WhatsAppQuickTemplate[] = [
  {
    id: 'WTP-001',
    titulo: 'Boas-vindas',
    texto:
      'Olá, {{nome}}! Tudo bem? Aqui é da equipe de atendimento do evento {{evento}}. Estou entrando em contato para confirmar seu atendimento!',
    ordem: 1
  },
  {
    id: 'WTP-002',
    titulo: 'Lembrete de Horário',
    texto:
      'Oi, {{nome}}! Passando para lembrar do seu agendamento em {{evento}} no dia {{data}} às {{hora}}. Qualquer dúvida estou por aqui!',
    ordem: 2
  },
  {
    id: 'WTP-003',
    titulo: 'Repick / Nova Fase',
    texto:
      'Olá, {{nome}}! Abrimos novas datas para o evento {{evento}}! Gostaria de aproveitar para escolher um novo horário?',
    ordem: 3
  },
  {
    id: 'WTP-004',
    titulo: 'Follow-up',
    texto:
      'Oi, {{nome}}, tudo bem? Como ficaram as informações sobre {{evento}}? Posso te ajudar com alguma dúvida?',
    ordem: 4
  }
];

function sanitizeTemplatesList(raw: unknown): WhatsAppQuickTemplate[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: String(item.id || `WTP-${idx + 1}`).trim(),
      titulo: String(item.titulo || `Padrão ${idx + 1}`).trim().slice(0, 80),
      texto: String(item.texto || '').trim(),
      ordem: typeof item.ordem === 'number' && Number.isFinite(item.ordem) ? item.ordem : idx + 1
    }))
    .filter((t) => t.titulo.length > 0 && t.texto.length > 0)
    .sort((a, b) => a.ordem - b.ordem)
    .map((t, idx) => ({ ...t, ordem: idx + 1 }));
}

export function getWhatsAppTemplates(): WhatsAppQuickTemplate[] {
  try {
    const db = storage.getDatabase();
    const cfgItem = db.config?.find((c) => c.chave === WHATSAPP_TEMPLATES_CONFIG_KEY);
    if (cfgItem?.valor && cfgItem.valor.trim()) {
      const parsed = sanitizeTemplatesList(JSON.parse(cfgItem.valor));
      if (parsed.length > 0) {
        return parsed;
      }
      if (cfgItem.valor.trim() === '[]') {
        return [];
      }
    }
  } catch {
    // fallback para localStorage
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed = sanitizeTemplatesList(JSON.parse(raw));
        if (parsed.length > 0) return parsed;
        if (raw.trim() === '[]') return [];
      }
    } catch {
      // ignore
    }
  }

  return DEFAULT_WHATSAPP_QUICK_TEMPLATES;
}

export function saveWhatsAppTemplates(templates: WhatsAppQuickTemplate[]): WhatsAppQuickTemplate[] {
  const clean = templates
    .map((t, idx) => ({
      id: t.id || `WTP-${gerarCodigoAleatorio(4)}`,
      titulo: t.titulo.trim().slice(0, 80),
      texto: t.texto.trim(),
      ordem: idx + 1
    }))
    .filter((t) => t.titulo.length > 0 && t.texto.length > 0);

  const json = JSON.stringify(clean);

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_TEMPLATES_STORAGE_KEY, json);
    } catch {
      // ignore
    }
  }

  try {
    storage.updateConfig(WHATSAPP_TEMPLATES_CONFIG_KEY, json);
  } catch {
    // ignore se db ainda não inicializado
  }

  return clean;
}

export function upsertWhatsAppTemplate(input: {
  id?: string;
  titulo: string;
  texto: string;
}): WhatsAppQuickTemplate[] {
  const current = getWhatsAppTemplates();
  const tituloClean = input.titulo.trim().slice(0, 80);
  const textoClean = input.texto.trim();
  if (!tituloClean || !textoClean) return current;

  if (input.id) {
    const idx = current.findIndex((t) => t.id === input.id);
    if (idx >= 0) {
      const updated = [...current];
      updated[idx] = { ...updated[idx], titulo: tituloClean, texto: textoClean };
      return saveWhatsAppTemplates(updated);
    }
  }

  const novo: WhatsAppQuickTemplate = {
    id: `WTP-${gerarCodigoAleatorio(5)}`,
    titulo: tituloClean,
    texto: textoClean,
    ordem: current.length + 1
  };
  return saveWhatsAppTemplates([...current, novo]);
}

export function deleteWhatsAppTemplate(id: string): WhatsAppQuickTemplate[] {
  const current = getWhatsAppTemplates();
  return saveWhatsAppTemplates(current.filter((t) => t.id !== id));
}

export function moveWhatsAppTemplate(id: string, direction: 'up' | 'down'): WhatsAppQuickTemplate[] {
  const current = [...getWhatsAppTemplates()];
  const idx = current.findIndex((t) => t.id === id);
  if (idx < 0) return current;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= current.length) return current;
  const temp = current[idx];
  current[idx] = current[targetIdx];
  current[targetIdx] = temp;
  return saveWhatsAppTemplates(current);
}

export function resetWhatsAppTemplatesToDefault(): WhatsAppQuickTemplate[] {
  return saveWhatsAppTemplates(DEFAULT_WHATSAPP_QUICK_TEMPLATES);
}

export function fillWhatsAppTemplate(template: string, ctx: WhatsAppLeadContext): string {
  const nomeCompleto = (ctx.nome || '').trim() || 'Visitante';
  const primeiroNome = nomeCompleto.split(/\s+/)[0] || 'Visitante';
  const dataIso = ctx.data ? normalizarDataIso(ctx.data) || ctx.data : '';
  const dataFmt = dataIso ? formatarDataBR(dataIso) : '';
  const horaFmt = ctx.hora ? normalizarHoraHHMM(ctx.hora) || ctx.hora : '';
  const faseStr = ctx.fase && ctx.fase > 0 ? `Fase ${ctx.fase}` : '';

  return String(template || '')
    .replace(/\{\{\s*nome\s*\}\}/gi, primeiroNome)
    .replace(/\{\{\s*nome_completo\s*\}\}/gi, nomeCompleto)
    .replace(/\{\{\s*evento\s*\}\}/gi, (ctx.evento || '').trim() || 'nosso evento')
    .replace(/\{\{\s*edicao\s*\}\}/gi, (ctx.edicao || '').trim())
    .replace(/\{\{\s*fase\s*\}\}/gi, faseStr)
    .replace(/\{\{\s*data\s*\}\}/gi, dataFmt)
    .replace(/\{\{\s*hora\s*\}\}/gi, horaFmt)
    .replace(/\{\{\s*aluno\s*\}\}/gi, (ctx.aluno || '').trim())
    .replace(/\{\{\s*escola\s*\}\}/gi, (ctx.escola || '').trim());
}

export function normalizeWhatsAppDigits(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length < 10) return '';
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

export function buildWhatsAppDirectUrl(rawPhone?: string, message?: string): string {
  const normalized = normalizeWhatsAppDigits(rawPhone);
  if (!normalized) return '';
  const trimmedMsg = (message || '').trim();
  if (!trimmedMsg) {
    return `https://wa.me/${normalized}`;
  }
  return `https://wa.me/${normalized}?text=${encodeURIComponent(trimmedMsg)}`;
}
