import {
  AgendamentoEntity,
  CampoFormularioEntity,
  CrmOportunidadeEntity,
  EventoEntity,
  LeadEntity,
  RespostaEntity,
  StatusClienteLead,
  UsuarioEntity
} from '../types/database';
import {
  formatarDataBR,
  formatarTelefoneBR,
  normalizarDataIso,
  normalizarHoraHHMM,
  normalizarWhatsApp
} from './formatters';

export interface LeadExportContext {
  leads: LeadEntity[];
  eventos: EventoEntity[];
  usuarios: UsuarioEntity[];
  crm: CrmOportunidadeEntity[];
  agendamentos: AgendamentoEntity[];
  respostas: RespostaEntity[];
  campos: CampoFormularioEntity[];
}

export interface ParsedCsvLeadRow {
  rowNumber: number;
  id_lead?: string;
  nome: string;
  whatsapp: string;
  email: string;
  empresa?: string;
  cargo?: string;
  local?: string;
  aluno_ganhador?: string;
  status_cliente: StatusClienteLead;
  origem_primeiro_evento?: string;
  evento_origem_nome?: string;
  total_agendamentos?: number;
  data_ultimo_agendamento?: string;
  responsavel_id?: string;
  responsavel_nome?: string;
  observacoes?: string;
  excluido?: boolean;
  excluido_em?: string;
  criado_em?: string;
  atualizado_em?: string;
  extraNotes: string[];
  errors: string[];
  isValid: boolean;
}

export interface CsvParseResult {
  delimiter: string;
  headers: string[];
  rows: ParsedCsvLeadRow[];
  validRows: ParsedCsvLeadRow[];
  invalidRows: ParsedCsvLeadRow[];
}

export const LEAD_CSV_HEADERS = [
  'id_lead',
  'nome',
  'whatsapp',
  'email',
  'local',
  'aluno_ganhador',
  'status_cliente',
  'origem_primeiro_evento',
  'evento_origem_nome',
  'total_agendamentos',
  'data_ultimo_agendamento',
  'responsavel_id',
  'responsavel_nome',
  'produto_interesse',
  'total_investido',
  'estagio_crm_atual',
  'ultimo_agendamento_protocolo',
  'ultimo_agendamento_data',
  'ultimo_agendamento_hora',
  'ultimo_agendamento_status',
  'respostas_formulario',
  'observacoes',
  'excluido',
  'excluido_em',
  'criado_em',
  'atualizado_em'
] as const;

function escapeCsvCell(value: unknown, delimiter: string = ';'): string {
  if (value === undefined || value === null) return '';
  const str = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes('\n') ||
    str.startsWith(' ') ||
    str.endsWith(' ')
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildLeadsCsvContent(ctx: LeadExportContext, delimiter: string = ';'): string {
  const eventoById = new Map(ctx.eventos.map(e => [e.id_evento, e]));
  const usuarioById = new Map(ctx.usuarios.map(u => [u.id_usuario, u]));
  const campoById = new Map(ctx.campos.map(c => [c.id_campo, c]));

  const lines: string[] = [LEAD_CSV_HEADERS.join(delimiter)];

  for (const lead of ctx.leads) {
    const agendamentosDoLead = ctx.agendamentos
      .filter(a => a.id_lead === lead.id_lead)
      .sort((a, b) => {
        const ka = `${normalizarDataIso(a.data_agendamento) || ''} ${normalizarHoraHHMM(a.hora_inicio) || ''} ${a.criado_em || ''}`;
        const kb = `${normalizarDataIso(b.data_agendamento) || ''} ${normalizarHoraHHMM(b.hora_inicio) || ''} ${b.criado_em || ''}`;
        return kb.localeCompare(ka);
      });
    const ultimoAgd = agendamentosDoLead[0];
    const primeiroAgd = agendamentosDoLead[agendamentosDoLead.length - 1];
    const agendamentoIds = new Set(agendamentosDoLead.map(a => a.id_agendamento));

    const resolvedEventoId = lead.origem_primeiro_evento || primeiroAgd?.id_evento || ultimoAgd?.id_evento || '';
    const eventoOrigem = resolvedEventoId ? eventoById.get(resolvedEventoId) : undefined;

    const crmDoLead = ctx.crm
      .filter(c => c.id_lead === lead.id_lead || (c.id_agendamento_origem && agendamentoIds.has(c.id_agendamento_origem)))
      .sort((a, b) => (b.atualizado_em || b.criado_em || '').localeCompare(a.atualizado_em || a.criado_em || ''));
    const comprasGanhas = crmDoLead.filter(c => c.estagio === 'GANHO');
    const totalInvestido = comprasGanhas.reduce(
      (acc, c) => acc + (Number(c.valor_fechado) || Number(c.valor_estimado) || 0),
      0
    );
    const cardRef = crmDoLead[0];

    const resolvedResponsavelId =
      lead.responsavel_id || eventoOrigem?.responsavel_id || cardRef?.responsavel_id || (agendamentosDoLead.length > 0 ? 'USR-001' : '');
    const responsavel = resolvedResponsavelId ? usuarioById.get(resolvedResponsavelId) : undefined;

    const produtoInteresse =
      cardRef?.produto_nome || eventoOrigem?.produto_nome || eventoOrigem?.nome || '';
    const isCliente = lead.status_cliente === 'CLIENTE' || comprasGanhas.length > 0;

    const respostasDoLead = ctx.respostas.filter(
      r => r.id_lead === lead.id_lead || (r.id_agendamento && agendamentoIds.has(r.id_agendamento))
    );
    const respostasTexto = respostasDoLead
      .map(r => {
        const campo = campoById.get(r.id_campo);
        const label = campo?.label || campo?.nome_campo || r.id_campo;
        return `${label}: ${r.valor}`;
      })
      .join(' | ');

    let localResolvido = (lead.local || '').trim();
    let alunoGanhadorResolvido = (lead.aluno_ganhador || '').trim();
    if (!localResolvido || !alunoGanhadorResolvido) {
      for (const agdItem of agendamentosDoLead) {
        if (!localResolvido && agdItem.local?.trim()) localResolvido = agdItem.local.trim();
        if (!alunoGanhadorResolvido && agdItem.aluno_ganhador?.trim()) {
          alunoGanhadorResolvido = agdItem.aluno_ganhador.trim();
        }
      }
    }
    if (!localResolvido || !alunoGanhadorResolvido) {
      let bestAlunoScore = 0;
      for (const r of respostasDoLead) {
        const val = String(r.valor || '').trim();
        if (!val) continue;
        const campo = campoById.get(r.id_campo);
        const refTxt = `${campo?.nome_campo || ''} ${campo?.label || ''}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const isMetaNaoNome =
          /\b(turma|serie|ano|sala|turno|periodo|classe|nivel|modulo|horario|curso|idade|nascimento|data|cpf|rg|matricula|telefone|whatsapp|celular|email|e-mail|responsavel|pai|mae|escola|colegio|bairro|unidade|local|endereco|cidade)\b/.test(
            refTxt
          );
        const hasAlunoKw =
          refTxt.includes('ganhador') ||
          refTxt.includes('aluno') ||
          refTxt.includes('estudante') ||
          refTxt.includes('bolsista') ||
          refTxt.includes('contemplado') ||
          refTxt.includes('premiado');
        const isAluno = hasAlunoKw && !isMetaNaoNome;
        const isLocal =
          !isAluno &&
          (refTxt.includes('local') ||
            refTxt.includes('escola') ||
            refTxt.includes('bairro') ||
            refTxt.includes('colegio') ||
            refTxt.includes('unidade'));
        if (!lead.aluno_ganhador && isAluno) {
          let score = 1;
          if (refTxt.includes('nome')) score += 3;
          if (refTxt.includes('ganhador') || refTxt.includes('premiado')) score += 1;
          if (score > bestAlunoScore) {
            bestAlunoScore = score;
            alunoGanhadorResolvido = val;
          }
        }
        if (!localResolvido && isLocal) localResolvido = val;
      }
    }

    const totalAgendamentosReal =
      agendamentosDoLead.length > 0 ? agendamentosDoLead.length : Number(lead.total_agendamentos) || 0;
    const rawUltimaInteracao =
      lead.data_ultimo_agendamento || ultimoAgd?.criado_em || ultimoAgd?.data_agendamento || '';
    const ultimoAgdDataIso = ultimoAgd ? (normalizarDataIso(ultimoAgd.data_agendamento) || ultimoAgd.data_agendamento) : '';
    const ultimoAgdHoraNorm = ultimoAgd ? (normalizarHoraHHMM(ultimoAgd.hora_inicio) || ultimoAgd.hora_inicio) : '';
    const estagioCrmAtual =
      cardRef?.estagio || (ultimoAgd ? (ultimoAgd.status === 'CANCELADO' ? 'CANCELADO' : 'ENTRADA') : '');

    const zapFormatado = lead.whatsapp ? (formatarTelefoneBR(lead.whatsapp) || lead.whatsapp) : '';

    const rowValues: Record<(typeof LEAD_CSV_HEADERS)[number], unknown> = {
      id_lead: lead.id_lead,
      nome: lead.nome,
      whatsapp: zapFormatado,
      email: lead.email,
      local: localResolvido,
      aluno_ganhador: alunoGanhadorResolvido,
      status_cliente: isCliente ? 'CLIENTE' : 'LEAD',
      origem_primeiro_evento: resolvedEventoId,
      evento_origem_nome: eventoOrigem?.nome || '',
      total_agendamentos: totalAgendamentosReal,
      data_ultimo_agendamento: rawUltimaInteracao ? formatarDataBR(rawUltimaInteracao) : '',
      responsavel_id: resolvedResponsavelId,
      responsavel_nome: responsavel?.nome || '',
      produto_interesse: produtoInteresse,
      total_investido: totalInvestido > 0 ? totalInvestido.toFixed(2).replace('.', ',') : '0,00',
      estagio_crm_atual: estagioCrmAtual,
      ultimo_agendamento_protocolo: ultimoAgd?.protocolo || '',
      ultimo_agendamento_data: ultimoAgdDataIso ? formatarDataBR(ultimoAgdDataIso) : '',
      ultimo_agendamento_hora: ultimoAgdHoraNorm,
      ultimo_agendamento_status: ultimoAgd?.status || '',
      respostas_formulario: respostasTexto,
      observacoes: lead.observacoes || (eventoOrigem?.nome ? `Lead captado automaticamente pelo evento ${eventoOrigem.nome}` : ''),
      excluido: lead.excluido ? 'SIM' : 'NAO',
      excluido_em: lead.excluido_em || '',
      criado_em: lead.criado_em || primeiroAgd?.criado_em || (primeiroAgd?.data_agendamento ? normalizarDataIso(primeiroAgd.data_agendamento) : ''),
      atualizado_em: lead.atualizado_em || ultimoAgd?.criado_em || ''
    };

    const row = LEAD_CSV_HEADERS.map(key => escapeCsvCell(rowValues[key], delimiter));
    lines.push(row.join(delimiter));
  }

  return '\uFEFF' + lines.join('\r\n');
}

export function downloadCsvFile(filename: string, csvContentWithBom: string): void {
  const blob = new Blob([csvContentWithBom], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildLeadsCsvTemplate(delimiter: string = ';'): string {
  const headers = [
    'nome',
    'whatsapp',
    'email',
    'local',
    'aluno_ganhador',
    'status_cliente',
    'observacoes'
  ];
  const example = [
    'Maria Oliveira Silva',
    '(11) 99999-8888',
    'maria.silva@exemplo.com',
    'Escola Estadual Centro',
    'João Pedro Silva',
    'LEAD',
    'Contato interessado importado via planilha'
  ];
  return '\uFEFF' + [headers.join(delimiter), example.map(v => escapeCsvCell(v, delimiter)).join(delimiter)].join('\r\n');
}

function normalizeHeaderName(raw: string): string {
  return (raw || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function detectDelimiter(text: string): string {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLineEnd = clean.search(/\r?\n/);
  const firstLine = firstLineEnd >= 0 ? clean.slice(0, firstLineEnd) : clean;

  const candidates = [';', ',', '\t'];
  let best = ';';
  let bestCount = -1;

  for (const sep of candidates) {
    let inQuotes = false;
    let count = 0;
    for (let i = 0; i < firstLine.length; i++) {
      const ch = firstLine[i];
      if (ch === '"') {
        if (inQuotes && firstLine[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && ch === sep) {
        count++;
      }
    }
    if (count > bestCount) {
      bestCount = count;
      best = sep;
    }
  }

  return bestCount > 0 ? best : ';';
}

function parseCsvMatrix(text: string, delimiter: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentCell);
        currentCell = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

const HEADER_ALIAS_MAP: Record<string, string> = {
  id_lead: 'id_lead',
  id: 'id_lead',
  codigo: 'id_lead',

  nome: 'nome',
  nome_completo: 'nome',
  lead: 'nome',
  cliente: 'nome',
  name: 'nome',
  full_name: 'nome',

  whatsapp: 'whatsapp',
  telefone: 'whatsapp',
  celular: 'whatsapp',
  fone: 'whatsapp',
  contato: 'whatsapp',
  tel: 'whatsapp',
  phone: 'whatsapp',

  email: 'email',
  e_mail: 'email',
  mail: 'email',

  empresa: '__ignore__',
  company: '__ignore__',
  organizacao: '__ignore__',

  cargo: '__ignore__',
  funcao: '__ignore__',
  role: '__ignore__',
  job_title: '__ignore__',

  local: 'local',
  escola: 'local',
  escola_local: 'local',
  bairro: 'local',
  unidade: 'local',
  location: 'local',

  aluno_ganhador: 'aluno_ganhador',
  aluno: 'aluno_ganhador',
  ganhador: 'aluno_ganhador',
  estudante: 'aluno_ganhador',
  nome_aluno: 'aluno_ganhador',
  nome_do_aluno: 'aluno_ganhador',

  status_cliente: 'status_cliente',
  status: 'status_cliente',
  tipo: 'status_cliente',

  origem_primeiro_evento: 'origem_primeiro_evento',
  id_evento: 'origem_primeiro_evento',
  evento_id: 'origem_primeiro_evento',

  evento_origem_nome: 'evento_origem_nome',
  evento: 'evento_origem_nome',
  nome_evento: 'evento_origem_nome',
  campanha: 'evento_origem_nome',

  total_agendamentos: 'total_agendamentos',
  agendamentos: 'total_agendamentos',

  data_ultimo_agendamento: 'data_ultimo_agendamento',
  ultima_interacao: 'data_ultimo_agendamento',

  responsavel_id: 'responsavel_id',
  id_responsavel: 'responsavel_id',

  responsavel_nome: 'responsavel_nome',
  responsavel: 'responsavel_nome',
  vendedor: 'responsavel_nome',
  agente: 'responsavel_nome',

  observacoes: 'observacoes',
  observacao: 'observacoes',
  obs: 'observacoes',
  anotacoes: 'observacoes',
  notas: 'observacoes',
  notes: 'observacoes',

  excluido: 'excluido',
  lixeira: 'excluido',
  excluido_em: 'excluido_em',
  criado_em: 'criado_em',
  data_criacao: 'criado_em',
  atualizado_em: 'atualizado_em',

  // Campos derivados somente-leitura de exportação (não jogar nas observações na reimportação)
  produto_interesse: '__ignore__',
  total_investido: '__ignore__',
  estagio_crm_atual: '__ignore__',
  ultimo_agendamento_protocolo: '__ignore__',
  ultimo_agendamento_data: '__ignore__',
  ultimo_agendamento_hora: '__ignore__',
  ultimo_agendamento_status: '__ignore__',
  respostas_formulario: '__ignore__'
};

function parseBooleanPt(val: string): boolean | undefined {
  const clean = (val || '').trim().toLowerCase();
  if (!clean) return undefined;
  if (['sim', 's', 'true', '1', 'yes', 'y'].includes(clean)) return true;
  if (['nao', 'não', 'n', 'false', '0', 'no'].includes(clean)) return false;
  return undefined;
}

export function parseLeadsCsvText(csvText: string): CsvParseResult {
  const delimiter = detectDelimiter(csvText);
  const matrix = parseCsvMatrix(csvText, delimiter);

  if (matrix.length === 0) {
    return { delimiter, headers: [], rows: [], validRows: [], invalidRows: [] };
  }

  const rawHeaders = matrix[0].map(h => h.replace(/^\uFEFF/, '').trim());
  const mappedHeaders = rawHeaders.map(h => {
    const norm = normalizeHeaderName(h);
    return HEADER_ALIAS_MAP[norm] || `extra:${h}`;
  });

  const rows: ParsedCsvLeadRow[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    const record: Record<string, string> = {};
    const extraNotes: string[] = [];

    for (let c = 0; c < mappedHeaders.length; c++) {
      const target = mappedHeaders[c];
      const val = (cells[c] ?? '').trim();
      if (!val || target === '__ignore__') continue;

      if (target.startsWith('extra:')) {
        const colLabel = target.slice(6);
        extraNotes.push(`${colLabel}: ${val}`);
      } else if (!record[target]) {
        record[target] = val;
      }
    }

    const nome = (record.nome || '').trim();
    const whatsappDigits = record.whatsapp ? normalizarWhatsApp(record.whatsapp) : '';
    const email = (record.email || '').trim().toLowerCase();

    const statusRaw = (record.status_cliente || '').trim().toUpperCase();
    const status_cliente: StatusClienteLead = statusRaw === 'CLIENTE' ? 'CLIENTE' : 'LEAD';

    const totalAgdParsed = record.total_agendamentos
      ? Number(record.total_agendamentos.replace(/\D/g, ''))
      : undefined;

    const errors: string[] = [];
    if (!nome) {
      errors.push('Nome ausente');
    }
    if (!whatsappDigits && !email) {
      errors.push('Informe WhatsApp ou E-mail');
    }

    const parsedRow: ParsedCsvLeadRow = {
      rowNumber: i + 1,
      id_lead: record.id_lead || undefined,
      nome,
      whatsapp: whatsappDigits,
      email,
      empresa: record.empresa || undefined,
      cargo: record.cargo || undefined,
      local: record.local || undefined,
      aluno_ganhador: record.aluno_ganhador || undefined,
      status_cliente,
      origem_primeiro_evento: record.origem_primeiro_evento || undefined,
      evento_origem_nome: record.evento_origem_nome || undefined,
      total_agendamentos: Number.isFinite(totalAgdParsed) ? totalAgdParsed : undefined,
      data_ultimo_agendamento: record.data_ultimo_agendamento || undefined,
      responsavel_id: record.responsavel_id || undefined,
      responsavel_nome: record.responsavel_nome || undefined,
      observacoes: record.observacoes || undefined,
      excluido: parseBooleanPt(record.excluido || ''),
      excluido_em: record.excluido_em || undefined,
      criado_em: record.criado_em || undefined,
      atualizado_em: record.atualizado_em || undefined,
      extraNotes,
      errors,
      isValid: errors.length === 0
    };

    rows.push(parsedRow);
  }

  return {
    delimiter,
    headers: rawHeaders,
    rows,
    validRows: rows.filter(r => r.isValid),
    invalidRows: rows.filter(r => !r.isValid)
  };
}
