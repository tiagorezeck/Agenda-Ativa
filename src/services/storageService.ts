/**
 * Motor de Persistência, Regras de Negócio e Sincronização Google Sheets
 * Sistema de Agendamento, Captação de Leads e CRM
 */

import {
  triggerBookingConfirmedWhatsApp,
  triggerBookingCancelledWhatsApp,
  triggerBookingNoShowWhatsApp
} from './whatsappService';
import {
  SheetDatabase,
  EventoEntity,
  HorarioEntity,
  BloqueioEntity,
  AgendamentoEntity,
  LeadEntity,
  CampoFormularioEntity,
  RespostaEntity,
  CrmOportunidadeEntity,
  HistoricoCrmEntity,
  TarefaEntity,
  LogEntity,
  NotificacaoEntity,
  NotificacaoBackupAnual,
  MetaEntity,
  UsuarioEntity,
  PerfilUsuario,
  SlotDisponibilidade,
  EstagioCrm,
  StatusAgendamento,
  StatusClienteLead,
  TipoAtendimentoAgendamento,
  MotivoIndisponivelEvento,
  PagamentoGanhoRegistro,
  ModoDatasEvento,
  EventoFaseHistorico
} from '../types/database';
import {
  BookingSubmissionPayload,
  BookingSuccessResult,
  WaitlistSubmissionPayload,
  WaitlistSuccessResult,
  ProtocolRespostaItem,
  ProtocolVaultCard
} from '../types/api';
import {
  generateNextEventProtocol,
  extractYearFromDateIso,
  extractSequenceFromProtocol
} from '../utils/protocol';
import { getEventoCustosResumo } from '../utils/produtoCustos';
import {
  NOTIFICACOES_BACKUP_FOLDER,
  buildResumoPorMes,
  getNotificationYearMonth,
  isNotificationVisibleInBell,
  mergeNotificacoesArquivo
} from '../components/notifications/notificationArchiveHelpers';
import {
  DIAS_SEMANA_MAP,
  formatarDataBR,
  gerarCodigoAleatorio,
  isEmailValido,
  isTelefoneBRValido,
  normalizarDataIso,
  normalizarHoraHHMM,
  normalizarWhatsApp,
  obterDiaSemanaAbrev
} from '../utils/formatters';
import { ParsedCsvLeadRow } from '../utils/leadCsv';
import {
  DriveSyncMeta,
  executeDriveRequest,
  fetchFromGoogleDrive,
  fetchPublicBookingFromGoogleDrive,
  getActiveDriveIdentifier,
  getDriveConfig,
  hydrateRuntimeConfig,
  isCloudActive,
  parsePublicBookingPath,
  pushToGoogleDrive,
  saveDriveConfig
} from './driveSyncService';
import { notifyEngsegListeners } from './engsegService';
import { getDefaultPermissoesForPerfil, getLoggedInUser, setLoggedInUser } from './authService';

const STORAGE_KEY = 'SISTEMA_AGENDAMENTO_SHEETS_DB_V1';
const SYSTEM_ZERO_FLAG_KEY = 'AGENDA_ATIVA_SYSTEM_ZERO_V1';

export type ResetModuleKey =
  | 'todos'
  | 'clientes'
  | 'kanban'
  | 'dashboard'
  | 'agendas'
  | 'eventos'
  | 'metas'
  | 'usuarios';

export function createCleanDatabase(): SheetDatabase {
  const nowIso = new Date().toISOString();
  return {
    config: [
      {
        chave: 'EMPRESA_NOME',
        valor: 'Agenda Ativa',
        descricao: 'Nome fantasia da empresa',
        atualizado_em: nowIso
      },
      {
        chave: 'EMPRESA_LOGO',
        valor: '',
        descricao: 'URL ou Data URI da logo da empresa',
        atualizado_em: nowIso
      },
      {
        chave: 'EMPRESA_EMAIL',
        valor: '',
        descricao: 'E-mail de suporte e atendimento',
        atualizado_em: nowIso
      },
      {
        chave: 'EMPRESA_ENDERECO',
        valor: '',
        descricao: 'Endereço físico e cidade da empresa',
        atualizado_em: nowIso
      },
      {
        chave: 'EMPRESA_CNPJ',
        valor: '',
        descricao: 'CNPJ da empresa',
        atualizado_em: nowIso
      },
      {
        chave: 'FUSO_HORARIO',
        valor: 'America/Sao_Paulo',
        descricao: 'Fuso horário oficial',
        atualizado_em: nowIso
      },
      {
        chave: 'WHATSAPP_CONTATO',
        valor: '',
        descricao: 'WhatsApp comercial para suporte e avisos',
        atualizado_em: nowIso
      },
      {
        chave: 'TERMOS_LGPD',
        valor: 'Autorizo a coleta e tratamento dos meus dados para fins de confirmação e realização deste atendimento.',
        descricao: 'Consentimento de dados LGPD',
        atualizado_em: nowIso
      }
    ],
    usuarios: [
      {
        id_usuario: 'USR-001',
        nome: 'Administrador',
        email: 'admin',
        senha: 'admin',
        cargo: 'Administrador',
        departamento: 'Administração',
        perfil: 'ADMIN',
        permissoes: getDefaultPermissoesForPerfil('ADMIN'),
        ativo: true,
        criado_em: nowIso
      }
    ],
    eventos: [],
    horarios: [],
    bloqueios: [],
    agendamentos: [],
    leads: [],
    campos_formulario: [],
    respostas: [],
    crm: [],
    historico_crm: [],
    tarefas: [],
    logs: [],
    notificacoes: [],
    notificacoes_arquivo: [],
    notificacoes_backups: [],
    metas: []
  };
}

function createEmptyCloudDatabase(): SheetDatabase {
  return createCleanDatabase();
}

export interface CloudSyncState {
  bootstrapping: boolean;
  loadedFromCloud: boolean;
  syncing: boolean;
  lastError: string | null;
}

class StorageService {
  private db: SheetDatabase;
  private listeners = new Set<() => void>();
  private cloudState: CloudSyncState = {
    bootstrapping: false,
    loadedFromCloud: false,
    syncing: false,
    lastError: null
  };

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    const isPublicRoute =
      typeof window !== 'undefined' && parsePublicBookingPath(window.location.pathname).isPublic;

    if (isCloudActive() || isPublicRoute) {
      this.cloudState = {
        ...this.cloudState,
        bootstrapping: true
      };
    }

    this.db = createCleanDatabase();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.warn('Erro em listener do storage:', e);
      }
    });
  }

  public getCloudState(): CloudSyncState {
    return { ...this.cloudState };
  }

  private autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private activePushPromise: Promise<any> | null = null;
  private activePullPromise: Promise<SheetDatabase> | null = null;
  private pendingMutationId: number = 0;
  private lastSyncedMutationId: number = 0;
  private lastAutoRepairSignature: string = '';

  // Rastreamento para merge seguro no servidor sem apagar agendamentos concorrentes nem ressuscitar exclusões
  private forceReplaceNextPush: boolean = false;
  private dbLoadedFromPublicPayload: boolean = false;
  private knownAgendamentoIds = new Set<string>();
  private deletedAgendamentoIds = new Set<string>();
  private knownLeadIds = new Set<string>();
  private deletedLeadIds = new Set<string>();
  private knownCrmIds = new Set<string>();
  private deletedCrmIds = new Set<string>();
  private deletedCrmAgendamentoOrigins = new Set<string>();
  private knownRespostaIds = new Set<string>();
  private knownNotificacaoIds = new Set<string>();

  private isPublicRoutePath(): boolean {
    return typeof window !== 'undefined' && parsePublicBookingPath(window.location.pathname).isPublic;
  }

  public isUsingPublicPayload(): boolean {
    return this.dbLoadedFromPublicPayload || this.isPublicRoutePath();
  }

  public hasPendingCloudSync(): boolean {
    if (this.isPublicPayloadBlockedFromSave()) return false;
    return Boolean(this.autoSyncTimer || this.activePushPromise || this.cloudState.syncing);
  }

  private isPublicPayloadBlockedFromSave(): boolean {
    return this.isPublicRoutePath() || this.dbLoadedFromPublicPayload;
  }

  private normalizeLabelForMatch(txt?: string): string {
    return String(txt || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  private classifyCustomField(campo?: Partial<CampoFormularioEntity>): {
    isAlunoNome: boolean;
    alunoScore: number;
    isLocal: boolean;
  } {
    const refTxt = this.normalizeLabelForMatch(`${campo?.nome_campo || ''} ${campo?.label || ''}`);
    if (!refTxt) return { isAlunoNome: false, alunoScore: 0, isLocal: false };

    const isMetaNaoNomeAluno =
      /\b(turma|serie|ano|sala|turno|periodo|classe|nivel|modulo|horario|curso|idade|nascimento|data|cpf|rg|matricula|telefone|whatsapp|celular|email|e-mail|responsavel|pai|mae|escola|colegio|bairro|unidade|local|endereco|cidade)\b/.test(
        refTxt
      );

    const hasAlunoKeyword =
      refTxt.includes('ganhador') ||
      refTxt.includes('aluno') ||
      refTxt.includes('estudante') ||
      refTxt.includes('bolsista') ||
      refTxt.includes('contemplado') ||
      refTxt.includes('premiado');

    let alunoScore = 0;
    if (hasAlunoKeyword && !isMetaNaoNomeAluno) {
      alunoScore = 1;
      if (refTxt.includes('nome')) alunoScore += 3;
      if (refTxt.includes('ganhador') || refTxt.includes('premiado')) alunoScore += 1;
    }

    const isLocal =
      alunoScore === 0 &&
      (refTxt.includes('escola') ||
        refTxt.includes('colegio') ||
        refTxt.includes('local') ||
        refTxt.includes('bairro') ||
        refTxt.includes('unidade'));

    return { isAlunoNome: alunoScore > 0, alunoScore, isLocal };
  }

  private extractAlunoELocalFromRespostas(
    camposEvento: CampoFormularioEntity[],
    respostasMap?: Record<string, string>
  ): { aluno: string; local: string } {
    if (!respostasMap) return { aluno: '', local: '' };
    let bestAluno = '';
    let bestAlunoScore = 0;
    let foundLocal = '';

    for (const [cid, val] of Object.entries(respostasMap)) {
      const valTrim = String(val || '').trim();
      if (!valTrim) continue;
      const campo = camposEvento.find(c => c.id_campo === cid);
      const cls = this.classifyCustomField(campo);
      if (cls.isAlunoNome && cls.alunoScore > bestAlunoScore) {
        bestAluno = valTrim;
        bestAlunoScore = cls.alunoScore;
      }
      if (!foundLocal && cls.isLocal) {
        foundLocal = valTrim;
      }
    }
    return { aluno: bestAluno, local: foundLocal };
  }

  private captureKnownIds(dbObj: SheetDatabase, isPublicPayload: boolean = false) {
    if (isPublicPayload) return;
    (dbObj.agendamentos || []).forEach(a => {
      if (a?.id_agendamento) this.knownAgendamentoIds.add(a.id_agendamento);
    });
    (dbObj.leads || []).forEach(l => {
      if (l?.id_lead) this.knownLeadIds.add(l.id_lead);
    });
    (dbObj.crm || []).forEach(c => {
      if (c?.id_oportunidade) this.knownCrmIds.add(c.id_oportunidade);
    });
    (dbObj.respostas || []).forEach(r => {
      if (r?.id_resposta) this.knownRespostaIds.add(r.id_resposta);
    });
    (dbObj.notificacoes || []).forEach(n => {
      if (n?.id_notificacao) this.knownNotificacaoIds.add(n.id_notificacao);
    });
  }

  private buildSyncMeta(): DriveSyncMeta {
    return {
      forceReplace: this.forceReplaceNextPush,
      knownAgendamentoIds: Array.from(this.knownAgendamentoIds),
      deletedAgendamentoIds: Array.from(this.deletedAgendamentoIds),
      knownLeadIds: Array.from(this.knownLeadIds),
      deletedLeadIds: Array.from(this.deletedLeadIds),
      knownCrmIds: Array.from(this.knownCrmIds),
      deletedCrmIds: Array.from(this.deletedCrmIds),
      knownRespostaIds: Array.from(this.knownRespostaIds),
      knownNotificacaoIds: Array.from(this.knownNotificacaoIds),
      clientContext: this.isPublicPayloadBlockedFromSave() ? 'public' : 'admin'
    };
  }

  private pushDbSerialized(): Promise<any> {
    if (!isCloudActive()) return Promise.resolve(null);
    // BLOQUEIO DE SEGURANÇA: página pública (/agendar) carrega payload resumido (slimLeads / respostas vazias)
    // e NUNCA pode enviar action: 'save' sobrescrevendo o banco completo na nuvem.
    if (this.isPublicPayloadBlockedFromSave()) {
      if (this.autoSyncTimer) {
        clearTimeout(this.autoSyncTimer);
        this.autoSyncTimer = null;
      }
      return Promise.resolve(null);
    }
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }

    const prevPush = this.activePushPromise || Promise.resolve();
    const runPush = prevPush
      .catch(() => undefined)
      .then(async () => {
        const latestCfg = getDriveConfig();
        if (!isCloudActive() || this.isPublicPayloadBlockedFromSave()) return null;
        this.cloudState = { ...this.cloudState, syncing: true, lastError: null };
        this.notifyListeners();
        try {
          const pushedMutationId = this.pendingMutationId;
          const syncMeta = this.buildSyncMeta();
          const res = await pushToGoogleDrive(
            latestCfg.webappUrl || undefined,
            this.db,
            latestCfg.apiToken,
            syncMeta
          );
          if (pushedMutationId > this.lastSyncedMutationId) {
            this.lastSyncedMutationId = pushedMutationId;
          }
          this.forceReplaceNextPush = false;
          this.deletedAgendamentoIds.clear();
          this.deletedLeadIds.clear();
          this.deletedCrmIds.clear();
          this.captureKnownIds(this.db);
          this.cloudState = { ...this.cloudState, syncing: false, loadedFromCloud: true, lastError: null };
          this.notifyListeners();
          return res;
        } catch (err: any) {
          console.warn('Auto-sync DADOS DRIVE v2.0 falhou:', err);
          this.cloudState = {
            ...this.cloudState,
            syncing: false,
            lastError: err?.message || 'Falha ao sincronizar com Google Sheets.'
          };
          this.notifyListeners();
          throw err;
        }
      });

    const tracked = runPush.finally(() => {
      if (this.activePushPromise === tracked) {
        this.activePushPromise = null;
      }
    });
    this.activePushPromise = tracked;
    return tracked;
  }

  private scheduleAutoSync() {
    const cfg = getDriveConfig();
    if (!isCloudActive() || !cfg.autoSync || this.isPublicPayloadBlockedFromSave()) return;
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
    }
    this.autoSyncTimer = setTimeout(() => {
      this.autoSyncTimer = null;
      if (this.isPublicPayloadBlockedFromSave()) return;
      this.pushDbSerialized().catch(() => {});
    }, 150);
  }

  private salvar(db: SheetDatabase, skipAutoSync: boolean = false) {
    this.pendingMutationId++;
    this.db = db;
    this.notifyListeners();
    if (!skipAutoSync && !this.isPublicPayloadBlockedFromSave()) {
      this.scheduleAutoSync();
    }
  }

  private salvarAndFlush(db: SheetDatabase) {
    this.pendingMutationId++;
    this.db = db;
    this.notifyListeners();
    if (isCloudActive() && !this.isPublicPayloadBlockedFromSave()) {
      this.pushDbSerialized().catch(() => {});
    }
  }

  public getDatabase(): SheetDatabase {
    return this.db;
  }

  private addMinutesToHHMM(horaInicio: string, minutes: number): string {
    const norm = normalizarHoraHHMM(horaInicio);
    const m = norm.match(/^(\d{2}):(\d{2})$/);
    if (!m || !minutes || minutes <= 0) return norm;
    const total = Number(m[1]) * 60 + Number(m[2]) + minutes;
    const clamped = ((total % 1440) + 1440) % 1440;
    const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
    const mm = String(clamped % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  private extractDateFromBookingIdOrProtocol(val?: string): string {
    if (!val) return '';
    const m = String(val).match(/(?:AGD|PROT)-(\d{4})(\d{2})(\d{2})-/i);
    if (!m) return '';
    return `${m[1]}-${m[2]}-${m[3]}`;
  }

  private reconcileDatabaseIntegrity(
    dbObj: SheetDatabase,
    options?: { skipCrmBackfill?: boolean }
  ): { repaired: boolean; repairSignature: string } {
    if (!dbObj) return { repaired: false, repairSignature: '' };

    let repaired = false;
    const repairItems: string[] = [];
    const nowIso = new Date().toISOString();
    const todayIso = nowIso.slice(0, 10);

    dbObj.eventos = Array.isArray(dbObj.eventos) ? dbObj.eventos : [];
    dbObj.horarios = Array.isArray(dbObj.horarios) ? dbObj.horarios : [];
    dbObj.bloqueios = Array.isArray(dbObj.bloqueios) ? dbObj.bloqueios : [];
    dbObj.agendamentos = Array.isArray(dbObj.agendamentos) ? dbObj.agendamentos : [];
    dbObj.leads = Array.isArray(dbObj.leads) ? dbObj.leads : [];
    dbObj.campos_formulario = Array.isArray(dbObj.campos_formulario) ? dbObj.campos_formulario : [];
    dbObj.respostas = Array.isArray(dbObj.respostas) ? dbObj.respostas : [];
    dbObj.crm = Array.isArray(dbObj.crm) ? dbObj.crm : [];
    dbObj.historico_crm = Array.isArray(dbObj.historico_crm) ? dbObj.historico_crm : [];
    dbObj.logs = Array.isArray(dbObj.logs) ? dbObj.logs : [];
    dbObj.notificacoes = Array.isArray(dbObj.notificacoes) ? dbObj.notificacoes : [];
    dbObj.notificacoes_arquivo = mergeNotificacoesArquivo(
      this.readLocalNotificacoesArquivo(),
      dbObj.notificacoes_arquivo,
      dbObj.notificacoes
    );
    dbObj.notificacoes_backups = this.mergeBackupsList(
      this.readLocalNotificacoesBackups(),
      dbObj.notificacoes_backups
    );

    for (const cmp of dbObj.campos_formulario) {
      if (!cmp) continue;
      if (!cmp.obrigatorio && this.isCampoObrigatorio(cmp)) {
        cmp.obrigatorio = true;
        repaired = true;
      }
    }

    // 1. Normalizar datas dos eventos
    for (const ev of dbObj.eventos) {
      if (!ev) continue;
      const normIni = normalizarDataIso(ev.data_inicio);
      if (normIni && ev.data_inicio !== normIni) {
        ev.data_inicio = normIni;
        repaired = true;
      }
      const normFim = normalizarDataIso(ev.data_fim);
      if (normFim && ev.data_fim !== normFim) {
        ev.data_fim = normFim;
        repaired = true;
      }
      if (Array.isArray(ev.datas_especificas)) {
        const normList = ev.datas_especificas
          .map((d) => normalizarDataIso(d))
          .filter((d): d is string => Boolean(d));
        if (JSON.stringify(normList) !== JSON.stringify(ev.datas_especificas)) {
          ev.datas_especificas = normList;
          repaired = true;
        }
      }
    }

    // 2. Normalizar horários dos slots (previne erro de célula 1899 do Google Sheets)
    for (const h of dbObj.horarios) {
      if (!h) continue;
      const hi = normalizarHoraHHMM(h.hora_inicio);
      if (hi && h.hora_inicio !== hi) {
        h.hora_inicio = hi;
        repaired = true;
        repairItems.push(`H:${h.id_horario}`);
      }
      const hf = normalizarHoraHHMM(h.hora_fim);
      if (hf && h.hora_fim !== hf) {
        h.hora_fim = hf;
        repaired = true;
      }
    }

    // 3. Normalizar bloqueios
    for (const b of dbObj.bloqueios) {
      if (!b) continue;
      const bData = normalizarDataIso(b.data);
      if (bData && b.data !== bData) {
        b.data = bData;
        repaired = true;
      }
      const bHi = normalizarHoraHHMM(b.hora_inicio);
      if (bHi && b.hora_inicio !== bHi) {
        b.hora_inicio = bHi;
        repaired = true;
      }
      const bHf = normalizarHoraHHMM(b.hora_fim);
      if (bHf && b.hora_fim !== bHf) {
        b.hora_fim = bHf;
        repaired = true;
      }
    }

    const eventosById = new Map(dbObj.eventos.map((e) => [e.id_evento, e]));

    // 4. Normalizar datas e horários dos agendamentos
    for (const agd of dbObj.agendamentos) {
      if (!agd) continue;
      let aData = normalizarDataIso(agd.data_agendamento);
      if (!aData) {
        aData =
          this.extractDateFromBookingIdOrProtocol(agd.id_agendamento) ||
          this.extractDateFromBookingIdOrProtocol(agd.protocolo) ||
          normalizarDataIso(agd.criado_em);
      }
      if (aData && agd.data_agendamento !== aData) {
        agd.data_agendamento = aData;
        repaired = true;
        repairItems.push(`AD:${agd.id_agendamento}`);
      }

      const aHi = normalizarHoraHHMM(agd.hora_inicio);
      if (aHi && agd.hora_inicio !== aHi) {
        agd.hora_inicio = aHi;
        repaired = true;
        repairItems.push(`AH:${agd.id_agendamento}`);
      }

      let aHf = normalizarHoraHHMM(agd.hora_fim);
      if (!aHf && aHi) {
        const slotMatch = dbObj.horarios.find(
          (h) => h.id_evento === agd.id_evento && normalizarHoraHHMM(h.hora_inicio) === aHi
        );
        const ev = eventosById.get(agd.id_evento);
        aHf =
          (slotMatch ? normalizarHoraHHMM(slotMatch.hora_fim) : '') ||
          (ev?.duracao_minutos ? this.addMinutesToHHMM(aHi, Number(ev.duracao_minutos)) : aHi);
      }
      if (aHf && agd.hora_fim !== aHf) {
        agd.hora_fim = aHf;
        repaired = true;
      }
    }

    // 5. Normalizar datas dos cards do CRM
    for (const op of dbObj.crm) {
      if (!op) continue;
      if (op.data_proximo_followup) {
        const fIso = normalizarDataIso(op.data_proximo_followup);
        if (fIso && op.data_proximo_followup !== fIso) {
          op.data_proximo_followup = fIso;
          repaired = true;
        }
      }
      if (op.data_fechamento) {
        const fcIso = normalizarDataIso(op.data_fechamento);
        if (fcIso && op.data_fechamento !== fcIso) {
          op.data_fechamento = fcIso;
          repaired = true;
        }
      }
    }

    // 5.1. Regra automática de Não Compareceu (NO_SHOW):
    // Após vencer a última hora do evento no dia do agendamento (America/Sao_Paulo),
    // agendamentos ainda como CONFIRMADO passam automaticamente para NO_SHOW.
    if (this.applyExpiredNoShowTransitions(dbObj)) {
      repaired = true;
    }

    // 6. Sincronização & Backfill automático Agendamentos <-> Leads <-> CRM Kanban
    if (!options?.skipCrmBackfill) {
      // Identificar agendamentos cujo card CRM foi explicitamente excluído no histórico de logs
      const deletedAgdOriginsFromLogs = new Set<string>(this.deletedCrmAgendamentoOrigins);
      for (const lg of dbObj.logs) {
        if (lg?.acao === 'CRM_CARD_DELETED' && lg.detalhes) {
          const matchAgd = lg.detalhes.match(/\[AGD:([^\]]+)\]/);
          if (matchAgd && matchAgd[1]) {
            deletedAgdOriginsFromLogs.add(matchAgd[1]);
          }
        }
      }

      const agdById = new Map(dbObj.agendamentos.map((a) => [a.id_agendamento, a]));
      const leadsById = new Map(dbObj.leads.map((l) => [l.id_lead, l]));
      const camposById = new Map(dbObj.campos_formulario.map((c) => [c.id_campo, c]));
      const existingCrmIds = new Set(dbObj.crm.map((c) => c.id_oportunidade));
      const claimedCrmIds = new Set<string>();
      const agendamentosComCrm = new Set<string>();

      // Passo 0: Vincular respostas sem id_lead usando id_agendamento -> agd.id_lead
      for (const rsp of dbObj.respostas) {
        if (!rsp || rsp.id_lead || !rsp.id_agendamento) continue;
        const linkedAgd = agdById.get(rsp.id_agendamento);
        if (linkedAgd?.id_lead) {
          rsp.id_lead = linkedAgd.id_lead;
          repaired = true;
        }
      }

      // Passo A: reconciliar pares já vinculados por id_agendamento_origem
      for (const op of dbObj.crm) {
        if (!op?.id_agendamento_origem) continue;
        const agd = agdById.get(op.id_agendamento_origem);
        if (!agd) continue;

        agendamentosComCrm.add(agd.id_agendamento);
        claimedCrmIds.add(op.id_oportunidade);

        if (!op.data_proximo_followup && agd.data_agendamento) {
          op.data_proximo_followup = agd.data_agendamento;
          repaired = true;
        }

        if (op.estagio === 'CANCELADO' && agd.status !== 'CANCELADO') {
          agd.status = 'CANCELADO';
          agd.motivo_cancelamento = agd.motivo_cancelamento || 'Cancelado no CRM Kanban';
          agd.cancelado_em = agd.cancelado_em || op.atualizado_em || nowIso;
          repaired = true;
        } else if (
          agd.status === 'CANCELADO' &&
          op.estagio !== 'CANCELADO' &&
          op.estagio !== 'GANHO' &&
          op.estagio !== 'PERDIDO'
        ) {
          op.estagio = 'CANCELADO';
          op.atualizado_em = agd.cancelado_em || op.atualizado_em || nowIso;
          repaired = true;
        }
      }

      // Passo B: Garantir Lead existente + Vincular cards soltos ou criar cards CRM faltantes
      for (const agd of dbObj.agendamentos) {
        if (!agd || !agd.id_agendamento) continue;
        if (this.deletedAgendamentoIds.has(agd.id_agendamento)) continue;

        let lead = leadsById.get(agd.id_lead);
        if (lead?.excluido) continue;

        const evento = eventosById.get(agd.id_evento);

        if (!lead && agd.id_lead && !this.deletedLeadIds.has(agd.id_lead)) {
          const recoveredLead: LeadEntity = {
            id_lead: agd.id_lead,
            nome: `Participante ${agd.protocolo || agd.id_lead}`,
            whatsapp: '',
            email: '',
            status_cliente: 'LEAD',
            origem_primeiro_evento: agd.id_evento || '',
            total_agendamentos: 1,
            data_ultimo_agendamento: agd.criado_em || nowIso,
            responsavel_id: evento?.responsavel_id || 'USR-001',
            observacoes: 'Lead reconstruído automaticamente a partir de agendamento existente.',
            criado_em: agd.criado_em || nowIso,
            atualizado_em: nowIso
          };
          dbObj.leads.unshift(recoveredLead);
          leadsById.set(recoveredLead.id_lead, recoveredLead);
          lead = recoveredLead;
          repaired = true;
          repairItems.push(`LD:${agd.id_lead}`);
        }

        if (agendamentosComCrm.has(agd.id_agendamento)) continue;
        if (deletedAgdOriginsFromLogs.has(agd.id_agendamento)) continue;

        // Tenta vincular um card existente do mesmo lead que ainda esteja sem id_agendamento_origem
        const unlinkedCard = dbObj.crm.find(
          (c) =>
            c.id_lead === agd.id_lead &&
            !c.id_agendamento_origem &&
            !claimedCrmIds.has(c.id_oportunidade)
        );

        if (unlinkedCard) {
          unlinkedCard.id_agendamento_origem = agd.id_agendamento;
          unlinkedCard.data_proximo_followup = unlinkedCard.data_proximo_followup || agd.data_agendamento || todayIso;
          if (
            agd.status === 'CANCELADO' &&
            unlinkedCard.estagio !== 'CANCELADO' &&
            unlinkedCard.estagio !== 'GANHO' &&
            unlinkedCard.estagio !== 'PERDIDO'
          ) {
            unlinkedCard.estagio = 'CANCELADO';
          }
          claimedCrmIds.add(unlinkedCard.id_oportunidade);
          agendamentosComCrm.add(agd.id_agendamento);
          repaired = true;
          repairItems.push(`CL:${unlinkedCard.id_oportunidade}->${agd.id_agendamento}`);
          continue;
        }

        // Nenhum card existente -> Cria automaticamente o card correspondente no CRM Kanban
        let newCrmId = `CRM-${gerarCodigoAleatorio(6)}`;
        while (existingCrmIds.has(newCrmId)) {
          newCrmId = `CRM-${gerarCodigoAleatorio(6)}`;
        }
        existingCrmIds.add(newCrmId);

        const custosResumo = getEventoCustosResumo(evento);
        const valorMensal = custosResumo.valorMensal;
        const parcelas = custosResumo.parcelas;
        const valorProduto = custosResumo.valorFinal;
        const nomeProduto = (evento?.produto_nome || '').trim();
        const estagioInicial: EstagioCrm =
          agd.status === 'CANCELADO'
            ? 'CANCELADO'
            : agd.status === 'REALIZADO'
            ? 'REUNIAO'
            : 'ENTRADA';

        const novoCard: CrmOportunidadeEntity = {
          id_oportunidade: newCrmId,
          id_lead: agd.id_lead,
          id_agendamento_origem: agd.id_agendamento,
          titulo: lead?.nome?.trim() || `Agendamento ${agd.protocolo || agd.id_agendamento}`,
          produto_nome: nomeProduto || undefined,
          produto_valor_mensal: valorMensal > 0 ? valorMensal : undefined,
          produto_parcelas: valorMensal > 0 ? parcelas : undefined,
          produto_matricula_isenta: evento ? custosResumo.matriculaIsenta : undefined,
          produto_matricula_valor: evento ? custosResumo.matriculaValor : undefined,
          produto_outros_custos: custosResumo.outrosCustos.length > 0 ? custosResumo.outrosCustos : undefined,
          estagio: estagioInicial,
          sub_status: 'FOLLOW',
          valor_estimado: valorProduto,
          valor_fechado: 0,
          responsavel_id: evento?.responsavel_id || lead?.responsavel_id || 'USR-001',
          data_proximo_followup: agd.data_agendamento || agd.criado_em?.slice(0, 10) || todayIso,
          ordem_coluna: 1,
          criado_em: agd.criado_em || nowIso,
          atualizado_em: nowIso
        };

        dbObj.crm.unshift(novoCard);
        claimedCrmIds.add(newCrmId);
        agendamentosComCrm.add(agd.id_agendamento);

        dbObj.historico_crm.unshift({
          id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
          id_oportunidade: newCrmId,
          tipo: 'MUDANCA_ESTAGIO',
          estagio_novo: estagioInicial,
          descricao: `Oportunidade sincronizada automaticamente a partir do agendamento ${agd.protocolo || agd.id_agendamento} (${agd.data_agendamento ? formatarDataBR(agd.data_agendamento) : ''}${agd.hora_inicio ? ` às ${agd.hora_inicio}` : ''}).`,
          usuario_id: 'SISTEMA',
          criado_em: nowIso
        });

        repaired = true;
        repairItems.push(`CR:${agd.id_agendamento}`);
      }

      // Passo C: Reconciliar metadados completos de todos os Leads a partir dos agendamentos, eventos e respostas
      const agdsByLead = new Map<string, AgendamentoEntity[]>();
      for (const agd of dbObj.agendamentos) {
        if (!agd || !agd.id_lead) continue;
        const arr = agdsByLead.get(agd.id_lead) || [];
        arr.push(agd);
        agdsByLead.set(agd.id_lead, arr);
      }

      const rspByLead = new Map<string, RespostaEntity[]>();
      for (const rsp of dbObj.respostas) {
        if (!rsp) continue;
        const targetLeadId = rsp.id_lead || (rsp.id_agendamento ? agdById.get(rsp.id_agendamento)?.id_lead : undefined);
        if (!targetLeadId) continue;
        const arr = rspByLead.get(targetLeadId) || [];
        arr.push(rsp);
        rspByLead.set(targetLeadId, arr);
      }

      for (const lead of dbObj.leads) {
        if (!lead) continue;

        if (lead.whatsapp && !/e\+/i.test(lead.whatsapp)) {
          const digits = lead.whatsapp.replace(/\D/g, '');
          if (digits.length >= 10 && digits.length <= 13) {
            const normZap = normalizarWhatsApp(digits);
            if (normZap && normZap !== lead.whatsapp) {
              lead.whatsapp = normZap;
              repaired = true;
            }
          }
        }

        const leadAgds = (agdsByLead.get(lead.id_lead) || []).slice().sort((a, b) => {
          const ka = `${normalizarDataIso(a.data_agendamento) || ''} ${normalizarHoraHHMM(a.hora_inicio) || ''} ${a.criado_em || ''}`;
          const kb = `${normalizarDataIso(b.data_agendamento) || ''} ${normalizarHoraHHMM(b.hora_inicio) || ''} ${b.criado_em || ''}`;
          return ka.localeCompare(kb);
        });

        const firstAgd = leadAgds[0];
        const lastAgd = leadAgds[leadAgds.length - 1];

        if (leadAgds.length > 0) {
          if (Number(lead.total_agendamentos) !== leadAgds.length) {
            lead.total_agendamentos = leadAgds.length;
            repaired = true;
            repairItems.push(`LT:${lead.id_lead}`);
          }
          if ((!lead.origem_primeiro_evento || !eventosById.has(lead.origem_primeiro_evento)) && firstAgd?.id_evento) {
            lead.origem_primeiro_evento = firstAgd.id_evento;
            repaired = true;
            repairItems.push(`LE:${lead.id_lead}`);
          }
          if (!lead.data_ultimo_agendamento && lastAgd) {
            lead.data_ultimo_agendamento =
              lastAgd.criado_em ||
              (lastAgd.data_agendamento ? `${lastAgd.data_agendamento}T12:00:00.000Z` : nowIso);
            repaired = true;
          }
        }

        const evOrigem = lead.origem_primeiro_evento ? eventosById.get(lead.origem_primeiro_evento) : undefined;
        if (!lead.responsavel_id && evOrigem?.responsavel_id) {
          lead.responsavel_id = evOrigem.responsavel_id;
          repaired = true;
        } else if (!lead.responsavel_id && leadAgds.length > 0) {
          lead.responsavel_id = 'USR-001';
          repaired = true;
        }

        if (!lead.observacoes && evOrigem?.nome) {
          lead.observacoes = `Lead captado automaticamente pelo evento ${evOrigem.nome}`;
          repaired = true;
        }

        if (!lead.criado_em && (firstAgd?.criado_em || firstAgd?.data_agendamento)) {
          lead.criado_em = firstAgd.criado_em || `${firstAgd.data_agendamento}T12:00:00.000Z`;
          repaired = true;
        }
        if (!lead.atualizado_em && (lastAgd?.criado_em || lead.criado_em)) {
          lead.atualizado_em = lastAgd?.criado_em || lead.criado_em || nowIso;
          repaired = true;
        }

        // Redundância bidirecional entre Lead e Agendamentos (recupera local/aluno se salvos no agendamento)
        if (!lead.local || !lead.aluno_ganhador) {
          for (let i = leadAgds.length - 1; i >= 0; i--) {
            const agdRef = leadAgds[i];
            if (!lead.local && agdRef?.local && String(agdRef.local).trim()) {
              lead.local = String(agdRef.local).trim();
              repaired = true;
            }
            if (!lead.aluno_ganhador && agdRef?.aluno_ganhador && String(agdRef.aluno_ganhador).trim()) {
              lead.aluno_ganhador = String(agdRef.aluno_ganhador).trim();
              repaired = true;
            }
          }
        }

        if (!lead.local || !lead.aluno_ganhador) {
          const leadRespostas = rspByLead.get(lead.id_lead) || [];
          let bestAlunoVal = '';
          let bestAlunoScore = 0;
          for (const rsp of leadRespostas) {
            const val = String(rsp.valor || '').trim();
            if (!val) continue;
            const campo = camposById.get(rsp.id_campo);
            const cls = this.classifyCustomField(campo);
            if (!lead.aluno_ganhador && cls.isAlunoNome && cls.alunoScore > bestAlunoScore) {
              bestAlunoVal = val;
              bestAlunoScore = cls.alunoScore;
            }
            if (!lead.local && cls.isLocal) {
              lead.local = val;
              repaired = true;
            }
          }
          if (!lead.aluno_ganhador && bestAlunoVal) {
            lead.aluno_ganhador = bestAlunoVal;
            repaired = true;
          }
        }

        // Espelha local e aluno_ganhador nos agendamentos que ainda não possuem redundância
        for (const agdRef of leadAgds) {
          if (!agdRef) continue;
          if (!agdRef.local && lead.local && String(lead.local).trim()) {
            agdRef.local = String(lead.local).trim();
          }
          if (!agdRef.aluno_ganhador && lead.aluno_ganhador && String(lead.aluno_ganhador).trim()) {
            agdRef.aluno_ganhador = String(lead.aluno_ganhador).trim();
          }
        }
      }

      // Passo D: Garantir notificações no sininho para agendamentos existentes que ainda não foram notificados
      if (dbObj.notificacoes.length < 30 && dbObj.agendamentos.length > 0) {
        const sortedAgds = [...dbObj.agendamentos].sort((a, b) =>
          String(b.criado_em || b.data_agendamento || '').localeCompare(
            String(a.criado_em || a.data_agendamento || '')
          )
        );
        let addedNotif = false;
        for (const agd of sortedAgds) {
          if (dbObj.notificacoes.length >= 30) break;
          if (!agd || !agd.id_agendamento || agd.status === 'CANCELADO') continue;
          if (this.deletedAgendamentoIds.has(agd.id_agendamento)) continue;
          const lead = leadsById.get(agd.id_lead);
          if (lead?.excluido) continue;

          const protUpper = String(agd.protocolo || '').toUpperCase();
          const agdIdUpper = String(agd.id_agendamento || '').toUpperCase();
          const alreadyNotified = dbObj.notificacoes.some((n) => {
            const msgUpper = `${n.titulo || ''} ${n.mensagem || ''}`.toUpperCase();
            return (protUpper && msgUpper.includes(protUpper)) || (agdIdUpper && msgUpper.includes(agdIdUpper));
          });
          if (alreadyNotified) continue;

          const ev = eventosById.get(agd.id_evento);
          const leadNome = lead?.nome?.trim() || 'Participante';
          const evNome = ev?.nome?.trim() || 'Evento';
          const dataFmt = agd.data_agendamento ? formatarDataBR(agd.data_agendamento) : '--/--/----';
          const horaFmt = agd.hora_inicio || '--:--';
          dbObj.notificacoes.push({
            id_notificacao: `NOT-${gerarCodigoAleatorio(6)}`,
            tipo: 'AGENDAMENTO',
            titulo: 'Novo Agendamento Confirmado',
            mensagem: `${leadNome} agendou "${evNome}" para ${dataFmt} às ${horaFmt} (Protocolo: ${agd.protocolo || agd.id_agendamento})`,
            lida: false,
            criado_em: agd.criado_em || nowIso
          });
          addedNotif = true;
          repaired = true;
          repairItems.push(`NT:${agd.id_agendamento}`);
        }
        if (addedNotif) {
          dbObj.notificacoes.sort((a, b) =>
            String(b.criado_em || '').localeCompare(String(a.criado_em || ''))
          );
          if (dbObj.notificacoes.length > 500) {
            dbObj.notificacoes = dbObj.notificacoes.slice(0, 500);
          }
          dbObj.notificacoes_arquivo = mergeNotificacoesArquivo(
            dbObj.notificacoes_arquivo,
            dbObj.notificacoes
          );
          this.writeLocalNotificacoesArquivo(dbObj.notificacoes_arquivo);
        }
      }
    }

    return {
      repaired,
      repairSignature: repairItems.sort().join('|')
    };
  }

  public replaceDatabase(
    newDb: SheetDatabase,
    options?: { skipCrmBackfill?: boolean; isPublicPayload?: boolean }
  ): SheetDatabase {
    const isPublicPayload = Boolean(options?.isPublicPayload ?? this.isPublicRoutePath());
    this.dbLoadedFromPublicPayload = isPublicPayload;

    const base = createCleanDatabase();
    const rawUsers: UsuarioEntity[] = Array.isArray(newDb.usuarios) && newDb.usuarios.length > 0 ? newDb.usuarios : base.usuarios;
    const normalizedUsers: UsuarioEntity[] = rawUsers.map(u => {
      if (u.id_usuario === 'USR-001' && !u.senha) {
        return {
          ...u,
          senha: 'admin',
          permissoes: u.permissoes || getDefaultPermissoesForPerfil(u.perfil)
        };
      }
      return {
        ...u,
        permissoes: u.permissoes || getDefaultPermissoesForPerfil(u.perfil)
      };
    });
    const merged: SheetDatabase = {
      config: Array.isArray(newDb.config) && newDb.config.length > 0 ? newDb.config : base.config,
      usuarios: normalizedUsers,
      eventos: Array.isArray(newDb.eventos) ? newDb.eventos : [],
      horarios: Array.isArray(newDb.horarios) ? newDb.horarios : [],
      bloqueios: Array.isArray(newDb.bloqueios) ? newDb.bloqueios : [],
      agendamentos: Array.isArray(newDb.agendamentos) ? newDb.agendamentos : [],
      leads: Array.isArray(newDb.leads) ? newDb.leads : [],
      campos_formulario: Array.isArray(newDb.campos_formulario) ? newDb.campos_formulario : [],
      respostas: Array.isArray(newDb.respostas) ? newDb.respostas : [],
      crm: Array.isArray(newDb.crm) ? newDb.crm : [],
      historico_crm: Array.isArray(newDb.historico_crm) ? newDb.historico_crm : [],
      tarefas: Array.isArray(newDb.tarefas) ? newDb.tarefas : [],
      logs: Array.isArray(newDb.logs) ? newDb.logs : [],
      notificacoes: Array.isArray(newDb.notificacoes) ? newDb.notificacoes : [],
      notificacoes_arquivo: mergeNotificacoesArquivo(
        this.readLocalNotificacoesArquivo(),
        this.db?.notificacoes_arquivo,
        newDb.notificacoes_arquivo,
        newDb.notificacoes
      ),
      notificacoes_backups: this.mergeBackupsList(
        this.readLocalNotificacoesBackups(),
        this.db?.notificacoes_backups,
        newDb.notificacoes_backups
      ),
      metas: Array.isArray(newDb.metas) ? newDb.metas : []
    };

    const { repaired, repairSignature } = this.reconcileDatabaseIntegrity(merged, {
      skipCrmBackfill: options?.skipCrmBackfill || isPublicPayload
    });
    this.captureKnownIds(merged, isPublicPayload);
    this.salvar(merged, true);
    this.lastSyncedMutationId = this.pendingMutationId;

    // Se houve reparo/backfill no painel administrativo, sobe automaticamente para Drive + Sheets
    if (
      repaired &&
      !options?.skipCrmBackfill &&
      !isPublicPayload &&
      !this.isPublicPayloadBlockedFromSave() &&
      isCloudActive() &&
      (!repairSignature || repairSignature !== this.lastAutoRepairSignature)
    ) {
      this.lastAutoRepairSignature = repairSignature || String(Date.now());
      this.pushDbSerialized().catch(() => {});
    }

    return this.db;
  }

  public async bootstrapFromCloud(): Promise<boolean> {
    this.cloudState = { ...this.cloudState, bootstrapping: true, lastError: null };
    this.notifyListeners();

    const hasImmediateUrl = Boolean(getDriveConfig().webappUrl.trim());

    try {
      if (hasImmediateUrl) {
        const runtimePromise = hydrateRuntimeConfig().then(() => {
          notifyEngsegListeners();
        });
        await Promise.all([this.pullFromCloud(true), runtimePromise]);
      } else {
        await hydrateRuntimeConfig();
        notifyEngsegListeners();

        if (!isCloudActive()) {
          this.cloudState = { ...this.cloudState, bootstrapping: false };
          this.notifyListeners();
          return false;
        }

        await this.pullFromCloud(true);
      }

      this.cloudState = { ...this.cloudState, bootstrapping: false, loadedFromCloud: true, lastError: null };
      this.notifyListeners();
      return true;
    } catch (err: any) {
      notifyEngsegListeners();
      console.warn('Bootstrap da nuvem falhou:', err);
      this.cloudState = {
        ...this.cloudState,
        bootstrapping: false,
        lastError: err?.message || 'Erro ao carregar dados do Google Sheets.'
      };
      this.notifyListeners();
      return false;
    }
  }

  public async pushToCloud(): Promise<any> {
    if (!isCloudActive()) {
      throw new Error('URL do Motor DADOS DRIVE v2.0 não configurada.');
    }
    if (this.isPublicPayloadBlockedFromSave()) {
      throw new Error('Sincronização completa bloqueada em modo público para proteger os dados da nuvem.');
    }
    return this.pushDbSerialized();
  }

  public async pullFromCloud(nocache: boolean = true): Promise<SheetDatabase> {
    if (!isCloudActive()) {
      throw new Error('URL do Motor DADOS DRIVE v2.0 não configurada.');
    }
    if (this.activePullPromise) {
      return this.activePullPromise;
    }

    const pullPromise = (async () => {
      // Garante que qualquer alteração ou exclusão local pendente seja enviada ANTES do GET (somente no painel admin)
      if (
        !this.isPublicPayloadBlockedFromSave() &&
        (this.autoSyncTimer || this.activePushPromise || this.pendingMutationId > this.lastSyncedMutationId)
      ) {
        try {
          await this.pushDbSerialized();
        } catch {
          // Não sobrescreve alterações locais pendentes se a nuvem falhou ao receber o envio
          return this.db;
        }
      }

      const cfg = getDriveConfig();
      const mutationSnapshot = this.pendingMutationId;
      this.cloudState = { ...this.cloudState, syncing: true, lastError: null };
      this.notifyListeners();
      try {
        const isPublicRoute = this.isPublicRoutePath();
        const res = isPublicRoute
          ? await fetchPublicBookingFromGoogleDrive(cfg.webappUrl || undefined, cfg.apiToken, nocache)
          : await fetchFromGoogleDrive(cfg.webappUrl || undefined, cfg.apiToken, nocache);

        // Se o usuário excluiu ou alterou algo enquanto a requisição GET estava em andamento, não sobrescreve!
        if (mutationSnapshot !== this.pendingMutationId || this.activePushPromise || this.autoSyncTimer) {
          this.cloudState = { ...this.cloudState, syncing: false, loadedFromCloud: true, lastError: null };
          this.notifyListeners();
          return this.db;
        }

        const cloudDb =
          res && res.data && typeof res.data === 'object' && Array.isArray(res.data.eventos)
            ? res.data
            : res;

        if (
          cloudDb &&
          typeof cloudDb === 'object' &&
          (Array.isArray(cloudDb.eventos) ||
            Array.isArray(cloudDb.leads) ||
            Array.isArray(cloudDb.agendamentos) ||
            Array.isArray(cloudDb.config))
        ) {
          const updated = this.replaceDatabase(cloudDb as SheetDatabase, {
            skipCrmBackfill: isPublicRoute,
            isPublicPayload: isPublicRoute
          });
          this.cloudState = { ...this.cloudState, syncing: false, loadedFromCloud: true, lastError: null };
          this.notifyListeners();
          return updated;
        }

        // Planilha nova/vazia conectada com sucesso: inicia limpa com dados da nuvem
        const emptyClean = this.replaceDatabase(createEmptyCloudDatabase(), {
          skipCrmBackfill: isPublicRoute,
          isPublicPayload: isPublicRoute
        });
        this.cloudState = { ...this.cloudState, syncing: false, loadedFromCloud: true, lastError: null };
        this.notifyListeners();
        return emptyClean;
      } catch (err: any) {
        this.cloudState = { ...this.cloudState, syncing: false, lastError: err?.message || null };
        this.notifyListeners();
        throw err;
      }
    })();

    const trackedPull = pullPromise.finally(() => {
      if (this.activePullPromise === trackedPull) {
        this.activePullPromise = null;
      }
    });
    this.activePullPromise = trackedPull;
    return trackedPull;
  }

  public resetSystemToZero(skipAutoSync: boolean = false): SheetDatabase {
    const clean = createCleanDatabase();
    this.forceReplaceNextPush = true;
    this.knownAgendamentoIds.clear();
    this.deletedAgendamentoIds.clear();
    this.knownLeadIds.clear();
    this.deletedLeadIds.clear();
    this.knownCrmIds.clear();
    this.deletedCrmIds.clear();
    this.deletedCrmAgendamentoOrigins.clear();
    this.knownRespostaIds.clear();
    this.knownNotificacaoIds.clear();
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(SYSTEM_ZERO_FLAG_KEY, '1');
        if (localStorage.getItem('agenda_ativa_current_user')) {
          setLoggedInUser(clean.usuarios[0]);
        }
      } catch {
        // ignore
      }
    }
    this.salvar(clean, skipAutoSync);
    return this.db;
  }

  public async resetSystemAndSyncCloud(): Promise<SheetDatabase> {
    const clean = this.resetSystemToZero(true);
    if (isCloudActive()) {
      await this.pushToCloud();
    }
    return clean;
  }

  public resetModules(modules: ResetModuleKey[], skipAutoSync: boolean = false): SheetDatabase {
    const selected = new Set<ResetModuleKey>(modules || []);
    if (selected.size === 0 || selected.has('todos')) {
      return this.resetSystemToZero(skipAutoSync);
    }

    this.forceReplaceNextPush = true;

    const nextDb: SheetDatabase = {
      ...this.db,
      config: [...(this.db.config || [])],
      usuarios: [...(this.db.usuarios || [])],
      eventos: [...(this.db.eventos || [])],
      horarios: [...(this.db.horarios || [])],
      bloqueios: [...(this.db.bloqueios || [])],
      agendamentos: [...(this.db.agendamentos || [])],
      leads: [...(this.db.leads || [])],
      campos_formulario: [...(this.db.campos_formulario || [])],
      respostas: [...(this.db.respostas || [])],
      crm: [...(this.db.crm || [])],
      historico_crm: [...(this.db.historico_crm || [])],
      tarefas: [...(this.db.tarefas || [])],
      logs: [...(this.db.logs || [])],
      notificacoes: [...(this.db.notificacoes || [])],
      metas: [...(this.db.metas || [])]
    };

    if (selected.has('clientes')) {
      nextDb.leads = [];
      nextDb.respostas = [];
    }

    if (selected.has('kanban')) {
      nextDb.crm = [];
      nextDb.historico_crm = [];
      nextDb.tarefas = [];
    }

    if (selected.has('agendas')) {
      nextDb.agendamentos = [];
      nextDb.bloqueios = [];
      nextDb.respostas = [];
      nextDb.leads = nextDb.leads.map(l => ({ ...l, total_agendamentos: 0 }));
    }

    if (selected.has('eventos')) {
      nextDb.eventos = [];
      nextDb.horarios = [];
      nextDb.campos_formulario = [];
      nextDb.bloqueios = [];
      nextDb.agendamentos = [];
      nextDb.respostas = [];
    }

    if (selected.has('dashboard')) {
      nextDb.logs = [];
      nextDb.notificacoes = [];
      nextDb.eventos = nextDb.eventos.map(ev => ({ ...ev, visitas: 0 }));
    }

    if (selected.has('metas')) {
      nextDb.metas = [];
    }

    if (selected.has('usuarios')) {
      const rootAdmin = nextDb.usuarios.find(u => u.id_usuario === 'USR-001') || createCleanDatabase().usuarios[0];
      nextDb.usuarios = [{ ...rootAdmin, ativo: true }];
      if (typeof window !== 'undefined' && localStorage.getItem('agenda_ativa_current_user')) {
        setLoggedInUser(nextDb.usuarios[0]);
      }
    }

    this.db = nextDb;
    if (!selected.has('dashboard')) {
      this.log(
        'AUDIT',
        'PARTIAL_SYSTEM_RESET',
        `Reset parcial executado nos módulos: ${Array.from(selected).join(', ')}.`
      );
    }
    this.salvar(this.db, skipAutoSync);
    return this.db;
  }

  public async resetModulesAndSyncCloud(modules: ResetModuleKey[]): Promise<SheetDatabase> {
    const updated = this.resetModules(modules, true);
    if (isCloudActive()) {
      await this.pushToCloud();
    }
    return updated;
  }

  public getGasWebAppUrl(): string {
    return getDriveConfig().webappUrl;
  }

  public setGasWebAppUrl(url: string): void {
    saveDriveConfig({ webappUrl: url.trim() }, Boolean(url.trim()));
  }

  // --- Disponibilidade e Cálculo de Vagas em Tempo Real ---
  public getDisponibilidade(idEvento: string, data: string): SlotDisponibilidade[] {
    const evento = this.db.eventos.find(e => e.id_evento === idEvento);
    if (!evento) return [];

    const modo = evento.modo_datas || (evento.recorrencia_ativa ? 'TOTAL' : 'SEMANAL');
    const isDatasEspecificas = modo === 'DATAS_ESPECIFICAS';
    const diasPermitidos = Array.isArray(evento.dias_semana) && evento.dias_semana.length > 0
      ? evento.dias_semana
      : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'];

    const baseDateStr = evento.data_inicio || data;
    const baseDate = new Date(baseDateStr + 'T00:00:00');
    const checkDate = new Date(data + 'T00:00:00');
    const formatIso = (d: Date) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    if (isDatasEspecificas) {
      const listaDatas = Array.isArray(evento.datas_especificas) ? evento.datas_especificas : [];
      if (!listaDatas.includes(data)) return [];
    } else if (modo === 'SEMANAL') {
      const dayOfWeek = baseDate.getDay();
      const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const monday = new Date(baseDate);
      monday.setDate(baseDate.getDate() + diffToMon);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      const monIso = formatIso(monday);
      const sunIso = formatIso(sunday);
      if (data < monIso || data > sunIso) return [];
    } else if (modo === 'MENSAL') {
      if (checkDate.getFullYear() !== baseDate.getFullYear() || checkDate.getMonth() !== baseDate.getMonth()) return [];
    } else if (modo === 'TOTAL' || evento.recorrencia_ativa || modo === 'RECORRENTE') {
      if (checkDate.getFullYear() !== baseDate.getFullYear()) return [];
    } else if (modo === 'PERIODO') {
      if (evento.data_inicio && data < evento.data_inicio) return [];
      if (evento.data_fim && data > evento.data_fim) return [];
    }

    const diaSemanaAbrev = obterDiaSemanaAbrev(data);
    if (!isDatasEspecificas && !diasPermitidos.includes(diaSemanaAbrev)) {
      return [];
    }

    const slotsDoEvento = this.db.horarios.filter((h) => {
      if (h.id_evento !== idEvento || !h.ativo) return false;
      if (!Array.isArray(h.dias_aplicaveis)) return true;
      return h.dias_aplicaveis.includes(diaSemanaAbrev);
    });

    const dataNorm = normalizarDataIso(data) || data;

    return slotsDoEvento.map(slot => {
      const slotHi = normalizarHoraHHMM(slot.hora_inicio);
      const slotHf = normalizarHoraHHMM(slot.hora_fim) || slotHi;

      // Bloqueios administrativos
      const bloqueio = this.db.bloqueios.find(
        b => (b.id_evento === '*' || b.id_evento === idEvento) &&
             normalizarDataIso(b.data) === dataNorm &&
             (normalizarHoraHHMM(b.hora_inicio) === 'ALL_DAY' || normalizarHoraHHMM(b.hora_inicio) === slotHi)
      );

      // Agendamentos confirmados
      const confirmados = this.db.agendamentos.filter(
        a => a.id_evento === idEvento &&
             normalizarDataIso(a.data_agendamento) === dataNorm &&
             normalizarHoraHHMM(a.hora_inicio) === slotHi &&
             a.status === 'CONFIRMADO'
      ).length;

      const capacidade = slot.capacidade || evento.capacidade_padrao || 1;
      const vagasRestantes = Math.max(0, capacidade - confirmados);
      const isBloqueado = !!bloqueio;
      const disponivel = !isBloqueado && vagasRestantes > 0;

      return {
        id_horario: slot.id_horario,
        data: dataNorm,
        hora_inicio: slotHi,
        hora_fim: slotHf,
        capacidade_total: capacidade,
        agendamentos_confirmados: confirmados,
        bloqueado: isBloqueado,
        motivo_bloqueio: bloqueio?.motivo,
        vagas_restantes: isBloqueado ? 0 : vagasRestantes,
        disponivel
      };
    });
  }

  public getDefaultMensagemIndisponivel(motivo?: MotivoIndisponivelEvento): string {
    switch (motivo) {
      case 'ENCERRADO':
        return 'Este evento já foi finalizado. Deixe seu contato abaixo para ser avisado pela nossa equipe assim que abrirmos uma nova edição.';
      case 'SEM_VAGAS':
        return 'Todas as vagas disponíveis foram preenchidas! Entre na lista de espera para que nossa equipe avise você caso surjam desistências ou novas turmas.';
      case 'AGENDA_FECHADA':
      default:
        return 'A agenda deste evento está temporariamente pausada. Cadastre seus dados na lista de espera para nossa equipe entrar em contato assim que a agenda reabrir.';
    }
  }

  public getEventoProximasDatas(evento: EventoEntity): { dataIso: string; diaSemana: string; rotulo: string }[] {
    const toLocalIsoDate = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const list: { dataIso: string; diaSemana: string; rotulo: string }[] = [];
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const hojeIso = toLocalIsoDate(hoje);
    const amanha = new Date(hoje);
    amanha.setDate(hoje.getDate() + 1);
    const amanhaIso = toLocalIsoDate(amanha);

    const modo = evento.modo_datas || (evento.recorrencia_ativa ? 'TOTAL' : 'SEMANAL');
    const diasPermitidos =
      Array.isArray(evento.dias_semana) && evento.dias_semana.length > 0
        ? evento.dias_semana
        : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'];

    const baseDateStr = evento.data_inicio || hojeIso;
    const baseDate = new Date(baseDateStr + 'T00:00:00');

    const horariosAtivosEvento = this.db.horarios.filter(
      (h) => h.id_evento === evento.id_evento && h.ativo
    );
    const hasSlotForWeekday = (abrev: string) => {
      if (horariosAtivosEvento.length === 0) return false;
      return horariosAtivosEvento.some(
        (h) => !Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.includes(abrev)
      );
    };

    if (modo === 'DATAS_ESPECIFICAS') {
      const especificas = Array.isArray(evento.datas_especificas)
        ? [...evento.datas_especificas].filter((iso) => iso >= hojeIso).sort()
        : [];
      for (const iso of especificas) {
        const abrev = obterDiaSemanaAbrev(iso);
        if (!hasSlotForWeekday(abrev)) continue;
        let rotulo = DIAS_SEMANA_MAP[abrev] || abrev;
        if (iso === hojeIso) rotulo = 'Hoje';
        else if (iso === amanhaIso) rotulo = 'Amanhã';
        list.push({ dataIso: iso, diaSemana: abrev, rotulo });
      }
      return list;
    }

    if (modo === 'SEMANAL') {
      const dayOfWeek = baseDate.getDay();
      const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const monday = new Date(baseDate);
      monday.setDate(baseDate.getDate() + diffToMon);

      for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        const iso = toLocalIsoDate(d);
        if (iso < hojeIso) continue;
        const abrev = obterDiaSemanaAbrev(iso);
        if (!diasPermitidos.includes(abrev) || !hasSlotForWeekday(abrev)) continue;

        let rotulo = DIAS_SEMANA_MAP[abrev] || abrev;
        if (iso === hojeIso) rotulo = 'Hoje';
        else if (iso === amanhaIso) rotulo = 'Amanhã';

        list.push({ dataIso: iso, diaSemana: abrev, rotulo });
      }
      return list;
    }

    if (modo === 'MENSAL') {
      const year = baseDate.getFullYear();
      const month = baseDate.getMonth();
      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);

      const curr = new Date(firstDay);
      while (curr <= lastDay && list.length < 35) {
        const iso = toLocalIsoDate(curr);
        if (iso >= hojeIso) {
          const abrev = obterDiaSemanaAbrev(iso);
          if (diasPermitidos.includes(abrev) && hasSlotForWeekday(abrev)) {
            let rotulo = DIAS_SEMANA_MAP[abrev] || abrev;
            if (iso === hojeIso) rotulo = 'Hoje';
            else if (iso === amanhaIso) rotulo = 'Amanhã';
            list.push({ dataIso: iso, diaSemana: abrev, rotulo });
          }
        }
        curr.setDate(curr.getDate() + 1);
      }
      return list;
    }

    const inicioStr = evento.data_inicio && evento.data_inicio > hojeIso ? evento.data_inicio : hojeIso;
    const isPer = modo === 'PERIODO';
    const fimStr = isPer ? evento.data_fim || '' : '';

    for (let i = 0; i < 120; i++) {
      const d = new Date(hoje);
      d.setDate(hoje.getDate() + i);
      const iso = toLocalIsoDate(d);

      if (iso < inicioStr) continue;
      if (fimStr && iso > fimStr) break;

      const abrev = obterDiaSemanaAbrev(iso);
      if (!diasPermitidos.includes(abrev) || !hasSlotForWeekday(abrev)) continue;

      let rotulo = DIAS_SEMANA_MAP[abrev] || abrev;
      if (iso === hojeIso) rotulo = 'Hoje';
      else if (iso === amanhaIso) rotulo = 'Amanhã';

      list.push({ dataIso: iso, diaSemana: abrev, rotulo });
      if (list.length >= 28) break;
    }
    return list;
  }

  public getEventoDisponibilidadeResumo(evento: EventoEntity): {
    estado: 'DISPONIVEL' | 'ESGOTADO' | 'AGENDA_FECHADA' | 'ENCERRADO';
    disponivel: boolean;
    vagasTotais: number;
    datasComVaga: number;
    proximasDatas: { dataIso: string; diaSemana: string; rotulo: string }[];
    tituloStatus: string;
    mensagem: string;
    permitirListaEspera: boolean;
  } {
    const proximasDatas = this.getEventoProximasDatas(evento);
    let vagasTotais = 0;
    let datasComVaga = 0;

    for (const d of proximasDatas) {
      const slots = this.getDisponibilidade(evento.id_evento, d.dataIso);
      const vagasDia = slots.reduce((acc, s) => acc + (s.disponivel ? s.vagas_restantes : 0), 0);
      if (vagasDia > 0) {
        datasComVaga += 1;
        vagasTotais += vagasDia;
      }
    }

    const permitirListaEspera = evento.permitir_lista_espera !== false;
    const msgCustom = (evento.mensagem_indisponivel || '').trim();

    if (evento.status === 'ENCERRADO' || (evento.agenda_publica_ativa === false && evento.motivo_indisponivel === 'ENCERRADO')) {
      return {
        estado: 'ENCERRADO',
        disponivel: false,
        vagasTotais,
        datasComVaga,
        proximasDatas,
        tituloStatus: 'Evento Finalizado',
        mensagem: msgCustom || this.getDefaultMensagemIndisponivel('ENCERRADO'),
        permitirListaEspera
      };
    }

    if (evento.status !== 'PUBLICADO' || evento.agenda_publica_ativa === false) {
      const estado =
        evento.motivo_indisponivel === 'SEM_VAGAS' ? 'ESGOTADO' : 'AGENDA_FECHADA';
      const tituloStatus =
        estado === 'ESGOTADO' ? 'Vagas Esgotadas' : 'Agenda Fechada Temporariamente';
      return {
        estado,
        disponivel: false,
        vagasTotais,
        datasComVaga,
        proximasDatas,
        tituloStatus,
        mensagem:
          msgCustom ||
          this.getDefaultMensagemIndisponivel(evento.motivo_indisponivel || 'AGENDA_FECHADA'),
        permitirListaEspera
      };
    }

    if (vagasTotais <= 0) {
      return {
        estado: 'ESGOTADO',
        disponivel: false,
        vagasTotais: 0,
        datasComVaga: 0,
        proximasDatas,
        tituloStatus: proximasDatas.length === 0 ? 'Aguardando Novas Datas' : 'Vagas Esgotadas',
        mensagem:
          msgCustom ||
          this.getDefaultMensagemIndisponivel(
            proximasDatas.length === 0 ? 'AGENDA_FECHADA' : 'SEM_VAGAS'
          ),
        permitirListaEspera
      };
    }

    return {
      estado: 'DISPONIVEL',
      disponivel: true,
      vagasTotais,
      datasComVaga,
      proximasDatas,
      tituloStatus: 'Inscrições Abertas',
      mensagem: '',
      permitirListaEspera
    };
  }

  // --- Verificação de Duplicidade (1 agendamento ativo por pessoa/contato por evento) ---
  public findDuplicateBookingForEvent(
    idOrSlug: string,
    whatsapp?: string,
    email?: string
  ): {
    agendamento: AgendamentoEntity;
    evento: EventoEntity;
    lead: LeadEntity;
    matchedBy: 'whatsapp' | 'email' | 'ambos';
  } | null {
    const normTarget = (idOrSlug || '').trim().toLowerCase();
    if (!normTarget) return null;

    const evento = this.db.eventos.find(
      e => e.slug.toLowerCase() === normTarget || e.id_evento.toLowerCase() === normTarget
    );
    if (!evento) return null;

    const zapNorm = normalizarWhatsApp(whatsapp || '');
    const emailNorm = (email || '').trim().toLowerCase();
    if (!zapNorm && !emailNorm) return null;

    const matchingLeads = new Map<string, { lead: LeadEntity; matchZap: boolean; matchEmail: boolean }>();
    for (const l of this.db.leads) {
      if (l.excluido) continue;
      const lZap = normalizarWhatsApp(l.whatsapp || '');
      const lEmail = (l.email || '').trim().toLowerCase();
      const matchZap = Boolean(zapNorm && lZap && lZap === zapNorm);
      const matchEmail = Boolean(emailNorm && lEmail && lEmail === emailNorm);
      if (matchZap || matchEmail) {
        matchingLeads.set(l.id_lead, { lead: l, matchZap, matchEmail });
      }
    }

    if (matchingLeads.size === 0) return null;

    // Garante transição automática de agendamentos expirados para NO_SHOW antes de validar duplicidade
    if (this.applyExpiredNoShowTransitions(this.db)) {
      this.salvar(this.db, true);
    }

    const activeBooking = this.db.agendamentos.find(a => {
      if (a.id_evento !== evento.id_evento || !matchingLeads.has(a.id_lead)) return false;
      if (a.status === 'CANCELADO') return false;
      // Se marcou como NO_SHOW e o último horário do evento naquele dia já venceu,
      // o agendamento fica liberado na página pública para o lead remarcar outra data/horário.
      if (
        a.status === 'NO_SHOW' &&
        this.isAgendamentoDiaExpirado(
          a.data_agendamento,
          a.id_evento,
          a.hora_fim || a.hora_inicio
        )
      ) {
        return false;
      }
      return true;
    });

    if (!activeBooking) return null;
    const matchInfo = matchingLeads.get(activeBooking.id_lead)!;
    const matchedBy: 'whatsapp' | 'email' | 'ambos' =
      matchInfo.matchZap && matchInfo.matchEmail
        ? 'ambos'
        : matchInfo.matchZap
        ? 'whatsapp'
        : 'email';

    return {
      agendamento: activeBooking,
      evento,
      lead: matchInfo.lead,
      matchedBy
    };
  }

  private isCampoObrigatorio(campo?: Partial<CampoFormularioEntity>): boolean {
    if (!campo) return false;
    const rawObrig: unknown = campo.obrigatorio;
    const byFlag =
      rawObrig === true ||
      /^(true|verdadeiro|sim|1)$/i.test(String(rawObrig ?? '').trim());
    const byAsterisk = /\*\s*$/.test(String(campo.label || '').trim());
    return byFlag || byAsterisk;
  }

  private validateRequiredBookingFields(
    evento: EventoEntity,
    payload: BookingSubmissionPayload
  ): Record<string, string> {
    const missing: string[] = [];
    const nomeTrim = (payload.nome || '').trim();
    if (!nomeTrim || nomeTrim.length < 2) {
      missing.push('Nome Completo');
    }

    const zapRaw = (payload.whatsapp || '').trim();
    const zapDigits = zapRaw.replace(/\D/g, '');
    if (!zapRaw || (!isTelefoneBRValido(zapRaw) && zapDigits.length < 10)) {
      missing.push('WhatsApp com DDD');
    }

    if (payload.email && payload.email.trim() && !isEmailValido(payload.email)) {
      throw new Error('Informe um e-mail válido contendo @.');
    }

    const localLabel = (evento.label_local?.trim() || 'Local (Escola, Bairro, etc.)').replace(/\s*\*+\s*$/, '').trim();
    if (evento.solicitar_local !== false && !(payload.local || '').trim()) {
      missing.push(localLabel);
    }

    const respostasInput = payload.respostas_customizadas || {};
    const respostasSanitizadas: Record<string, string> = {};
    const camposEvento = (this.db.campos_formulario || [])
      .filter(c => c.id_evento === evento.id_evento && c.ativo !== false)
      .sort((a, b) => a.ordem - b.ordem);

    for (const campo of camposEvento) {
      const valTrim = String(respostasInput[campo.id_campo] || '').trim();
      const labelLimpa = String(campo.label || '').replace(/\s*\*+\s*$/, '').trim() || campo.nome_campo;

      if (this.isCampoObrigatorio(campo) && !valTrim) {
        missing.push(labelLimpa);
        continue;
      }

      if (valTrim && campo.tipo === 'TELEFONE' && !isTelefoneBRValido(valTrim) && valTrim.replace(/\D/g, '').length < 10) {
        throw new Error(`Informe um telefone válido para "${labelLimpa}".`);
      }
      if (valTrim && campo.tipo === 'EMAIL' && !isEmailValido(valTrim)) {
        throw new Error(`Informe um e-mail válido contendo @ para "${labelLimpa}".`);
      }
      if (valTrim) {
        respostasSanitizadas[campo.id_campo] = valTrim;
      }
    }

    // Preservar respostas extras caso exista id_campo não listado acima
    for (const [k, v] of Object.entries(respostasInput)) {
      const vTrim = String(v || '').trim();
      if (vTrim && !respostasSanitizadas[k]) {
        respostasSanitizadas[k] = vTrim;
      }
    }

    if (missing.length > 0) {
      throw new Error(`Preencha todos os campos obrigatórios (*): ${missing.join(', ')}.`);
    }

    return respostasSanitizadas;
  }

  // --- Validação Atômica e Criação de Agendamento (Anti-Overbooking e Anti-Duplicidade) ---
  public createBooking(payload: BookingSubmissionPayload, skipSaveSync: boolean = false): BookingSuccessResult {
    const evento = this.db.eventos.find(
      e => e.slug === payload.slug_evento || e.id_evento === payload.slug_evento
    );

    if (!evento) {
      throw new Error('Evento não encontrado.');
    }

    if (evento.status !== 'PUBLICADO' || evento.agenda_publica_ativa === false) {
      throw new Error(evento.mensagem_indisponivel || 'Este evento não está aberto para novos agendamentos no momento.');
    }

    const respostasSanitizadas = this.validateRequiredBookingFields(evento, payload);
    const payloadLimpo: BookingSubmissionPayload = {
      ...payload,
      nome: payload.nome.trim(),
      local: (payload.local || '').trim(),
      respostas_customizadas: respostasSanitizadas
    };

    const duplicado = this.findDuplicateBookingForEvent(evento.id_evento, payloadLimpo.whatsapp, payloadLimpo.email);
    if (duplicado) {
      const motivoContato =
        duplicado.matchedBy === 'ambos'
          ? 'WhatsApp e e-mail'
          : duplicado.matchedBy === 'whatsapp'
          ? 'WhatsApp'
          : 'e-mail';
      this.log(
        'WARN',
        'DUPLICATE_BOOKING_PREVENTED',
        `Tentativa de agendamento duplicado bloqueada no evento ${evento.nome} (${motivoContato}) — Protocolo ${duplicado.agendamento.protocolo}`
      );
      throw new Error(
        `Você já possui um agendamento ativo para este evento (${formatarDataBR(duplicado.agendamento.data_agendamento)} às ${duplicado.agendamento.hora_inicio} · Protocolo ${duplicado.agendamento.protocolo}) com este mesmo ${motivoContato}. Não é permitido realizar mais de um agendamento para o mesmo evento.`
      );
    }

    const dataNorm = normalizarDataIso(payload.data) || payload.data;
    const horaIniNorm = normalizarHoraHHMM(payload.hora_inicio) || payload.hora_inicio;

    // Identificar capacidade do slot respeitando o dia da semana selecionado
    const diaAbrev = obterDiaSemanaAbrev(dataNorm);
    const slot =
      this.db.horarios.find(
        h =>
          h.id_evento === evento.id_evento &&
          normalizarHoraHHMM(h.hora_inicio) === horaIniNorm &&
          h.ativo &&
          (!Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.includes(diaAbrev))
      ) ||
      this.db.horarios.find(
        h => h.id_evento === evento.id_evento && normalizarHoraHHMM(h.hora_inicio) === horaIniNorm && h.ativo
      );
    const capacidadeSlot = slot ? slot.capacidade : (evento.capacidade_padrao || 1);
    const horaFimNorm = normalizarHoraHHMM(payload.hora_fim) || (slot ? normalizarHoraHHMM(slot.hora_fim) : '') || horaIniNorm;

    // Verificar bloqueios
    const bloqueio = this.db.bloqueios.find(
      b => (b.id_evento === '*' || b.id_evento === evento.id_evento) &&
           normalizarDataIso(b.data) === dataNorm &&
           (normalizarHoraHHMM(b.hora_inicio) === 'ALL_DAY' || normalizarHoraHHMM(b.hora_inicio) === horaIniNorm)
    );
    if (bloqueio) {
      throw new Error(`Este horário foi bloqueado administrativamente: ${bloqueio.motivo || 'Indisponível'}`);
    }

    // CONTAGEM RÍGIDA DE AGENDAMENTOS EXISTENTES
    const confirmados = this.db.agendamentos.filter(
      a => a.id_evento === evento.id_evento &&
           normalizarDataIso(a.data_agendamento) === dataNorm &&
           normalizarHoraHHMM(a.hora_inicio) === horaIniNorm &&
           a.status === 'CONFIRMADO'
    ).length;

    if (confirmados >= capacidadeSlot) {
      this.log('WARN', 'OVERBOOKING_PREVENTED', `Tentativa bloqueada no evento ${evento.nome} em ${dataNorm} às ${horaIniNorm}`);
      throw new Error(`Vagas esgotadas para este horário (${confirmados}/${capacidadeSlot} vagas preenchidas). Por favor, selecione outro horário disponível.`);
    }

    const nowIso = new Date().toISOString();
    const whatsappNorm = normalizarWhatsApp(payloadLimpo.whatsapp);
    const emailNorm = (payloadLimpo.email || '').trim().toLowerCase();
    const camposEvento = this.db.campos_formulario.filter(c => c.id_evento === evento.id_evento);
    const extracted = this.extractAlunoELocalFromRespostas(camposEvento, payloadLimpo.respostas_customizadas);
    const localNorm = (payloadLimpo.local || '').trim() || extracted.local;
    const alunoGanhadorNorm = (payloadLimpo.aluno_ganhador || '').trim() || extracted.aluno;

    // Desduplicação do Lead (ignora leads que estejam na lixeira)
    let lead = this.db.leads.find(
      l => !l.excluido && (
           (whatsappNorm && normalizarWhatsApp(l.whatsapp) === whatsappNorm) ||
           (emailNorm && (l.email || '').trim().toLowerCase() === emailNorm)
      )
    );

    let idLead = '';
    if (lead) {
      idLead = lead.id_lead;
      lead.nome = payloadLimpo.nome || lead.nome;
      if (localNorm) lead.local = localNorm;
      if (alunoGanhadorNorm) lead.aluno_ganhador = alunoGanhadorNorm;
      lead.total_agendamentos += 1;
      lead.data_ultimo_agendamento = nowIso;
      lead.atualizado_em = nowIso;
    } else {
      idLead = `LED-${gerarCodigoAleatorio(6)}`;
      const novoLead: LeadEntity = {
        id_lead: idLead,
        nome: payloadLimpo.nome,
        whatsapp: whatsappNorm,
        email: emailNorm,
        local: localNorm || undefined,
        aluno_ganhador: alunoGanhadorNorm || undefined,
        status_cliente: 'LEAD',
        origem_primeiro_evento: evento.id_evento,
        total_agendamentos: 1,
        data_ultimo_agendamento: nowIso,
        responsavel_id: evento.responsavel_id || 'USR-001',
        observacoes: `Lead captado automaticamente pelo evento ${evento.nome}`,
        criado_em: nowIso,
        atualizado_em: nowIso
      };
      this.db.leads.unshift(novoLead);
    }

    // Gravar Agendamento (padrão <INICIAIS>-0001/<ANO>, ex: AN10-0001/2026)
    const dataFmt = dataNorm.replace(/-/g, '');
    const existingEventProtocols = this.db.agendamentos
      .filter(a => a.id_evento === evento.id_evento && a.protocolo)
      .map(a => a.protocolo);
    const protMeta = generateNextEventProtocol(evento.nome, dataNorm, existingEventProtocols);
    const protocolo = protMeta.protocolo;
    const idAgendamento = `AGD-${dataFmt}-${gerarCodigoAleatorio(6)}`;

    const novoAgendamento: AgendamentoEntity = {
      id_agendamento: idAgendamento,
      protocolo,
      id_evento: evento.id_evento,
      id_lead: idLead,
      data_agendamento: dataNorm,
      hora_inicio: horaIniNorm,
      hora_fim: horaFimNorm,
      status: 'CONFIRMADO',
      local: localNorm || undefined,
      aluno_ganhador: alunoGanhadorNorm || undefined,
      fase_numero: Math.max(1, Number(evento.fase_atual) || 1),
      criado_em: nowIso
    };
    this.db.agendamentos.unshift(novoAgendamento);

    // Gravar Respostas do Formulário Dinâmico
    if (payloadLimpo.respostas_customizadas) {
      for (const [campoId, valor] of Object.entries(payloadLimpo.respostas_customizadas)) {
        if (valor !== undefined && valor !== null && valor !== '') {
          this.db.respostas.push({
            id_resposta: `RSP-${gerarCodigoAleatorio(6)}`,
            id_agendamento: idAgendamento,
            id_lead: idLead,
            id_campo: campoId,
            valor: String(valor).trim(),
            criado_em: nowIso
          });
        }
      }
    }

    // Criação Automática da Oportunidade no CRM (Coluna ENTRADA) com Produto, Parcelas & Valor do Evento
    const idOportunidade = `CRM-${gerarCodigoAleatorio(6)}`;
    const custosResumo = getEventoCustosResumo(evento);
    const valorMensal = custosResumo.valorMensal;
    const parcelas = custosResumo.parcelas;
    const valorProduto = custosResumo.valorFinal;
    const nomeProduto = (evento.produto_nome || '').trim();
    const novaOportunidade: CrmOportunidadeEntity = {
      id_oportunidade: idOportunidade,
      id_lead: idLead,
      id_agendamento_origem: idAgendamento,
      titulo: payloadLimpo.nome,
      produto_nome: nomeProduto || undefined,
      produto_valor_mensal: valorMensal > 0 ? valorMensal : undefined,
      produto_parcelas: valorMensal > 0 ? parcelas : undefined,
      produto_matricula_isenta: custosResumo.matriculaIsenta,
      produto_matricula_valor: custosResumo.matriculaValor,
      produto_outros_custos: custosResumo.outrosCustos.length > 0 ? custosResumo.outrosCustos : undefined,
      estagio: 'ENTRADA',
      valor_estimado: valorProduto,
      valor_fechado: 0,
      responsavel_id: evento.responsavel_id || 'USR-001',
      data_proximo_followup: dataNorm,
      ordem_coluna: 1,
      criado_em: nowIso,
      atualizado_em: nowIso
    };
    this.db.crm.unshift(novaOportunidade);

    this.adicionarNotificacao(
      'AGENDAMENTO',
      'Novo Agendamento Confirmado',
      `${payloadLimpo.nome} agendou "${evento.nome}" para ${formatarDataBR(dataNorm)} às ${horaIniNorm} (Protocolo: ${protocolo})`,
      true
    );

    // Histórico de CRM
    const parcelaTxt = valorMensal > 0 && parcelas > 1
      ? `${parcelas}x de ${valorMensal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} = `
      : '';
    const produtoInfo = nomeProduto || valorProduto > 0
      ? ` · Produto: ${nomeProduto || evento.nome} (${parcelaTxt}${valorProduto.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`
      : '';
    this.db.historico_crm.unshift({
      id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
      id_oportunidade: idOportunidade,
      tipo: 'MUDANCA_ESTAGIO',
      estagio_novo: 'ENTRADA',
      descricao: `Oportunidade gerada automaticamente a partir do agendamento ${protocolo}${produtoInfo}`,
      usuario_id: 'SISTEMA',
      criado_em: nowIso
    });

    this.log('INFO', 'BOOKING_CONFIRMED', `Agendamento ${protocolo} criado para ${payload.nome}`);
    this.salvar(this.db, skipSaveSync);

    if (!skipSaveSync) {
      const leadCriado = this.db.leads.find(l => l.id_lead === idLead);
      triggerBookingConfirmedWhatsApp({
        agendamento: novoAgendamento,
        lead: leadCriado,
        evento
      }).catch(() => {});
    }

    const camposLblMap = new Map(
      this.db.campos_formulario
        .filter(c => c.id_evento === evento.id_evento)
        .map(c => [c.id_campo, String(c.label || c.nome_campo || '').replace(/\s*\*+\s*$/, '').trim()])
    );
    const respostasDetalhadas: ProtocolRespostaItem[] = Object.entries(payloadLimpo.respostas_customizadas || {})
      .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
      .map(([cid, v]) => ({
        id_campo: cid,
        label: camposLblMap.get(cid) || cid,
        valor: String(v).trim()
      }));

    const protocolCard: ProtocolVaultCard = {
      protocolo,
      id_agendamento: idAgendamento,
      id_evento: evento.id_evento,
      slug_evento: evento.slug,
      evento_nome: evento.nome,
      ano: protMeta.ano,
      sequencia: protMeta.sequencia,
      data_agendamento: dataNorm,
      hora_inicio: horaIniNorm,
      hora_fim: horaFimNorm,
      status: 'CONFIRMADO',
      criado_em: nowIso,
      atualizado_em: nowIso,
      dados_cliente: {
        nome: payloadLimpo.nome,
        whatsapp: whatsappNorm,
        email: emailNorm,
        local: localNorm || undefined,
        aluno_ganhador: alunoGanhadorNorm || undefined
      },
      respostas: respostasDetalhadas
    };

    this.archiveProtocolCards([protocolCard]);

    return {
      protocolo,
      id_agendamento: idAgendamento,
      id_lead: idLead,
      id_oportunidade_crm: idOportunidade,
      evento_nome: evento.nome,
      data: dataNorm,
      hora_inicio: horaIniNorm,
      hora_fim: horaFimNorm,
      mensagem_confirmacao: evento.mensagem_confirmacao || 'Seu agendamento foi confirmado com sucesso!',
      respostas: respostasDetalhadas,
      protocol_card: protocolCard
    };
  }

  /**
   * Monta cards de protocolo completos a partir do banco atual para um evento (usado no painel admin e comparação com o Cofre JSON).
   */
  public buildLocalProtocolCardsForEvent(idEvento: string): ProtocolVaultCard[] {
    const evento = this.db.eventos.find(e => e.id_evento === idEvento);
    const leadsMap = new Map(this.db.leads.map(l => [l.id_lead, l]));
    const camposMap = new Map(
      this.db.campos_formulario
        .filter(c => c.id_evento === idEvento)
        .map(c => [c.id_campo, String(c.label || c.nome_campo || '').replace(/\s*\*+\s*$/, '').trim()])
    );

    return this.db.agendamentos
      .filter(a => a.id_evento === idEvento)
      .sort((a, b) => String(b.criado_em || '').localeCompare(String(a.criado_em || '')))
      .map(agd => {
        const lead = leadsMap.get(agd.id_lead);
        const resps: ProtocolRespostaItem[] = this.db.respostas
          .filter(r => r.id_agendamento === agd.id_agendamento)
          .map(r => ({
            id_campo: r.id_campo,
            label: camposMap.get(r.id_campo) || r.id_campo,
            valor: String(r.valor || '')
          }));
        const ano = extractYearFromDateIso(agd.data_agendamento || agd.criado_em);
        const seq = extractSequenceFromProtocol(agd.protocolo, ano);
        return {
          protocolo: agd.protocolo,
          id_agendamento: agd.id_agendamento,
          id_evento: agd.id_evento,
          slug_evento: evento?.slug || '',
          evento_nome: evento?.nome || 'Evento',
          ano,
          sequencia: seq,
          data_agendamento: normalizarDataIso(agd.data_agendamento) || agd.data_agendamento,
          hora_inicio: normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio,
          hora_fim: normalizarHoraHHMM(agd.hora_fim) || agd.hora_fim,
          status: agd.status,
          motivo_cancelamento: agd.motivo_cancelamento,
          cancelado_em: agd.cancelado_em,
          criado_em: agd.criado_em,
          dados_cliente: {
            nome: lead?.nome || '',
            whatsapp: lead?.whatsapp || '',
            email: lead?.email || '',
            local: agd.local || lead?.local || '',
            aluno_ganhador: agd.aluno_ganhador || lead?.aluno_ganhador || ''
          },
          respostas: resps
        };
      });
  }

  private getProtocolArchiveStorageKey(): string {
    return 'agenda_ativa_protocol_cards_archive_v1';
  }

  private mergeTwoProtocolCards(base: ProtocolVaultCard, incoming: ProtocolVaultCard): ProtocolVaultCard {
    const respMap = new Map<string, ProtocolRespostaItem>();
    for (const r of base.respostas || []) {
      const k = String(r.id_campo || r.label || '').trim();
      if (!k) continue;
      respMap.set(k, {
        id_campo: r.id_campo,
        label: r.label || r.id_campo,
        valor: String(r.valor || '').trim()
      });
    }
    for (const r of incoming.respostas || []) {
      const k = String(r.id_campo || r.label || '').trim();
      if (!k) continue;
      const incomingVal = String(r.valor || '').trim();
      const prev = respMap.get(k);
      if (incomingVal || !prev) {
        respMap.set(k, {
          id_campo: r.id_campo || prev?.id_campo || k,
          label: r.label || prev?.label || k,
          valor: incomingVal || prev?.valor || ''
        });
      }
    }

    const pick = (a?: string, b?: string) => {
      const cleanA = String(a || '').trim();
      const cleanB = String(b || '').trim();
      return cleanB || cleanA;
    };

    return {
      ...base,
      ...incoming,
      protocolo: pick(base.protocolo, incoming.protocolo),
      id_agendamento: pick(base.id_agendamento, incoming.id_agendamento),
      id_evento: pick(base.id_evento, incoming.id_evento),
      slug_evento: pick(base.slug_evento, incoming.slug_evento),
      evento_nome: pick(base.evento_nome, incoming.evento_nome) || 'Evento',
      ano: incoming.ano || base.ano || extractYearFromDateIso(incoming.data_agendamento || base.criado_em),
      sequencia: incoming.sequencia || base.sequencia || 0,
      data_agendamento: pick(base.data_agendamento, incoming.data_agendamento),
      hora_inicio: pick(base.hora_inicio, incoming.hora_inicio),
      hora_fim: pick(base.hora_fim, incoming.hora_fim),
      status: pick(base.status, incoming.status) || 'CONFIRMADO',
      motivo_cancelamento: incoming.status === 'CANCELADO'
        ? (incoming.motivo_cancelamento || base.motivo_cancelamento)
        : undefined,
      cancelado_em: incoming.status === 'CANCELADO'
        ? (incoming.cancelado_em || base.cancelado_em)
        : undefined,
      criado_em: base.criado_em || incoming.criado_em || new Date().toISOString(),
      atualizado_em: new Date().toISOString(),
      dados_cliente: {
        nome: pick(base.dados_cliente?.nome, incoming.dados_cliente?.nome),
        whatsapp: pick(base.dados_cliente?.whatsapp, incoming.dados_cliente?.whatsapp),
        email: pick(base.dados_cliente?.email, incoming.dados_cliente?.email),
        local: pick(base.dados_cliente?.local, incoming.dados_cliente?.local),
        aluno_ganhador: pick(base.dados_cliente?.aluno_ganhador, incoming.dados_cliente?.aluno_ganhador)
      },
      respostas: Array.from(respMap.values())
    };
  }

  public getArchivedProtocolCards(): ProtocolVaultCard[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(this.getProtocolArchiveStorageKey());
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((c): c is ProtocolVaultCard => Boolean(c && c.protocolo)) : [];
    } catch {
      return [];
    }
  }

  public archiveProtocolCards(cards: ProtocolVaultCard[]): ProtocolVaultCard[] {
    if (typeof window === 'undefined' || !Array.isArray(cards) || cards.length === 0) {
      return this.getArchivedProtocolCards();
    }
    const current = this.getArchivedProtocolCards();
    const map = new Map<string, ProtocolVaultCard>();
    for (const c of current) {
      const key = String(c.protocolo || '').trim().toUpperCase();
      if (key) map.set(key, c);
    }
    for (const incoming of cards) {
      const key = String(incoming?.protocolo || '').trim().toUpperCase();
      if (!key) continue;
      const existing = map.get(key);
      map.set(key, existing ? this.mergeTwoProtocolCards(existing, incoming) : incoming);
    }
    const merged = Array.from(map.values()).sort((a, b) =>
      String(b.criado_em || b.data_agendamento || '').localeCompare(String(a.criado_em || a.data_agendamento || ''))
    );
    try {
      window.localStorage.setItem(this.getProtocolArchiveStorageKey(), JSON.stringify(merged));
    } catch {
      // ignora erro de cota do navegador
    }
    return merged;
  }

  /**
   * Monta cards de protocolo completos para TODOS os agendamentos do banco principal.
   */
  public buildAllLocalProtocolCards(): ProtocolVaultCard[] {
    const eventosMap = new Map(this.db.eventos.map(e => [e.id_evento, e]));
    const leadsMap = new Map(this.db.leads.map(l => [l.id_lead, l]));
    const camposById = new Map(
      this.db.campos_formulario.map(c => [
        c.id_campo,
        {
          id_evento: c.id_evento,
          label: String(c.label || c.nome_campo || '').replace(/\s*\*+\s*$/, '').trim()
        }
      ])
    );

    return this.db.agendamentos
      .slice()
      .sort((a, b) => String(b.criado_em || '').localeCompare(String(a.criado_em || '')))
      .map(agd => {
        const evento = eventosMap.get(agd.id_evento);
        const lead = leadsMap.get(agd.id_lead);
        const respsMap = new Map<string, ProtocolRespostaItem>();

        for (const r of this.db.respostas) {
          if (r.id_agendamento === agd.id_agendamento) {
            const info = camposById.get(r.id_campo);
            respsMap.set(r.id_campo, {
              id_campo: r.id_campo,
              label: info?.label || r.id_campo,
              valor: String(r.valor || '').trim()
            });
          }
        }

        // Inclui respostas legadas do lead (sem id_agendamento) pertencentes ao mesmo evento
        for (const r of this.db.respostas) {
          if (!r.id_agendamento && r.id_lead === agd.id_lead && !respsMap.has(r.id_campo)) {
            const info = camposById.get(r.id_campo);
            if (!info || info.id_evento === agd.id_evento) {
              respsMap.set(r.id_campo, {
                id_campo: r.id_campo,
                label: info?.label || r.id_campo,
                valor: String(r.valor || '').trim()
              });
            }
          }
        }

        const ano = extractYearFromDateIso(agd.data_agendamento || agd.criado_em);
        const seq = extractSequenceFromProtocol(agd.protocolo, ano);
        return {
          protocolo: agd.protocolo,
          id_agendamento: agd.id_agendamento,
          id_evento: agd.id_evento,
          slug_evento: evento?.slug || '',
          evento_nome: evento?.nome || 'Evento',
          ano,
          sequencia: seq,
          data_agendamento: normalizarDataIso(agd.data_agendamento) || agd.data_agendamento,
          hora_inicio: normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio,
          hora_fim: normalizarHoraHHMM(agd.hora_fim) || agd.hora_fim,
          status: agd.status,
          motivo_cancelamento: agd.motivo_cancelamento,
          cancelado_em: agd.cancelado_em,
          criado_em: agd.criado_em,
          dados_cliente: {
            nome: lead?.nome || '',
            whatsapp: lead?.whatsapp || '',
            email: lead?.email || '',
            local: agd.local || lead?.local || '',
            aluno_ganhador: agd.aluno_ganhador || lead?.aluno_ganhador || ''
          },
          respostas: Array.from(respsMap.values())
        };
      });
  }

  /**
   * Retorna a visão unificada da Página Pública Interna: sincroniza os cards do banco atual
   * com o arquivo local persistente (preservando respostas antigas) e eventuais cards extras da nuvem.
   */
  public getUnifiedInternalProtocolCards(cloudCards: ProtocolVaultCard[] = []): Array<
    ProtocolVaultCard & {
      inMainDb: boolean;
      inLocalArchive: boolean;
      inCloudVault: boolean;
      missingDataInMainDb: boolean;
    }
  > {
    const dbCards = this.buildAllLocalProtocolCards();
    if (dbCards.length > 0 || cloudCards.length > 0) {
      this.archiveProtocolCards([...dbCards, ...cloudCards]);
    }
    const archivedCards = this.getArchivedProtocolCards();

    const dbMap = new Map<string, ProtocolVaultCard>();
    for (const c of dbCards) {
      const k = String(c.protocolo || '').trim().toUpperCase();
      if (k) dbMap.set(k, c);
    }
    const cloudMap = new Map<string, ProtocolVaultCard>();
    for (const c of cloudCards) {
      const k = String(c.protocolo || '').trim().toUpperCase();
      if (k) cloudMap.set(k, c);
    }
    const archiveMap = new Map<string, ProtocolVaultCard>();
    for (const c of archivedCards) {
      const k = String(c.protocolo || '').trim().toUpperCase();
      if (k) archiveMap.set(k, c);
    }

    const allKeys = new Set<string>([...dbMap.keys(), ...archiveMap.keys(), ...cloudMap.keys()]);
    const result: Array<
      ProtocolVaultCard & {
        inMainDb: boolean;
        inLocalArchive: boolean;
        inCloudVault: boolean;
        missingDataInMainDb: boolean;
      }
    > = [];

    for (const key of allKeys) {
      const fromDb = dbMap.get(key);
      const fromArchive = archiveMap.get(key);
      const fromCloud = cloudMap.get(key);

      let merged: ProtocolVaultCard | undefined = fromArchive || fromCloud || fromDb;
      if (!merged) continue;
      if (fromCloud && merged !== fromCloud) merged = this.mergeTwoProtocolCards(merged, fromCloud);
      if (fromDb && merged !== fromDb) merged = this.mergeTwoProtocolCards(merged, fromDb);

      let missingDataInMainDb = false;
      if (fromDb) {
        const dbFilledResps = (fromDb.respostas || []).filter(r => String(r.valor || '').trim() !== '').length;
        const mergedFilledResps = (merged.respostas || []).filter(r => String(r.valor || '').trim() !== '').length;
        if (
          mergedFilledResps > dbFilledResps ||
          (!String(fromDb.dados_cliente?.local || '').trim() && String(merged.dados_cliente?.local || '').trim()) ||
          (!String(fromDb.dados_cliente?.aluno_ganhador || '').trim() && String(merged.dados_cliente?.aluno_ganhador || '').trim()) ||
          (!String(fromDb.dados_cliente?.nome || '').trim() && String(merged.dados_cliente?.nome || '').trim())
        ) {
          missingDataInMainDb = true;
        }
      }

      result.push({
        ...merged,
        inMainDb: Boolean(fromDb),
        inLocalArchive: Boolean(fromArchive),
        inCloudVault: Boolean(fromCloud),
        missingDataInMainDb
      });
    }

    return result.sort((a, b) =>
      String(b.criado_em || b.data_agendamento || '').localeCompare(String(a.criado_em || a.data_agendamento || ''))
    );
  }

  /**
   * Restaura ou completa no banco principal (Lead, Agendamento, Respostas e CRM) um card recuperado do Cofre JSON de protocolos.
   */
  public restoreBookingFromProtocolCard(card: ProtocolVaultCard): { action: 'created' | 'updated'; protocolo: string } {
    if (this.isPublicPayloadBlockedFromSave()) {
      throw new Error('A restauração no banco principal deve ser feita a partir do painel administrativo.');
    }
    const nowIso = new Date().toISOString();
    const protUpper = String(card.protocolo || '').trim().toUpperCase();
    const evento = this.db.eventos.find(
      e => e.id_evento === card.id_evento || (card.slug_evento && e.slug === card.slug_evento)
    );
    const idEvento = evento?.id_evento || card.id_evento;
    const whatsappNorm = normalizarWhatsApp(card.dados_cliente?.whatsapp || '');
    const emailNorm = String(card.dados_cliente?.email || '').trim().toLowerCase();
    const nomeTrim = String(card.dados_cliente?.nome || '').trim() || 'Não informado';
    const localNorm = String(card.dados_cliente?.local || '').trim();
    const alunoNorm = String(card.dados_cliente?.aluno_ganhador || '').trim();

    // 1. Localizar ou criar Lead
    let lead = this.db.leads.find(l => {
      if (l.excluido) return false;
      const lz = normalizarWhatsApp(l.whatsapp || '');
      const le = String(l.email || '').trim().toLowerCase();
      return (whatsappNorm && lz === whatsappNorm) || (emailNorm && le === emailNorm);
    });

    if (lead) {
      if (!lead.nome && nomeTrim) lead.nome = nomeTrim;
      if (!lead.local && localNorm) lead.local = localNorm;
      if (!lead.aluno_ganhador && alunoNorm) lead.aluno_ganhador = alunoNorm;
      if (!lead.email && emailNorm) lead.email = emailNorm;
      if (!lead.whatsapp && whatsappNorm) lead.whatsapp = whatsappNorm;
      lead.atualizado_em = nowIso;
    } else {
      lead = {
        id_lead: `LED-${gerarCodigoAleatorio(6)}`,
        nome: nomeTrim,
        whatsapp: whatsappNorm,
        email: emailNorm,
        local: localNorm || undefined,
        aluno_ganhador: alunoNorm || undefined,
        status_cliente: 'LEAD',
        origem_primeiro_evento: idEvento,
        total_agendamentos: 1,
        data_ultimo_agendamento: card.criado_em || nowIso,
        responsavel_id: evento?.responsavel_id || 'USR-001',
        observacoes: `Restaurado via Cofre JSON (Protocolo ${card.protocolo})`,
        criado_em: card.criado_em || nowIso,
        atualizado_em: nowIso
      };
      this.db.leads.unshift(lead);
    }

    // 2. Localizar ou criar Agendamento
    let agd = this.db.agendamentos.find(
      a => a.protocolo.trim().toUpperCase() === protUpper || (card.id_agendamento && a.id_agendamento === card.id_agendamento)
    );
    let action: 'created' | 'updated' = 'updated';

    if (agd) {
      if (!agd.local && localNorm) agd.local = localNorm;
      if (!agd.aluno_ganhador && alunoNorm) agd.aluno_ganhador = alunoNorm;
      if (!agd.data_agendamento && card.data_agendamento) agd.data_agendamento = card.data_agendamento;
      if (!agd.hora_inicio && card.hora_inicio) agd.hora_inicio = card.hora_inicio;
      if (!agd.hora_fim && card.hora_fim) agd.hora_fim = card.hora_fim;
    } else {
      action = 'created';
      const dataNorm = normalizarDataIso(card.data_agendamento) || card.data_agendamento;
      agd = {
        id_agendamento: card.id_agendamento || `AGD-${dataNorm.replace(/-/g, '')}-${gerarCodigoAleatorio(6)}`,
        protocolo: card.protocolo,
        id_evento: idEvento,
        id_lead: lead.id_lead,
        data_agendamento: dataNorm,
        hora_inicio: normalizarHoraHHMM(card.hora_inicio) || card.hora_inicio,
        hora_fim: normalizarHoraHHMM(card.hora_fim) || card.hora_fim,
        status: (card.status as AgendamentoEntity['status']) || 'CONFIRMADO',
        local: localNorm || undefined,
        aluno_ganhador: alunoNorm || undefined,
        motivo_cancelamento: card.motivo_cancelamento || undefined,
        cancelado_em: card.cancelado_em || undefined,
        criado_em: card.criado_em || nowIso
      };
      this.db.agendamentos.unshift(agd);
      lead.total_agendamentos = Math.max(
        lead.total_agendamentos || 0,
        this.db.agendamentos.filter(a => a.id_lead === lead!.id_lead).length
      );
    }

    // 3. Completar respostas faltantes
    const existingFieldIds = new Set(
      this.db.respostas
        .filter(r => r.id_agendamento === agd!.id_agendamento)
        .map(r => r.id_campo)
    );
    for (const rsp of card.respostas || []) {
      if (!rsp.id_campo || !String(rsp.valor || '').trim()) continue;
      if (existingFieldIds.has(rsp.id_campo)) continue;
      this.db.respostas.push({
        id_resposta: `RSP-${gerarCodigoAleatorio(6)}`,
        id_agendamento: agd.id_agendamento,
        id_lead: lead.id_lead,
        id_campo: rsp.id_campo,
        valor: String(rsp.valor).trim(),
        criado_em: card.criado_em || nowIso
      });
    }

    // 4. Garantir card no CRM
    const hasCrm = this.db.crm.some(c => c.id_agendamento_origem === agd!.id_agendamento);
    if (!hasCrm) {
      const custosResumo = getEventoCustosResumo(evento);
      const valorMensal = custosResumo.valorMensal;
      const parcelas = custosResumo.parcelas;
      const valorProduto = custosResumo.valorFinal;
      const idOp = `CRM-${gerarCodigoAleatorio(6)}`;
      this.db.crm.unshift({
        id_oportunidade: idOp,
        id_lead: lead.id_lead,
        id_agendamento_origem: agd.id_agendamento,
        titulo: lead.nome,
        produto_nome: evento?.produto_nome?.trim() || undefined,
        produto_valor_mensal: valorMensal > 0 ? valorMensal : undefined,
        produto_parcelas: valorMensal > 0 ? parcelas : undefined,
        produto_matricula_isenta: evento ? custosResumo.matriculaIsenta : undefined,
        produto_matricula_valor: evento ? custosResumo.matriculaValor : undefined,
        produto_outros_custos: custosResumo.outrosCustos.length > 0 ? custosResumo.outrosCustos : undefined,
        estagio: agd.status === 'CANCELADO' ? 'CANCELADO' : 'ENTRADA',
        sub_status: 'FOLLOW',
        valor_estimado: valorProduto,
        responsavel_id: evento?.responsavel_id || 'USR-001',
        data_proximo_followup: agd.data_agendamento,
        ordem_coluna: 1,
        criado_em: card.criado_em || nowIso,
        atualizado_em: nowIso
      });
      this.db.historico_crm.unshift({
        id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
        id_oportunidade: idOp,
        tipo: 'MUDANCA_ESTAGIO',
        estagio_novo: agd.status === 'CANCELADO' ? 'CANCELADO' : 'ENTRADA',
        descricao: `Restaurado automaticamente a partir do Cofre JSON (${card.protocolo}).`,
        usuario_id: 'ADMIN',
        criado_em: nowIso
      });
    }

    this.log('AUDIT', 'PROTOCOL_RESTORED_FROM_VAULT', `Protocolo ${card.protocolo} ${action === 'created' ? 'recadastrado' : 'atualizado'} via Cofre JSON.`);
    this.salvarAndFlush(this.db);
    return { action, protocolo: card.protocolo };
  }

  // --- Execução Atômica na Nuvem (LockService) quando WebApp URL ou GAS_WEBAPP_URL está ativa ---
  public async createBookingWithCloud(payload: BookingSubmissionPayload): Promise<BookingSuccessResult> {
    const eventoLocal = this.db.eventos.find(
      e => e.slug === payload.slug_evento || e.id_evento === payload.slug_evento
    );
    const respostasSanitizadas = eventoLocal
      ? this.validateRequiredBookingFields(eventoLocal, payload)
      : (payload.respostas_customizadas || {});
    const camposEventoLocal = eventoLocal
      ? this.db.campos_formulario.filter(c => c.id_evento === eventoLocal.id_evento)
      : [];
    const extractedFields = this.extractAlunoELocalFromRespostas(camposEventoLocal, respostasSanitizadas);
    const localFinal = (payload.local || '').trim() || extractedFields.local;
    const alunoFinal = (payload.aluno_ganhador || '').trim() || extractedFields.aluno;

    const fallbackReqId =
      payload.request_id ||
      `REQ-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    const payloadLimpo: BookingSubmissionPayload = {
      ...payload,
      nome: (payload.nome || '').trim(),
      local: localFinal,
      aluno_ganhador: alunoFinal || undefined,
      request_id: fallbackReqId,
      respostas_customizadas: respostasSanitizadas
    };

    const duplicadoLocal = this.findDuplicateBookingForEvent(payloadLimpo.slug_evento, payloadLimpo.whatsapp, payloadLimpo.email);
    if (duplicadoLocal) {
      const motivoContato =
        duplicadoLocal.matchedBy === 'ambos'
          ? 'WhatsApp e e-mail'
          : duplicadoLocal.matchedBy === 'whatsapp'
          ? 'WhatsApp'
          : 'e-mail';
      throw new Error(
        `Você já possui um agendamento ativo para este evento (${formatarDataBR(duplicadoLocal.agendamento.data_agendamento)} às ${duplicadoLocal.agendamento.hora_inicio} · Protocolo ${duplicadoLocal.agendamento.protocolo}) com este mesmo ${motivoContato}. Não é permitido realizar mais de um agendamento para o mesmo evento.`
      );
    }

    const cfg = getDriveConfig();
    if (!isCloudActive()) {
      return this.createBooking(payloadLimpo);
    }

    const res = await executeDriveRequest<{
      status: string;
      data: BookingSuccessResult;
      database?: SheetDatabase;
      touched?: {
        lead?: LeadEntity;
        agendamento?: AgendamentoEntity;
        respostas?: RespostaEntity[];
        crm?: CrmOportunidadeEntity;
        historico?: HistoricoCrmEntity;
        notificacao?: NotificacaoEntity;
        log?: LogEntity;
      };
    }>({
      targetUrl: cfg.webappUrl || undefined,
      action: 'CREATE_BOOKING',
      data: payloadLimpo,
      apiToken: cfg.apiToken
    });

    if (res.database && Array.isArray(res.database.eventos)) {
      this.replaceDatabase(res.database, {
        skipCrmBackfill: this.isPublicRoutePath(),
        isPublicPayload: this.isPublicRoutePath()
      });
    } else if (res.touched?.agendamento) {
      const t = res.touched;
      if (t.lead) {
        const enrichedLead: LeadEntity = {
          ...t.lead,
          local: (t.lead.local || '').trim() || localFinal || undefined,
          aluno_ganhador: (t.lead.aluno_ganhador || '').trim() || alunoFinal || undefined
        };
        const idx = this.db.leads.findIndex(l => l.id_lead === enrichedLead.id_lead);
        if (idx >= 0) this.db.leads[idx] = enrichedLead;
        else this.db.leads.unshift(enrichedLead);
      }
      if (t.agendamento) {
        const enrichedAgd: AgendamentoEntity = {
          ...t.agendamento,
          local: (t.agendamento.local || '').trim() || localFinal || undefined,
          aluno_ganhador: (t.agendamento.aluno_ganhador || '').trim() || alunoFinal || undefined
        };
        this.db.agendamentos = [
          enrichedAgd,
          ...this.db.agendamentos.filter(a => a.id_agendamento !== enrichedAgd.id_agendamento)
        ];
      }
      if (Array.isArray(t.respostas) && t.respostas.length > 0) {
        const existingIds = new Set(this.db.respostas.map(r => r.id_resposta));
        for (const rsp of t.respostas) {
          if (!existingIds.has(rsp.id_resposta)) {
            this.db.respostas.push(rsp);
          }
        }
      }
      if (t.crm) {
        this.db.crm = [
          t.crm,
          ...this.db.crm.filter(c => c.id_oportunidade !== t.crm!.id_oportunidade)
        ];
      }
      if (t.historico) {
        this.db.historico_crm = [
          t.historico,
          ...this.db.historico_crm.filter(h => h.id_historico !== t.historico!.id_historico)
        ];
      }
      if (t.notificacao) {
        if (!Array.isArray(this.db.notificacoes)) this.db.notificacoes = [];
        this.db.notificacoes = [
          t.notificacao,
          ...this.db.notificacoes.filter(n => n.id_notificacao !== t.notificacao!.id_notificacao)
        ].slice(0, 50);
      } else {
        this.adicionarNotificacao(
          'AGENDAMENTO',
          'Novo Agendamento Confirmado',
          `${payloadLimpo.nome} agendou "${res.data.evento_nome}" para ${formatarDataBR(res.data.data)} às ${res.data.hora_inicio} (Protocolo: ${res.data.protocolo})`,
          true
        );
      }
      if (t.log) {
        this.db.logs = [t.log, ...this.db.logs.slice(0, 199)];
      }
      this.salvar(this.db, true);
    } else {
      try {
        this.createBooking(payloadLimpo, true);
      } catch {
        // já gravado na nuvem
      }
    }

    // Arquiva o card de protocolo localmente para garantir visualização na Página Pública Interna
    try {
      const cardToArchive: ProtocolVaultCard = res.data.protocol_card || {
        protocolo: res.data.protocolo,
        id_agendamento: res.data.id_agendamento,
        id_evento: this.db.eventos.find(e => e.slug === payloadLimpo.slug_evento)?.id_evento || '',
        slug_evento: payloadLimpo.slug_evento,
        evento_nome: res.data.evento_nome,
        ano: extractYearFromDateIso(res.data.data),
        sequencia: extractSequenceFromProtocol(res.data.protocolo, extractYearFromDateIso(res.data.data)),
        data_agendamento: normalizarDataIso(res.data.data) || res.data.data,
        hora_inicio: normalizarHoraHHMM(res.data.hora_inicio) || res.data.hora_inicio,
        hora_fim: normalizarHoraHHMM(res.data.hora_fim) || res.data.hora_fim,
        status: 'CONFIRMADO',
        criado_em: new Date().toISOString(),
        dados_cliente: {
          nome: payloadLimpo.nome,
          whatsapp: normalizarWhatsApp(payloadLimpo.whatsapp),
          email: (payloadLimpo.email || '').trim().toLowerCase(),
          local: localFinal || undefined,
          aluno_ganhador: alunoFinal || undefined
        },
        respostas:
          res.data.respostas ||
          Object.entries(payloadLimpo.respostas_customizadas || {})
            .filter(([, v]) => String(v || '').trim() !== '')
            .map(([idCampo, v]) => {
              const def = this.db.campos_formulario.find(c => c.id_campo === idCampo);
              return {
                id_campo: idCampo,
                label: def?.label || idCampo,
                valor: String(v || '').trim()
              };
            })
      };
      this.archiveProtocolCards([cardToArchive]);
    } catch {
      // não interrompe o fluxo de confirmação do agendamento
    }

    saveDriveConfig({ syncStatus: 'synced', lastSyncTimestamp: Date.now() });

    const agdCloud = this.db.agendamentos.find(a => a.protocolo === res.data.protocolo);
    const evCloud = this.db.eventos.find(
      e => e.id_evento === agdCloud?.id_evento || e.slug === payloadLimpo.slug_evento
    );
    const leadCloud =
      this.db.leads.find(l => l.id_lead === agdCloud?.id_lead) ||
      ({
        id_lead: agdCloud?.id_lead || 'CLOUD',
        nome: payloadLimpo.nome,
        whatsapp: normalizarWhatsApp(payloadLimpo.whatsapp),
        email: payloadLimpo.email || '',
        origem_primeiro_evento: evCloud?.id_evento || '',
        total_agendamentos: 1,
        data_ultimo_agendamento: res.data.data,
        responsavel_id: 'USR-001',
        criado_em: new Date().toISOString(),
        atualizado_em: new Date().toISOString()
      } as LeadEntity);

    triggerBookingConfirmedWhatsApp({
      agendamento: agdCloud || {
        id_agendamento: res.data.protocolo,
        protocolo: res.data.protocolo,
        id_evento: evCloud?.id_evento || '',
        id_lead: leadCloud.id_lead,
        data_agendamento: normalizarDataIso(res.data.data) || res.data.data,
        hora_inicio: normalizarHoraHHMM(res.data.hora_inicio) || res.data.hora_inicio,
        hora_fim: normalizarHoraHHMM(res.data.hora_fim) || res.data.hora_fim,
        status: 'CONFIRMADO',
        criado_em: new Date().toISOString()
      },
      lead: leadCloud,
      evento: evCloud
    }).catch(() => {});

    return res.data;
  }

  // --- Atualização de Status do Agendamento (Admin: Realizado / Cancelado / Não Compareceu) ---
  public updateAgendamentoStatus(
    idAgendamento: string,
    novoStatus: AgendamentoEntity['status'],
    motivo?: string
  ) {
    if (novoStatus === 'CANCELADO') {
      this.adminCancelAgendamento(idAgendamento, motivo || 'Cancelado administrativamente');
      return;
    }

    const agd = this.db.agendamentos.find(a => a.id_agendamento === idAgendamento);
    if (!agd) return;

    const statusAnterior = agd.status;
    agd.status = novoStatus;
    agd.motivo_cancelamento = undefined;
    agd.cancelado_em = undefined;

    if (statusAnterior === 'CANCELADO') {
      const nowIso = new Date().toISOString();
      const targetStage: EstagioCrm = novoStatus === 'REALIZADO' ? 'REUNIAO' : 'ENTRADA';
      const crmCards = this.db.crm.filter(
        c => c.id_agendamento_origem === agd.id_agendamento && c.estagio === 'CANCELADO'
      );
      for (const crmCard of crmCards) {
        crmCard.estagio = targetStage;
        crmCard.atualizado_em = nowIso;
        this.db.historico_crm.unshift({
          id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
          id_oportunidade: crmCard.id_oportunidade,
          tipo: 'MUDANCA_ESTAGIO',
          estagio_anterior: 'CANCELADO',
          estagio_novo: targetStage,
          descricao: `Agendamento ${agd.protocolo} reativado para ${novoStatus}.`,
          usuario_id: 'ADMIN',
          criado_em: nowIso
        });
      }
    }

    this.log('INFO', 'BOOKING_STATUS_UPDATED', `Agendamento ${agd.protocolo} marcado como ${novoStatus}.`);
    this.salvarAndFlush(this.db);

    if (novoStatus === 'NO_SHOW' && statusAnterior !== 'NO_SHOW') {
      const leadNs = this.db.leads.find(l => l.id_lead === agd.id_lead);
      const evNs = this.db.eventos.find(e => e.id_evento === agd.id_evento);
      triggerBookingNoShowWhatsApp({ agendamento: agd, lead: leadNs, evento: evNs }).catch(() => {});
    }
  }

  public adminCancelAgendamento(
    idAgendamento: string,
    motivo: string = 'Cancelado pelo operador para permitir novo agendamento',
    usuarioId: string = 'ADMIN'
  ): AgendamentoEntity | null {
    const agd = this.db.agendamentos.find(a => a.id_agendamento === idAgendamento);
    if (!agd) return null;

    const nowIso = new Date().toISOString();
    agd.status = 'CANCELADO';
    agd.motivo_cancelamento = motivo;
    agd.cancelado_em = nowIso;

    const crmCards = this.db.crm.filter(c => c.id_agendamento_origem === agd.id_agendamento);
    for (const crmCard of crmCards) {
      const prev = crmCard.estagio;
      crmCard.estagio = 'CANCELADO';
      crmCard.atualizado_em = nowIso;
      this.db.historico_crm.unshift({
        id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
        id_oportunidade: crmCard.id_oportunidade,
        tipo: 'MUDANCA_ESTAGIO',
        estagio_anterior: prev,
        estagio_novo: 'CANCELADO',
        descricao: `Agendamento ${agd.protocolo} cancelado pelo operador (${motivo}). Vaga liberada e novo agendamento liberado para o lead.`,
        usuario_id: usuarioId,
        criado_em: nowIso
      });
    }

    const lead = this.db.leads.find(l => l.id_lead === agd.id_lead);
    const evento = this.db.eventos.find(ev => ev.id_evento === agd.id_evento);
    this.adicionarNotificacao(
      'AGENDAMENTO',
      'Agendamento Cancelado (Admin)',
      `${lead?.nome || 'Participante'} teve o agendamento "${evento?.nome || 'Evento'}" (${formatarDataBR(agd.data_agendamento)} às ${agd.hora_inicio}) cancelado. Protocolo: ${agd.protocolo}`
    );
    this.log(
      'INFO',
      'BOOKING_ADMIN_CANCELLED',
      `Agendamento ${agd.protocolo}${lead ? ` (${lead.nome})` : ''} cancelado pelo operador. Novo agendamento liberado.`
    );
    this.salvarAndFlush(this.db);
    triggerBookingCancelledWhatsApp({ agendamento: agd, lead, evento }).catch(() => {});
    return agd;
  }

  public deleteAgendamento(idAgendamento: string): boolean {
    const agd = this.db.agendamentos.find(a => a.id_agendamento === idAgendamento);
    if (!agd) return false;

    this.deletedAgendamentoIds.add(idAgendamento);

    const lead = this.db.leads.find(l => l.id_lead === agd.id_lead);
    if (lead) {
      lead.total_agendamentos = Math.max(0, (Number(lead.total_agendamentos) || 0) - 1);
      lead.atualizado_em = new Date().toISOString();
    }

    this.db.agendamentos = this.db.agendamentos.filter(a => a.id_agendamento !== idAgendamento);
    this.db.respostas = this.db.respostas.filter(r => r.id_agendamento !== idAgendamento);

    for (const crmCard of this.db.crm) {
      if (crmCard.id_agendamento_origem === idAgendamento) {
        crmCard.id_agendamento_origem = undefined;
      }
    }

    this.log(
      'AUDIT',
      'BOOKING_DELETED',
      `Agendamento ${agd.protocolo}${lead ? ` (${lead.nome})` : ''} excluído definitivamente.`
    );
    this.salvarAndFlush(this.db);
    return true;
  }

  public updateAgendamentoDetails(
    idAgendamento: string,
    updates: {
      data_agendamento: string;
      hora_inicio: string;
      hora_fim?: string;
      status: AgendamentoEntity['status'];
      motivo_cancelamento?: string;
    }
  ): AgendamentoEntity | null {
    const agd = this.db.agendamentos.find(a => a.id_agendamento === idAgendamento);
    if (!agd) return null;

    const dataNorm = normalizarDataIso(updates.data_agendamento) || agd.data_agendamento;
    const hiNorm = normalizarHoraHHMM(updates.hora_inicio) || agd.hora_inicio;
    const ev = this.db.eventos.find(e => e.id_evento === agd.id_evento);
    const hfNorm =
      normalizarHoraHHMM(updates.hora_fim || '') ||
      (ev?.duracao_minutos ? this.addMinutesToHHMM(hiNorm, Number(ev.duracao_minutos)) : hiNorm);

    const statusAnterior = agd.status;
    const dataAnterior = agd.data_agendamento;
    const horaAnterior = agd.hora_inicio;
    agd.data_agendamento = dataNorm;
    agd.hora_inicio = hiNorm;
    agd.hora_fim = hfNorm;

    if (updates.status === 'CANCELADO') {
      const nowIso = new Date().toISOString();
      agd.status = 'CANCELADO';
      agd.motivo_cancelamento = updates.motivo_cancelamento || 'Cancelado administrativamente na Agenda';
      agd.cancelado_em = agd.cancelado_em || nowIso;

      const crmCards = this.db.crm.filter(c => c.id_agendamento_origem === agd.id_agendamento);
      for (const crmCard of crmCards) {
        if (crmCard.estagio !== 'CANCELADO') {
          const prev = crmCard.estagio;
          crmCard.estagio = 'CANCELADO';
          crmCard.atualizado_em = nowIso;
          this.db.historico_crm.unshift({
            id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
            id_oportunidade: crmCard.id_oportunidade,
            tipo: 'MUDANCA_ESTAGIO',
            estagio_anterior: prev,
            estagio_novo: 'CANCELADO',
            descricao: `Agendamento ${agd.protocolo} cancelado na edição pela Agenda.`,
            usuario_id: 'ADMIN',
            criado_em: nowIso
          });
        }
      }
    } else {
      agd.status = updates.status;
      agd.motivo_cancelamento = undefined;
      agd.cancelado_em = undefined;

      if (statusAnterior === 'CANCELADO') {
        const nowIso = new Date().toISOString();
        const targetStage: EstagioCrm = updates.status === 'REALIZADO' ? 'REUNIAO' : 'ENTRADA';
        const crmCards = this.db.crm.filter(
          c => c.id_agendamento_origem === agd.id_agendamento && c.estagio === 'CANCELADO'
        );
        for (const crmCard of crmCards) {
          crmCard.estagio = targetStage;
          crmCard.atualizado_em = nowIso;
          this.db.historico_crm.unshift({
            id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
            id_oportunidade: crmCard.id_oportunidade,
            tipo: 'MUDANCA_ESTAGIO',
            estagio_anterior: 'CANCELADO',
            estagio_novo: targetStage,
            descricao: `Agendamento ${agd.protocolo} atualizado para ${updates.status} pela Agenda.`,
            usuario_id: 'ADMIN',
            criado_em: nowIso
          });
        }
      }
    }

    this.log(
      'INFO',
      'BOOKING_EDITED',
      `Agendamento ${agd.protocolo} atualizado para ${formatarDataBR(dataNorm)} às ${hiNorm} (${agd.status}).`
    );
    this.salvarAndFlush(this.db);

    const leadEdit = this.db.leads.find(l => l.id_lead === agd.id_lead);
    if (agd.status === 'CANCELADO' && statusAnterior !== 'CANCELADO') {
      triggerBookingCancelledWhatsApp({ agendamento: agd, lead: leadEdit, evento: ev }).catch(() => {});
    } else if (agd.status === 'NO_SHOW' && statusAnterior !== 'NO_SHOW') {
      triggerBookingNoShowWhatsApp({ agendamento: agd, lead: leadEdit, evento: ev }).catch(() => {});
    } else if (agd.status === 'CONFIRMADO' && (dataAnterior !== agd.data_agendamento || horaAnterior !== agd.hora_inicio)) {
      triggerBookingConfirmedWhatsApp({ agendamento: agd, lead: leadEdit, evento: ev, isReschedule: true }).catch(() => {});
    }

    return agd;
  }

  // --- Consulta / Cancelamento / Remarcação pelo Cliente (Autoatendimento por Protocolo) ---
  public findBookingByProtocol(protocolo: string, contatoVerificacao: string) {
    const protClean = protocolo.trim().toUpperCase();
    const contatoClean = contatoVerificacao.trim().toLowerCase();
    const contatoDigits = normalizarWhatsApp(contatoClean);

    const agd = this.db.agendamentos.find(a => a.protocolo.toUpperCase() === protClean);
    if (!agd) {
      throw new Error('Protocolo não encontrado. Verifique o código informado.');
    }

    const lead = this.db.leads.find(l => l.id_lead === agd.id_lead);
    const evento = this.db.eventos.find(e => e.id_evento === agd.id_evento);
    if (!lead || !evento) {
      throw new Error('Dados do agendamento não encontrados.');
    }

    const leadDigits = normalizarWhatsApp(lead.whatsapp);
    const leadEmail = (lead.email || '').trim().toLowerCase();
    const matchZap =
      Boolean(contatoDigits && leadDigits) &&
      (leadDigits === contatoDigits || leadDigits.slice(-8) === contatoDigits.slice(-8));
    const matchEmail = Boolean(contatoClean && leadEmail) && leadEmail === contatoClean;

    if (!matchZap && !matchEmail) {
      throw new Error('WhatsApp ou e-mail não confere com o cadastro deste protocolo.');
    }

    return { agendamento: agd, lead, evento };
  }

  private getBrazilNowDateTime(): { dateIso: string; timeHHMM: string } {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);
    const map: Record<string, string> = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    const hh = map.hour === '24' ? '00' : (map.hour || '00');
    const mm = map.minute || '00';
    return {
      dateIso: `${map.year || '1970'}-${map.month || '01'}-${map.day || '01'}`,
      timeHHMM: `${hh}:${mm}`
    };
  }

  private getWeekdayAbrevFromIso(dataIso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataIso);
    if (!m) return '';
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    const map = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];
    return map[d.getUTCDay()] || '';
  }

  public getLastEventHourForDate(
    idEvento: string | undefined,
    dataAgendamento: string,
    fallbackHora?: string,
    horariosList?: SheetDatabase['horarios']
  ): string {
    const dataNorm = normalizarDataIso(dataAgendamento);
    const fbNorm = normalizarHoraHHMM(fallbackHora || '');
    let maxHora = fbNorm && fbNorm !== 'ALL_DAY' ? fbNorm : '';

    const source = horariosList || this.db.horarios || [];
    if (idEvento && source.length > 0) {
      const ativosEvento = source.filter(h => h && h.id_evento === idEvento && h.ativo !== false);
      const diaAbrev = dataNorm ? this.getWeekdayAbrevFromIso(dataNorm) : '';
      const doDia = diaAbrev
        ? ativosEvento.filter(
            h =>
              !Array.isArray(h.dias_aplicaveis) ||
              h.dias_aplicaveis.length === 0 ||
              h.dias_aplicaveis.map((x: string) => String(x || '').toUpperCase()).includes(diaAbrev)
          )
        : ativosEvento;
      const lista = doDia.length > 0 ? doDia : ativosEvento;
      for (const h of lista) {
        const hf = normalizarHoraHHMM(h.hora_fim || h.hora_inicio || '');
        if (hf && hf !== 'ALL_DAY' && (!maxHora || hf > maxHora)) {
          maxHora = hf;
        }
      }
    }

    return maxHora || '23:59';
  }

  public isAgendamentoDiaExpirado(
    dataAgendamento: string,
    idEvento?: string,
    fallbackHora?: string,
    horariosList?: SheetDatabase['horarios']
  ): boolean {
    const dataNorm = normalizarDataIso(dataAgendamento);
    if (!dataNorm) return false;
    const { dateIso: todayBr, timeHHMM: nowTimeBr } = this.getBrazilNowDateTime();
    if (dataNorm < todayBr) return true;
    if (dataNorm > todayBr) return false;
    const lastHour = this.getLastEventHourForDate(idEvento, dataNorm, fallbackHora, horariosList);
    return nowTimeBr > lastHour;
  }

  private applyExpiredNoShowTransitions(dbObj: SheetDatabase): boolean {
    if (!Array.isArray(dbObj.agendamentos)) return false;
    let mutated = false;
    for (const agd of dbObj.agendamentos) {
      if (!agd || agd.status !== 'CONFIRMADO') continue;
      if (
        this.isAgendamentoDiaExpirado(
          agd.data_agendamento,
          agd.id_evento,
          agd.hora_fim || agd.hora_inicio,
          dbObj.horarios
        )
      ) {
        agd.status = 'NO_SHOW';
        mutated = true;
        const leadExp = dbObj.leads?.find(l => l.id_lead === agd.id_lead);
        const evExp = dbObj.eventos?.find(e => e.id_evento === agd.id_evento);
        if (leadExp?.whatsapp) {
          triggerBookingNoShowWhatsApp({ agendamento: agd, lead: leadExp, evento: evExp }).catch(() => {});
        }
      }
    }
    return mutated;
  }

  public processarExpiracoesNoShow(): boolean {
    const changed = this.applyExpiredNoShowTransitions(this.db);
    if (changed) {
      this.salvar(this.db, true);
    }
    return changed;
  }

  public getCancellationEligibility(
    evento: EventoEntity | undefined,
    data: string,
    horaInicio: string,
    status?: AgendamentoEntity['status']
  ): { allowed: boolean; reason?: string; minHours: number } {
    const minHours = Math.max(0, Number(evento?.horas_antecedencia_cancelamento) || 0);

    if (status === 'CANCELADO') {
      return {
        allowed: false,
        reason: 'Este agendamento já foi cancelado.',
        minHours
      };
    }

    if (status === 'REALIZADO') {
      return {
        allowed: false,
        reason: 'Este atendimento já foi realizado e não pode mais ser cancelado online.',
        minHours
      };
    }

    if (status === 'NO_SHOW') {
      const expirado = this.isAgendamentoDiaExpirado(data, evento?.id_evento, horaInicio);
      return {
        allowed: false,
        reason: expirado
          ? 'Atendimento expirado (Não compareceu). Você já pode remarcar outra data e horário.'
          : 'Não pode mais cancelar. Você poderá remarcar após o encerramento do último horário do evento.',
        minHours
      };
    }

    if (!evento) {
      return { allowed: true, minHours: 0 };
    }

    if (evento.permite_cancelamento === false) {
      return {
        allowed: false,
        reason: 'Este evento não permite cancelamento ou alteração online.',
        minHours
      };
    }

    const dataNorm = normalizarDataIso(data);
    const horaNorm = normalizarHoraHHMM(horaInicio);
    if (dataNorm && horaNorm && horaNorm !== 'ALL_DAY') {
      const targetMs = new Date(`${dataNorm}T${horaNorm}:00`).getTime();
      if (!Number.isNaN(targetMs)) {
        const diffHours = (targetMs - Date.now()) / (1000 * 60 * 60);
        if (diffHours < 0) {
          return {
            allowed: false,
            reason:
              'Não pode mais cancelar: o horário deste atendimento já passou. Você poderá remarcar após o encerramento do último horário do evento.',
            minHours
          };
        }
        if (minHours > 0 && diffHours < minHours) {
          return {
            allowed: false,
            reason: `Não pode mais cancelar: o prazo limite de ${minHours}h de antecedência já foi ultrapassado. Você poderá remarcar após o encerramento do último horário do evento.`,
            minHours
          };
        }
      }
    }

    return { allowed: true, minHours };
  }

  private assertCancellationWindow(
    evento: EventoEntity,
    data: string,
    horaInicio: string,
    status?: AgendamentoEntity['status']
  ) {
    const check = this.getCancellationEligibility(evento, data, horaInicio, status);
    if (!check.allowed) {
      throw new Error(check.reason || 'Cancelamento não permitido para este agendamento.');
    }
  }

  public async cancelBookingByProtocol(
    protocolo: string,
    contatoVerificacao: string,
    motivo: string = 'Cancelado pelo cliente na página pública'
  ): Promise<AgendamentoEntity> {
    const { agendamento, evento } = this.findBookingByProtocol(protocolo, contatoVerificacao);
    if (agendamento.status === 'CANCELADO') {
      throw new Error('Este agendamento já foi cancelado.');
    }
    this.assertCancellationWindow(evento, agendamento.data_agendamento, agendamento.hora_inicio, agendamento.status);

    if (isCloudActive()) {
      const cfg = getDriveConfig();
      const res = await executeDriveRequest<{ data: AgendamentoEntity; database?: SheetDatabase }>({
        targetUrl: cfg.webappUrl || undefined,
        action: 'CANCEL_BOOKING',
        data: { protocolo, contato: contatoVerificacao, motivo },
        apiToken: cfg.apiToken
      });
      if (res.database && Array.isArray(res.database.eventos)) {
        this.replaceDatabase(res.database);
        const leadC = this.db.leads.find(l => l.id_lead === agendamento.id_lead);
        triggerBookingCancelledWhatsApp({ agendamento: res.data || agendamento, lead: leadC, evento }).catch(() => {});
        return res.data;
      }

      const nowIsoCloudFallback = new Date().toISOString();
      agendamento.status = 'CANCELADO';
      agendamento.motivo_cancelamento = res.data?.motivo_cancelamento || motivo;
      agendamento.cancelado_em = res.data?.cancelado_em || nowIsoCloudFallback;

      const crmCardsFallback = this.db.crm.filter(c => c.id_agendamento_origem === agendamento.id_agendamento);
      for (const crmCard of crmCardsFallback) {
        const prev = crmCard.estagio;
        crmCard.estagio = 'CANCELADO';
        crmCard.atualizado_em = nowIsoCloudFallback;
        this.db.historico_crm.unshift({
          id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
          id_oportunidade: crmCard.id_oportunidade,
          tipo: 'MUDANCA_ESTAGIO',
          estagio_anterior: prev,
          estagio_novo: 'CANCELADO',
          descricao: `Cancelamento online pelo cliente (${agendamento.protocolo}): ${motivo}`,
          usuario_id: 'CLIENTE',
          criado_em: nowIsoCloudFallback
        });
      }
      this.salvar(this.db, true);
      return res.data || agendamento;
    }

    const nowIso = new Date().toISOString();
    agendamento.status = 'CANCELADO';
    agendamento.motivo_cancelamento = motivo;
    agendamento.cancelado_em = nowIso;

    const crmCard = this.db.crm.find(c => c.id_agendamento_origem === agendamento.id_agendamento);
    if (crmCard) {
      const prev = crmCard.estagio;
      crmCard.estagio = 'CANCELADO';
      crmCard.atualizado_em = nowIso;
      this.db.historico_crm.unshift({
        id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
        id_oportunidade: crmCard.id_oportunidade,
        tipo: 'MUDANCA_ESTAGIO',
        estagio_anterior: prev,
        estagio_novo: 'CANCELADO',
        descricao: `Cancelamento online pelo cliente (${agendamento.protocolo}): ${motivo}`,
        usuario_id: 'CLIENTE',
        criado_em: nowIso
      });
    }

    const leadCancel = this.db.leads.find(l => l.id_lead === agendamento.id_lead);
    this.adicionarNotificacao(
      'AGENDAMENTO',
      'Agendamento Cancelado pelo Cliente',
      `${leadCancel?.nome || 'Participante'} cancelou "${evento.nome}" de ${formatarDataBR(agendamento.data_agendamento)} às ${agendamento.hora_inicio} (Protocolo: ${agendamento.protocolo})`,
      true
    );
    this.log('INFO', 'BOOKING_CANCELLED', `Protocolo ${agendamento.protocolo} cancelado pelo cliente.`);
    this.salvar(this.db);
    triggerBookingCancelledWhatsApp({ agendamento, lead: leadCancel, evento }).catch(() => {});
    return agendamento;
  }

  public async rescheduleBookingByProtocol(
    protocolo: string,
    contatoVerificacao: string,
    novaData: string,
    novaHoraInicio: string,
    novaHoraFim: string
  ): Promise<AgendamentoEntity> {
    const novaDataNorm = normalizarDataIso(novaData) || novaData;
    const novaHoraInicioNorm = normalizarHoraHHMM(novaHoraInicio) || novaHoraInicio;
    const novaHoraFimNorm = normalizarHoraHHMM(novaHoraFim) || novaHoraFim || novaHoraInicioNorm;

    this.processarExpiracoesNoShow();
    const { agendamento, evento } = this.findBookingByProtocol(protocolo, contatoVerificacao);
    if (agendamento.status === 'CANCELADO') {
      throw new Error('Não é possível remarcar um agendamento cancelado. Faça um novo agendamento.');
    }
    const isExpiredNoShow =
      agendamento.status === 'NO_SHOW' &&
      this.isAgendamentoDiaExpirado(
        agendamento.data_agendamento,
        agendamento.id_evento,
        agendamento.hora_fim || agendamento.hora_inicio
      );
    if (!isExpiredNoShow) {
      this.assertCancellationWindow(evento, agendamento.data_agendamento, agendamento.hora_inicio, agendamento.status);
    }

    if (isCloudActive()) {
      const cfg = getDriveConfig();
      const res = await executeDriveRequest<{ data: AgendamentoEntity; database?: SheetDatabase }>({
        targetUrl: cfg.webappUrl || undefined,
        action: 'RESCHEDULE_BOOKING',
        data: {
          protocolo,
          contato: contatoVerificacao,
          nova_data: novaDataNorm,
          nova_hora_inicio: novaHoraInicioNorm,
          nova_hora_fim: novaHoraFimNorm
        },
        apiToken: cfg.apiToken
      });
      if (res.database && Array.isArray(res.database.eventos)) {
        this.replaceDatabase(res.database);
      }
      const leadRc = this.db.leads.find(l => l.id_lead === agendamento.id_lead);
      triggerBookingConfirmedWhatsApp({
        agendamento: res.data || { ...agendamento, data_agendamento: novaDataNorm, hora_inicio: novaHoraInicioNorm, hora_fim: novaHoraFimNorm, status: 'CONFIRMADO' },
        lead: leadRc,
        evento,
        isReschedule: true
      }).catch(() => {});
      return res.data;
    }

    const slots = this.getDisponibilidade(evento.id_evento, novaDataNorm);
    const targetSlot = slots.find(s => s.hora_inicio === novaHoraInicioNorm);
    if (!targetSlot || !targetSlot.disponivel) {
      throw new Error('O novo horário selecionado não possui mais vagas disponíveis.');
    }

    const oldDate = `${agendamento.data_agendamento} ${agendamento.hora_inicio}`;
    agendamento.data_agendamento = novaDataNorm;
    agendamento.hora_inicio = novaHoraInicioNorm;
    agendamento.hora_fim = novaHoraFimNorm;
    agendamento.status = 'CONFIRMADO';

    const nowReschedIso = new Date().toISOString();
    const faseEventoResched = Math.max(1, Number(evento.fase_atual) || 1);
    const dataBrResched = formatarDataBR(novaDataNorm);
    let isRepickResched = Boolean(isExpiredNoShow || faseEventoResched > 1);

    for (const crmCard of this.db.crm) {
      if (crmCard.id_agendamento_origem !== agendamento.id_agendamento) continue;
      const isFollowCard =
        crmCard.estagio === 'FOLLOW_UP' ||
        (crmCard.estagio === 'FOLLOW_UP_STAND_BY' && crmCard.sub_status !== 'STAND');
      if (isFollowCard) {
        const prevEstagio = crmCard.estagio;
        crmCard.estagio = 'ENTRADA';
        crmCard.sub_status = undefined;
        crmCard.repick = true;
        crmCard.repick_fase = faseEventoResched;
        crmCard.atualizado_em = nowReschedIso;
        isRepickResched = true;
        this.db.historico_crm.unshift({
          id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
          id_oportunidade: crmCard.id_oportunidade,
          tipo: 'MUDANCA_ESTAGIO',
          estagio_anterior: prevEstagio,
          estagio_novo: 'ENTRADA',
          descricao: `Cliente remarcou o agendamento ${agendamento.protocolo} para ${dataBrResched} às ${novaHoraInicioNorm}. Retornou automaticamente de Follow-up para Entrada (${faseEventoResched > 1 ? `Repick · Fase ${faseEventoResched}` : 'Repick'}).`,
          usuario_id: 'SISTEMA',
          criado_em: nowReschedIso
        });
      } else if (isRepickResched) {
        crmCard.repick = true;
        crmCard.repick_fase = faseEventoResched;
        crmCard.atualizado_em = nowReschedIso;
        this.db.historico_crm.unshift({
          id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
          id_oportunidade: crmCard.id_oportunidade,
          tipo: 'NOTA',
          descricao: `Cliente remarcou o agendamento ${agendamento.protocolo} para ${dataBrResched} às ${novaHoraInicioNorm} (${faseEventoResched > 1 ? `Repick · Fase ${faseEventoResched}` : 'Repick'}).`,
          usuario_id: 'SISTEMA',
          criado_em: nowReschedIso
        });
      }
    }

    const repickTag = isRepickResched
      ? ` (${faseEventoResched > 1 ? `Repick · Fase ${faseEventoResched}` : 'Repick'})`
      : '';
    const leadResch = this.db.leads.find(l => l.id_lead === agendamento.id_lead);
    this.adicionarNotificacao(
      'AGENDAMENTO',
      isRepickResched ? 'Repick Remarcado pelo Cliente' : 'Agendamento Remarcado pelo Cliente',
      `${leadResch?.nome || 'Participante'} remarcou "${evento.nome}"${repickTag} para ${dataBrResched} às ${novaHoraInicioNorm} (Protocolo: ${agendamento.protocolo})`,
      true
    );
    this.log('INFO', 'BOOKING_RESCHEDULED', `Protocolo ${agendamento.protocolo} remarcado de ${oldDate} para ${novaDataNorm} ${novaHoraInicioNorm}${repickTag}.`);
    this.salvar(this.db);
    triggerBookingConfirmedWhatsApp({ agendamento, lead: leadResch, evento, isReschedule: true }).catch(() => {});
    return agendamento;
  }

  // --- Operações de Eventos ---
  public async incrementEventoVisita(idOrSlug: string): Promise<number | null> {
    const norm = (idOrSlug || '').trim().toLowerCase();
    if (!norm) return null;
    const evento = this.db.eventos.find(
      e => e.id_evento.toLowerCase() === norm || e.slug.toLowerCase() === norm
    );
    if (!evento) return null;

    evento.visitas = (Number(evento.visitas) || 0) + 1;
    this.notifyListeners();

    if (isCloudActive()) {
      const cfg = getDriveConfig();
      try {
        const res = await executeDriveRequest<{ visitas?: number }>({
          targetUrl: cfg.webappUrl || undefined,
          action: 'INCREMENT_EVENT_VISIT',
          data: { id_evento: evento.id_evento, slug: evento.slug },
          apiToken: cfg.apiToken
        });
        if (typeof res?.visitas === 'number') {
          evento.visitas = res.visitas;
          this.notifyListeners();
          return res.visitas;
        }
      } catch (err) {
        console.warn('Falha ao registrar visita no Google Drive:', err);
      }
    }

    return evento.visitas;
  }

  public saveEvento(evento: EventoEntity, horarios: HorarioEntity[], campos: CampoFormularioEntity[]) {
    const index = this.db.eventos.findIndex(e => e.id_evento === evento.id_evento);
    const nowIso = new Date().toISOString();

    let reabriuAgenda = false;
    if (index >= 0) {
      const existing = this.db.eventos[index];
      const estavaFechado = existing.status !== 'PUBLICADO' || existing.agenda_publica_ativa === false;
      const agoraAberto = evento.status === 'PUBLICADO' && evento.agenda_publica_ativa !== false;
      reabriuAgenda = estavaFechado && agoraAberto;

      this.db.eventos[index] = {
        ...evento,
        visitas: evento.visitas !== undefined ? evento.visitas : (Number(existing.visitas) || 0),
        atualizado_em: nowIso
      };
    } else {
      this.db.eventos.unshift({
        ...evento,
        visitas: Number(evento.visitas) || 0,
        criado_em: nowIso,
        atualizado_em: nowIso
      });
    }

    // Normalizar e atualizar horários do evento
    const fallbackDias =
      Array.isArray(evento.dias_semana) && evento.dias_semana.length > 0
        ? evento.dias_semana
        : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'];
    const sanitizedHorarios: HorarioEntity[] = (horarios || [])
      .map((h) => {
        const hi = normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio;
        const hf = normalizarHoraHHMM(h.hora_fim) || h.hora_fim;
        return {
          ...h,
          id_horario: h.id_horario?.trim() || `SCH-${gerarCodigoAleatorio(4)}`,
          id_evento: evento.id_evento,
          hora_inicio: hi,
          hora_fim: hf,
          capacidade: Math.max(1, Number(h.capacidade) || evento.capacidade_padrao || 1),
          dias_aplicaveis:
            Array.isArray(h.dias_aplicaveis) && h.dias_aplicaveis.length > 0
              ? Array.from(new Set(h.dias_aplicaveis))
              : [...fallbackDias],
          ativo: h.ativo !== false
        };
      })
      .filter((h) => Boolean(h.hora_inicio && h.hora_fim))
      .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));

    this.db.horarios = this.db.horarios.filter(h => h.id_evento !== evento.id_evento);
    this.db.horarios.push(...sanitizedHorarios);

    // Atualizar campos do formulário
    const sanitizedCampos: CampoFormularioEntity[] = (campos || []).map((c, idx) => ({
      ...c,
      id_campo: c.id_campo?.trim() || `FLD-${gerarCodigoAleatorio(4)}`,
      id_evento: evento.id_evento,
      ordem: idx + 1,
      ativo: c.ativo !== false
    }));
    this.db.campos_formulario = this.db.campos_formulario.filter(c => c.id_evento !== evento.id_evento);
    this.db.campos_formulario.push(...sanitizedCampos);

    if (reabriuAgenda) {
      const faseRepick = Math.max(1, Number(evento.fase_atual) || 1);
      const movidosRepick = this.moverFollowUpsParaEntradaRepick(evento.id_evento, faseRepick);
      if (movidosRepick > 0) {
        this.adicionarNotificacao(
          'SISTEMA',
          `Agenda Reaberta (${faseRepick > 1 ? `Repick · Fase ${faseRepick}` : 'Repick'})`,
          `O evento "${evento.nome}" foi reaberto e ${movidosRepick} lead(s) em Follow-up retornaram para Entrada como Repick.`,
          true
        );
      }
    }

    this.log('INFO', 'EVENT_SAVED', `Evento ${evento.nome} (${evento.id_evento}) salvo.`);
    this.salvarAndFlush(this.db);
  }

  public updateEventoPublicConfig(
    idEvento: string,
    updates: Partial<
      Pick<
        EventoEntity,
        'status' | 'agenda_publica_ativa' | 'motivo_indisponivel' | 'mensagem_indisponivel' | 'permitir_lista_espera'
      >
    >
  ): EventoEntity | null {
    const idx = this.db.eventos.findIndex((e) => e.id_evento === idEvento);
    if (idx < 0) return null;

    const current = this.db.eventos[idx];
    const nowIso = new Date().toISOString();
    const updated: EventoEntity = {
      ...current,
      ...updates,
      atualizado_em: nowIso
    };
    this.db.eventos[idx] = updated;

    const estavaFechado = current.status !== 'PUBLICADO' || current.agenda_publica_ativa === false;
    const agoraAberto = updated.status === 'PUBLICADO' && updated.agenda_publica_ativa !== false;
    const faseRepickCfg = Math.max(1, Number(updated.fase_atual) || 1);
    const movedRepick =
      estavaFechado && agoraAberto
        ? this.moverFollowUpsParaEntradaRepick(idEvento, faseRepickCfg)
        : 0;

    if (movedRepick > 0) {
      this.adicionarNotificacao(
        'SISTEMA',
        `Agenda Reaberta (${faseRepickCfg > 1 ? `Repick · Fase ${faseRepickCfg}` : 'Repick'})`,
        `O evento "${updated.nome}" foi reaberto e ${movedRepick} lead(s) em Follow-up retornaram para Entrada como Repick.`,
        true
      );
    }

    this.log('INFO', 'EVENT_PUBLIC_CONFIG_UPDATED', `Configuração pública de "${updated.nome}" atualizada.`);
    if (movedRepick > 0) {
      this.salvarAndFlush(this.db);
    } else {
      this.salvar(this.db);
    }
    return updated;
  }

  private moverFollowUpsParaEntradaRepick(idEvento: string, faseRepick?: number): number {
    const evento = this.db.eventos.find((e) => e.id_evento === idEvento);
    const agdIdsDoEvento = new Set<string>();
    const leadIdsNoEvento = new Set<string>();

    for (const agd of this.db.agendamentos) {
      if (agd.id_evento === idEvento) {
        agdIdsDoEvento.add(agd.id_agendamento);
        if (agd.id_lead) leadIdsNoEvento.add(agd.id_lead);
      }
    }

    const nowIso = new Date().toISOString();
    const usuarioId = getLoggedInUser()?.id_usuario || 'USR-001';
    const faseNum = Math.max(1, Number(faseRepick ?? evento?.fase_atual) || 1);
    let movedCount = 0;

    for (const card of this.db.crm) {
      const pertenceAoEvento = card.id_agendamento_origem
        ? agdIdsDoEvento.has(card.id_agendamento_origem)
        : leadIdsNoEvento.has(card.id_lead);

      if (!pertenceAoEvento) continue;

      const isFollow =
        card.estagio === 'FOLLOW_UP' ||
        (card.estagio === 'FOLLOW_UP_STAND_BY' && card.sub_status !== 'STAND');

      if (!isFollow) continue;

      const estagioAnt = card.estagio;
      card.estagio = 'ENTRADA';
      card.sub_status = undefined;
      card.repick = true;
      card.repick_fase = faseNum;
      card.atualizado_em = nowIso;
      movedCount += 1;

      this.db.historico_crm.unshift({
        id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
        id_oportunidade: card.id_oportunidade,
        tipo: 'MUDANCA_ESTAGIO',
        estagio_anterior: estagioAnt,
        estagio_novo: 'ENTRADA',
        descricao: `Lead em Follow-up retornou automaticamente para Entrada ao reabrir a agenda (${faseNum > 1 ? `Repick · Fase ${faseNum}` : 'Repick'}).`,
        usuario_id: usuarioId,
        criado_em: nowIso
      });
    }

    if (movedCount > 0) {
      this.log(
        'INFO',
        'CRM_REPICK_RETURN_ENTRADA',
        `${movedCount} lead(s) em Follow-up retornaram para Entrada como Repick ao reabrir "${evento?.nome || idEvento}".`
      );
    }

    return movedCount;
  }

  public createWaitlistLead(payload: WaitlistSubmissionPayload, skipSaveSync: boolean = false): WaitlistSuccessResult {
    const normSlug = (payload.slug_evento || '').trim().toLowerCase();
    const evento = this.db.eventos.find(
      (e) =>
        normSlug &&
        (e.slug.toLowerCase() === normSlug || e.id_evento.toLowerCase() === normSlug)
    );

    if (!evento) {
      throw new Error('Evento não encontrado para cadastro na lista de espera.');
    }

    const nowIso = new Date().toISOString();
    const whatsappNorm = normalizarWhatsApp(payload.whatsapp);
    const emailNorm = (payload.email || '').trim().toLowerCase();
    const localNorm = (payload.local || '').trim();
    const obsTxt = (payload.observacoes || '').trim();
    const motivoRegistro = `[Lista de Espera - ${evento.nome}]${payload.motivo ? ` (${payload.motivo})` : ''}${obsTxt ? ` ${obsTxt}` : ''}`;

    let lead = this.db.leads.find(
      (l) =>
        !l.excluido &&
        ((whatsappNorm && normalizarWhatsApp(l.whatsapp) === whatsappNorm) ||
          (emailNorm && (l.email || '').trim().toLowerCase() === emailNorm))
    );

    let idLead = '';
    if (lead) {
      idLead = lead.id_lead;
      lead.nome = payload.nome.trim() || lead.nome;
      if (localNorm) lead.local = localNorm;
      if (emailNorm && !lead.email) lead.email = emailNorm;
      lead.observacoes = lead.observacoes ? `${lead.observacoes}\n${motivoRegistro}` : motivoRegistro;
      lead.atualizado_em = nowIso;
    } else {
      idLead = `LED-${gerarCodigoAleatorio(6)}`;
      const novoLead: LeadEntity = {
        id_lead: idLead,
        nome: payload.nome.trim(),
        whatsapp: whatsappNorm,
        email: emailNorm,
        local: localNorm || undefined,
        status_cliente: 'LEAD',
        origem_primeiro_evento: evento.id_evento,
        total_agendamentos: 0,
        data_ultimo_agendamento: nowIso,
        responsavel_id: evento.responsavel_id || 'USR-001',
        observacoes: motivoRegistro,
        criado_em: nowIso,
        atualizado_em: nowIso
      };
      this.db.leads.unshift(novoLead);
    }

    const idOportunidade = `CRM-${gerarCodigoAleatorio(6)}`;
    const custosResumo = getEventoCustosResumo(evento);
    const valorMensal = custosResumo.valorMensal;
    const parcelas = custosResumo.parcelas;
    const valorProduto = custosResumo.valorFinal;
    const nomeProduto = (evento.produto_nome || '').trim();

    this.db.crm.unshift({
      id_oportunidade: idOportunidade,
      id_lead: idLead,
      titulo: payload.nome.trim(),
      produto_nome: nomeProduto || evento.nome,
      produto_valor_mensal: valorMensal > 0 ? valorMensal : undefined,
      produto_parcelas: valorMensal > 0 ? parcelas : undefined,
      produto_matricula_isenta: custosResumo.matriculaIsenta,
      produto_matricula_valor: custosResumo.matriculaValor,
      produto_outros_custos: custosResumo.outrosCustos.length > 0 ? custosResumo.outrosCustos : undefined,
      estagio: 'FOLLOW_UP_STAND_BY',
      sub_status: 'FOLLOW',
      valor_estimado: valorProduto,
      valor_fechado: 0,
      responsavel_id: evento.responsavel_id || 'USR-001',
      data_proximo_followup: nowIso.slice(0, 10),
      ordem_coluna: 1,
      criado_em: nowIso,
      atualizado_em: nowIso
    });

    this.db.historico_crm.unshift({
      id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
      id_oportunidade: idOportunidade,
      tipo: 'MUDANCA_ESTAGIO',
      estagio_novo: 'FOLLOW_UP_STAND_BY',
      descricao: `Lead cadastrado na lista de espera do evento "${evento.nome}" para contato quando a agenda reabrir.${obsTxt ? ` Obs: ${obsTxt}` : ''}`,
      usuario_id: 'SISTEMA',
      criado_em: nowIso
    });

    this.adicionarNotificacao(
      'LEAD',
      'Novo Interessado na Lista de Espera',
      `${payload.nome.trim()} solicitou aviso para quando a agenda do evento "${evento.nome}" reabrir.`,
      true
    );

    this.log('INFO', 'WAITLIST_REGISTERED', `${payload.nome.trim()} entrou na lista de espera de ${evento.nome}`);
    this.salvar(this.db, skipSaveSync);

    return {
      id_lead: idLead,
      id_oportunidade_crm: idOportunidade,
      evento_nome: evento.nome,
      mensagem: `Cadastro realizado! Nossa equipe entrará em contato assim que a agenda de "${evento.nome}" estiver disponível.`
    };
  }

  public async createWaitlistWithCloud(payload: WaitlistSubmissionPayload): Promise<WaitlistSuccessResult> {
    const cfg = getDriveConfig();
    if (!isCloudActive()) {
      return this.createWaitlistLead(payload);
    }

    try {
      const res = await executeDriveRequest<{
        status?: string;
        waitlist?: boolean;
        data?: WaitlistSuccessResult;
        database?: SheetDatabase;
      }>({
        targetUrl: cfg.webappUrl || undefined,
        action: 'REGISTER_WAITLIST',
        data: payload,
        apiToken: cfg.apiToken
      });

      if (res?.waitlist && res.data) {
        if (res.database && Array.isArray(res.database.eventos)) {
          this.replaceDatabase(res.database, {
            skipCrmBackfill: this.isPublicRoutePath(),
            isPublicPayload: this.isPublicRoutePath()
          });
        } else {
          try {
            this.createWaitlistLead(payload, true);
          } catch {
            // já gravado na nuvem
          }
        }
        saveDriveConfig({ syncStatus: 'synced', lastSyncTimestamp: Date.now() });
        return res.data;
      }
    } catch (err: any) {
      if (this.isPublicPayloadBlockedFromSave()) {
        throw new Error(err?.message || 'Não foi possível registrar seu interesse na nuvem agora. Tente novamente em instantes.');
      }
      console.warn('Falha ao acionar REGISTER_WAITLIST na nuvem, realizando gravação e sync padrão:', err);
    }

    if (this.isPublicPayloadBlockedFromSave()) {
      throw new Error('Não foi possível confirmar seu cadastro na lista de espera agora. Tente novamente.');
    }
    return this.createWaitlistLead(payload);
  }

  public deleteEvento(idEvento: string) {
    this.db.eventos = this.db.eventos
      .filter(e => e.id_evento !== idEvento)
      .map(e => (e.id_evento_pai === idEvento ? { ...e, id_evento_pai: undefined } : e));
    this.db.horarios = this.db.horarios.filter(h => h.id_evento !== idEvento);
    this.db.campos_formulario = this.db.campos_formulario.filter(c => c.id_evento !== idEvento);
    this.log('INFO', 'EVENT_DELETED', `Evento ${idEvento} excluído.`);
    this.salvar(this.db);
  }

  public getEdicoesDoEvento(idEventoPai: string): EventoEntity[] {
    return (this.db.eventos || [])
      .filter((e) => e.id_evento_pai === idEventoPai)
      .sort((a, b) => (a.numero_edicao ?? 999) - (b.numero_edicao ?? 999));
  }

  public generateUniqueEventSlug(rawSlug: string, ignoreEventoId?: string): string {
    const cleanBase =
      String(rawSlug || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') || `evento-${gerarCodigoAleatorio(4).toLowerCase()}`;

    const existingSlugs = new Set(
      (this.db.eventos || [])
        .filter((e) => e.id_evento !== ignoreEventoId)
        .map((e) => e.slug.toLowerCase())
    );
    if (!existingSlugs.has(cleanBase)) return cleanBase;
    let suffix = 2;
    while (existingSlugs.has(`${cleanBase}-${suffix}`)) {
      suffix += 1;
    }
    return `${cleanBase}-${suffix}`;
  }

  public createEventoEdicao(
    idEventoPai: string,
    opts: {
      nomeEdicao: string;
      nomeCompleto?: string;
      slug?: string;
      localPadrao?: string;
      modo_datas: ModoDatasEvento;
      data_inicio?: string;
      data_fim?: string;
      datas_especificas?: string[];
      dias_semana?: string[];
      publicarAgora?: boolean;
    }
  ): EventoEntity {
    const pai = this.db.eventos.find((e) => e.id_evento === idEventoPai);
    if (!pai) {
      throw new Error('Evento principal não encontrado.');
    }

    const edicoesExistentes = this.getEdicoesDoEvento(idEventoPai);
    const nextNumero = Math.max(0, ...edicoesExistentes.map((e) => e.numero_edicao || 0)) + 1;
    const nomeEdicaoClean = opts.nomeEdicao.trim();
    if (!nomeEdicaoClean) {
      throw new Error('Informe o nome da edição.');
    }

    let novoId = `EVT-${gerarCodigoAleatorio(4)}`;
    while (this.db.eventos.some((e) => e.id_evento === novoId)) {
      novoId = `EVT-${gerarCodigoAleatorio(4)}`;
    }

    const nomeFinal = opts.nomeCompleto?.trim() || `${pai.nome} - ${nomeEdicaoClean}`;
    const slugFinal = this.generateUniqueEventSlug(
      opts.slug?.trim() || `${pai.slug}-${nomeEdicaoClean}`
    );
    const nowIso = new Date().toISOString();

    const isDatasEspecificas = opts.modo_datas === 'DATAS_ESPECIFICAS';
    const isRecorrente =
      opts.modo_datas === 'RECORRENTE' ||
      opts.modo_datas === 'SEMANAL' ||
      opts.modo_datas === 'MENSAL' ||
      opts.modo_datas === 'TOTAL';

    const datasEspClean = isDatasEspecificas
      ? Array.from(new Set((opts.datas_especificas || []).map((d) => normalizarDataIso(d) || d).filter(Boolean))).sort()
      : [];

    const diasFromEspecificas = Array.from(new Set(datasEspClean.map((iso) => obterDiaSemanaAbrev(iso))));
    const diasSemanaFinal = isDatasEspecificas
      ? diasFromEspecificas.length > 0
        ? diasFromEspecificas
        : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM']
      : Array.isArray(opts.dias_semana) && opts.dias_semana.length > 0
      ? [...opts.dias_semana]
      : [...(pai.dias_semana || ['SEG', 'TER', 'QUA', 'QUI', 'SEX'])];

    // Clonar opções de local herdando 100% do evento pai e destacando o local padrão da edição se informado
    const baseLocalOpcoes = Array.isArray(pai.local_opcoes) ? [...pai.local_opcoes] : [];
    const localPadraoClean = (opts.localPadrao || '').trim();
    let localOpcoesFinal = baseLocalOpcoes;
    if (localPadraoClean) {
      const semDuplicado = baseLocalOpcoes.filter(
        (l) => l.toLowerCase() !== localPadraoClean.toLowerCase()
      );
      localOpcoesFinal = [localPadraoClean, ...semDuplicado];
    }

    const publicarAgora = opts.publicarAgora !== false;

    const novaEdicao: EventoEntity = {
      ...pai,
      id_evento: novoId,
      slug: slugFinal,
      nome: nomeFinal,
      id_evento_pai: pai.id_evento,
      nome_edicao: nomeEdicaoClean,
      numero_edicao: nextNumero,
      fase_atual: 1,
      fase_rotulo: undefined,
      fases_historico: [],
      local_opcoes: localOpcoesFinal,
      modo_datas: opts.modo_datas,
      recorrencia_ativa: isRecorrente,
      datas_especificas: datasEspClean,
      data_inicio: isDatasEspecificas
        ? datasEspClean[0] || opts.data_inicio || nowIso.slice(0, 10)
        : normalizarDataIso(opts.data_inicio || '') || opts.data_inicio || pai.data_inicio || nowIso.slice(0, 10),
      data_fim: isRecorrente
        ? ''
        : isDatasEspecificas
        ? datasEspClean[datasEspClean.length - 1] || opts.data_fim || ''
        : normalizarDataIso(opts.data_fim || '') || opts.data_fim || pai.data_fim || '',
      dias_semana: diasSemanaFinal,
      status: publicarAgora ? 'PUBLICADO' : 'RASCUNHO',
      agenda_publica_ativa: publicarAgora,
      motivo_indisponivel: undefined,
      mensagem_indisponivel: undefined,
      visitas: 0,
      criado_em: nowIso,
      atualizado_em: nowIso
    };

    // Clonar 100% dos horários do pai garantindo cobertura dos dias escolhidos nesta edição
    const parentHorarios = this.db.horarios.filter((h) => h.id_evento === pai.id_evento);
    const missingDaysForSlots = diasSemanaFinal.filter(
      (dia) => !parentHorarios.some((h) => h.ativo && (!Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.includes(dia)))
    );

    const novosHorarios: HorarioEntity[] = parentHorarios.map((h) => {
      const baseDias = Array.isArray(h.dias_aplicaveis) ? [...h.dias_aplicaveis] : [...diasSemanaFinal];
      const mergedDias =
        missingDaysForSlots.length > 0
          ? Array.from(new Set([...baseDias, ...missingDaysForSlots]))
          : baseDias;
      return {
        ...h,
        id_horario: `SCH-${gerarCodigoAleatorio(4)}`,
        id_evento: novoId,
        dias_aplicaveis: mergedDias
      };
    });

    // Clonar 100% dos campos do formulário do pai
    const novosCampos: CampoFormularioEntity[] = this.db.campos_formulario
      .filter((c) => c.id_evento === pai.id_evento)
      .map((c) => ({
        ...c,
        id_campo: `FLD-${gerarCodigoAleatorio(4)}`,
        id_evento: novoId,
        opcoes: Array.isArray(c.opcoes) ? [...c.opcoes] : undefined
      }));

    const paiIdx = this.db.eventos.findIndex((e) => e.id_evento === pai.id_evento);
    if (paiIdx >= 0) {
      // Insere logo após o pai / última edição do mesmo grupo
      const lastChildIdx = this.db.eventos.reduce(
        (acc, e, idx) => (e.id_evento_pai === pai.id_evento ? idx : acc),
        paiIdx
      );
      this.db.eventos.splice(lastChildIdx + 1, 0, novaEdicao);
    } else {
      this.db.eventos.unshift(novaEdicao);
    }

    this.db.horarios.push(...novosHorarios);
    this.db.campos_formulario.push(...novosCampos);

    this.log('INFO', 'EDITION_CREATED', `Edição "${nomeFinal}" (${novoId}) criada a partir de ${pai.id_evento}.`);
    this.salvar(this.db);
    return novaEdicao;
  }

  public reativarEventoNovaFase(
    idEvento: string,
    opts: {
      rotulo?: string;
      modo_datas: ModoDatasEvento;
      data_inicio?: string;
      data_fim?: string;
      datas_especificas?: string[];
      dias_semana?: string[];
      duracao_minutos?: number;
      horarios?: HorarioEntity[];
      campos_formulario?: CampoFormularioEntity[];
      editarFaseAtual?: boolean;
    }
  ): EventoEntity | null {
    const idx = this.db.eventos.findIndex((e) => e.id_evento === idEvento);
    if (idx < 0) return null;

    const atual = this.db.eventos[idx];
    const nowIso = new Date().toISOString();
    const faseAtual = Math.max(1, Number(atual.fase_atual) || 1);
    const isEdicaoFaseAtual = Boolean(opts.editarFaseAtual);
    const totalAgdFase = this.db.agendamentos.filter(
      (a) =>
        a.id_evento === idEvento &&
        a.status !== 'CANCELADO' &&
        Math.max(1, Number(a.fase_numero) || 1) === faseAtual
    ).length;

    const historicoItem: EventoFaseHistorico = {
      fase: faseAtual,
      rotulo: atual.fase_rotulo || undefined,
      modo_datas: atual.modo_datas,
      data_inicio: atual.data_inicio,
      data_fim: atual.data_fim,
      datas_especificas: Array.isArray(atual.datas_especificas)
        ? [...atual.datas_especificas]
        : undefined,
      dias_semana: Array.isArray(atual.dias_semana) ? [...atual.dias_semana] : [],
      encerrada_em: nowIso,
      total_agendamentos: totalAgdFase
    };

    const nextFase = isEdicaoFaseAtual ? faseAtual : faseAtual + 1;
    const isDatasEspecificas = opts.modo_datas === 'DATAS_ESPECIFICAS';
    const isRecorrente =
      opts.modo_datas === 'RECORRENTE' ||
      opts.modo_datas === 'SEMANAL' ||
      opts.modo_datas === 'MENSAL' ||
      opts.modo_datas === 'TOTAL';

    const datasEspClean = isDatasEspecificas
      ? Array.from(new Set((opts.datas_especificas || []).map((d) => normalizarDataIso(d) || d).filter(Boolean))).sort()
      : [];

    const diasFromEspecificas = Array.from(new Set(datasEspClean.map((iso) => obterDiaSemanaAbrev(iso))));
    const diasSemanaFinal = isDatasEspecificas
      ? diasFromEspecificas.length > 0
        ? diasFromEspecificas
        : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM']
      : Array.isArray(opts.dias_semana) && opts.dias_semana.length > 0
      ? [...opts.dias_semana]
      : [...(atual.dias_semana || ['SEG', 'TER', 'QUA', 'QUI', 'SEX'])];

    // Se o usuário editou os horários no modal de Repick, substitui os horários do evento
    if (Array.isArray(opts.horarios)) {
      const sanitizedHorarios: HorarioEntity[] = opts.horarios
        .map((h) => {
          const hi = normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio;
          const hf = normalizarHoraHHMM(h.hora_fim) || h.hora_fim;
          return {
            id_horario: h.id_horario?.trim() || `SCH-${gerarCodigoAleatorio(4)}`,
            id_evento: idEvento,
            hora_inicio: hi,
            hora_fim: hf,
            capacidade: Math.max(1, Number(h.capacidade) || atual.capacidade_padrao || 1),
            dias_aplicaveis:
              Array.isArray(h.dias_aplicaveis) && h.dias_aplicaveis.length > 0
                ? Array.from(new Set(h.dias_aplicaveis))
                : [...diasSemanaFinal],
            ativo: h.ativo !== false
          };
        })
        .filter((h) => Boolean(h.hora_inicio && h.hora_fim))
        .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));

      this.db.horarios = [
        ...this.db.horarios.filter((h) => h.id_evento !== idEvento),
        ...sanitizedHorarios
      ];
    }

    // Se o usuário editou o questionário durante o Repick / edição de etapa, atualiza os campos
    if (Array.isArray(opts.campos_formulario)) {
      const sanitizedCampos: CampoFormularioEntity[] = opts.campos_formulario.map((c, cIdx) => ({
        ...c,
        id_campo: c.id_campo?.trim() || `FLD-${gerarCodigoAleatorio(4)}`,
        id_evento: idEvento,
        obrigatorio: Boolean(c.obrigatorio) || /\*\s*$/.test(String(c.label || '').trim()),
        ordem: cIdx + 1,
        ativo: c.ativo !== false
      }));
      this.db.campos_formulario = [
        ...this.db.campos_formulario.filter((c) => c.id_evento !== idEvento),
        ...sanitizedCampos
      ];
    }

    // Garante que os horários ativos cubram os dias escolhidos para a fase
    const eventHorarios = this.db.horarios.filter((h) => h.id_evento === idEvento && h.ativo);
    const missingDays = diasSemanaFinal.filter(
      (dia) => !eventHorarios.some((h) => !Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.includes(dia))
    );
    if (missingDays.length > 0) {
      for (const h of eventHorarios) {
        if (Array.isArray(h.dias_aplicaveis)) {
          h.dias_aplicaveis = Array.from(new Set([...h.dias_aplicaveis, ...missingDays]));
        }
      }
    }

    const historicoFinal = isEdicaoFaseAtual
      ? Array.isArray(atual.fases_historico)
        ? [...atual.fases_historico]
        : []
      : [...(Array.isArray(atual.fases_historico) ? atual.fases_historico : []), historicoItem];

    const atualizado: EventoEntity = {
      ...atual,
      fase_atual: nextFase,
      fase_rotulo: opts.rotulo?.trim() || undefined,
      fases_historico: historicoFinal,
      modo_datas: opts.modo_datas,
      recorrencia_ativa: isRecorrente,
      datas_especificas: datasEspClean,
      data_inicio: isDatasEspecificas
        ? datasEspClean[0] || opts.data_inicio || nowIso.slice(0, 10)
        : normalizarDataIso(opts.data_inicio || '') || opts.data_inicio || atual.data_inicio || nowIso.slice(0, 10),
      data_fim: isRecorrente
        ? ''
        : isDatasEspecificas
        ? datasEspClean[datasEspClean.length - 1] || opts.data_fim || ''
        : normalizarDataIso(opts.data_fim || '') || opts.data_fim || '',
      dias_semana: diasSemanaFinal,
      duracao_minutos:
        typeof opts.duracao_minutos === 'number' && opts.duracao_minutos >= 5
          ? opts.duracao_minutos
          : atual.duracao_minutos,
      status: isEdicaoFaseAtual ? atual.status : 'PUBLICADO',
      agenda_publica_ativa: isEdicaoFaseAtual ? atual.agenda_publica_ativa : true,
      motivo_indisponivel: isEdicaoFaseAtual ? atual.motivo_indisponivel : undefined,
      mensagem_indisponivel: isEdicaoFaseAtual ? atual.mensagem_indisponivel : undefined,
      atualizado_em: nowIso
    };

    this.db.eventos[idx] = atualizado;
    if (isEdicaoFaseAtual) {
      this.log('INFO', 'EVENT_PHASE_UPDATED', `Etapa vigente (Fase ${nextFase}) do evento ${idEvento} atualizada.`);
    } else {
      const movidosRepick = this.moverFollowUpsParaEntradaRepick(idEvento, nextFase);
      const sufixoFollow =
        movidosRepick > 0
          ? ` ${movidosRepick} lead(s) em Follow-up retornaram para Entrada como Repick.`
          : '';
      this.adicionarNotificacao(
        'SISTEMA',
        `Fase ${nextFase} (Repick) Ativada`,
        `O evento "${atualizado.nome}" foi reativado na Fase ${nextFase}${atualizado.fase_rotulo ? ` (${atualizado.fase_rotulo})` : ''} com novas datas.${sufixoFollow}`,
        false
      );
      this.log('INFO', 'EVENT_REPICK_PHASE', `Evento ${idEvento} reativado para Fase ${nextFase}.`);
    }
    this.salvarAndFlush(this.db);
    return atualizado;
  }

  public duplicateEvento(idEvento: string): EventoEntity | null {
    const original = this.db.eventos.find(e => e.id_evento === idEvento);
    if (!original) return null;

    const novoId = `EVT-${gerarCodigoAleatorio(4)}`;
    const novoSlug = this.generateUniqueEventSlug(`${original.slug}-copia`);
    const nowIso = new Date().toISOString();

    const novoEvento: EventoEntity = {
      ...original,
      id_evento: novoId,
      slug: novoSlug,
      nome: `${original.nome} (Cópia)`,
      id_evento_pai: undefined,
      nome_edicao: undefined,
      numero_edicao: undefined,
      fase_atual: 1,
      fase_rotulo: undefined,
      fases_historico: [],
      status: 'RASCUNHO',
      visitas: 0,
      criado_em: nowIso,
      atualizado_em: nowIso
    };

    // Duplicar horários
    const novosHorarios = this.db.horarios
      .filter(h => h.id_evento === idEvento)
      .map(h => ({
        ...h,
        id_horario: `SCH-${gerarCodigoAleatorio(4)}`,
        id_evento: novoId
      }));

    // Duplicar campos
    const novosCampos = this.db.campos_formulario
      .filter(c => c.id_evento === idEvento)
      .map(c => ({
        ...c,
        id_campo: `FLD-${gerarCodigoAleatorio(4)}`,
        id_evento: novoId
      }));

    this.db.eventos.unshift(novoEvento);
    this.db.horarios.push(...novosHorarios);
    this.db.campos_formulario.push(...novosCampos);

    this.log('INFO', 'EVENT_DUPLICATED', `Evento ${idEvento} duplicado para ${novoId}`);
    this.salvar(this.db);
    return novoEvento;
  }

  // --- Operações de Bloqueio ---
  public toggleSlotBlock(idEvento: string, data: string, horaInicio: string, motivo?: string) {
    const dataNorm = normalizarDataIso(data) || data;
    const horaNorm = horaInicio === 'ALL_DAY' ? 'ALL_DAY' : (normalizarHoraHHMM(horaInicio) || horaInicio);

    const existingIndex = this.db.bloqueios.findIndex(
      b => (b.id_evento === idEvento || b.id_evento === '*') &&
           (normalizarDataIso(b.data) || b.data) === dataNorm &&
           (b.hora_inicio === 'ALL_DAY' ? 'ALL_DAY' : (normalizarHoraHHMM(b.hora_inicio) || b.hora_inicio)) === horaNorm
    );

    if (existingIndex >= 0) {
      this.db.bloqueios.splice(existingIndex, 1);
      this.log('INFO', 'BLOCK_REMOVED', `Bloqueio removido para ${dataNorm} às ${horaNorm}`);
    } else {
      this.db.bloqueios.push({
        id_bloqueio: `BLK-${gerarCodigoAleatorio(6)}`,
        id_evento: idEvento,
        data: dataNorm,
        hora_inicio: horaNorm,
        hora_fim: horaNorm,
        motivo: motivo || 'Bloqueio administrativo',
        criado_por: 'USR-001',
        criado_em: new Date().toISOString()
      });
      this.log('INFO', 'BLOCK_ADDED', `Bloqueio adicionado para ${dataNorm} às ${horaNorm}`);
    }
    this.salvar(this.db);
  }

  public saveBloqueio(bloqueio: {
    id_bloqueio?: string;
    id_evento: string;
    data: string;
    hora_inicio: string;
    hora_fim?: string;
    motivo?: string;
    criado_por?: string;
  }): BloqueioEntity {
    const dataNorm = normalizarDataIso(bloqueio.data) || bloqueio.data;
    const horaNorm =
      bloqueio.hora_inicio === 'ALL_DAY'
        ? 'ALL_DAY'
        : normalizarHoraHHMM(bloqueio.hora_inicio) || bloqueio.hora_inicio;
    const horaFimNorm =
      horaNorm === 'ALL_DAY'
        ? 'ALL_DAY'
        : normalizarHoraHHMM(bloqueio.hora_fim || '') || horaNorm;
    const nowIso = new Date().toISOString();

    if (bloqueio.id_bloqueio) {
      const idx = this.db.bloqueios.findIndex(b => b.id_bloqueio === bloqueio.id_bloqueio);
      if (idx >= 0) {
        const updated: BloqueioEntity = {
          ...this.db.bloqueios[idx],
          id_evento: bloqueio.id_evento || '*',
          data: dataNorm,
          hora_inicio: horaNorm,
          hora_fim: horaFimNorm,
          motivo: bloqueio.motivo?.trim() || 'Bloqueio administrativo'
        };
        this.db.bloqueios[idx] = updated;
        this.log('INFO', 'BLOCK_UPDATED', `Bloqueio ${updated.id_bloqueio} atualizado para ${dataNorm} (${horaNorm}).`);
        this.salvar(this.db);
        return updated;
      }
    }

    const created: BloqueioEntity = {
      id_bloqueio: `BLK-${gerarCodigoAleatorio(6)}`,
      id_evento: bloqueio.id_evento || '*',
      data: dataNorm,
      hora_inicio: horaNorm,
      hora_fim: horaFimNorm,
      motivo: bloqueio.motivo?.trim() || 'Bloqueio administrativo',
      criado_por: bloqueio.criado_por || getLoggedInUser().id_usuario || 'USR-001',
      criado_em: nowIso
    };
    this.db.bloqueios.unshift(created);
    this.log('INFO', 'BLOCK_ADDED', `Bloqueio ${created.id_bloqueio} criado para ${dataNorm} (${horaNorm}).`);
    this.salvar(this.db);
    return created;
  }

  public deleteBloqueio(idBloqueio: string): boolean {
    const existing = this.db.bloqueios.find(b => b.id_bloqueio === idBloqueio);
    if (!existing) return false;
    this.db.bloqueios = this.db.bloqueios.filter(b => b.id_bloqueio !== idBloqueio);
    this.log('INFO', 'BLOCK_REMOVED', `Bloqueio ${idBloqueio} (${existing.data} · ${existing.hora_inicio}) removido.`);
    this.salvar(this.db);
    return true;
  }

  // --- Operações de CRM Kanban ---
  private syncLeadClientStatusFromCrm(idLead: string, estagioAnterior?: EstagioCrm, novoEstagio?: EstagioCrm) {
    const lead = this.db.leads.find(l => l.id_lead === idLead);
    if (!lead) return;
    const temCompraGanha = this.db.crm.some(c => c.id_lead === idLead && c.estagio === 'GANHO');
    if (temCompraGanha || novoEstagio === 'GANHO') {
      if (lead.status_cliente !== 'CLIENTE') {
        lead.status_cliente = 'CLIENTE';
        lead.atualizado_em = new Date().toISOString();
        this.log('INFO', 'LEAD_CONVERTED_CLIENT', `Lead ${lead.nome} (${idLead}) promovido automaticamente para CLIENTE.`);
      }
    } else if (estagioAnterior === 'GANHO' && novoEstagio) {
      lead.status_cliente = 'LEAD';
      lead.atualizado_em = new Date().toISOString();
    }
  }

  public updateCrmStage(
    idOportunidade: string,
    novoEstagio: EstagioCrm,
    extra?: {
      valorFechado?: number;
      motivoPerda?: string;
      descricao?: string;
      usuarioId?: string;
      pagamentoGanho?: PagamentoGanhoRegistro;
    }
  ) {
    const op = this.db.crm.find(c => c.id_oportunidade === idOportunidade);
    if (!op) return;

    const nowIso = new Date().toISOString();
    const estagioAnt = op.estagio;
    op.estagio = novoEstagio;
    op.atualizado_em = nowIso;

    if (extra?.pagamentoGanho) {
      op.pagamento_ganho = extra.pagamentoGanho;
      op.valor_fechado = extra.pagamentoGanho.total_contrato;
      op.valor_estimado = extra.pagamentoGanho.total_contrato;
      const matItem = extra.pagamentoGanho.itens.find(i => i.tipo === 'MATRICULA');
      const parcItem = extra.pagamentoGanho.itens.find(i => i.tipo === 'PARCELAS');
      const outrosItens = extra.pagamentoGanho.itens.filter(i => i.tipo === 'OUTRO_CUSTO' && !i.isento);
      op.produto_matricula_isenta = Boolean(matItem?.isento) || (matItem?.valor || 0) <= 0;
      op.produto_matricula_valor = matItem && !matItem.isento ? matItem.valor : 0;
      if (parcItem && parcItem.valor_parcela !== undefined && parcItem.parcelas !== undefined) {
        op.produto_valor_mensal = parcItem.valor_parcela;
        op.produto_parcelas = parcItem.parcelas;
      }
      op.produto_outros_custos = outrosItens.map(i => ({
        id: i.id,
        nome: i.nome,
        valor: i.valor
      }));
    } else if (extra?.valorFechado !== undefined) {
      op.valor_fechado = extra.valorFechado;
    }
    if (extra?.motivoPerda) {
      op.motivo_perda = extra.motivoPerda;
    }
    if (novoEstagio === 'GANHO') {
      op.data_fechamento = extra?.pagamentoGanho?.data_pagamento || op.data_fechamento || nowIso.slice(0, 10);
      const leadObj = this.db.leads.find(l => l.id_lead === op.id_lead);
      const valor = extra?.valorFechado !== undefined ? extra.valorFechado : (op.valor_estimado || 0);
      this.adicionarNotificacao(
        'CRM_GANHO',
        'Negócio Fechado (Ganho)!',
        `Oportunidade "${op.titulo}" com ${leadObj?.nome || 'Lead'} fechada por ${valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}!`
      );
    }

    // Quando o card é movido para Cancelado no Kanban, cancela também o agendamento vinculado
    if (novoEstagio === 'CANCELADO' && op.id_agendamento_origem) {
      const agd = this.db.agendamentos.find(a => a.id_agendamento === op.id_agendamento_origem);
      if (agd && agd.status !== 'CANCELADO') {
        agd.status = 'CANCELADO';
        agd.motivo_cancelamento = extra?.descricao || 'Cancelado ao mover para a coluna Cancelado no CRM Kanban';
        agd.cancelado_em = nowIso;
        this.log(
          'INFO',
          'BOOKING_ADMIN_CANCELLED',
          `Agendamento ${agd.protocolo} cancelado automaticamente via coluna Cancelado do CRM.`
        );
      }
    }

    this.syncLeadClientStatusFromCrm(op.id_lead, estagioAnt, novoEstagio);

    this.db.historico_crm.unshift({
      id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
      id_oportunidade: idOportunidade,
      tipo: 'MUDANCA_ESTAGIO',
      estagio_anterior: estagioAnt,
      estagio_novo: novoEstagio,
      descricao: extra?.descricao || `Estágio movido de ${estagioAnt} para ${novoEstagio}`,
      usuario_id: extra?.usuarioId || 'USR-001',
      criado_em: nowIso
    });

    this.log('INFO', 'CRM_STAGE_UPDATED', `Oportunidade ${idOportunidade} movida para ${novoEstagio}`);
    if (novoEstagio === 'CANCELADO') {
      this.salvarAndFlush(this.db);
    } else {
      this.salvar(this.db);
    }
  }

  public saveCrmOpportunity(oportunidade: CrmOportunidadeEntity) {
    const index = this.db.crm.findIndex(c => c.id_oportunidade === oportunidade.id_oportunidade);
    const nowIso = new Date().toISOString();
    const estagioAnt = index >= 0 ? this.db.crm[index].estagio : undefined;

    if (index >= 0) {
      this.db.crm[index] = { ...oportunidade, atualizado_em: nowIso };
    } else {
      this.db.crm.unshift({ ...oportunidade, criado_em: nowIso, atualizado_em: nowIso });
    }

    if (oportunidade.estagio === 'CANCELADO' && oportunidade.id_agendamento_origem) {
      const agd = this.db.agendamentos.find(a => a.id_agendamento === oportunidade.id_agendamento_origem);
      if (agd && agd.status !== 'CANCELADO') {
        agd.status = 'CANCELADO';
        agd.motivo_cancelamento = 'Cancelado via edição do card no CRM';
        agd.cancelado_em = nowIso;
      }
    }

    this.syncLeadClientStatusFromCrm(oportunidade.id_lead, estagioAnt, oportunidade.estagio);
    if (oportunidade.estagio === 'CANCELADO') {
      this.salvarAndFlush(this.db);
    } else {
      this.salvar(this.db);
    }
  }

  public addCrmHistory(idOportunidade: string, tipo: any, descricao: string, usuarioId: string = 'USR-001') {
    this.db.historico_crm.unshift({
      id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
      id_oportunidade: idOportunidade,
      tipo,
      descricao,
      usuario_id: usuarioId,
      criado_em: new Date().toISOString()
    });
    this.salvar(this.db);
  }

  public toggleCardFollowStand(
    idOportunidade: string,
    modoForcado?: 'FOLLOW' | 'STAND',
    motivo?: string
  ): 'FOLLOW' | 'STAND' {
    const op = this.db.crm.find(c => c.id_oportunidade === idOportunidade);
    if (!op) return 'FOLLOW';

    const modoAtual: 'FOLLOW' | 'STAND' = op.sub_status || (op.estagio === 'STAND_BY' ? 'STAND' : 'FOLLOW');
    const proximoModo: 'FOLLOW' | 'STAND' = modoForcado || (modoAtual === 'FOLLOW' ? 'STAND' : 'FOLLOW');
    const mudouModo = proximoModo !== modoAtual;

    op.sub_status = proximoModo;
    const motivoLimpo = motivo !== undefined ? motivo.trim() : undefined;
    if (motivoLimpo !== undefined) {
      if (proximoModo === 'FOLLOW') {
        op.motivo_followup = motivoLimpo || undefined;
      } else {
        op.motivo_standby = motivoLimpo || undefined;
      }
    }
    op.atualizado_em = new Date().toISOString();

    const labelModo = proximoModo === 'FOLLOW' ? '⚡ Follow-up (Amarelo)' : '⏸ Stand By (Cinza)';
    const sufixoMotivo = motivoLimpo ? ` · Motivo: ${motivoLimpo}` : '';
    const descHistorico = mudouModo
      ? `Status do card alternado para ${labelModo}${sufixoMotivo}`
      : `Comentário de ${proximoModo === 'FOLLOW' ? 'Follow-up' : 'Stand By'} atualizado${sufixoMotivo || ' (removido)'}`;

    this.addCrmHistory(
      idOportunidade,
      mudouModo ? 'MUDANCA_ESTAGIO' : 'NOTA',
      descHistorico
    );
    this.salvar(this.db);
    return proximoModo;
  }

  // --- Operações de Lead & Lixeira ---
  private applyLeadUpdateInternal(lead: LeadEntity): LeadEntity | null {
    const index = this.db.leads.findIndex(l => l.id_lead === lead.id_lead);
    if (index < 0) return null;
    const prev = this.db.leads[index];
    const digits = (lead.whatsapp || '').replace(/\D/g, '');
    const whatsappNormalizado = digits.length >= 10 ? normalizarWhatsApp(digits) : (digits || prev.whatsapp);
    const localNorm = (lead.local || '').trim() || undefined;
    const alunoNorm = (lead.aluno_ganhador || '').trim() || undefined;
    const prevLocalNorm = (prev.local || '').trim() || undefined;
    const prevAlunoNorm = (prev.aluno_ganhador || '').trim() || undefined;

    const updatedLead: LeadEntity = {
      ...prev,
      ...lead,
      whatsapp: whatsappNormalizado,
      local: localNorm,
      aluno_ganhador: alunoNorm,
      origem_primeiro_evento:
        lead.origem_primeiro_evento !== undefined
          ? lead.origem_primeiro_evento
          : prev.origem_primeiro_evento,
      responsavel_id: lead.responsavel_id || prev.responsavel_id,
      criado_em: lead.criado_em || prev.criado_em,
      total_agendamentos:
        typeof lead.total_agendamentos === 'number' && lead.total_agendamentos > 0
          ? lead.total_agendamentos
          : prev.total_agendamentos,
      atualizado_em: new Date().toISOString()
    };
    this.db.leads[index] = updatedLead;

    // Atualiza redundância nos agendamentos do lead quando alterado pelo admin
    for (const agd of this.db.agendamentos) {
      if (agd.id_lead === updatedLead.id_lead) {
        if (localNorm) {
          agd.local = localNorm;
        } else if (prevLocalNorm && (agd.local || '').trim() === prevLocalNorm) {
          agd.local = undefined;
        }
        if (alunoNorm) {
          agd.aluno_ganhador = alunoNorm;
        } else if (prevAlunoNorm && (agd.aluno_ganhador || '').trim() === prevAlunoNorm) {
          agd.aluno_ganhador = undefined;
        }
      }
    }
    return updatedLead;
  }

  private applyLeadRespostasInternal(
    idLead: string,
    entries: Array<{ id_agendamento: string; id_campo: string; valor: string }>,
    perBookingLocal?: Record<string, string>
  ): void {
    const agora = new Date().toISOString();
    const isTurmaText = (txt: string) => {
      const n = txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return /\b(turma|serie|ano escolar|classe|sala|turno|periodo|grau)\b/.test(n);
    };
    const isAlunoNomeText = (txt: string) => {
      if (isTurmaText(txt)) return false;
      const n = txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return /(aluno|ganhador|premiado|estudante|filho|crianca)/.test(n);
    };

    for (const entry of entries) {
      const idCampo = (entry.id_campo || '').trim();
      if (!idCampo) continue;
      const idAgd = (entry.id_agendamento || '').trim();
      const valorNorm = (entry.valor || '').trim();

      let existingIdx = this.db.respostas.findIndex(r =>
        idAgd
          ? r.id_campo === idCampo && r.id_agendamento === idAgd
          : r.id_campo === idCampo && r.id_lead === idLead && !r.id_agendamento
      );

      // Reaproveita resposta legada sem id_agendamento caso exista para o mesmo lead/campo
      if (existingIdx < 0 && idAgd) {
        existingIdx = this.db.respostas.findIndex(
          r => r.id_campo === idCampo && r.id_lead === idLead && !r.id_agendamento
        );
      }

      if (valorNorm) {
        if (existingIdx >= 0) {
          this.db.respostas[existingIdx] = {
            ...this.db.respostas[existingIdx],
            id_lead: idLead,
            id_agendamento: idAgd || this.db.respostas[existingIdx].id_agendamento || '',
            valor: valorNorm
          };
        } else {
          const newId = `RSP-${gerarCodigoAleatorio(6)}`;
          this.db.respostas.push({
            id_resposta: newId,
            id_agendamento: idAgd,
            id_lead: idLead,
            id_campo: idCampo,
            valor: valorNorm,
            criado_em: agora
          });
        }

        // Sincroniza redundância do nome do aluno a partir da pergunta do evento
        const campo = this.db.campos_formulario.find(c => c.id_campo === idCampo);
        const campoTexto = `${campo?.label || ''} ${campo?.nome_campo || ''}`;
        if (campo && isAlunoNomeText(campoTexto)) {
          const leadRef = this.db.leads.find(l => l.id_lead === idLead);
          if (leadRef) {
            leadRef.aluno_ganhador = valorNorm;
            leadRef.atualizado_em = agora;
          }
          if (idAgd) {
            const agdRef = this.db.agendamentos.find(a => a.id_agendamento === idAgd);
            if (agdRef) {
              agdRef.aluno_ganhador = valorNorm;
            }
          }
        }
      } else if (existingIdx >= 0) {
        const oldVal = (this.db.respostas[existingIdx]?.valor || '').trim();
        // Permite deixar explicitamente em branco removendo a resposta vazia
        this.db.respostas.splice(existingIdx, 1);

        const campo = this.db.campos_formulario.find(c => c.id_campo === idCampo);
        const campoTexto = `${campo?.label || ''} ${campo?.nome_campo || ''}`;
        if (campo && isAlunoNomeText(campoTexto)) {
          const leadRef = this.db.leads.find(l => l.id_lead === idLead);
          if (leadRef && (leadRef.aluno_ganhador || '').trim() === oldVal) {
            leadRef.aluno_ganhador = undefined;
            leadRef.atualizado_em = agora;
          }
          if (idAgd) {
            const agdRef = this.db.agendamentos.find(a => a.id_agendamento === idAgd);
            if (agdRef && (agdRef.aluno_ganhador || '').trim() === oldVal) {
              agdRef.aluno_ganhador = undefined;
            }
          }
        }
      }
    }

    if (perBookingLocal) {
      for (const [idAgd, rawLocal] of Object.entries(perBookingLocal)) {
        const agdRef = this.db.agendamentos.find(
          a => a.id_agendamento === idAgd && a.id_lead === idLead
        );
        if (agdRef) {
          agdRef.local = (rawLocal || '').trim() || undefined;
        }
      }
    }
  }

  public updateLead(lead: LeadEntity) {
    const updated = this.applyLeadUpdateInternal(lead);
    if (updated) {
      this.salvar(this.db);
    }
  }

  public saveLeadRespostas(
    idLead: string,
    entries: Array<{ id_agendamento: string; id_campo: string; valor: string }>,
    perBookingLocal?: Record<string, string>
  ) {
    this.applyLeadRespostasInternal(idLead, entries, perBookingLocal);
    const leadRef = this.db.leads.find(l => l.id_lead === idLead);
    if (leadRef) {
      leadRef.atualizado_em = new Date().toISOString();
    }
    this.log('INFO', 'LEAD_ANSWERS_UPDATED', `Respostas de formulário do lead ${idLead} atualizadas pelo admin.`);
    this.salvar(this.db);
  }

  public updateLeadWithRespostas(
    lead: LeadEntity,
    entries: Array<{ id_agendamento: string; id_campo: string; valor: string }>,
    perBookingLocal?: Record<string, string>
  ): LeadEntity | null {
    const updated = this.applyLeadUpdateInternal(lead);
    if (!updated) return null;
    this.applyLeadRespostasInternal(lead.id_lead, entries, perBookingLocal);
    this.log(
      'INFO',
      'LEAD_UPDATED',
      `Cadastro e respostas de ${updated.nome} (${updated.id_lead}) atualizados pelo admin.`
    );
    this.salvar(this.db);
    return this.db.leads.find(l => l.id_lead === lead.id_lead) || updated;
  }

  public computeHoraFim(horaInicio: string, duracaoMinutos: number = 30): string {
    const hi = normalizarHoraHHMM(horaInicio) || horaInicio;
    const match = /^(\d{2}):(\d{2})$/.exec(hi);
    if (!match) return hi;
    const totalMin = Number(match[1]) * 60 + Number(match[2]) + Math.max(5, duracaoMinutos || 30);
    const wrapped = totalMin % (24 * 60);
    const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
    const mm = String(wrapped % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  /**
   * Lista todos os horários configurados de um evento para uma data (modo administrativo):
   * inclui horários lotados e bloqueados para permitir encaixe / atendimento extra.
   */
  public getAdminSlotsForEventDate(
    idEvento: string,
    dataIso: string
  ): Array<{
    hora_inicio: string;
    hora_fim: string;
    capacidade: number;
    ocupados: number;
    vagas_restantes: number;
    lotado: boolean;
    bloqueado: boolean;
    motivo_bloqueio?: string;
    fora_dia_semana?: boolean;
  }> {
    const evento = this.db.eventos.find(e => e.id_evento === idEvento);
    if (!evento || !dataIso) return [];
    const dataNorm = normalizarDataIso(dataIso) || dataIso;
    const diaSemanaAbrev = obterDiaSemanaAbrev(dataNorm);

    const todosAtivos = this.db.horarios.filter(h => h.id_evento === idEvento && h.ativo);
    const doDia = todosAtivos.filter(h => {
      if (!Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.length === 0) return true;
      return h.dias_aplicaveis.includes(diaSemanaAbrev);
    });

    const usarTodosComoFallback = doDia.length === 0 && todosAtivos.length > 0;
    const baseSlots = usarTodosComoFallback ? todosAtivos : doDia;

    const seen = new Map<string, (typeof baseSlots)[number]>();
    for (const s of baseSlots) {
      const hi = normalizarHoraHHMM(s.hora_inicio) || s.hora_inicio;
      if (hi && !seen.has(hi)) seen.set(hi, s);
    }

    return Array.from(seen.values())
      .map(slot => {
        const hi = normalizarHoraHHMM(slot.hora_inicio) || slot.hora_inicio;
        const hf =
          normalizarHoraHHMM(slot.hora_fim) ||
          this.computeHoraFim(hi, evento.duracao_minutos || 30);

        const bloqueio = this.db.bloqueios.find(
          b =>
            (b.id_evento === '*' || b.id_evento === idEvento) &&
            normalizarDataIso(b.data) === dataNorm &&
            (b.hora_inicio === 'ALL_DAY' || normalizarHoraHHMM(b.hora_inicio) === hi)
        );

        const ocupados = this.db.agendamentos.filter(
          a =>
            a.id_evento === idEvento &&
            normalizarDataIso(a.data_agendamento) === dataNorm &&
            normalizarHoraHHMM(a.hora_inicio) === hi &&
            (a.status === 'CONFIRMADO' || a.status === 'REALIZADO')
        ).length;

        const capacidade = slot.capacidade || evento.capacidade_padrao || 1;
        const vagasRestantes = Math.max(0, capacidade - ocupados);

        return {
          hora_inicio: hi,
          hora_fim: hf,
          capacidade,
          ocupados,
          vagas_restantes: vagasRestantes,
          lotado: ocupados >= capacidade,
          bloqueado: Boolean(bloqueio),
          motivo_bloqueio: bloqueio?.motivo,
          fora_dia_semana: usarTodosComoFallback
        };
      })
      .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
  }

  /**
   * Retorna datas sugeridas (rápidas) de um evento para escolha na agenda interna.
   */
  public getEventSuggestedDates(idEvento: string): string[] {
    const evento = this.db.eventos.find(e => e.id_evento === idEvento);
    if (!evento) return [];
    const set = new Set<string>();

    if (Array.isArray(evento.datas_especificas)) {
      for (const d of evento.datas_especificas) {
        const norm = normalizarDataIso(d);
        if (norm) set.add(norm);
      }
    }

    // Inclui datas que já possuem agendamentos desse evento
    for (const agd of this.db.agendamentos) {
      if (agd.id_evento === idEvento) {
        const norm = normalizarDataIso(agd.data_agendamento);
        if (norm) set.add(norm);
      }
    }

    // Se ainda houver poucas datas, busca próximos dias válidos a partir de hoje ou data_inicio
    if (set.size < 8 && evento.modo_datas !== 'DATAS_ESPECIFICAS') {
      const diasPermitidos =
        Array.isArray(evento.dias_semana) && evento.dias_semana.length > 0
          ? evento.dias_semana
          : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'];
      const now = new Date();
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const startIso = evento.data_inicio && evento.data_inicio > todayIso ? evento.data_inicio : todayIso;
      const [sy, sm, sd] = startIso.split('-').map(Number);
      for (let i = 0; i < 35 && set.size < 12; i++) {
        const dt = new Date(sy, (sm || 1) - 1, (sd || 1) + i);
        const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        if (evento.data_fim && iso > evento.data_fim) break;
        if (diasPermitidos.includes(obterDiaSemanaAbrev(iso))) {
          set.add(iso);
        }
      }
    }

    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  private upsertManualAgendamentoInternal(input: {
    id_lead: string;
    id_evento: string;
    id_agendamento?: string;
    id_oportunidade_crm?: string;
    data_agendamento: string;
    hora_inicio: string;
    hora_fim?: string;
    status?: StatusAgendamento;
    tipo_atendimento?: TipoAtendimentoAgendamento;
    local?: string;
    aluno_ganhador?: string;
  }): AgendamentoEntity {
    const nowIso = new Date().toISOString();
    const lead = this.db.leads.find(l => l.id_lead === input.id_lead);
    if (!lead) throw new Error('Lead não encontrado.');
    const evento = this.db.eventos.find(e => e.id_evento === input.id_evento);
    if (!evento) throw new Error('Evento não encontrado.');

    const dataNorm = normalizarDataIso(input.data_agendamento) || input.data_agendamento.trim();
    const hiNorm = normalizarHoraHHMM(input.hora_inicio) || input.hora_inicio.trim();
    if (!dataNorm || !hiNorm) {
      throw new Error('Informe data e horário do atendimento.');
    }
    const hfNorm =
      (input.hora_fim ? normalizarHoraHHMM(input.hora_fim) || input.hora_fim.trim() : '') ||
      this.computeHoraFim(hiNorm, evento.duracao_minutos || 30);

    // Determina automaticamente se entra como ENCAIXE (extra além da capacidade)
    let tipoFinal: TipoAtendimentoAgendamento = input.tipo_atendimento || 'NORMAL';
    if (tipoFinal === 'NORMAL') {
      const adminSlots = this.getAdminSlotsForEventDate(evento.id_evento, dataNorm);
      const matchedSlot = adminSlots.find(s => s.hora_inicio === hiNorm);
      if (matchedSlot) {
        const ocupadosSemEste = this.db.agendamentos.filter(
          a =>
            a.id_agendamento !== input.id_agendamento &&
            a.id_evento === evento.id_evento &&
            normalizarDataIso(a.data_agendamento) === dataNorm &&
            normalizarHoraHHMM(a.hora_inicio) === hiNorm &&
            (a.status === 'CONFIRMADO' || a.status === 'REALIZADO')
        ).length;
        if (ocupadosSemEste >= matchedSlot.capacidade || matchedSlot.bloqueado) {
          tipoFinal = 'ENCAIXE';
        }
      }
    }

    const statusFinal: StatusAgendamento = input.status || 'CONFIRMADO';
    const localFinal = (input.local ?? lead.local ?? '').trim() || undefined;
    const alunoFinal = (input.aluno_ganhador ?? lead.aluno_ganhador ?? '').trim() || undefined;

    let agd: AgendamentoEntity;
    const existingIdx = input.id_agendamento
      ? this.db.agendamentos.findIndex(a => a.id_agendamento === input.id_agendamento)
      : -1;

    if (existingIdx >= 0) {
      const prev = this.db.agendamentos[existingIdx];
      agd = {
        ...prev,
        id_evento: evento.id_evento,
        data_agendamento: dataNorm,
        hora_inicio: hiNorm,
        hora_fim: hfNorm,
        status: statusFinal,
        tipo_atendimento: tipoFinal,
        local: localFinal ?? prev.local,
        aluno_ganhador: alunoFinal ?? prev.aluno_ganhador,
        motivo_cancelamento: statusFinal === 'CANCELADO' ? prev.motivo_cancelamento : undefined,
        cancelado_em: statusFinal === 'CANCELADO' ? prev.cancelado_em : undefined
      };
      this.db.agendamentos[existingIdx] = agd;
    } else {
      let idAgd = `AGD-${dataNorm.replace(/-/g, '').slice(0, 6)}-${gerarCodigoAleatorio(4)}`;
      while (this.db.agendamentos.some(a => a.id_agendamento === idAgd)) {
        idAgd = `AGD-${dataNorm.replace(/-/g, '').slice(0, 6)}-${gerarCodigoAleatorio(4)}`;
      }
      const existingProtocols = [
        ...this.db.agendamentos.filter(a => a.id_evento === evento.id_evento).map(a => a.protocolo),
        ...this.getArchivedProtocolCards()
          .filter(c => c.id_evento === evento.id_evento)
          .map(c => c.protocolo)
      ];
      const { protocolo } = generateNextEventProtocol(evento.nome, dataNorm, existingProtocols);

      agd = {
        id_agendamento: idAgd,
        protocolo,
        id_evento: evento.id_evento,
        id_lead: lead.id_lead,
        data_agendamento: dataNorm,
        hora_inicio: hiNorm,
        hora_fim: hfNorm,
        status: statusFinal,
        tipo_atendimento: tipoFinal,
        local: localFinal,
        aluno_ganhador: alunoFinal,
        fase_numero: Math.max(1, Number(evento.fase_atual) || 1),
        criado_em: nowIso
      };
      this.db.agendamentos = [agd, ...this.db.agendamentos];

      // Vincula respostas soltas (sem id_agendamento) deste lead pertencentes a este evento
      const camposEventoIds = new Set(
        this.db.campos_formulario.filter(c => c.id_evento === evento.id_evento).map(c => c.id_campo)
      );
      for (const r of this.db.respostas) {
        if (r.id_lead === lead.id_lead && !r.id_agendamento && camposEventoIds.has(r.id_campo)) {
          r.id_agendamento = agd.id_agendamento;
        }
      }

      lead.total_agendamentos = this.db.agendamentos.filter(a => a.id_lead === lead.id_lead).length;
    }

    if (!lead.origem_primeiro_evento) {
      lead.origem_primeiro_evento = evento.id_evento;
    }
    lead.data_ultimo_agendamento = `${dataNorm}T${hiNorm}:00`;
    lead.atualizado_em = nowIso;

    // Vincula ao card CRM especificado (ou ao card aberto do lead que ainda esteja sem agendamento)
    if (input.id_oportunidade_crm) {
      const crmCard = this.db.crm.find(c => c.id_oportunidade === input.id_oportunidade_crm);
      if (crmCard) {
        crmCard.id_agendamento_origem = agd.id_agendamento;
        crmCard.data_proximo_followup = dataNorm;
        crmCard.atualizado_em = nowIso;
        if (!crmCard.produto_nome) {
          crmCard.produto_nome = evento.produto_nome || evento.nome;
        }
      }
    } else if (existingIdx < 0) {
      const openCardSemAgd = this.db.crm.find(
        c =>
          c.id_lead === lead.id_lead &&
          !c.id_agendamento_origem &&
          c.estagio !== 'CANCELADO' &&
          c.estagio !== 'PERDIDO'
      );
      if (openCardSemAgd) {
        openCardSemAgd.id_agendamento_origem = agd.id_agendamento;
        openCardSemAgd.data_proximo_followup = dataNorm;
        openCardSemAgd.atualizado_em = nowIso;
      }
    }

    // Arquiva card de protocolo atualizado para a Página Pública Interna
    const camposMap = new Map(
      this.db.campos_formulario
        .filter(c => c.id_evento === evento.id_evento)
        .map(c => [c.id_campo, String(c.label || c.nome_campo || '').replace(/\s*\*+\s*$/, '').trim()])
    );
    const respsCard: ProtocolRespostaItem[] = this.db.respostas
      .filter(r => r.id_agendamento === agd.id_agendamento)
      .map(r => ({
        id_campo: r.id_campo,
        label: camposMap.get(r.id_campo) || r.id_campo,
        valor: String(r.valor || '').trim()
      }));
    const ano = extractYearFromDateIso(dataNorm);
    this.archiveProtocolCards([
      {
        protocolo: agd.protocolo,
        id_agendamento: agd.id_agendamento,
        id_evento: evento.id_evento,
        slug_evento: evento.slug || '',
        evento_nome: evento.nome,
        ano,
        sequencia: extractSequenceFromProtocol(agd.protocolo, ano),
        data_agendamento: dataNorm,
        hora_inicio: hiNorm,
        hora_fim: hfNorm,
        status: agd.status,
        criado_em: agd.criado_em,
        dados_cliente: {
          nome: lead.nome,
          whatsapp: lead.whatsapp,
          email: lead.email || '',
          local: agd.local || lead.local || '',
          aluno_ganhador: agd.aluno_ganhador || lead.aluno_ganhador || ''
        },
        respostas: respsCard
      }
    ]);

    return agd;
  }

  /**
   * Cria ou atualiza um horário de atendimento (normal, encaixe/extra além da capacidade ou avulso)
   * diretamente pelo admin em Leads ou CRM Kanban.
   */
  public upsertManualAgendamentoForLead(input: {
    id_lead: string;
    id_evento: string;
    id_agendamento?: string;
    id_oportunidade_crm?: string;
    data_agendamento: string;
    hora_inicio: string;
    hora_fim?: string;
    status?: StatusAgendamento;
    tipo_atendimento?: TipoAtendimentoAgendamento;
    local?: string;
    aluno_ganhador?: string;
  }): AgendamentoEntity {
    const isUpdate = Boolean(
      input.id_agendamento && this.db.agendamentos.some(a => a.id_agendamento === input.id_agendamento)
    );
    const agd = this.upsertManualAgendamentoInternal(input);
    const tipoTag =
      agd.tipo_atendimento === 'ENCAIXE'
        ? ' [ENCAIXE EXTRA]'
        : agd.tipo_atendimento === 'AVULSO'
          ? ' [AVULSO]'
          : '';
    const lead = this.db.leads.find(l => l.id_lead === input.id_lead);
    this.log(
      'INFO',
      isUpdate ? 'BOOKING_ADMIN_UPDATED' : 'BOOKING_ADMIN_CREATED',
      `Horário ${isUpdate ? 'atualizado' : 'definido'} para ${lead?.nome || input.id_lead}: ${formatarDataBR(agd.data_agendamento)} às ${agd.hora_inicio}${tipoTag} (${agd.protocolo}).`
    );

    const linkedCard = input.id_oportunidade_crm
      ? this.db.crm.find(c => c.id_oportunidade === input.id_oportunidade_crm)
      : this.db.crm.find(c => c.id_agendamento_origem === agd.id_agendamento);
    if (linkedCard) {
      this.addCrmHistory(
        linkedCard.id_oportunidade,
        'NOTA',
        `Horário de atendimento ${isUpdate ? 'atualizado' : 'agendado'}: ${formatarDataBR(agd.data_agendamento)} às ${agd.hora_inicio}${tipoTag} (${agd.protocolo}).`,
        getLoggedInUser()?.id_usuario || 'USR-001'
      );
    }

    this.salvar(this.db);
    return agd;
  }

  public createManualLead(input: {
    nome: string;
    whatsapp: string;
    email?: string;
    local?: string;
    aluno_ganhador?: string;
    origem_primeiro_evento?: string;
    status_cliente?: StatusClienteLead;
    observacoes?: string;
    responsavel_id?: string;
    respostas?: Array<{ id_campo: string; valor: string }>;
    agendamento?: {
      data_agendamento: string;
      hora_inicio: string;
      hora_fim?: string;
      status?: StatusAgendamento;
      tipo_atendimento?: TipoAtendimentoAgendamento;
    };
    createCrmCard?: boolean;
    crmEstagio?: EstagioCrm;
    crmValorEstimado?: number;
    mergeIfPhoneExists?: boolean;
  }): {
    lead: LeadEntity;
    agendamento?: AgendamentoEntity;
    crmCard?: CrmOportunidadeEntity;
    action: 'created' | 'updated';
  } {
    const nowIso = new Date().toISOString();
    const nomeNorm = (input.nome || '').trim();
    if (!nomeNorm) {
      throw new Error('Informe o nome completo do lead.');
    }

    const digits = (input.whatsapp || '').replace(/\D/g, '');
    const whatsappNorm = digits.length >= 10 ? normalizarWhatsApp(digits) : digits;
    if (!whatsappNorm || whatsappNorm.length < 10) {
      throw new Error('Informe um WhatsApp válido com DDD.');
    }

    const emailNorm = (input.email || '').trim().toLowerCase();
    const localNorm = (input.local || '').trim() || undefined;
    const alunoNorm = (input.aluno_ganhador || '').trim() || undefined;
    const origemEventoId = (input.origem_primeiro_evento || '').trim();
    const eventoObj = origemEventoId
      ? this.db.eventos.find(e => e.id_evento === origemEventoId)
      : undefined;
    const responsavelId =
      (input.responsavel_id || '').trim() ||
      eventoObj?.responsavel_id ||
      getLoggedInUser()?.id_usuario ||
      'USR-001';
    const statusCliente: StatusClienteLead = input.status_cliente || 'LEAD';
    const obsNorm = (input.observacoes || '').trim();

    const phoneTail = whatsappNorm.slice(-8);
    const existingActive = this.db.leads.find(l => {
      if (l.excluido) return false;
      const d = (l.whatsapp || '').replace(/\D/g, '');
      const n = d.length >= 10 ? normalizarWhatsApp(d) : d;
      return n === whatsappNorm || (phoneTail.length === 8 && n.endsWith(phoneTail) && n.slice(0, 4) === whatsappNorm.slice(0, 4));
    });

    let lead: LeadEntity;
    let action: 'created' | 'updated' = 'created';

    if (existingActive && input.mergeIfPhoneExists) {
      action = 'updated';
      const updated = this.applyLeadUpdateInternal({
        ...existingActive,
        nome: nomeNorm,
        whatsapp: whatsappNorm,
        email: emailNorm || existingActive.email || '',
        local: localNorm ?? existingActive.local,
        aluno_ganhador: alunoNorm ?? existingActive.aluno_ganhador,
        origem_primeiro_evento: origemEventoId || existingActive.origem_primeiro_evento || '',
        status_cliente: statusCliente,
        responsavel_id: responsavelId || existingActive.responsavel_id,
        observacoes: obsNorm
          ? existingActive.observacoes && existingActive.observacoes !== obsNorm
            ? `${existingActive.observacoes}\n${obsNorm}`
            : obsNorm
          : existingActive.observacoes,
        atualizado_em: nowIso
      });
      lead = updated || existingActive;
    } else {
      let newId = `LED-${gerarCodigoAleatorio(6)}`;
      while (this.db.leads.some(l => l.id_lead === newId)) {
        newId = `LED-${gerarCodigoAleatorio(6)}`;
      }
      lead = {
        id_lead: newId,
        nome: nomeNorm,
        whatsapp: whatsappNorm,
        email: emailNorm,
        local: localNorm,
        aluno_ganhador: alunoNorm,
        status_cliente: statusCliente,
        origem_primeiro_evento: origemEventoId,
        total_agendamentos: 0,
        data_ultimo_agendamento: nowIso,
        responsavel_id: responsavelId,
        observacoes: obsNorm || undefined,
        criado_em: nowIso,
        atualizado_em: nowIso
      };
      this.db.leads = [lead, ...this.db.leads];
    }

    if (Array.isArray(input.respostas) && input.respostas.length > 0) {
      const nonEmptyEntries = input.respostas
        .filter(r => r.id_campo && String(r.valor || '').trim() !== '')
        .map(r => ({
          id_agendamento: '',
          id_campo: r.id_campo,
          valor: String(r.valor || '').trim()
        }));
      if (nonEmptyEntries.length > 0) {
        this.applyLeadRespostasInternal(lead.id_lead, nonEmptyEntries);
      }
    }

    // Cria agendamento (normal, encaixe extra ou avulso) se informado junto com o evento
    let agendamentoCriado: AgendamentoEntity | undefined;
    if (
      eventoObj &&
      input.agendamento &&
      input.agendamento.data_agendamento &&
      input.agendamento.hora_inicio
    ) {
      const latestLead = this.db.leads.find(l => l.id_lead === lead.id_lead) || lead;
      agendamentoCriado = this.upsertManualAgendamentoInternal({
        id_lead: lead.id_lead,
        id_evento: eventoObj.id_evento,
        data_agendamento: input.agendamento.data_agendamento,
        hora_inicio: input.agendamento.hora_inicio,
        hora_fim: input.agendamento.hora_fim,
        status: input.agendamento.status || 'CONFIRMADO',
        tipo_atendimento: input.agendamento.tipo_atendimento || 'NORMAL',
        local: latestLead.local,
        aluno_ganhador: latestLead.aluno_ganhador
      });
    }

    let crmCard: CrmOportunidadeEntity | undefined;
    if (input.createCrmCard) {
      let idOp = `CRM-${gerarCodigoAleatorio(6)}`;
      while (this.db.crm.some(c => c.id_oportunidade === idOp)) {
        idOp = `CRM-${gerarCodigoAleatorio(6)}`;
      }
      const custosResumo = getEventoCustosResumo(eventoObj);
      const valorMensal = custosResumo.valorMensal;
      const parcelas = custosResumo.parcelas;
      const valorEvento = custosResumo.valorFinal;
      const valorFinal =
        typeof input.crmValorEstimado === 'number' && !Number.isNaN(input.crmValorEstimado) && input.crmValorEstimado >= 0
          ? input.crmValorEstimado
          : valorEvento;
      const estagio: EstagioCrm = input.crmEstagio || 'ENTRADA';

      crmCard = {
        id_oportunidade: idOp,
        id_lead: lead.id_lead,
        id_agendamento_origem: agendamentoCriado?.id_agendamento,
        titulo: lead.nome,
        produto_nome: eventoObj?.produto_nome || eventoObj?.nome || undefined,
        produto_valor_mensal: valorMensal > 0 ? valorMensal : undefined,
        produto_parcelas: valorMensal > 0 ? parcelas : undefined,
        produto_matricula_isenta: eventoObj ? custosResumo.matriculaIsenta : undefined,
        produto_matricula_valor: eventoObj ? custosResumo.matriculaValor : undefined,
        produto_outros_custos: custosResumo.outrosCustos.length > 0 ? custosResumo.outrosCustos : undefined,
        estagio,
        sub_status: estagio === 'FOLLOW_UP_STAND_BY' ? 'FOLLOW' : undefined,
        valor_estimado: valorFinal,
        valor_fechado: estagio === 'GANHO' ? valorFinal : 0,
        responsavel_id: responsavelId,
        data_proximo_followup: agendamentoCriado?.data_agendamento || nowIso.slice(0, 10),
        ordem_coluna: 1,
        criado_em: nowIso,
        atualizado_em: nowIso
      };
      this.db.crm = [crmCard, ...this.db.crm];

      const tipoTag =
        agendamentoCriado?.tipo_atendimento === 'ENCAIXE'
          ? ' (Encaixe Extra)'
          : agendamentoCriado?.tipo_atendimento === 'AVULSO'
            ? ' (Avulso)'
            : '';
      this.addCrmHistory(
        idOp,
        'MUDANCA_ESTAGIO',
        eventoObj
          ? `Lead cadastrado manualmente no evento "${eventoObj.nome}"${agendamentoCriado ? ` — ${formatarDataBR(agendamentoCriado.data_agendamento)} às ${agendamentoCriado.hora_inicio}${tipoTag}` : ''}.`
          : 'Lead cadastrado manualmente no sistema.',
        responsavelId
      );
    }

    this.log(
      'INFO',
      action === 'created' ? 'LEAD_CREATED_MANUAL' : 'LEAD_UPDATED_MANUAL',
      `Lead ${lead.nome} (${lead.id_lead}) ${action === 'created' ? 'cadastrado' : 'atualizado'} manualmente${eventoObj ? ` no evento "${eventoObj.nome}"` : ''}${agendamentoCriado ? ` (${agendamentoCriado.protocolo} - ${agendamentoCriado.tipo_atendimento || 'NORMAL'})` : ''}${crmCard ? ` + card ${crmCard.id_oportunidade} no CRM` : ''}.`
    );

    if (action === 'created') {
      this.adicionarNotificacao(
        agendamentoCriado ? 'AGENDAMENTO' : 'LEAD',
        agendamentoCriado ? 'Novo Lead Agendado (Manual)' : 'Novo Lead Cadastrado',
        `${lead.nome} foi cadastrado manualmente${eventoObj ? ` (${eventoObj.nome})` : ''}${agendamentoCriado ? ` para ${formatarDataBR(agendamentoCriado.data_agendamento)} às ${agendamentoCriado.hora_inicio}` : ''}.`
      );
    }

    this.salvar(this.db);
    const refreshedLead = this.db.leads.find(l => l.id_lead === lead.id_lead) || lead;
    return { lead: refreshedLead, agendamento: agendamentoCriado, crmCard, action };
  }

  public updateLeadClientStatus(idLead: string, novoStatus: StatusClienteLead) {
    const lead = this.db.leads.find(l => l.id_lead === idLead);
    if (!lead) return;
    lead.status_cliente = novoStatus;
    lead.atualizado_em = new Date().toISOString();
    this.log('INFO', 'LEAD_STATUS_UPDATED', `Status comercial de ${lead.nome} (${idLead}) alterado para ${novoStatus}.`);
    this.salvar(this.db);
  }

  public deleteCrmOpportunity(idOportunidade: string): boolean {
    const card = this.db.crm.find(c => c.id_oportunidade === idOportunidade);
    if (!card) return false;
    this.deletedCrmIds.add(idOportunidade);
    if (card.id_agendamento_origem) {
      this.deletedCrmAgendamentoOrigins.add(card.id_agendamento_origem);
    }
    this.db.crm = this.db.crm.filter(c => c.id_oportunidade !== idOportunidade);
    this.db.historico_crm = this.db.historico_crm.filter(h => h.id_oportunidade !== idOportunidade);
    this.db.tarefas = this.db.tarefas.filter(t => t.id_oportunidade !== idOportunidade);
    const agdTag = card.id_agendamento_origem ? ` [AGD:${card.id_agendamento_origem}]` : '';
    this.log('AUDIT', 'CRM_CARD_DELETED', `Card ${card.titulo} (${idOportunidade}) excluído da linha de atendimento CRM.${agdTag}`);
    this.salvarAndFlush(this.db);
    return true;
  }

  public concluirFollowupCrm(idOportunidade: string, observacao?: string): CrmOportunidadeEntity | null {
    const op = this.db.crm.find(c => c.id_oportunidade === idOportunidade);
    if (!op) return null;
    const nowIso = new Date().toISOString();
    const dataAnterior = op.data_proximo_followup;
    op.data_proximo_followup = undefined;
    op.atualizado_em = nowIso;

    const usuario = getLoggedInUser();
    this.db.historico_crm.unshift({
      id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
      id_oportunidade: op.id_oportunidade,
      tipo: 'NOTA',
      descricao: `Follow-up${dataAnterior ? ` de ${formatarDataBR(dataAnterior)}` : ''} marcado como concluído na Agenda.${observacao?.trim() ? ` Obs: ${observacao.trim()}` : ''}`,
      usuario_id: usuario.id_usuario || 'USR-001',
      criado_em: nowIso
    });
    this.log('INFO', 'CRM_FOLLOWUP_COMPLETED', `Follow-up do card "${op.titulo}" (${idOportunidade}) concluído na Agenda.`);
    this.salvar(this.db);
    return op;
  }

  public updateCrmFollowup(
    idOportunidade: string,
    updates: {
      titulo?: string;
      data_proximo_followup?: string;
      estagio?: EstagioCrm;
      responsavel_id?: string;
      observacao?: string;
    }
  ): CrmOportunidadeEntity | null {
    const op = this.db.crm.find(c => c.id_oportunidade === idOportunidade);
    if (!op) return null;

    const nowIso = new Date().toISOString();
    const estagioAnterior = op.estagio;
    const usuario = getLoggedInUser();

    if (updates.titulo !== undefined && updates.titulo.trim()) {
      op.titulo = updates.titulo.trim();
    }
    if (updates.data_proximo_followup !== undefined) {
      op.data_proximo_followup = updates.data_proximo_followup
        ? normalizarDataIso(updates.data_proximo_followup) || updates.data_proximo_followup
        : undefined;
    }
    if (updates.responsavel_id) {
      op.responsavel_id = updates.responsavel_id;
    }

    if (updates.estagio && updates.estagio !== estagioAnterior) {
      op.estagio = updates.estagio;
      if (updates.estagio === 'GANHO') {
        op.data_fechamento = op.data_fechamento || nowIso.slice(0, 10);
      }
      if (updates.estagio === 'CANCELADO' && op.id_agendamento_origem) {
        const agd = this.db.agendamentos.find(a => a.id_agendamento === op.id_agendamento_origem);
        if (agd && agd.status !== 'CANCELADO') {
          agd.status = 'CANCELADO';
          agd.motivo_cancelamento = updates.observacao?.trim() || 'Cancelado pela Agenda';
          agd.cancelado_em = nowIso;
        }
      }
      this.syncLeadClientStatusFromCrm(op.id_lead, estagioAnterior, updates.estagio);
      this.db.historico_crm.unshift({
        id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
        id_oportunidade: op.id_oportunidade,
        tipo: 'MUDANCA_ESTAGIO',
        estagio_anterior: estagioAnterior,
        estagio_novo: updates.estagio,
        descricao: `Atualizado pela Agenda: estágio alterado de ${estagioAnterior} para ${updates.estagio}${op.data_proximo_followup ? ` · Follow-up: ${formatarDataBR(op.data_proximo_followup)}` : ''}.`,
        usuario_id: usuario.id_usuario || 'USR-001',
        criado_em: nowIso
      });
    } else if (updates.observacao?.trim()) {
      this.db.historico_crm.unshift({
        id_historico: `HCRM-${gerarCodigoAleatorio(6)}`,
        id_oportunidade: op.id_oportunidade,
        tipo: 'NOTA',
        descricao: `Follow-up editado na Agenda${op.data_proximo_followup ? ` (${formatarDataBR(op.data_proximo_followup)})` : ''}: ${updates.observacao.trim()}`,
        usuario_id: usuario.id_usuario || 'USR-001',
        criado_em: nowIso
      });
    }

    op.atualizado_em = nowIso;
    this.log('INFO', 'CRM_FOLLOWUP_UPDATED', `Follow-up de "${op.titulo}" atualizado pela Agenda.`);
    if (op.estagio === 'CANCELADO') {
      this.salvarAndFlush(this.db);
    } else {
      this.salvar(this.db);
    }
    return op;
  }

  public moveLeadToTrash(idLead: string) {
    const lead = this.db.leads.find(l => l.id_lead === idLead);
    if (!lead) return;
    lead.excluido = true;
    lead.excluido_em = new Date().toISOString();
    lead.atualizado_em = new Date().toISOString();
    this.log('INFO', 'LEAD_MOVED_TO_TRASH', `Lead ${lead.nome} (${idLead}) movido para a lixeira.`);
    this.salvarAndFlush(this.db);
  }

  public restoreLeadFromTrash(idLead: string) {
    const lead = this.db.leads.find(l => l.id_lead === idLead);
    if (!lead) return;
    lead.excluido = false;
    lead.excluido_em = undefined;
    lead.atualizado_em = new Date().toISOString();
    this.log('INFO', 'LEAD_RESTORED', `Lead ${lead.nome} (${idLead}) restaurado da lixeira.`);
    this.salvarAndFlush(this.db);
  }

  private purgeLeadsByIds(idsToPurge: Set<string>) {
    if (idsToPurge.size === 0) return;
    idsToPurge.forEach((id) => this.deletedLeadIds.add(id));
    const crmIdsToPurge = new Set(
      this.db.crm.filter(c => idsToPurge.has(c.id_lead)).map(c => c.id_oportunidade)
    );
    const agendamentoIdsToPurge = new Set(
      this.db.agendamentos.filter(a => idsToPurge.has(a.id_lead)).map(a => a.id_agendamento)
    );
    crmIdsToPurge.forEach((id) => this.deletedCrmIds.add(id));
    agendamentoIdsToPurge.forEach((id) => this.deletedAgendamentoIds.add(id));
    this.db.leads = this.db.leads.filter(l => !idsToPurge.has(l.id_lead));
    this.db.agendamentos = this.db.agendamentos.filter(a => !idsToPurge.has(a.id_lead));
    this.db.respostas = this.db.respostas.filter(
      r => !idsToPurge.has(r.id_lead) && !agendamentoIdsToPurge.has(r.id_agendamento)
    );
    this.db.crm = this.db.crm.filter(c => !idsToPurge.has(c.id_lead));
    this.db.historico_crm = this.db.historico_crm.filter(h => !crmIdsToPurge.has(h.id_oportunidade));
    this.db.tarefas = this.db.tarefas.filter(
      t =>
        (!t.id_lead || !idsToPurge.has(t.id_lead)) &&
        (!t.id_oportunidade || !crmIdsToPurge.has(t.id_oportunidade))
    );
  }

  public permanentlyDeleteLead(idLead: string) {
    const lead = this.db.leads.find(l => l.id_lead === idLead);
    this.purgeLeadsByIds(new Set([idLead]));
    this.log('AUDIT', 'LEAD_DELETED_PERMANENT', `Lead ${lead?.nome || idLead} (${idLead}) excluído definitivamente do banco de dados.`);
    this.salvarAndFlush(this.db);
  }

  public emptyLeadsTrash() {
    const trashedIds = new Set(this.db.leads.filter(l => l.excluido).map(l => l.id_lead));
    const count = trashedIds.size;
    if (count === 0) return;
    this.purgeLeadsByIds(trashedIds);
    this.log('AUDIT', 'LEADS_TRASH_EMPTIED', `${count} lead(s) removido(s) definitivamente ao limpar a lixeira.`);
    this.salvarAndFlush(this.db);
  }

  public importLeadsBatch(
    rows: ParsedCsvLeadRow[],
    options: {
      duplicateStrategy: 'UPSERT' | 'SKIP';
      createCrmForNew?: boolean;
      defaultResponsavelId?: string;
      defaultEventoId?: string;
    }
  ): { created: number; updated: number; skipped: number } {
    const nowIso = new Date().toISOString();
    let created = 0;
    let updated = 0;
    let skipped = 0;

    const eventoById = new Map(this.db.eventos.map(e => [e.id_evento.toLowerCase(), e]));
    const eventoByName = new Map(this.db.eventos.map(e => [e.nome.trim().toLowerCase(), e]));
    const userById = new Map((this.db.usuarios || []).map(u => [u.id_usuario.toLowerCase(), u]));
    const userByName = new Map((this.db.usuarios || []).map(u => [u.nome.trim().toLowerCase(), u]));

    const novosLeads: LeadEntity[] = [];
    const novasOportunidades: CrmOportunidadeEntity[] = [];

    for (const row of rows) {
      if (!row.isValid) {
        skipped++;
        continue;
      }

      const rowZap = row.whatsapp ? normalizarWhatsApp(row.whatsapp) : '';
      const rowEmail = (row.email || '').trim().toLowerCase();
      const rowId = (row.id_lead || '').trim();

      const resolvedEvent =
        (row.origem_primeiro_evento ? eventoById.get(row.origem_primeiro_evento.trim().toLowerCase()) : undefined) ||
        (row.evento_origem_nome ? eventoByName.get(row.evento_origem_nome.trim().toLowerCase()) : undefined) ||
        (options.defaultEventoId ? eventoById.get(options.defaultEventoId.toLowerCase()) : undefined);

      const resolvedUser =
        (row.responsavel_id ? userById.get(row.responsavel_id.trim().toLowerCase()) : undefined) ||
        (row.responsavel_nome ? userByName.get(row.responsavel_nome.trim().toLowerCase()) : undefined);

      const responsavelId =
        resolvedUser?.id_usuario ||
        row.responsavel_id ||
        options.defaultResponsavelId ||
        resolvedEvent?.responsavel_id ||
        'USR-001';

      const origemEventoId =
        resolvedEvent?.id_evento ||
        row.origem_primeiro_evento ||
        options.defaultEventoId ||
        this.db.eventos[0]?.id_evento ||
        '';

      const extraTxt = row.extraNotes.length > 0 ? row.extraNotes.join(' | ') : '';
      const mergedObs = [row.observacoes?.trim(), extraTxt]
        .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
        .join('\n');

      const existing = this.db.leads.find(
        l =>
          (rowId && l.id_lead.toLowerCase() === rowId.toLowerCase()) ||
          (rowZap && normalizarWhatsApp(l.whatsapp) === rowZap) ||
          (rowEmail && (l.email || '').trim().toLowerCase() === rowEmail)
      );

      if (existing) {
        if (options.duplicateStrategy === 'SKIP') {
          skipped++;
          continue;
        }

        if (row.nome) existing.nome = row.nome;
        if (rowZap) existing.whatsapp = rowZap;
        if (rowEmail) existing.email = rowEmail;
        if (row.local !== undefined) existing.local = row.local;
        if (row.aluno_ganhador !== undefined) existing.aluno_ganhador = row.aluno_ganhador;
        if (row.status_cliente) existing.status_cliente = row.status_cliente;
        if (origemEventoId && !existing.origem_primeiro_evento) {
          existing.origem_primeiro_evento = origemEventoId;
        }
        if (row.responsavel_id || resolvedUser) {
          existing.responsavel_id = responsavelId;
        }
        if (typeof row.total_agendamentos === 'number') {
          existing.total_agendamentos = row.total_agendamentos;
        }
        if (row.data_ultimo_agendamento) {
          existing.data_ultimo_agendamento = row.data_ultimo_agendamento;
        }
        if (mergedObs) {
          existing.observacoes = mergedObs;
        }
        if (typeof row.excluido === 'boolean') {
          existing.excluido = row.excluido;
          existing.excluido_em = row.excluido ? (row.excluido_em || nowIso) : undefined;
        }
        existing.atualizado_em = nowIso;
        updated++;
      } else {
        let newId = rowId && !this.db.leads.some(l => l.id_lead === rowId) && !novosLeads.some(l => l.id_lead === rowId)
          ? rowId
          : `LED-${gerarCodigoAleatorio(6)}`;
        while (this.db.leads.some(l => l.id_lead === newId) || novosLeads.some(l => l.id_lead === newId)) {
          newId = `LED-${gerarCodigoAleatorio(6)}`;
        }

        const novoLead: LeadEntity = {
          id_lead: newId,
          nome: row.nome,
          whatsapp: rowZap,
          email: rowEmail,
          local: row.local || undefined,
          aluno_ganhador: row.aluno_ganhador || undefined,
          status_cliente: row.status_cliente || 'LEAD',
          origem_primeiro_evento: origemEventoId,
          total_agendamentos: typeof row.total_agendamentos === 'number' ? row.total_agendamentos : 0,
          data_ultimo_agendamento: row.data_ultimo_agendamento || nowIso,
          responsavel_id: responsavelId,
          observacoes: mergedObs || undefined,
          excluido: row.excluido === true ? true : undefined,
          excluido_em: row.excluido === true ? (row.excluido_em || nowIso) : undefined,
          criado_em: row.criado_em || nowIso,
          atualizado_em: nowIso
        };

        novosLeads.push(novoLead);
        created++;

        if (options.createCrmForNew && !novoLead.excluido) {
          const custosResumo = getEventoCustosResumo(resolvedEvent);
          const valorMensal = custosResumo.valorMensal;
          const parcelas = custosResumo.parcelas;
          const valorProduto = custosResumo.valorFinal;

          novasOportunidades.push({
            id_oportunidade: `CRM-${gerarCodigoAleatorio(6)}`,
            id_lead: newId,
            titulo: novoLead.nome,
            produto_nome: resolvedEvent?.produto_nome || resolvedEvent?.nome || undefined,
            produto_valor_mensal: valorMensal > 0 ? valorMensal : undefined,
            produto_parcelas: valorMensal > 0 ? parcelas : undefined,
            produto_matricula_isenta: resolvedEvent ? custosResumo.matriculaIsenta : undefined,
            produto_matricula_valor: resolvedEvent ? custosResumo.matriculaValor : undefined,
            produto_outros_custos: custosResumo.outrosCustos.length > 0 ? custosResumo.outrosCustos : undefined,
            estagio: 'ENTRADA',
            valor_estimado: valorProduto,
            valor_fechado: 0,
            responsavel_id: responsavelId,
            data_proximo_followup: nowIso.slice(0, 10),
            ordem_coluna: 1,
            criado_em: nowIso,
            atualizado_em: nowIso
          });
        }
      }
    }

    if (novosLeads.length > 0) {
      this.db.leads = [...novosLeads, ...this.db.leads];
    }
    if (novasOportunidades.length > 0) {
      this.db.crm = [...novasOportunidades, ...this.db.crm];
    }

    if (created > 0 || updated > 0) {
      this.log(
        'AUDIT',
        'LEADS_CSV_IMPORTED',
        `Importação CSV concluída: ${created} criado(s), ${updated} atualizado(s), ${skipped} ignorado(s).`
      );
      this.adicionarNotificacao(
        'LEAD',
        'Importação de Leads via CSV',
        `${created} novo(s) lead(s) importado(s) e ${updated} atualizado(s) com sucesso.`
      );
      this.salvar(this.db);
    }

    return { created, updated, skipped };
  }

  public updateConfig(chave: string, valor: string) {
    if (!Array.isArray(this.db.config)) {
      this.db.config = [];
    }
    const item = this.db.config.find(c => c.chave === chave);
    if (item) {
      item.valor = valor;
      item.atualizado_em = new Date().toISOString();
    } else {
      this.db.config.push({
        chave,
        valor,
        descricao: '',
        atualizado_em: new Date().toISOString()
      });
    }
    this.salvar(this.db);
  }

  public updateConfigsBatch(entries: Record<string, string>) {
    if (!Array.isArray(this.db.config)) {
      this.db.config = [];
    }
    const now = new Date().toISOString();
    for (const [chave, valor] of Object.entries(entries)) {
      const item = this.db.config.find(c => c.chave === chave);
      if (item) {
        item.valor = valor;
        item.atualizado_em = now;
      } else {
        this.db.config.push({
          chave,
          valor,
          descricao: '',
          atualizado_em: now
        });
      }
    }
    this.salvar(this.db);
  }

  private getNotifArchiveStorageKey(): string {
    const driveId = (getActiveDriveIdentifier() || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `AGENDA_ATIVA_NOTIF_ARQUIVO_${driveId}`;
  }

  private getNotifBackupsStorageKey(): string {
    const driveId = (getActiveDriveIdentifier() || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `AGENDA_ATIVA_NOTIF_BACKUPS_${driveId}`;
  }

  private readLocalNotificacoesArquivo(): NotificacaoEntity[] {
    try {
      const raw = localStorage.getItem(this.getNotifArchiveStorageKey());
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeLocalNotificacoesArquivo(lista: NotificacaoEntity[]): void {
    try {
      localStorage.setItem(this.getNotifArchiveStorageKey(), JSON.stringify(lista || []));
    } catch {
      // ignora quota de localStorage
    }
  }

  private readLocalNotificacoesBackups(): NotificacaoBackupAnual[] {
    try {
      const raw = localStorage.getItem(this.getNotifBackupsStorageKey());
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeLocalNotificacoesBackups(lista: NotificacaoBackupAnual[]): void {
    try {
      localStorage.setItem(this.getNotifBackupsStorageKey(), JSON.stringify(lista || []));
    } catch {
      // ignora quota de localStorage
    }
  }

  private mergeBackupsList(
    ...listas: Array<NotificacaoBackupAnual[] | undefined | null>
  ): NotificacaoBackupAnual[] {
    const map = new Map<string, NotificacaoBackupAnual>();
    for (const lista of listas) {
      if (!Array.isArray(lista)) continue;
      for (const b of lista) {
        if (!b || !b.id_backup) continue;
        map.set(b.id_backup, b);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(b.criado_em || '').localeCompare(String(a.criado_em || ''))
    );
  }

  private syncNotificacaoIntoArquivo(notif?: NotificacaoEntity): void {
    const merged = mergeNotificacoesArquivo(
      this.readLocalNotificacoesArquivo(),
      this.db.notificacoes_arquivo,
      this.db.notificacoes,
      notif ? [notif] : undefined
    );
    this.db.notificacoes_arquivo = merged;
    this.writeLocalNotificacoesArquivo(merged);
  }

  public getNotificacoes(): NotificacaoEntity[] {
    if (!this.db.notificacoes) {
      this.db.notificacoes = [
        {
          id_notificacao: 'NOT-001',
          tipo: 'SISTEMA',
          titulo: 'Sistema Inicializado',
          mensagem: 'Agenda Ativa v2.1 carregada com sucesso.',
          lida: false,
          criado_em: new Date().toISOString()
        }
      ];
    }
    return this.db.notificacoes;
  }

  /**
   * Notificações visíveis no sininho do topo:
   * Apenas as do dia atual (America/Sao_Paulo) e as que ainda não foram lidas.
   */
  public getNotificacoesDoSino(): NotificacaoEntity[] {
    return this.getNotificacoes().filter((n) => isNotificationVisibleInBell(n));
  }

  /**
   * Histórico completo fixado de notificações (todas que apareceram, organizáveis por mês/ano).
   */
  public getNotificacoesArquivoAnual(): NotificacaoEntity[] {
    const merged = mergeNotificacoesArquivo(
      this.readLocalNotificacoesArquivo(),
      this.db.notificacoes_arquivo,
      this.db.notificacoes
    );
    if (merged.length !== (this.db.notificacoes_arquivo?.length || 0)) {
      this.db.notificacoes_arquivo = merged;
      this.writeLocalNotificacoesArquivo(merged);
    }
    return merged;
  }

  public getBackupsNotificacoes(): NotificacaoBackupAnual[] {
    const merged = this.mergeBackupsList(
      this.readLocalNotificacoesBackups(),
      this.db.notificacoes_backups
    );
    this.db.notificacoes_backups = merged;
    return merged;
  }

  /**
   * Salva um backup completo das notificações de um ano na pasta de backups.
   * Quando zerarAnoAposBackup=true, remove as notificações daquele ano para iniciar o novo ano do zero.
   */
  public salvarBackupAnualNotificacoes(
    ano: number,
    zerarAnoAposBackup: boolean = false
  ): NotificacaoBackupAnual {
    const todas = this.getNotificacoesArquivoAnual();
    const doAno = todas.filter((n) => getNotificationYearMonth(n.criado_em).ano === ano);
    const nowIso = new Date().toISOString();

    const backup: NotificacaoBackupAnual = {
      id_backup: `BKP-NTF-${ano}-${gerarCodigoAleatorio(4)}`,
      ano,
      pasta: NOTIFICACOES_BACKUP_FOLDER,
      criado_em: nowIso,
      total_notificacoes: doAno.length,
      resumo_por_mes: buildResumoPorMes(doAno),
      notificacoes: doAno.map((n) => ({ ...n }))
    };

    const backupsAtualizados = this.mergeBackupsList(
      this.readLocalNotificacoesBackups(),
      this.db.notificacoes_backups,
      [backup]
    );
    this.db.notificacoes_backups = backupsAtualizados;
    this.writeLocalNotificacoesBackups(backupsAtualizados);

    if (zerarAnoAposBackup) {
      const restantesArquivo = todas.filter(
        (n) => getNotificationYearMonth(n.criado_em).ano !== ano
      );
      this.db.notificacoes_arquivo = restantesArquivo;
      this.writeLocalNotificacoesArquivo(restantesArquivo);

      this.db.notificacoes = (this.db.notificacoes || []).filter(
        (n) => getNotificationYearMonth(n.criado_em).ano !== ano
      );
      this.log(
        'INFO',
        'NOTIF_YEAR_RESET',
        `Backup anual ${ano} salvo (${doAno.length} notificações) e histórico do ano reiniciado do zero.`
      );
    } else {
      this.log(
        'INFO',
        'NOTIF_YEAR_BACKUP',
        `Backup anual de notificações ${ano} salvo (${doAno.length} registros) na pasta ${NOTIFICACOES_BACKUP_FOLDER}.`
      );
    }

    this.salvar(this.db);
    return backup;
  }

  public excluirBackupNotificacoes(idBackup: string): void {
    const atual = this.getBackupsNotificacoes().filter((b) => b.id_backup !== idBackup);
    this.db.notificacoes_backups = atual;
    this.writeLocalNotificacoesBackups(atual);
    this.salvar(this.db);
  }

  public marcarNotificacaoLida(idNotificacao: string) {
    if (!this.db.notificacoes) return;
    const nowIso = new Date().toISOString();
    let changed = false;
    const n = this.db.notificacoes.find(x => x.id_notificacao === idNotificacao);
    if (n && !n.lida) {
      n.lida = true;
      n.lida_em = nowIso;
      changed = true;
    }
    const arq = this.getNotificacoesArquivoAnual();
    const na = arq.find(x => x.id_notificacao === idNotificacao);
    if (na && !na.lida) {
      na.lida = true;
      na.lida_em = nowIso;
      this.db.notificacoes_arquivo = arq;
      this.writeLocalNotificacoesArquivo(arq);
      changed = true;
    }
    if (changed) {
      this.salvar(this.db);
    }
  }

  public marcarTodasNotificacoesLidas() {
    const nowIso = new Date().toISOString();
    if (this.db.notificacoes) {
      this.db.notificacoes.forEach(n => {
        if (!n.lida) {
          n.lida = true;
          n.lida_em = nowIso;
        }
      });
    }
    const arq = this.getNotificacoesArquivoAnual();
    arq.forEach(n => {
      if (!n.lida) {
        n.lida = true;
        n.lida_em = nowIso;
      }
    });
    this.db.notificacoes_arquivo = arq;
    this.writeLocalNotificacoesArquivo(arq);
    this.salvar(this.db);
  }

  public adicionarNotificacao(
    tipo: 'AGENDAMENTO' | 'CRM_GANHO' | 'LEAD' | 'SISTEMA',
    titulo: string,
    mensagem: string,
    skipAutoSync: boolean = false
  ) {
    if (!this.db.notificacoes) this.db.notificacoes = [];
    const nova: NotificacaoEntity = {
      id_notificacao: `NOT-${gerarCodigoAleatorio(6)}`,
      tipo,
      titulo,
      mensagem,
      lida: false,
      criado_em: new Date().toISOString()
    };
    this.db.notificacoes.unshift(nova);
    if (this.db.notificacoes.length > 500) {
      this.db.notificacoes = this.db.notificacoes.slice(0, 500);
    }
    this.syncNotificacaoIntoArquivo(nova);
    this.salvar(this.db, skipAutoSync || this.isPublicPayloadBlockedFromSave());
  }

  public registerPendingUser(
    nome: string,
    email: string,
    perfil: PerfilUsuario,
    extras?: {
      senha?: string;
      telefone?: string;
      cargo?: string;
      departamento?: string;
      foto_url?: string;
    },
    skipAutoSync: boolean = false
  ): UsuarioEntity {
    if (!this.db.usuarios) this.db.usuarios = [];
    const normalizedEmail = email.trim().toLowerCase();
    const existing = this.db.usuarios.find(u => u.email.toLowerCase() === normalizedEmail);
    if (existing) {
      throw new Error('Este e-mail já está cadastrado no sistema.');
    }

    const safePerfil: PerfilUsuario = perfil === 'ADMIN' ? 'AGENTE' : perfil;
    const nowIso = new Date().toISOString();
    const newUser: UsuarioEntity = {
      id_usuario: `USR-${gerarCodigoAleatorio(4)}`,
      nome: nome.trim(),
      email: normalizedEmail,
      senha: extras?.senha?.trim() || undefined,
      telefone: extras?.telefone?.trim() || undefined,
      cargo: extras?.cargo?.trim() || undefined,
      departamento: extras?.departamento?.trim() || undefined,
      foto_url: extras?.foto_url?.trim() || undefined,
      perfil: safePerfil,
      permissoes: getDefaultPermissoesForPerfil(safePerfil),
      ativo: false,
      criado_em: nowIso,
      atualizado_em: nowIso
    };

    this.db.usuarios.push(newUser);
    this.adicionarNotificacao(
      'SISTEMA',
      'Novo Cadastro Pendente de Aprovação',
      `O usuário ${newUser.nome} (${newUser.email}) solicitou acesso como ${newUser.perfil} e aguarda aprovação do Administrador.`,
      true
    );
    this.log('AUDIT', 'USER_REGISTRATION_PENDING', `Novo usuário ${newUser.nome} (${newUser.email}) aguardando aprovação do Admin como ${newUser.perfil}.`);
    this.salvar(this.db, skipAutoSync);
    return newUser;
  }

  public async registerPendingUserAndSync(
    nome: string,
    email: string,
    perfil: PerfilUsuario,
    extras?: {
      senha?: string;
      telefone?: string;
      cargo?: string;
      departamento?: string;
      foto_url?: string;
    }
  ): Promise<UsuarioEntity> {
    if (isCloudActive()) {
      try {
        await this.pullFromCloud(true);
      } catch {
        // segue com estado local se planilha ainda estiver vazia
      }
    }
    const created = this.registerPendingUser(nome, email, perfil, extras, true);
    if (isCloudActive()) {
      await this.pushToCloud();
    }
    return created;
  }

  public saveUsuario(usuario: UsuarioEntity): UsuarioEntity {
    if (!this.db.usuarios) this.db.usuarios = [];
    const normalizedEmail = usuario.email.trim().toLowerCase();
    const duplicateEmail = this.db.usuarios.find(
      u => u.email.toLowerCase() === normalizedEmail && u.id_usuario !== usuario.id_usuario
    );
    if (duplicateEmail) {
      throw new Error('Já existe outro usuário cadastrado com este e-mail.');
    }

    const nowIso = new Date().toISOString();
    const idx = this.db.usuarios.findIndex(u => u.id_usuario === usuario.id_usuario);
    let saved: UsuarioEntity;

    if (idx >= 0) {
      const existing = this.db.usuarios[idx];
      saved = {
        ...existing,
        ...usuario,
        email: normalizedEmail,
        senha: usuario.senha && usuario.senha.trim() !== '' ? usuario.senha : existing.senha,
        permissoes: usuario.permissoes || existing.permissoes || getDefaultPermissoesForPerfil(usuario.perfil),
        atualizado_em: nowIso
      };
      this.db.usuarios[idx] = saved;
      this.log('AUDIT', 'USER_UPDATED', `Dados do usuário ${saved.nome} (${saved.id_usuario}) atualizados.`);
    } else {
      saved = {
        ...usuario,
        id_usuario: usuario.id_usuario || `USR-${gerarCodigoAleatorio(4)}`,
        email: normalizedEmail,
        senha: usuario.senha && usuario.senha.trim() !== '' ? usuario.senha : (usuario.id_usuario === 'USR-001' ? 'admin' : undefined),
        permissoes: usuario.permissoes || getDefaultPermissoesForPerfil(usuario.perfil),
        criado_em: usuario.criado_em || nowIso,
        atualizado_em: nowIso
      };
      this.db.usuarios.push(saved);
      this.log('AUDIT', 'USER_CREATED', `Usuário ${saved.nome} (${saved.email}) cadastrado como ${saved.perfil}.`);
    }

    if (typeof window !== 'undefined' && localStorage.getItem('agenda_ativa_current_user')) {
      const current = getLoggedInUser();
      if (current.id_usuario === saved.id_usuario) {
        setLoggedInUser(saved);
      }
    }

    this.salvar(this.db);
    return saved;
  }

  public deleteUsuario(idUsuario: string) {
    if (!this.db.usuarios) return;
    if (idUsuario === 'USR-001') {
      throw new Error('O Administrador padrão do sistema não pode ser excluído.');
    }
    const usr = this.db.usuarios.find(u => u.id_usuario === idUsuario);
    this.db.usuarios = this.db.usuarios.filter(u => u.id_usuario !== idUsuario);
    if (usr) {
      this.log('AUDIT', 'USER_DELETED', `Usuário ${usr.nome} (${usr.email}) excluído do sistema.`);
    }
    this.salvar(this.db);
  }

  public approveUser(idUsuario: string) {
    if (!this.db.usuarios) return;
    const usr = this.db.usuarios.find(u => u.id_usuario === idUsuario);
    if (usr) {
      usr.ativo = true;
      usr.atualizado_em = new Date().toISOString();
      this.adicionarNotificacao(
        'SISTEMA',
        'Cadastro Autorizado',
        `O acesso de ${usr.nome} (${usr.perfil}) foi aprovado pelo Administrador.`
      );
      this.log('AUDIT', 'USER_APPROVED', `Usuário ${usr.nome} (${usr.id_usuario}) aprovado pelo Admin.`);
      this.salvarAndFlush(this.db);
    }
  }

  public rejectUser(idUsuario: string) {
    if (!this.db.usuarios) return;
    const usr = this.db.usuarios.find(u => u.id_usuario === idUsuario);
    this.db.usuarios = this.db.usuarios.filter(u => u.id_usuario !== idUsuario);
    if (usr) {
      this.log('AUDIT', 'USER_REJECTED', `Solicitação de cadastro de ${usr.nome} (${usr.email}) recusada/removida.`);
    }
    this.salvarAndFlush(this.db);
  }

  public updateUserRole(idUsuario: string, perfil: PerfilUsuario) {
    if (!this.db.usuarios) return;
    const usr = this.db.usuarios.find(u => u.id_usuario === idUsuario);
    if (usr) {
      usr.perfil = perfil;
      usr.permissoes = getDefaultPermissoesForPerfil(perfil);
      usr.atualizado_em = new Date().toISOString();
      this.log('AUDIT', 'USER_ROLE_UPDATED', `Perfil de ${usr.nome} alterado para ${perfil}.`);
      this.salvar(this.db);
    }
  }

  public toggleUserActive(idUsuario: string) {
    if (!this.db.usuarios) return;
    const usr = this.db.usuarios.find(u => u.id_usuario === idUsuario);
    if (usr) {
      usr.ativo = !usr.ativo;
      usr.atualizado_em = new Date().toISOString();
      this.log('AUDIT', 'USER_STATUS_TOGGLED', `Usuário ${usr.nome} ${usr.ativo ? 'ativado' : 'desativado'}.`);
      this.salvar(this.db);
    }
  }

  public saveMeta(meta: MetaEntity) {
    if (!this.db.metas) this.db.metas = [];
    const idx = this.db.metas.findIndex(m => m.id_meta === meta.id_meta);
    if (idx >= 0) {
      this.db.metas[idx] = meta;
    } else {
      this.db.metas.unshift(meta);
    }
    this.salvar(this.db);
  }

  public updateMetaManualValue(idMeta: string, valorManual: number) {
    if (!this.db.metas) return;
    const meta = this.db.metas.find(m => m.id_meta === idMeta);
    if (meta) {
      meta.valor_manual = valorManual;
      this.salvar(this.db);
    }
  }

  public deleteMeta(idMeta: string) {
    if (!this.db.metas) return;
    this.db.metas = this.db.metas.filter(m => m.id_meta !== idMeta);
    this.salvar(this.db);
  }

  public saveTarefa(
    tarefa: Omit<TarefaEntity, 'id_tarefa' | 'criada_em' | 'concluida'> & {
      id_tarefa?: string;
      criada_em?: string;
      concluida?: boolean;
    }
  ): TarefaEntity {
    if (!this.db.tarefas) this.db.tarefas = [];
    const nowIso = new Date().toISOString();
    const dataNorm = normalizarDataIso(tarefa.data_vencimento) || tarefa.data_vencimento || nowIso.slice(0, 10);
    const horaNorm = tarefa.hora ? (normalizarHoraHHMM(tarefa.hora) || undefined) : undefined;
    const existingIdx = tarefa.id_tarefa
      ? this.db.tarefas.findIndex(t => t.id_tarefa === tarefa.id_tarefa)
      : -1;

    if (existingIdx >= 0) {
      const existing = this.db.tarefas[existingIdx];
      const cancelada = tarefa.cancelada !== undefined ? tarefa.cancelada : existing.cancelada;
      const concluida = cancelada ? false : (tarefa.concluida ?? existing.concluida);
      const updated: TarefaEntity = {
        ...existing,
        ...tarefa,
        id_tarefa: existing.id_tarefa,
        titulo: tarefa.titulo.trim(),
        descricao: tarefa.descricao?.trim() || undefined,
        data_vencimento: dataNorm,
        hora: tarefa.hora !== undefined ? horaNorm : existing.hora,
        concluida,
        cancelada: Boolean(cancelada) || undefined,
        concluida_em: concluida ? (existing.concluida_em || nowIso) : undefined,
        cancelada_em: cancelada ? (existing.cancelada_em || nowIso) : undefined,
        criada_em: existing.criada_em || nowIso
      };
      this.db.tarefas[existingIdx] = updated;
      this.log('INFO', 'TASK_UPDATED', `Tarefa "${updated.titulo}" (${updated.id_tarefa}) atualizada.`);
      this.salvar(this.db);
      return updated;
    }

    const created: TarefaEntity = {
      id_tarefa: `TSK-${gerarCodigoAleatorio(6)}`,
      id_oportunidade: tarefa.id_oportunidade || undefined,
      id_lead: tarefa.id_lead || undefined,
      titulo: tarefa.titulo.trim(),
      descricao: tarefa.descricao?.trim() || undefined,
      data_vencimento: dataNorm,
      hora: horaNorm,
      concluida: Boolean(tarefa.concluida),
      cancelada: Boolean(tarefa.cancelada) || undefined,
      responsavel_id: tarefa.responsavel_id || 'USR-001',
      criada_em: tarefa.criada_em || nowIso,
      concluida_em: tarefa.concluida ? nowIso : undefined,
      cancelada_em: tarefa.cancelada ? nowIso : undefined
    };
    this.db.tarefas.unshift(created);
    this.log(
      'INFO',
      'TASK_CREATED',
      `Nova tarefa "${created.titulo}" agendada para ${formatarDataBR(dataNorm)}${horaNorm ? ` às ${horaNorm}` : ''}.`
    );
    this.salvar(this.db);
    return created;
  }

  public toggleTarefaConcluida(idTarefa: string): TarefaEntity | null {
    if (!this.db.tarefas) return null;
    const tarefa = this.db.tarefas.find(t => t.id_tarefa === idTarefa);
    if (!tarefa) return null;
    const nowIso = new Date().toISOString();
    if (tarefa.cancelada) {
      tarefa.cancelada = undefined;
      tarefa.cancelada_em = undefined;
      tarefa.concluida = false;
      tarefa.concluida_em = undefined;
      this.log('INFO', 'TASK_REOPENED', `Tarefa cancelada "${tarefa.titulo}" reaberta.`);
    } else {
      tarefa.concluida = !tarefa.concluida;
      tarefa.concluida_em = tarefa.concluida ? nowIso : undefined;
      this.log(
        'INFO',
        tarefa.concluida ? 'TASK_COMPLETED' : 'TASK_REOPENED',
        `Tarefa "${tarefa.titulo}" marcada como ${tarefa.concluida ? 'concluída' : 'pendente'}.`
      );
    }
    this.salvar(this.db);
    return tarefa;
  }

  public cancelTarefa(idTarefa: string): TarefaEntity | null {
    if (!this.db.tarefas) return null;
    const tarefa = this.db.tarefas.find(t => t.id_tarefa === idTarefa);
    if (!tarefa) return null;
    const nowIso = new Date().toISOString();
    tarefa.cancelada = true;
    tarefa.cancelada_em = nowIso;
    tarefa.concluida = false;
    tarefa.concluida_em = undefined;
    this.log('INFO', 'TASK_CANCELLED', `Tarefa "${tarefa.titulo}" (${idTarefa}) cancelada.`);
    this.salvar(this.db);
    return tarefa;
  }

  public deleteTarefa(idTarefa: string): boolean {
    if (!this.db.tarefas) return false;
    const existing = this.db.tarefas.find(t => t.id_tarefa === idTarefa);
    if (!existing) return false;
    this.db.tarefas = this.db.tarefas.filter(t => t.id_tarefa !== idTarefa);
    this.log('INFO', 'TASK_DELETED', `Tarefa "${existing.titulo}" (${idTarefa}) removida.`);
    this.salvar(this.db);
    return true;
  }

  private log(nivel: LogEntity['nivel'], acao: string, detalhes: string) {
    this.db.logs.unshift({
      id_log: `LOG-${gerarCodigoAleatorio(6)}`,
      nivel,
      origem: 'WEBAPP',
      acao,
      detalhes,
      timestamp: new Date().toISOString()
    });
    // Manter últimos 500 logs
    if (this.db.logs.length > 500) {
      this.db.logs = this.db.logs.slice(0, 500);
    }
  }
}

export const storage = new StorageService();
