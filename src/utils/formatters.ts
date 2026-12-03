/**
 * Utilitários de Formatação, Máscaras e Fuso Horário (America/Sao_Paulo)
 */

const MONTH_ABBR_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12'
};

export function normalizarDataIso(val?: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return '';
    try {
      const iso = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(val);
      return Number(iso.slice(0, 4)) >= 1970 ? iso : '';
    } catch {
      return '';
    }
  }

  const raw = String(val).trim();
  if (!raw) return '';

  // Já está no formato YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return Number(raw.slice(0, 4)) >= 1970 ? raw : '';
  }

  // Formato brasileiro DD/MM/YYYY
  const brMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    return Number(yyyy) >= 1970 ? `${yyyy}-${mm}-${dd}` : '';
  }

  // Date.toString() do GAS/JS: "Sat Dec 05 2026 00:00:00 GMT-0300 ..."
  const jsDateStrMatch = raw.match(/^(?:[A-Za-z]{3})\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})\b/);
  if (jsDateStrMatch) {
    const mes = MONTH_ABBR_MAP[jsDateStrMatch[1].toLowerCase()];
    const dia = jsDateStrMatch[2].padStart(2, '0');
    const ano = jsDateStrMatch[3];
    if (mes && Number(ano) >= 1970) {
      return `${ano}-${mes}-${dia}`;
    }
  }

  // Timestamp ISO YYYY-MM-DDTHH:mm:ss...
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (isoMatch) {
    const yearNum = Number(isoMatch[1]);
    if (yearNum < 1970) return '';
    // Se veio meia-noite UTC exata (YYYY-MM-DDT00:00:00.000Z), preserva a data literal sem voltar um dia
    if (/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?Z$/i.test(raw)) {
      return raw.slice(0, 10);
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Sao_Paulo',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(parsed);
      } catch {
        return raw.slice(0, 10);
      }
    }
    return raw.slice(0, 10);
  }

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() >= 1970) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(parsed);
    } catch {
      return '';
    }
  }

  return '';
}

export function normalizarHoraHHMM(val?: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return '';
    try {
      const parts = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(val);
      const m = parts.match(/^(\d{2}):(\d{2})/);
      if (m) return `${m[1] === '24' ? '00' : m[1]}:${m[2]}`;
    } catch {
      return '';
    }
  }

  const raw = String(val).trim();
  if (!raw) return '';
  if (raw.toUpperCase() === 'ALL_DAY') return 'ALL_DAY';

  // "09:00", "9:00", "09:00:00"
  const hhmmMatch = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hhmmMatch) {
    const hh = Math.min(23, Math.max(0, Number(hhmmMatch[1])));
    const mm = Math.min(59, Math.max(0, Number(hhmmMatch[2])));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  // "9h", "09h30"
  const hFmtMatch = raw.match(/^(\d{1,2})h(\d{2})?$/i);
  if (hFmtMatch) {
    const hh = Math.min(23, Math.max(0, Number(hFmtMatch[1])));
    const mm = Math.min(59, Math.max(0, Number(hFmtMatch[2] || '0')));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  // Date.toString() do Google Sheets: "Sat Dec 30 1899 09:00:00 GMT-0306 ..." -> extrai hora local antes do GMT
  const gmtStrMatch = raw.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*GMT/i);
  if (gmtStrMatch) {
    const hh = Math.min(23, Math.max(0, Number(gmtStrMatch[1])));
    const mm = Math.min(59, Math.max(0, Number(gmtStrMatch[2])));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  // ISO Timestamp (ex: "1899-12-30T12:06:28.000Z" ou "1899-12-30T12:00:00.000Z")
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      try {
        const spStr = new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        }).format(parsed);
        const spMatch = spStr.match(/^(\d{2}):(\d{2})/);
        if (spMatch) {
          const spMin = Number(spMatch[2]);
          // Compensação caso célula 1899 tenha sido serializada com -03:00 fixo ao invés de LMT -03:06:28
          if (raw.startsWith('1899-') && /:00\.000Z$/i.test(raw) && spMin % 5 !== 0) {
            const brtFixed = new Date(parsed.getTime() - 3 * 3600 * 1000);
            const fh = String(brtFixed.getUTCHours()).padStart(2, '0');
            const fm = String(brtFixed.getUTCMinutes()).padStart(2, '0');
            return `${fh}:${fm}`;
          }
          return `${spMatch[1] === '24' ? '00' : spMatch[1]}:${spMatch[2]}`;
        }
      } catch {
        // fallback below
      }
    }
  }

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    try {
      const parts = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(parsed);
      const m = parts.match(/^(\d{2}):(\d{2})/);
      if (m) return `${m[1] === '24' ? '00' : m[1]}:${m[2]}`;
    } catch {
      // ignore
    }
  }

  return raw;
}

export function formatarDataBR(dataIsoOuDate?: string | Date): string {
  if (!dataIsoOuDate) return '-';
  try {
    const normIso = normalizarDataIso(dataIsoOuDate);
    if (normIso && /^\d{4}-\d{2}-\d{2}$/.test(normIso)) {
      const [ano, mes, dia] = normIso.split('-');
      return `${dia}/${mes}/${ano}`;
    }
    const d = new Date(dataIsoOuDate);
    if (Number.isNaN(d.getTime())) return String(dataIsoOuDate);
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(d);
  } catch {
    return String(dataIsoOuDate);
  }
}

export function formatarDataHoraBR(dataIsoOuDate?: string | Date): string {
  if (!dataIsoOuDate) return '-';
  try {
    const d = new Date(dataIsoOuDate);
    if (Number.isNaN(d.getTime())) return String(dataIsoOuDate);
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(d);
  } catch {
    return String(dataIsoOuDate);
  }
}

export function formatarMoedaBRL(valor: number = 0): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(valor);
}

export function aplicarMascaraTelefoneBR(tel: string = ''): string {
  let limpo = tel.replace(/\D/g, '');
  if (!limpo) return '';

  // Remove DDI 55 quando colado com 12+ dígitos para manter o padrão (XX) XXXXX-XXXX
  if (limpo.startsWith('55') && limpo.length >= 12) {
    limpo = limpo.slice(2);
  }

  limpo = limpo.slice(0, 11);

  if (limpo.length <= 2) {
    return `(${limpo}`;
  }
  if (limpo.length <= 6) {
    return `(${limpo.slice(0, 2)}) ${limpo.slice(2)}`;
  }
  if (limpo.length <= 10) {
    return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 6)}-${limpo.slice(6)}`;
  }
  return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 7)}-${limpo.slice(7)}`;
}

export function isTelefoneBRValido(tel: string = ''): boolean {
  let limpo = tel.replace(/\D/g, '');
  if (limpo.startsWith('55') && limpo.length >= 12) {
    limpo = limpo.slice(2);
  }
  return limpo.length === 10 || limpo.length === 11;
}

export function sanitizarEmailInput(email: string = ''): string {
  return email.replace(/\s+/g, '');
}

export function isEmailValido(email: string = ''): boolean {
  const clean = email.trim();
  if (!clean) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function formatarTelefoneBR(tel: string = ''): string {
  const limpo = tel.replace(/\D/g, '');
  if (!limpo) return '';

  // Se tiver 55 no início e mais de 11 dígitos, remove para formatar exibição
  let semDdi = limpo;
  if (semDdi.startsWith('55') && semDdi.length >= 12) {
    semDdi = semDdi.substring(2);
  }

  if (semDdi.length === 11) {
    return `(${semDdi.slice(0, 2)}) ${semDdi.slice(2, 7)}-${semDdi.slice(7)}`;
  }
  if (semDdi.length === 10) {
    return `(${semDdi.slice(0, 2)}) ${semDdi.slice(2, 6)}-${semDdi.slice(6)}`;
  }
  return tel;
}

export function normalizarWhatsApp(tel: string = ''): string {
  const limpo = tel.replace(/\D/g, '');
  if (!limpo) return '';
  if (limpo.startsWith('55')) return limpo;
  if (limpo.length >= 10) return `55${limpo}`;
  return limpo;
}

export function gerarLinkWhatsApp(numero: string, mensagem: string): string {
  const norm = normalizarWhatsApp(numero);
  const msgEnc = encodeURIComponent(mensagem);
  return `https://wa.me/${norm}?text=${msgEnc}`;
}

export function gerarCodigoAleatorio(tamanho: number = 4): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let res = '';
  for (let i = 0; i < tamanho; i++) {
    res += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return res;
}

export function obterDiaSemanaAbrev(diaStr: string): string {
  // Recebe 'YYYY-MM-DD' e retorna 'SEG', 'TER', etc.
  try {
    const [ano, mes, dia] = diaStr.split('-').map(Number);
    const d = new Date(ano, mes - 1, dia);
    const diaNum = d.getDay(); // 0 = DOM, 1 = SEG ...
    const mapa = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];
    return mapa[diaNum];
  } catch {
    return '';
  }
}

export const DIAS_SEMANA_MAP: Record<string, string> = {
  SEG: 'Segunda-feira',
  TER: 'Terça-feira',
  QUA: 'Quarta-feira',
  QUI: 'Quinta-feira',
  SEX: 'Sexta-feira',
  SAB: 'Sábado',
  DOM: 'Domingo'
};
