import React, { useState, useMemo, useEffect } from 'react';
import { storage } from '../../services/storageService';
import { getLoggedInUser, podeAcessarTodoCrm } from '../../services/authService';
import {
  AgendamentoEntity,
  CampoFormularioEntity,
  CrmOportunidadeEntity,
  EstagioCrm,
  EventoEntity,
  LeadEntity,
  RespostaEntity,
  StatusAgendamento,
  TipoHistoricoCrm,
  UsuarioEntity,
  PagamentoGanhoRegistro
} from '../../types/database';
import {
  formatarMoedaBRL,
  formatarDataBR,
  formatarDataHoraBR,
  formatarTelefoneBR,
  gerarCodigoAleatorio,
  normalizarDataIso,
  normalizarHoraHHMM
} from '../../utils/formatters';
import {
  Plus,
  Search,
  DollarSign,
  Clock,
  Calendar,
  X,
  AlertOctagon,
  Zap,
  PauseCircle,
  ArrowRightLeft,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  MapPin,
  GraduationCap,
  FileSpreadsheet,
  Trash2,
  XCircle,
  CheckCircle2,
  UserPlus,
  Check,
  Edit,
  MessageSquareText,
  MessageCircle,
  Copy,
  ExternalLink
} from 'lucide-react';
import { NewLeadModal } from '../leads/NewLeadModal';
import { EditLeadModal } from '../leads/EditLeadModal';
import { WhatsAppQuickSendPopover } from '../whatsapp/WhatsAppQuickSendPopover';
import { WhatsAppLeadContext } from '../../services/whatsappTemplatesService';
import { GanhoPaymentModal } from './GanhoPaymentModal';
import {
  FORMA_PAGAMENTO_LABELS,
  isGanhoPagamentoPendente
} from '../../utils/produtoCustos';
import {
  EventSchedulePicker,
  SchedulePickerValue,
  createEmptyScheduleValue
} from '../leads/EventSchedulePicker';

export type ColunaCrmId = 'ENTRADA' | 'REUNIAO' | 'FOLLOW_UP_STAND_BY' | 'GANHO' | 'PERDIDO' | 'CANCELADO';

interface ColunaDef {
  id: ColunaCrmId;
  label: string;
  cor: string;
  descricao?: string;
}

const COLUNAS_CRM: ColunaDef[] = [
  { id: 'ENTRADA', label: '1. Entrada', cor: 'border-blue-500' },
  { id: 'REUNIAO', label: '2. Reunião', cor: 'border-indigo-500' },
  { id: 'FOLLOW_UP_STAND_BY', label: '3. Follow-up / Stand By', cor: 'border-amber-500' },
  { id: 'GANHO', label: '4. Ganho', cor: 'border-emerald-500' },
  { id: 'PERDIDO', label: '5. Perdido', cor: 'border-red-600' },
  { id: 'CANCELADO', label: '6. Cancelado', cor: 'border-neutral-400 dark:border-neutral-600' },
];

const MOTIVOS_PERDA_COMUNS = [
  {
    id: 'momento',
    label: 'Não tinha dinheiro',
    categoria: 'Momento',
    texto: 'Não tinha dinheiro (Momento)'
  },
  {
    id: 'interesse',
    label: 'Não teve interesse',
    categoria: 'Interesse',
    texto: 'Não teve interesse (Interesse)'
  },
  {
    id: 'necessidade',
    label: 'Já faz curso',
    categoria: 'Necessidade',
    texto: 'Já faz curso (Necessidade)'
  }
] as const;

export const CrmKanbanView: React.FC = () => {
  const db = storage.getDatabase();
  const crmCards = db.crm;
  const [currentUser, setCurrentUser] = useState<UsuarioEntity>(() => getLoggedInUser());

  useEffect(() => {
    const handleAuth = () => setCurrentUser(getLoggedInUser());
    window.addEventListener('auth_user_changed', handleAuth);
    return () => window.removeEventListener('auth_user_changed', handleAuth);
  }, []);

  const canAccessAllCrm = podeAcessarTodoCrm(currentUser);

  const [busca, setBusca] = useState('');
  const [eventoFiltro, setEventoFiltro] = useState('todos');
  const [dataFiltro, setDataFiltro] = useState('todas');
  const [horarioFiltro, setHorarioFiltro] = useState('todos');
  const [responsavelFiltro, setResponsavelFiltro] = useState('todos');
  const [statusAgdFiltro, setStatusAgdFiltro] = useState<'todos' | StatusAgendamento>('todos');
  const [followStandFiltro, setFollowStandFiltro] = useState<'FOLLOW' | 'STAND' | null>(null);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

  const toggleExpandCard = (idOportunidade: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedCardIds((prev) => ({
      ...prev,
      [idOportunidade]: !prev[idOportunidade]
    }));
  };

  // Modais
  const [cardEmEdicao, setCardEmEdicao] = useState<CrmOportunidadeEntity | null>(null);
  const [modalNovoCard, setModalNovoCard] = useState(false);
  const [modalNovoLeadOpen, setModalNovoLeadOpen] = useState(false);
  const [leadEmEdicaoCompleta, setLeadEmEdicaoCompleta] = useState<LeadEntity | null>(null);
  const [modalPerda, setModalPerda] = useState<{ idOportunidade: string; estagio: EstagioCrm } | null>(null);
  const [motivosPerdaSelecionados, setMotivosPerdaSelecionados] = useState<string[]>([]);
  const [motivoPerdaInput, setMotivoPerdaInput] = useState('');
  const [modalGanho, setModalGanho] = useState<{ idOportunidade: string; estagio: EstagioCrm } | null>(null);
  const [modalFollowStand, setModalFollowStand] = useState<{
    idOportunidade: string;
    modo: 'FOLLOW' | 'STAND';
  } | null>(null);
  const [motivoFollowStandInput, setMotivoFollowStandInput] = useState('');
  const [comentarioPopover, setComentarioPopover] = useState<{
    idOportunidade: string;
    x: number;
    y: number;
    above: boolean;
    pinned: boolean;
  } | null>(null);
  const [whatsappPopover, setWhatsappPopover] = useState<{
    idOportunidade: string;
    leadNome: string;
    rawPhone: string;
    formattedPhone: string;
    waUrl: string;
    x: number;
    y: number;
    above: boolean;
    pinned: boolean;
  } | null>(null);
  const [whatsappBalloon, setWhatsappBalloon] = useState<{
    idOportunidade?: string;
    leadName: string;
    rawPhone: string;
    context?: WhatsAppLeadContext;
    anchorRect?: { top: number; bottom: number; left: number; right: number } | null;
  } | null>(null);
  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);

  // Submissão de anotação
  const [novaNota, setNovaNota] = useState('');
  const [tipoNota, setTipoNota] = useState<TipoHistoricoCrm>('NOTA');

  // Nova Oportunidade Manual
  const [novoTitulo, setNovoTitulo] = useState('');
  const [novoProdutoNome, setNovoProdutoNome] = useState('');
  const [novoValorMensal, setNovoValorMensal] = useState<number>(0);
  const [novoParcelas, setNovoParcelas] = useState<number>(1);
  const [novoLeadId, setNovoLeadId] = useState(db.leads.find(l => !l.excluido)?.id_lead || '');
  const [novoValorEstimado, setNovoValorEstimado] = useState(5000);
  const [novoResponsavel, setNovoResponsavel] = useState('USR-001');

  const [refreshKey, setRefreshKey] = useState(0);
  const [confirmDeleteCardId, setConfirmDeleteCardId] = useState<string | null>(null);
  const [confirmCancelAgdId, setConfirmCancelAgdId] = useState<string | null>(null);

  // Editor inline de horário / encaixe / avulso no modal do card CRM
  const [crmScheduleOpen, setCrmScheduleOpen] = useState(false);
  const [crmScheduleEventoId, setCrmScheduleEventoId] = useState('');
  const [crmScheduleValue, setCrmScheduleValue] = useState<SchedulePickerValue>(() =>
    createEmptyScheduleValue()
  );
  const [crmScheduleErro, setCrmScheduleErro] = useState<string | null>(null);

  useEffect(() => {
    setCrmScheduleOpen(false);
    setCrmScheduleErro(null);
  }, [cardEmEdicao?.id_oportunidade]);

  const openCrmScheduleEditor = (
    lead: LeadEntity | undefined,
    agd: AgendamentoEntity | undefined
  ) => {
    const evId =
      agd?.id_evento ||
      lead?.origem_primeiro_evento ||
      db.eventos[0]?.id_evento ||
      '';
    const dates = evId ? storage.getEventSuggestedDates(evId) : [];
    const dataInicial =
      (agd ? normalizarDataIso(agd.data_agendamento) || agd.data_agendamento : '') ||
      dates[0] ||
      new Date().toISOString().slice(0, 10);
    const tipoAtual = agd?.tipo_atendimento || 'NORMAL';
    setCrmScheduleEventoId(evId);
    setCrmScheduleValue({
      enabled: true,
      mode: tipoAtual === 'AVULSO' ? 'AVULSO' : 'AGENDA',
      data: dataInicial,
      hora_inicio: agd ? normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio : '',
      hora_fim: agd ? normalizarHoraHHMM(agd.hora_fim) || agd.hora_fim : '',
      status: agd?.status && agd.status !== 'CANCELADO' ? agd.status : 'CONFIRMADO',
      tipo_atendimento: tipoAtual
    });
    setCrmScheduleErro(null);
    setCrmScheduleOpen(true);
  };

  const handleSaveCrmSchedule = (
    card: CrmOportunidadeEntity,
    lead: LeadEntity | undefined,
    existingAgd: AgendamentoEntity | undefined
  ) => {
    if (!lead) return;
    setCrmScheduleErro(null);
    if (!crmScheduleEventoId) {
      setCrmScheduleErro('Selecione o evento para agendar.');
      return;
    }
    if (!crmScheduleValue.data || !crmScheduleValue.hora_inicio) {
      setCrmScheduleErro('Escolha a data e o horário do atendimento.');
      return;
    }
    try {
      const savedAgd = storage.upsertManualAgendamentoForLead({
        id_lead: lead.id_lead,
        id_evento: crmScheduleEventoId,
        id_agendamento: existingAgd?.id_agendamento,
        id_oportunidade_crm: card.id_oportunidade,
        data_agendamento: crmScheduleValue.data,
        hora_inicio: crmScheduleValue.hora_inicio,
        hora_fim: crmScheduleValue.hora_fim || undefined,
        status: crmScheduleValue.status,
        tipo_atendimento: crmScheduleValue.tipo_atendimento
      });
      setCrmScheduleOpen(false);
      const updatedCard = storage
        .getDatabase()
        .crm.find(c => c.id_oportunidade === card.id_oportunidade);
      if (updatedCard) {
        setCardEmEdicao({ ...updatedCard, id_agendamento_origem: savedAgd.id_agendamento });
      }
      setRefreshKey(k => k + 1);
    } catch (err) {
      setCrmScheduleErro(err instanceof Error ? err.message : 'Erro ao salvar horário.');
    }
  };

  useEffect(() => {
    const unsub = storage.subscribe(() => {
      setRefreshKey(k => k + 1);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!cardEmEdicao) return;
    const latest = storage.getDatabase().crm.find(c => c.id_oportunidade === cardEmEdicao.id_oportunidade);
    if (!latest) {
      setCardEmEdicao(null);
    } else if (latest !== cardEmEdicao) {
      setCardEmEdicao(latest);
    }
  }, [refreshKey, db.crm]);

  // Mapas de acesso rápido para relacionar Agendamento, Evento, Lead e Responsável
  const agendamentosById = useMemo(() => {
    const map = new Map<string, AgendamentoEntity>();
    db.agendamentos.forEach((a) => map.set(a.id_agendamento, a));
    return map;
  }, [db.agendamentos, refreshKey]);

  const eventosById = useMemo(() => {
    const map = new Map<string, EventoEntity>();
    db.eventos.forEach((ev) => map.set(ev.id_evento, ev));
    return map;
  }, [db.eventos, refreshKey]);

  const leadsById = useMemo(() => {
    const map = new Map<string, LeadEntity>();
    db.leads.forEach((l) => map.set(l.id_lead, l));
    return map;
  }, [db.leads, refreshKey]);

  const usuariosById = useMemo(() => {
    const map = new Map<string, UsuarioEntity>();
    db.usuarios.forEach((u) => map.set(u.id_usuario, u));
    return map;
  }, [db.usuarios, refreshKey]);

  const camposById = useMemo(() => {
    const map = new Map<string, CampoFormularioEntity>();
    db.campos_formulario.forEach((c) => map.set(c.id_campo, c));
    return map;
  }, [db.campos_formulario, refreshKey]);

  const normalizeText = (value: string) =>
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const scoreCampoAlunoGanhador = (campo?: CampoFormularioEntity): number => {
    if (!campo) return 0;
    const txt = normalizeText(`${campo.label} ${campo.nome_campo}`);
    if (txt.includes('aluno') && txt.includes('ganhador')) return 100;
    if (txt.includes('ganhador')) return 90;
    if (txt.includes('aluno') && txt.includes('nome')) return 85;
    if (txt.includes('aluno')) return 80;
    if (txt.includes('estudante') || txt.includes('bolsista') || txt.includes('contemplado')) return 70;
    if (txt.includes('filho') || txt.includes('crianca') || txt.includes('jovem')) return 60;
    return 0;
  };

  const scoreCampoEscolaLocal = (campo?: CampoFormularioEntity): number => {
    if (!campo) return 0;
    const txt = normalizeText(`${campo.label} ${campo.nome_campo}`);
    if (txt.includes('escola')) return 100;
    if (txt.includes('colegio') || txt.includes('instituicao')) return 90;
    if (txt.includes('local') || txt.includes('unidade') || txt.includes('bairro')) return 80;
    return 0;
  };

  const getBestRespostaByScore = (
    respostas: RespostaEntity[],
    scorer: (campo?: CampoFormularioEntity) => number
  ): string => {
    let bestScore = 0;
    let bestValue = '';
    for (const r of respostas) {
      const val = (r.valor || '').trim();
      if (!val) continue;
      const sc = scorer(camposById.get(r.id_campo));
      if (sc > bestScore) {
        bestScore = sc;
        bestValue = val;
      }
    }
    return bestValue;
  };

  const findAgendamentoForCard = (card: CrmOportunidadeEntity): AgendamentoEntity | undefined => {
    if (card.id_agendamento_origem) {
      const direct = agendamentosById.get(card.id_agendamento_origem);
      if (direct) return direct;
    }
    const candidates = db.agendamentos.filter((a) => a.id_lead === card.id_lead);
    if (candidates.length === 0) return undefined;
    return [...candidates].sort((a, b) => {
      const cancA = a.status === 'CANCELADO' ? 1 : 0;
      const cancB = b.status === 'CANCELADO' ? 1 : 0;
      if (cancA !== cancB) return cancA - cancB;
      const keyA = `${normalizarDataIso(a.data_agendamento)} ${normalizarHoraHHMM(a.hora_inicio)}`;
      const keyB = `${normalizarDataIso(b.data_agendamento)} ${normalizarHoraHHMM(b.hora_inicio)}`;
      return keyB.localeCompare(keyA);
    })[0];
  };

  const getCardContext = (card: CrmOportunidadeEntity) => {
    const lead = leadsById.get(card.id_lead);
    const agendamento = findAgendamentoForCard(card);

    let evento: EventoEntity | undefined = agendamento?.id_evento
      ? eventosById.get(agendamento.id_evento)
      : undefined;

    if (!evento && card.produto_nome) {
      evento = db.eventos.find(
        (ev) => ev.produto_nome === card.produto_nome || ev.nome === card.produto_nome
      );
    }
    if (!evento && !agendamento && lead?.origem_primeiro_evento) {
      evento = eventosById.get(lead.origem_primeiro_evento);
    }

    const agdIdForResp = agendamento?.id_agendamento || card.id_agendamento_origem;
    const respostasAgendamento = agdIdForResp
      ? db.respostas.filter((r) => r.id_agendamento === agdIdForResp)
      : [];
    const respostasLead = lead
      ? db.respostas.filter((r) => r.id_lead === lead.id_lead)
      : [];
    const respostasCard = respostasAgendamento.length > 0 ? respostasAgendamento : respostasLead;

    const respostaPorCampo = new Map<string, string>();
    for (const r of respostasCard) {
      if (r.id_campo && !respostaPorCampo.has(r.id_campo) && (r.valor || '').trim()) {
        respostaPorCampo.set(r.id_campo, String(r.valor).trim());
      }
    }

    const camposEventoOrdenados = evento
      ? db.campos_formulario
          .filter((c) => c.id_evento === evento!.id_evento && c.ativo)
          .sort((a, b) => a.ordem - b.ordem)
      : [];

    const primeirasDuasPerguntas: { id_campo: string; label: string; valor: string }[] =
      camposEventoOrdenados.length > 0
        ? camposEventoOrdenados.slice(0, 2).map((campo) => ({
            id_campo: campo.id_campo,
            label: campo.label,
            valor: respostaPorCampo.get(campo.id_campo) || ''
          }))
        : respostasCard.slice(0, 2).map((resp) => {
            const c = camposById.get(resp.id_campo);
            return {
              id_campo: resp.id_campo,
              label: c?.label || resp.id_campo,
              valor: String(resp.valor || '').trim()
            };
          });

    const alunoFromAgd = getBestRespostaByScore(respostasAgendamento, scoreCampoAlunoGanhador);
    const alunoFromLeadRespostas = getBestRespostaByScore(respostasLead, scoreCampoAlunoGanhador);
    const alunoGanhador =
      alunoFromAgd ||
      (agendamento?.aluno_ganhador || '').trim() ||
      (lead?.aluno_ganhador || '').trim() ||
      alunoFromLeadRespostas;

    // Local vem exclusivamente do campo Local/Escola do agendamento ou lead (nunca da 1ª pergunta de aluno)
    const escolaFromAgd = getBestRespostaByScore(
      respostasAgendamento.filter((r) => scoreCampoAlunoGanhador(camposById.get(r.id_campo)) === 0),
      scoreCampoEscolaLocal
    );
    const escolaFromLeadRespostas = getBestRespostaByScore(
      respostasLead.filter((r) => scoreCampoAlunoGanhador(camposById.get(r.id_campo)) === 0),
      scoreCampoEscolaLocal
    );
    const escolaLocal =
      (agendamento?.local || '').trim() ||
      (lead?.local || lead?.empresa || '').trim() ||
      escolaFromAgd ||
      escolaFromLeadRespostas;

    const cleanedTitulo = card.titulo
      .replace(/^Atendimento:\s*/i, '')
      .replace(/\s*\([^)]*\)\s*$/, '')
      .trim();
    const leadNomeDisplay = lead?.nome?.trim() || cleanedTitulo || card.titulo;

    return {
      lead,
      agendamento,
      evento,
      camposEventoOrdenados,
      respostasCard,
      respostaPorCampo,
      primeirasDuasPerguntas,
      alunoGanhador,
      escolaLocal,
      leadNomeDisplay
    };
  };

  // Helper para verificar se o card pertence à coluna
  const isCardInColumn = (card: CrmOportunidadeEntity, colunaId: ColunaCrmId): boolean => {
    if (colunaId === 'FOLLOW_UP_STAND_BY') {
      return (
        card.estagio === 'FOLLOW_UP_STAND_BY' ||
        card.estagio === 'FOLLOW_UP' ||
        card.estagio === 'STAND_BY'
      );
    }
    return card.estagio === colunaId;
  };

  // Helper para obter se o card é Follow ou Stand
  const getCardSubStatus = (card: CrmOportunidadeEntity): 'FOLLOW' | 'STAND' => {
    if (card.sub_status) return card.sub_status;
    if (card.estagio === 'STAND_BY') return 'STAND';
    return 'FOLLOW';
  };

  const handleSelectEventoFiltro = (nextEventoId: string) => {
    setEventoFiltro(nextEventoId);
    setDataFiltro('todas');
    setHorarioFiltro('todos');
  };

  const handleLimparFiltros = () => {
    setBusca('');
    setEventoFiltro('todos');
    setDataFiltro('todas');
    setHorarioFiltro('todos');
    setResponsavelFiltro('todos');
    setStatusAgdFiltro('todos');
    setFollowStandFiltro(null);
  };

  const temFiltroAtivo =
    Boolean(busca.trim()) ||
    eventoFiltro !== 'todos' ||
    dataFiltro !== 'todas' ||
    horarioFiltro !== 'todos' ||
    responsavelFiltro !== 'todos' ||
    statusAgdFiltro !== 'todos' ||
    followStandFiltro !== null;

  // Contagem de cards por Evento para o seletor
  const contagemPorEvento = useMemo(() => {
    const counts = new Map<string, number>();
    crmCards.forEach((card) => {
      const { evento } = getCardContext(card);
      if (evento) {
        counts.set(evento.id_evento, (counts.get(evento.id_evento) || 0) + 1);
      }
    });
    return counts;
  }, [crmCards, agendamentosById, eventosById, leadsById, db.eventos]);

  // Cards pré-filtrados por Evento, Responsável e Busca (base para listar Datas e Horários disponíveis)
  const cardsBaseEventoBusca = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return crmCards.filter((card) => {
      if (responsavelFiltro !== 'todos' && card.responsavel_id !== responsavelFiltro) return false;
      const {
        lead,
        agendamento,
        evento,
        primeirasDuasPerguntas,
        alunoGanhador,
        escolaLocal,
        leadNomeDisplay
      } = getCardContext(card);
      if (lead?.excluido) return false;
      if (!canAccessAllCrm) {
        const isOwner =
          card.responsavel_id === currentUser.id_usuario ||
          evento?.responsavel_id === currentUser.id_usuario ||
          lead?.responsavel_id === currentUser.id_usuario;
        if (!isOwner) return false;
      }
      if (eventoFiltro !== 'todos' && evento?.id_evento !== eventoFiltro) return false;
      if (!termo) return true;
      return (
        leadNomeDisplay.toLowerCase().includes(termo) ||
        card.titulo.toLowerCase().includes(termo) ||
        alunoGanhador.toLowerCase().includes(termo) ||
        escolaLocal.toLowerCase().includes(termo) ||
        primeirasDuasPerguntas.some((p) => p.valor.toLowerCase().includes(termo)) ||
        (lead && (
          lead.nome.toLowerCase().includes(termo) ||
          (lead.local || '').toLowerCase().includes(termo) ||
          (lead.whatsapp || '').includes(termo)
        )) ||
        (agendamento && agendamento.protocolo.toLowerCase().includes(termo)) ||
        (evento && evento.nome.toLowerCase().includes(termo))
      );
    });
  }, [crmCards, busca, responsavelFiltro, eventoFiltro, agendamentosById, eventosById, leadsById, camposById, db.eventos, db.campos_formulario, db.respostas, canAccessAllCrm, currentUser.id_usuario]);

  // Datas disponíveis nos cards do filtro atual
  const datasDisponiveis = useMemo(() => {
    const set = new Set<string>();
    cardsBaseEventoBusca.forEach((card) => {
      const agd = findAgendamentoForCard(card);
      const dataIso = normalizarDataIso(agd?.data_agendamento);
      if (dataIso) {
        set.add(dataIso);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cardsBaseEventoBusca, agendamentosById, db.agendamentos]);

  // Lista de Horários da Agenda (combina slots configurados do Evento + horários com agendamentos no CRM)
  const horariosAgendaFiltro = useMemo(() => {
    const slotMap = new Map<string, { hora_inicio: string; hora_fim: string; count: number }>();

    if (eventoFiltro !== 'todos') {
      db.horarios
        .filter((h) => h.id_evento === eventoFiltro && h.ativo)
        .forEach((h) => {
          const hi = normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio;
          const hf = normalizarHoraHHMM(h.hora_fim) || h.hora_fim || hi;
          if (hi && !slotMap.has(hi)) {
            slotMap.set(hi, {
              hora_inicio: hi,
              hora_fim: hf,
              count: 0
            });
          }
        });
    } else {
      db.horarios
        .filter((h) => h.ativo)
        .forEach((h) => {
          const hi = normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio;
          const hf = normalizarHoraHHMM(h.hora_fim) || h.hora_fim || hi;
          if (hi && !slotMap.has(hi)) {
            slotMap.set(hi, {
              hora_inicio: hi,
              hora_fim: hf,
              count: 0
            });
          }
        });
    }

    cardsBaseEventoBusca.forEach((card) => {
      const agd = findAgendamentoForCard(card);
      const hi = normalizarHoraHHMM(agd?.hora_inicio);
      const hf = normalizarHoraHHMM(agd?.hora_fim) || hi;
      const dataIso = normalizarDataIso(agd?.data_agendamento);
      if (!agd || !hi) return;
      if (dataFiltro !== 'todas' && dataIso !== dataFiltro) return;

      const existing = slotMap.get(hi);
      if (existing) {
        existing.count += 1;
      } else {
        slotMap.set(hi, {
          hora_inicio: hi,
          hora_fim: hf,
          count: 1
        });
      }
    });

    const list = Array.from(slotMap.values());
    // Quando nenhum evento específico estiver selecionado, prioriza horários configurados ou com leads
    return list.sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
  }, [eventoFiltro, dataFiltro, db.horarios, cardsBaseEventoBusca, agendamentosById, db.agendamentos]);

  // Cards Filtrados finais (Evento + Data + Horário + Status + Responsável + Busca)
  const cardsFiltrados = useMemo(() => {
    return cardsBaseEventoBusca.filter((card) => {
      const agd = findAgendamentoForCard(card);
      if (dataFiltro !== 'todas' || horarioFiltro !== 'todos') {
        if (!agd) return false;
        const dataIso = normalizarDataIso(agd.data_agendamento);
        const hi = normalizarHoraHHMM(agd.hora_inicio);
        if (dataFiltro !== 'todas' && dataIso !== dataFiltro) return false;
        if (horarioFiltro !== 'todos' && hi !== horarioFiltro) return false;
      }
      if (statusAgdFiltro !== 'todos') {
        if (statusAgdFiltro === 'CANCELADO') {
          if (agd?.status !== 'CANCELADO' && card.estagio !== 'CANCELADO') return false;
        } else if (statusAgdFiltro === 'CONFIRMADO') {
          if (!agd || (agd.status && agd.status !== 'CONFIRMADO')) return false;
        } else {
          if (agd?.status !== statusAgdFiltro) return false;
        }
      }
      return true;
    });
  }, [cardsBaseEventoBusca, dataFiltro, horarioFiltro, statusAgdFiltro, agendamentosById, db.agendamentos]);

  const valorTotalAberto = useMemo(() => {
    return cardsFiltrados
      .filter(c => c.estagio !== 'GANHO' && c.estagio !== 'PERDIDO' && c.estagio !== 'CANCELADO')
      .reduce((acc, c) => acc + (c.valor_estimado || 0), 0);
  }, [cardsFiltrados]);

  const handleDragStart = (idOportunidade: string) => {
    setDraggedCardId(idOportunidade);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (colunaDestino: ColunaCrmId) => {
    if (!draggedCardId) return;

    const card = crmCards.find(c => c.id_oportunidade === draggedCardId);
    if (!card) {
      setDraggedCardId(null);
      return;
    }

    if (isCardInColumn(card, colunaDestino)) {
      setDraggedCardId(null);
      return;
    }

    if (colunaDestino === 'PERDIDO') {
      const cardAlvo = crmCards.find(c => c.id_oportunidade === draggedCardId);
      openPerdaModal(draggedCardId, cardAlvo?.motivo_perda);
      setDraggedCardId(null);
      return;
    }

    if (colunaDestino === 'GANHO') {
      setModalGanho({ idOportunidade: draggedCardId, estagio: 'GANHO' });
      setDraggedCardId(null);
      return;
    }

    const novoEstagio: EstagioCrm = colunaDestino;
    storage.updateCrmStage(draggedCardId, novoEstagio);
    setDraggedCardId(null);
    setRefreshKey(k => k + 1);
  };

  const openFollowStandModal = (card: CrmOportunidadeEntity, modo: 'FOLLOW' | 'STAND') => {
    setComentarioPopover(null);
    setModalFollowStand({ idOportunidade: card.id_oportunidade, modo });
    setMotivoFollowStandInput(
      modo === 'FOLLOW' ? card.motivo_followup || '' : card.motivo_standby || ''
    );
  };

  const handleConfirmarFollowStand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalFollowStand) return;
    storage.toggleCardFollowStand(
      modalFollowStand.idOportunidade,
      modalFollowStand.modo,
      motivoFollowStandInput
    );
    if (cardEmEdicao && cardEmEdicao.id_oportunidade === modalFollowStand.idOportunidade) {
      const atualizado = storage
        .getDatabase()
        .crm.find(c => c.id_oportunidade === modalFollowStand.idOportunidade);
      if (atualizado) setCardEmEdicao({ ...atualizado });
    }
    setModalFollowStand(null);
    setMotivoFollowStandInput('');
    setRefreshKey(k => k + 1);
  };

  const openComentarioPopover = (
    idOportunidade: string,
    targetEl: HTMLElement,
    pinned: boolean
  ) => {
    setWhatsappPopover(null);
    const rect = targetEl.getBoundingClientRect();
    const popoverWidth = 272;
    const margin = 12;
    const rawX = rect.right - popoverWidth;
    const x = Math.max(margin, Math.min(rawX, window.innerWidth - popoverWidth - margin));
    const above = rect.top > 180;
    const y = above ? rect.top - 8 : rect.bottom + 8;
    setComentarioPopover({ idOportunidade, x, y, above, pinned });
  };

  const getWhatsAppUrl = (raw?: string): string => {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '';
    const withCountry = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
    return `https://wa.me/${withCountry}`;
  };

  const openWhatsappPopover = (
    idOportunidade: string,
    leadNome: string,
    rawPhone: string,
    targetEl: HTMLElement,
    pinned: boolean
  ) => {
    setComentarioPopover(null);
    const rect = targetEl.getBoundingClientRect();
    const popoverWidth = 248;
    const margin = 12;
    const rawX = rect.right - popoverWidth;
    const x = Math.max(margin, Math.min(rawX, window.innerWidth - popoverWidth - margin));
    const above = rect.top > 150;
    const y = above ? rect.top - 8 : rect.bottom + 8;
    const formattedPhone = rawPhone ? formatarTelefoneBR(rawPhone) : '';
    const waUrl = getWhatsAppUrl(rawPhone);
    setWhatsappPopover({
      idOportunidade,
      leadNome,
      rawPhone,
      formattedPhone,
      waUrl,
      x,
      y,
      above,
      pinned
    });
  };

  const openPerdaModal = (idOportunidade: string, motivoExistente?: string) => {
    const raw = (motivoExistente || '').trim();
    if (!raw || raw === 'Sem motivo detalhado informado') {
      setMotivosPerdaSelecionados([]);
      setMotivoPerdaInput('');
      setModalPerda({ idOportunidade, estagio: 'PERDIDO' });
      return;
    }
    const selecionados: string[] = [];
    let restante = raw;
    for (const item of MOTIVOS_PERDA_COMUNS) {
      if (restante.toLowerCase().includes(item.texto.toLowerCase())) {
        selecionados.push(item.texto);
        restante = restante.replace(new RegExp(item.texto.replace(/[()]/g, '\\$&'), 'i'), '');
      }
    }
    restante = restante
      .replace(/^[\s·—\-;,]+|[\s·—\-;,]+$/g, '')
      .replace(/\s*[·;]\s*[·;]\s*/g, ' · ')
      .trim();
    setMotivosPerdaSelecionados(selecionados);
    setMotivoPerdaInput(restante);
    setModalPerda({ idOportunidade, estagio: 'PERDIDO' });
  };

  const toggleMotivoPerdaComum = (texto: string) => {
    setMotivosPerdaSelecionados(prev =>
      prev.includes(texto) ? prev.filter(item => item !== texto) : [...prev, texto]
    );
  };

  const handleConfirmarPerda = () => {
    if (!modalPerda) return;
    const detalheLivre = motivoPerdaInput.trim();
    const partes: string[] = [];
    if (motivosPerdaSelecionados.length > 0) {
      partes.push(motivosPerdaSelecionados.join(' · '));
    }
    if (detalheLivre) {
      partes.push(detalheLivre);
    }
    const motivoFinal = partes.join(' — ') || 'Sem motivo detalhado informado';
    storage.updateCrmStage(modalPerda.idOportunidade, 'PERDIDO', {
      motivoPerda: motivoFinal,
      descricao: `Oportunidade dada como perdida. Motivo: ${motivoFinal}`
    });
    if (cardEmEdicao && cardEmEdicao.id_oportunidade === modalPerda.idOportunidade) {
      const atualizado = storage
        .getDatabase()
        .crm.find((c) => c.id_oportunidade === modalPerda.idOportunidade);
      if (atualizado) setCardEmEdicao({ ...atualizado });
    }
    setModalPerda(null);
    setMotivosPerdaSelecionados([]);
    setMotivoPerdaInput('');
    setRefreshKey(k => k + 1);
  };

  const handleConfirmarGanho = (
    registro: PagamentoGanhoRegistro,
    descricaoHistorico: string
  ) => {
    if (!modalGanho) return;
    storage.updateCrmStage(modalGanho.idOportunidade, 'GANHO', {
      valorFechado: registro.total_contrato,
      pagamentoGanho: registro,
      descricao: descricaoHistorico
    });
    if (cardEmEdicao && cardEmEdicao.id_oportunidade === modalGanho.idOportunidade) {
      const atualizado = storage
        .getDatabase()
        .crm.find((c) => c.id_oportunidade === modalGanho.idOportunidade);
      if (atualizado) setCardEmEdicao({ ...atualizado });
    }
    setModalGanho(null);
    setRefreshKey(k => k + 1);
  };

  const handleCriarCardManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoTitulo.trim() || !novoLeadId) return;

    const idOp = `CRM-${gerarCodigoAleatorio(6)}`;
    const nowIso = new Date().toISOString();

    const novoCard: CrmOportunidadeEntity = {
      id_oportunidade: idOp,
      id_lead: novoLeadId,
      titulo: novoTitulo.trim(),
      produto_nome: novoProdutoNome.trim() || undefined,
      produto_valor_mensal: novoValorMensal > 0 ? novoValorMensal : undefined,
      produto_parcelas: novoValorMensal > 0 ? Math.max(1, novoParcelas) : undefined,
      estagio: 'ENTRADA',
      sub_status: 'FOLLOW',
      valor_estimado: Number(novoValorEstimado) || 0,
      valor_fechado: 0,
      responsavel_id: novoResponsavel,
      data_proximo_followup: new Date().toISOString().slice(0, 10),
      ordem_coluna: 1,
      criado_em: nowIso,
      atualizado_em: nowIso
    };

    storage.saveCrmOpportunity(novoCard);
    storage.addCrmHistory(idOp, 'MUDANCA_ESTAGIO', 'Oportunidade criada manualmente no CRM');

    setModalNovoCard(false);
    setNovoTitulo('');
    setNovoProdutoNome('');
    setNovoValorMensal(0);
    setNovoParcelas(1);
    setRefreshKey(k => k + 1);
  };

  const handleAddAnotacao = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardEmEdicao || !novaNota.trim()) return;

    storage.addCrmHistory(cardEmEdicao.id_oportunidade, tipoNota, novaNota.trim());
    setNovaNota('');
    setRefreshKey(k => k + 1);
  };

  const historicoDoCard = useMemo(() => {
    if (!cardEmEdicao) return [];
    return db.historico_crm.filter(h => h.id_oportunidade === cardEmEdicao.id_oportunidade);
  }, [cardEmEdicao, db.historico_crm, refreshKey]);

  const handleAlterarStatusAgendamento = (idAgendamento: string, novoStatus: StatusAgendamento) => {
    if (novoStatus === 'CANCELADO') {
      storage.adminCancelAgendamento(
        idAgendamento,
        'Cancelado pelo operador no CRM Kanban para liberar novo agendamento',
        currentUser.id_usuario
      );
      setConfirmCancelAgdId(null);
    } else {
      storage.updateAgendamentoStatus(idAgendamento, novoStatus);
    }
    if (cardEmEdicao) {
      const atualizado = storage
        .getDatabase()
        .crm.find((c) => c.id_oportunidade === cardEmEdicao.id_oportunidade);
      if (atualizado) setCardEmEdicao({ ...atualizado });
    }
    setRefreshKey(k => k + 1);
  };

  const handleExcluirCardKanban = (idOportunidade: string) => {
    storage.deleteCrmOpportunity(idOportunidade);
    setConfirmDeleteCardId(null);
    if (cardEmEdicao?.id_oportunidade === idOportunidade) {
      setCardEmEdicao(null);
    }
    setRefreshKey(k => k + 1);
  };

  const eventoSelecionadoObj = eventoFiltro !== 'todos' ? eventosById.get(eventoFiltro) : undefined;

  const formatStatusAgendamentoLabel = (status?: StatusAgendamento) => {
    switch (status) {
      case 'REALIZADO':
        return { label: 'Realizado', cls: 'bg-emerald-600 text-white border-emerald-600 shadow-2xs' };
      case 'CANCELADO':
        return { label: 'Cancelou', cls: 'bg-red-600 text-white border-red-600 shadow-2xs' };
      case 'NO_SHOW':
        return { label: 'Não compareceu', cls: 'bg-amber-400 text-amber-950 border-amber-500 shadow-2xs' };
      default:
        return { label: 'Confirmado', cls: 'bg-white text-neutral-900 border-neutral-400 shadow-2xs' };
    }
  };

  return (
    <div className="space-y-2">
      {/* Card Unificado Otimizado */}
      <div className="p-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2 shadow-sm transition-colors">
        {/* Linha Principal: Título, Filtros Expandidos e Totais */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-[300px]">
            <h2 className="text-sm font-bold text-neutral-900 dark:text-white tracking-tight shrink-0">
              CRM
            </h2>
            {eventoSelecionadoObj && (
              <span className="px-2 py-0.5 rounded bg-orange-500/10 border border-orange-500/30 text-orange-600 dark:text-orange-400 text-[10px] font-semibold truncate max-w-[120px]">
                {eventoSelecionadoObj.nome}
              </span>
            )}
            <span className="text-[10px] text-neutral-500 dark:text-neutral-400 shrink-0">
              ({cardsFiltrados.length})
            </span>

            {/* Filtros ocupando o espaço disponível entre o título e os totais */}
            <div className="flex items-center gap-1.5 flex-1 min-w-0 ml-1">
              <div className="relative flex-1 min-w-[130px] max-w-[200px]">
                <Search className="w-3 h-3 text-neutral-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Pesquisar..."
                  className="w-full pl-7 pr-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-[11px] text-neutral-900 dark:text-white placeholder-neutral-400 focus:outline-none focus:border-orange-500"
                />
              </div>

              <select
                value={eventoFiltro}
                onChange={(e) => handleSelectEventoFiltro(e.target.value)}
                aria-label="Filtrar por Evento"
                className="flex-1 min-w-[110px] max-w-[160px] px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-[11px] text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500 truncate"
              >
                <option value="todos">Todos Eventos</option>
                {db.eventos.map(ev => (
                  <option key={ev.id_evento} value={ev.id_evento}>
                    {ev.nome}
                  </option>
                ))}
              </select>

              <select
                value={dataFiltro}
                onChange={(e) => setDataFiltro(e.target.value)}
                aria-label="Filtrar por Data"
                className="w-28 px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-[11px] text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500 truncate"
              >
                <option value="todas">Todas Datas</option>
                {datasDisponiveis.map(dt => (
                  <option key={dt} value={dt}>
                    {formatarDataBR(dt)}
                  </option>
                ))}
              </select>

              <select
                value={horarioFiltro}
                onChange={(e) => setHorarioFiltro(e.target.value)}
                aria-label="Filtrar por Horário"
                className="w-28 px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-[11px] text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500 truncate"
              >
                <option value="todos">Todos Horários</option>
                {horariosAgendaFiltro.map(slot => (
                  <option key={slot.hora_inicio} value={slot.hora_inicio}>
                    {slot.hora_inicio} ({slot.count})
                  </option>
                ))}
              </select>

              <select
                value={statusAgdFiltro}
                onChange={(e) => setStatusAgdFiltro(e.target.value as 'todos' | StatusAgendamento)}
                aria-label="Filtrar por Status do Atendimento"
                className="w-32 px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-[11px] text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500 truncate"
              >
                <option value="todos">Todos Status</option>
                <option value="CONFIRMADO">Confirmado</option>
                <option value="REALIZADO">Realizado</option>
                <option value="NO_SHOW">Não compareceu</option>
                <option value="CANCELADO">Cancelou</option>
              </select>

              <select
                value={responsavelFiltro}
                onChange={(e) => setResponsavelFiltro(e.target.value)}
                aria-label="Filtrar por Responsável"
                className="w-24 px-1.5 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-[11px] text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500 truncate"
              >
                <option value="todos">Resp.</option>
                {db.usuarios.map(u => (
                  <option key={u.id_usuario} value={u.id_usuario}>
                    {u.nome.split(' ')[0]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Lado Direito: Aberto e Botão + Novo */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2 py-0.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded text-[10px] flex items-center gap-1 font-mono">
              <span className="text-neutral-500 font-semibold">Aberto:</span>
              <span className="font-bold text-orange-600 dark:text-orange-400">
                {formatarMoedaBRL(valorTotalAberto)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setModalNovoLeadOpen(true)}
              title="Cadastrar novo lead completo (com evento e perguntas)"
              className="px-2.5 py-1 bg-orange-600 hover:bg-orange-500 text-white rounded text-[11px] font-semibold shadow-xs flex items-center gap-1 transition-colors cursor-pointer"
            >
              <UserPlus className="w-3 h-3" />
              <span>Novo Lead</span>
            </button>

            <button
              type="button"
              onClick={() => setModalNovoCard(true)}
              title="Criar oportunidade para um lead já cadastrado"
              className="px-2.5 py-1 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 rounded text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Card</span>
            </button>
          </div>
        </div>

        {/* Linha 2: Horários da Agenda (Chips em 1 clique) */}
        {horariosAgendaFiltro.length > 0 && (
          <div className="pt-1.5 border-t border-neutral-200/70 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 mr-1 flex items-center gap-1">
                <Clock className="w-3 h-3 text-orange-500" />
                Horários:
              </span>
              <button
                type="button"
                onClick={() => setHorarioFiltro('todos')}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                  horarioFiltro === 'todos'
                    ? 'bg-orange-600 text-white border-orange-600 shadow-xs'
                    : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-orange-400'
                }`}
              >
                Todos ({cardsBaseEventoBusca.filter(c => {
                  if (dataFiltro === 'todas') return true;
                  const ag = findAgendamentoForCard(c);
                  return normalizarDataIso(ag?.data_agendamento) === dataFiltro;
                }).length})
              </button>
              {horariosAgendaFiltro.map((slot) => {
                const isSelected = horarioFiltro === slot.hora_inicio;
                return (
                  <button
                    key={slot.hora_inicio}
                    type="button"
                    onClick={() => setHorarioFiltro(isSelected ? 'todos' : slot.hora_inicio)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors flex items-center gap-1 cursor-pointer ${
                      isSelected
                        ? 'bg-orange-600 text-white border-orange-600 shadow-xs'
                        : slot.count > 0
                          ? 'bg-neutral-50 dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 border-neutral-300 dark:border-neutral-700 hover:border-orange-400'
                          : 'bg-neutral-50/50 dark:bg-neutral-950/40 text-neutral-400 dark:text-neutral-500 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                    }`}
                  >
                    <span>{slot.hora_inicio}</span>
                    <span className={`px-1 rounded text-[9px] ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-neutral-200/80 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                    }`}>
                      {slot.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {temFiltroAtivo && (
              <button
                type="button"
                onClick={handleLimparFiltros}
                className="px-2 py-0.5 rounded text-[10px] font-medium text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Limpar filtros</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* 6 Colunas do Kanban sempre em uma única linha horizontal (scroll no mobile/tablet, 6 colunas no desktop) */}
      <div className="w-full overflow-x-auto pb-4 custom-scrollbar -mx-1 px-1">
        <div className="flex xl:grid xl:grid-cols-6 gap-2.5 snap-x snap-proximity xl:snap-none w-max xl:w-full">
          {COLUNAS_CRM.map((coluna) => {
            const cardsDaColunaBase = cardsFiltrados
              .filter(c => isCardInColumn(c, coluna.id))
              .sort((a, b) => {
                const agA = findAgendamentoForCard(a);
                const agB = findAgendamentoForCard(b);
                if (agA && agB) {
                  const kA = `${normalizarDataIso(agA.data_agendamento)} ${normalizarHoraHHMM(agA.hora_inicio)}`;
                  const kB = `${normalizarDataIso(agB.data_agendamento)} ${normalizarHoraHHMM(agB.hora_inicio)}`;
                  return kA.localeCompare(kB);
                }
                if (agA) return -1;
                if (agB) return 1;
                return (a.ordem_coluna || 0) - (b.ordem_coluna || 0);
              });
            const cardsDaColuna =
              coluna.id === 'FOLLOW_UP_STAND_BY' && followStandFiltro
                ? cardsDaColunaBase.filter(c => getCardSubStatus(c) === followStandFiltro)
                : cardsDaColunaBase;
            const totalValorColuna = cardsDaColuna.reduce(
              (acc, c) => acc + (c.valor_fechado || c.valor_estimado || 0),
              0
            );

            return (
              <div
                key={coluna.id}
                onDragOver={handleDragOver}
                onDrop={() => handleDrop(coluna.id)}
                className="w-[270px] sm:w-[285px] shrink-0 xl:w-auto xl:min-w-0 snap-start bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-2.5 flex flex-col h-[calc(100vh-215px)] min-h-[460px] shadow-sm transition-colors"
              >
                {/* Header da Coluna */}
                <div className={`pb-2 mb-2 border-b-2 ${coluna.cor} flex items-center justify-between gap-1`}>
                  <div className="min-w-0 pr-0.5">
                    <h3 className="text-xs font-bold text-neutral-900 dark:text-white tracking-tight truncate" title={coluna.label}>
                      {coluna.label}
                    </h3>
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono mt-0.5 truncate">
                      {formatarMoedaBRL(totalValorColuna)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {coluna.id === 'FOLLOW_UP_STAND_BY' && (
                      <div
                        className="inline-flex items-center rounded-md border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-950 p-0.5"
                        role="group"
                        aria-label="Filtrar Follow-up ou Stand By"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setFollowStandFiltro(prev => (prev === 'FOLLOW' ? null : 'FOLLOW'))
                          }
                          title={
                            followStandFiltro === 'FOLLOW'
                              ? 'Mostrando só Follow-up · Clique para mostrar ambos'
                              : 'Filtrar apenas Follow-up'
                          }
                          aria-pressed={followStandFiltro === 'FOLLOW'}
                          className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-colors cursor-pointer ${
                            followStandFiltro === 'FOLLOW'
                              ? 'bg-amber-400 text-amber-950 shadow-xs'
                              : 'text-neutral-600 dark:text-neutral-400 hover:bg-amber-100 dark:hover:bg-amber-950/60 hover:text-amber-900 dark:hover:text-amber-200'
                          }`}
                        >
                          F
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFollowStandFiltro(prev => (prev === 'STAND' ? null : 'STAND'))
                          }
                          title={
                            followStandFiltro === 'STAND'
                              ? 'Mostrando só Stand By · Clique para mostrar ambos'
                              : 'Filtrar apenas Stand By'
                          }
                          aria-pressed={followStandFiltro === 'STAND'}
                          className={`w-5 h-5 rounded text-[10px] font-bold flex items-center justify-center transition-colors cursor-pointer ${
                            followStandFiltro === 'STAND'
                              ? 'bg-neutral-700 text-white dark:bg-neutral-200 dark:text-neutral-900 shadow-xs'
                              : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-white'
                          }`}
                        >
                          S
                        </button>
                      </div>
                    )}
                    <span className="text-xs font-mono font-bold text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-950 px-2 py-0.5 rounded-full tabular-nums shrink-0">
                      {cardsDaColuna.length}
                    </span>
                  </div>
                </div>

                {/* Lista de Cards */}
                <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                  {cardsDaColuna.length === 0 ? (
                    <div className="h-28 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-lg flex items-center justify-center text-[11px] text-neutral-400 text-center p-2">
                      {coluna.id === 'FOLLOW_UP_STAND_BY' && followStandFiltro
                        ? `Nenhum card em ${followStandFiltro === 'FOLLOW' ? 'Follow-up' : 'Stand By'}`
                        : 'Arraste cards para cá'}
                    </div>
                  ) : (
                    cardsDaColuna.map((card) => {
                      const {
                        lead,
                        agendamento,
                        evento,
                        primeirasDuasPerguntas,
                        escolaLocal,
                        leadNomeDisplay
                      } = getCardContext(card);
                      const leadWhatsappRaw = (lead?.whatsapp || '').trim();
                      const leadWhatsappUrl = getWhatsAppUrl(leadWhatsappRaw);
                      const leadWhatsappFmt = leadWhatsappRaw ? formatarTelefoneBR(leadWhatsappRaw) : '';
                      const isWaPopoverPinnedHere =
                        whatsappPopover?.idOportunidade === card.id_oportunidade &&
                        whatsappPopover.pinned;
                      const resp = usuariosById.get(card.responsavel_id);
                      const subStatus = getCardSubStatus(card);
                      const isFollowUpCol = coluna.id === 'FOLLOW_UP_STAND_BY';
                      const isCardExpanded = Boolean(expandedCardIds[card.id_oportunidade]);
                      const agStatusInfo = agendamento ? formatStatusAgendamentoLabel(agendamento.status) : null;

                      // Cor de fundo suave conforme a coluna (Follow-up/Stand By, Ganho, Perdido, Cancelado)
                      // ou, em Entrada/Reunião, conforme o status do atendimento do lead
                      let cardStyle =
                        'bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 hover:border-neutral-300 dark:hover:border-neutral-700';

                      const isPerdidoCol = coluna.id === 'PERDIDO';

                      if (isFollowUpCol) {
                        if (subStatus === 'FOLLOW') {
                          cardStyle =
                            'bg-amber-50/85 dark:bg-amber-950/35 border-amber-300/90 dark:border-amber-700/70 text-neutral-900 dark:text-amber-100 hover:border-amber-400 dark:hover:border-amber-600';
                        } else {
                          cardStyle =
                            'bg-neutral-100 dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-600';
                        }
                      } else if (coluna.id === 'GANHO') {
                        if (isGanhoPagamentoPendente(card)) {
                          cardStyle =
                            'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80 text-neutral-900 dark:text-amber-100 hover:border-amber-400 dark:hover:border-amber-500';
                        } else {
                          cardStyle =
                            'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/70 text-neutral-900 dark:text-emerald-100 hover:border-emerald-400 dark:hover:border-emerald-600';
                        }
                      } else if (isPerdidoCol) {
                        cardStyle =
                          'bg-red-500/85 dark:bg-red-800/80 border-red-600/80 dark:border-red-600/80 text-white hover:bg-red-500 dark:hover:bg-red-700/85 hover:border-red-700 dark:hover:border-red-500 shadow-xs';
                      } else if (coluna.id === 'CANCELADO') {
                        cardStyle =
                          'bg-neutral-100 dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-600';
                      } else if (
                        card.repick &&
                        (coluna.id === 'ENTRADA' ||
                          (coluna.id === 'REUNIAO' &&
                            agendamento?.status !== 'REALIZADO' &&
                            agendamento?.status !== 'CANCELADO'))
                      ) {
                        cardStyle =
                          'bg-amber-50/90 dark:bg-amber-950/35 border-amber-300/90 dark:border-amber-700/70 text-neutral-900 dark:text-amber-100 hover:border-amber-400 dark:hover:border-amber-600';
                      } else if (agendamento?.status === 'REALIZADO') {
                        cardStyle =
                          'bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70 text-neutral-900 dark:text-emerald-100 hover:border-emerald-400 dark:hover:border-emerald-600';
                      } else if (agendamento?.status === 'NO_SHOW') {
                        cardStyle =
                          'bg-amber-50/85 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70 text-neutral-900 dark:text-amber-100 hover:border-amber-400 dark:hover:border-amber-600';
                      } else if (agendamento?.status === 'CANCELADO') {
                        cardStyle =
                          'bg-red-50/75 dark:bg-red-950/30 border-red-200 dark:border-red-800/70 text-neutral-900 dark:text-red-100 hover:border-red-400 dark:hover:border-red-600';
                      }

                      return (
                        <div
                          key={card.id_oportunidade}
                          draggable
                          onDragStart={() => handleDragStart(card.id_oportunidade)}
                          onClick={() => setCardEmEdicao(card)}
                          className={`p-2.5 border rounded-lg cursor-grab active:cursor-grabbing shadow-xs hover:shadow-md transition-all space-y-1.5 select-none ${cardStyle}`}
                        >
                          {/* 1. Nome completo do lead + ícone WhatsApp + botão Excluir */}
                          <div className="flex items-start justify-between gap-1">
                            <h4 className="text-xs font-bold leading-snug break-words flex-1 min-w-0 line-clamp-2">
                              {leadNomeDisplay}
                            </h4>
                            <div className="flex items-center gap-0.5 -mt-0.5 -mr-0.5 shrink-0">
                              <button
                                type="button"
                                onMouseEnter={(e) => {
                                  if (!whatsappBalloon) {
                                    openWhatsappPopover(
                                      card.id_oportunidade,
                                      leadNomeDisplay,
                                      leadWhatsappRaw,
                                      e.currentTarget,
                                      false
                                    );
                                  }
                                }}
                                onMouseLeave={() => {
                                  setWhatsappPopover((prev) =>
                                    prev &&
                                    prev.idOportunidade === card.id_oportunidade &&
                                    !prev.pinned
                                      ? null
                                      : prev
                                  );
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setWhatsappPopover(null);
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setWhatsappBalloon({
                                    idOportunidade: card.id_oportunidade,
                                    leadName: leadNomeDisplay,
                                    rawPhone: leadWhatsappRaw,
                                    context: {
                                      nome: leadNomeDisplay,
                                      whatsapp: leadWhatsappRaw,
                                      evento: evento?.nome,
                                      edicao: evento?.nome_edicao,
                                      fase: agendamento?.fase_numero || evento?.fase_atual,
                                      data: agendamento?.data_agendamento,
                                      hora: agendamento?.hora_inicio,
                                      aluno: agendamento?.aluno_ganhador || lead?.aluno_ganhador,
                                      escola: escolaLocal || agendamento?.local || lead?.local
                                    },
                                    anchorRect: {
                                      top: rect.top,
                                      bottom: rect.bottom,
                                      left: rect.left,
                                      right: rect.right
                                    }
                                  });
                                }}
                                title={
                                  leadWhatsappFmt
                                    ? `WhatsApp: ${leadWhatsappFmt} · Clique para abrir`
                                    : 'Sem WhatsApp cadastrado'
                                }
                                aria-label="Ver ou abrir WhatsApp do lead"
                                className={`p-1 rounded transition-colors cursor-pointer ${
                                  leadWhatsappUrl
                                    ? isPerdidoCol
                                      ? 'text-emerald-200 hover:text-white hover:bg-red-800/70'
                                      : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60'
                                    : isPerdidoCol
                                      ? 'text-red-200/50 hover:bg-red-800/40'
                                      : 'text-neutral-300 dark:text-neutral-600 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                                }`}
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteCardId(card.id_oportunidade);
                                }}
                                title="Excluir card da linha de atendimento"
                                aria-label="Excluir card do Kanban"
                                className={`p-1 rounded transition-colors cursor-pointer ${
                                  isPerdidoCol
                                    ? 'text-red-100 hover:text-white hover:bg-red-800/70'
                                    : 'text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60'
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* 2. Evento agendado + Seta expandir/recolher + Data e Horário */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <div className={`flex items-center gap-1.5 text-[10px] font-medium min-w-0 flex-1 ${isPerdidoCol ? 'text-red-50' : 'opacity-80'}`}>
                                <Calendar className={`w-3 h-3 shrink-0 ${isPerdidoCol ? 'text-red-100' : 'text-orange-500'}`} />
                                <span className="truncate" title={evento?.nome || card.produto_nome || ''}>
                                  {evento ? evento.nome : (card.produto_nome || 'Evento não vinculado')}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => toggleExpandCard(card.id_oportunidade, e)}
                                aria-label={isCardExpanded ? 'Recolher informações' : 'Expandir informações'}
                                title={isCardExpanded ? 'Recolher detalhes (aluno, turma, protocolo...)' : 'Expandir detalhes (aluno, turma, protocolo...)'}
                                className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer ${
                                  isPerdidoCol
                                    ? 'text-red-100 hover:text-white hover:bg-red-800/70'
                                    : 'hover:bg-neutral-200/80 dark:hover:bg-neutral-800 text-neutral-500 dark:text-neutral-400 hover:text-orange-600 dark:hover:text-orange-400'
                                }`}
                              >
                                {isCardExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>

                            {card.repick && (
                              <div className="flex items-center gap-1 flex-wrap">
                                <span
                                  title={
                                    card.repick_fase && card.repick_fase > 1
                                      ? `Lead retornou do Follow-up ao reabrir a agenda (Repick · Fase ${card.repick_fase})`
                                      : 'Lead retornou do Follow-up ao reabrir a agenda (Repick)'
                                  }
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-bold uppercase tracking-wide ${
                                    isPerdidoCol
                                      ? 'bg-red-700/70 border-red-200/50 text-white'
                                      : 'bg-amber-300/90 dark:bg-amber-800/80 border-amber-500/80 dark:border-amber-600 text-amber-950 dark:text-amber-50 shadow-2xs'
                                  }`}
                                >
                                  <RotateCcw className="w-2.5 h-2.5 shrink-0" />
                                  <span>
                                    Repick
                                    {card.repick_fase && card.repick_fase > 1
                                      ? ` · Fase ${card.repick_fase}`
                                      : ''}
                                  </span>
                                </span>
                              </div>
                            )}

                            {agendamento ? (() => {
                              const agdDataNorm = normalizarDataIso(agendamento.data_agendamento) || agendamento.data_agendamento;
                              const agdHoraIniNorm = normalizarHoraHHMM(agendamento.hora_inicio) || agendamento.hora_inicio;
                              const agdHoraFimNorm = normalizarHoraHHMM(agendamento.hora_fim) || agendamento.hora_fim;
                              return (
                                <div className="flex flex-wrap items-center justify-between gap-1 px-1.5 py-1 rounded bg-white/80 dark:bg-neutral-900/90 border border-neutral-200/80 dark:border-neutral-800 text-[10px] font-mono">
                                  <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                                    {formatarDataBR(agdDataNorm)}
                                  </span>
                                  <span className="inline-flex items-center gap-1 font-bold text-orange-600 dark:text-orange-400">
                                    <Clock className="w-2.5 h-2.5 shrink-0" />
                                    <span>
                                      {agdHoraIniNorm || 'Sem hora'}
                                      {agdHoraFimNorm && agdHoraIniNorm && agdHoraFimNorm !== agdHoraIniNorm ? `–${agdHoraFimNorm}` : ''}
                                    </span>
                                  </span>
                                  {agendamento.tipo_atendimento === 'ENCAIXE' && (
                                    <span className="px-1 py-px rounded border text-[9px] font-sans font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700">
                                      Encaixe
                                    </span>
                                  )}
                                  {agendamento.tipo_atendimento === 'AVULSO' && (
                                    <span className="px-1 py-px rounded border text-[9px] font-sans font-bold bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 border-purple-300 dark:border-purple-700">
                                      Avulso
                                    </span>
                                  )}
                                  {agStatusInfo && (
                                    <span className={`px-1 py-px rounded border text-[9px] font-sans font-semibold ${agStatusInfo.cls}`}>
                                      {agStatusInfo.label}
                                    </span>
                                  )}
                                </div>
                              );
                            })() : (
                              card.data_proximo_followup && (
                                <div className="flex items-center gap-1 text-[10px] opacity-70 font-mono">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    Prev: {formatarDataBR(normalizarDataIso(card.data_proximo_followup) || card.data_proximo_followup)}
                                  </span>
                                </div>
                              )
                            )}

                            {coluna.id === 'GANHO' && isGanhoPagamentoPendente(card) && (
                              <div className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-amber-400 text-amber-950 text-[9.5px] font-bold">
                                <span className="truncate">
                                  {card.pagamento_ganho?.pagamento_agendado
                                    ? `Pgto agendado${
                                        card.pagamento_ganho.data_agendamento_pagamento
                                          ? ` · ${formatarDataBR(card.pagamento_ganho.data_agendamento_pagamento)}`
                                          : ''
                                      }`
                                    : 'Pgto pendente'}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Bloco Expansível: Aluno/Turma (2 primeiras perguntas), Protocolo, Local, Produto, Valor e Responsável */}
                          {isCardExpanded && (
                            <div className="space-y-1.5 pt-1.5 border-t border-current/10">
                              {primeirasDuasPerguntas.length > 0 && (
                                <div className="space-y-1">
                                  {primeirasDuasPerguntas.map((pq, idx) => (
                                    <div key={pq.id_campo} className="leading-snug break-words">
                                      <span
                                        className="text-[9.5px] opacity-65 block truncate"
                                        title={pq.label}
                                      >
                                        {pq.label}:
                                      </span>
                                      <span
                                        className={`text-[11px] block break-words ${
                                          idx === 0
                                            ? isPerdidoCol
                                              ? 'font-semibold text-white'
                                              : 'font-semibold text-orange-600 dark:text-orange-400'
                                            : isPerdidoCol
                                              ? 'font-medium text-red-50'
                                              : 'font-medium opacity-90'
                                        }`}
                                      >
                                        {pq.valor || 'Não informado'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {agendamento && (
                                <div className={`px-1.5 py-1 rounded-md border flex items-center justify-between gap-1 text-[9.5px] font-mono ${
                                  isPerdidoCol
                                    ? 'bg-red-800/70 border-red-400/40 text-red-50'
                                    : 'bg-white/80 dark:bg-neutral-900/90 border-neutral-200/90 dark:border-neutral-800 opacity-80'
                                }`}>
                                  <span>Protocolo:</span>
                                  <span className="truncate font-semibold">{agendamento.protocolo}</span>
                                </div>
                              )}

                              {escolaLocal && (
                                <p className={`text-[10px] leading-snug break-words flex items-start gap-1 ${isPerdidoCol ? 'text-red-50' : 'opacity-80'}`}>
                                  <MapPin className={`w-3 h-3 shrink-0 mt-0.5 ${isPerdidoCol ? 'text-red-100' : 'text-orange-500'}`} />
                                  <span>
                                    {evento?.label_local ? `${evento.label_local}: ` : 'Local: '}
                                    <strong>{escolaLocal}</strong>
                                  </span>
                                </p>
                              )}

                              {card.produto_nome && (
                                <p className={`text-[10px] truncate ${isPerdidoCol ? 'text-red-100' : 'text-neutral-500 dark:text-neutral-400'}`}>
                                  Produto: {card.produto_nome}
                                  {card.produto_parcelas && card.produto_parcelas > 1 && card.produto_valor_mensal
                                    ? ` · ${card.produto_parcelas}x ${formatarMoedaBRL(card.produto_valor_mensal)}`
                                    : ''}
                                </p>
                              )}

                              {/* Valor e Responsável */}
                              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-current/10 opacity-90">
                                <span className={`font-mono font-bold tabular-nums ${isPerdidoCol ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                  {formatarMoedaBRL(card.valor_fechado || card.valor_estimado)}
                                </span>

                                <span className={`text-[10px] truncate max-w-[70px] ${isPerdidoCol ? 'text-red-100' : 'opacity-70'}`}>
                                  {resp?.nome ? resp.nome.split(' ')[0] : 'Admin'}
                                </span>
                              </div>

                              {/* Data de Follow-up separada apenas se diferente do dia agendado */}
                              {agendamento && card.data_proximo_followup && card.data_proximo_followup !== agendamento.data_agendamento && (
                                <div className="flex items-center gap-1 text-[10px] opacity-70 font-mono">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span className="truncate">Follow-up: {formatarDataBR(card.data_proximo_followup)}</span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Motivo da Perda sempre visível no card de Perdido */}
                          {isPerdidoCol && (() => {
                            const motivoSalvo = card.motivo_perda?.trim();
                            return (
                              <div className="pt-1 border-t border-white/20">
                                <div
                                  className="px-2 py-1.5 rounded-md bg-red-700/50 border border-red-200/40 space-y-0.5"
                                  title={motivoSalvo || 'Sem motivo detalhado informado'}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wide text-red-100">
                                      <AlertOctagon className="w-3 h-3 shrink-0" />
                                      <span>Motivo da perda</span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openPerdaModal(card.id_oportunidade, card.motivo_perda);
                                      }}
                                      className="text-[9.5px] font-semibold text-red-100 hover:text-white underline cursor-pointer shrink-0"
                                    >
                                      {motivoSalvo ? 'Editar' : 'Informar'}
                                    </button>
                                  </div>
                                  <p className="text-[10.5px] font-medium text-white leading-snug break-words line-clamp-3">
                                    {motivoSalvo || 'Sem motivo informado'}
                                  </p>
                                </div>
                              </div>
                            );
                          })()}

                          {/* Botões Follow-up / Stand By + ícone de comentário (hover ou clique) */}
                          {isFollowUpCol && (() => {
                            const motivoAtivo =
                              subStatus === 'FOLLOW'
                                ? card.motivo_followup?.trim()
                                : card.motivo_standby?.trim();
                            const temQualquerMotivo = Boolean(
                              card.motivo_followup?.trim() || card.motivo_standby?.trim()
                            );
                            const isPopoverPinnedHere =
                              comentarioPopover?.idOportunidade === card.id_oportunidade &&
                              comentarioPopover.pinned;
                            return (
                              <div className="@container pt-1 border-t border-current/10 flex items-center gap-1 min-w-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openFollowStandModal(card, 'FOLLOW');
                                  }}
                                  title="Follow-up · Clique para marcar ou comentar motivo"
                                  className={`flex-1 min-w-0 py-0.5 px-1 @[185px]:px-1.5 rounded text-[9.5px] leading-tight font-bold flex items-center justify-center gap-0.5 @[185px]:gap-1 transition-all cursor-pointer ${
                                    subStatus === 'FOLLOW'
                                      ? 'bg-amber-300 hover:bg-amber-400 text-amber-950 dark:bg-amber-800 dark:hover:bg-amber-700 dark:text-amber-50 border border-amber-400 dark:border-amber-600 shadow-xs'
                                      : 'bg-white/75 hover:bg-amber-100 text-neutral-600 hover:text-amber-950 dark:bg-neutral-900/80 dark:hover:bg-amber-950/60 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700'
                                  }`}
                                >
                                  <Zap className="w-2.5 h-2.5 shrink-0" />
                                  <span className="hidden @[185px]:inline truncate">Follow-up</span>
                                  <span className="@[185px]:hidden">FU</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openFollowStandModal(card, 'STAND');
                                  }}
                                  title="Stand By · Clique para marcar ou comentar motivo"
                                  className={`flex-1 min-w-0 py-0.5 px-1 @[185px]:px-1.5 rounded text-[9.5px] leading-tight font-bold flex items-center justify-center gap-0.5 @[185px]:gap-1 transition-all cursor-pointer ${
                                    subStatus === 'STAND'
                                      ? 'bg-neutral-700 hover:bg-neutral-800 text-white dark:bg-neutral-200 dark:hover:bg-white dark:text-neutral-900 border border-neutral-800 dark:border-neutral-300 shadow-xs'
                                      : 'bg-white/75 hover:bg-neutral-200 text-neutral-600 hover:text-neutral-900 dark:bg-neutral-900/80 dark:hover:bg-neutral-800 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700'
                                  }`}
                                >
                                  <PauseCircle className="w-2.5 h-2.5 shrink-0" />
                                  <span className="hidden @[185px]:inline truncate">Stand By</span>
                                  <span className="@[185px]:hidden">SB</span>
                                </button>
                                <button
                                  type="button"
                                  onMouseEnter={(e) => {
                                    if (!comentarioPopover?.pinned) {
                                      openComentarioPopover(card.id_oportunidade, e.currentTarget, false);
                                    }
                                  }}
                                  onMouseLeave={() => {
                                    setComentarioPopover((prev) =>
                                      prev && prev.idOportunidade === card.id_oportunidade && !prev.pinned
                                        ? null
                                        : prev
                                    );
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isPopoverPinnedHere) {
                                      setComentarioPopover(null);
                                    } else {
                                      openComentarioPopover(card.id_oportunidade, e.currentTarget, true);
                                    }
                                  }}
                                  aria-label="Ver comentário de Follow-up ou Stand By"
                                  title={
                                    motivoAtivo
                                      ? 'Passe o mouse ou clique para ver o motivo'
                                      : 'Clique para ver ou adicionar comentário'
                                  }
                                  className={`relative p-1 rounded border transition-colors shrink-0 cursor-pointer ${
                                    temQualquerMotivo
                                      ? subStatus === 'FOLLOW'
                                        ? 'bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-900 dark:bg-amber-900/60 dark:border-amber-600 dark:text-amber-200'
                                        : 'bg-neutral-200 hover:bg-neutral-300 border-neutral-400 text-neutral-900 dark:bg-neutral-700 dark:border-neutral-500 dark:text-neutral-100'
                                      : 'bg-white/75 hover:bg-neutral-100 border-neutral-200 text-neutral-400 hover:text-neutral-700 dark:bg-neutral-900/80 dark:border-neutral-700 dark:text-neutral-500'
                                  }`}
                                >
                                  <MessageSquareText className="w-3 h-3" />
                                  {Boolean(motivoAtivo) && (
                                    <span
                                      className={`absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ${
                                        subStatus === 'FOLLOW' ? 'bg-amber-600' : 'bg-neutral-700 dark:bg-neutral-200'
                                      }`}
                                    />
                                  )}
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal 1: Criar Oportunidade Manualmente */}
      {modalNovoCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl text-neutral-900 dark:text-neutral-100">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-200 dark:border-neutral-800">
              <h3 className="text-sm font-bold">Criar Nova Oportunidade no CRM</h3>
              <button onClick={() => setModalNovoCard(false)} className="text-neutral-400 hover:text-neutral-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCriarCardManual} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Título da Oportunidade *</label>
                <input
                  type="text"
                  required
                  value={novoTitulo}
                  onChange={(e) => setNovoTitulo(e.target.value)}
                  placeholder="Ex: Proposta de Consultoria Trimestral"
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Lead Vinculado *</label>
                <select
                  value={novoLeadId}
                  onChange={(e) => setNovoLeadId(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                >
                  {db.leads.filter(l => !l.excluido).map(l => (
                    <option key={l.id_lead} value={l.id_lead}>
                      {l.nome} ({l.local || l.empresa || 'Sem local'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Produto do Evento (Opcional — preenche valor automaticamente)</label>
                <select
                  value=""
                  onChange={(e) => {
                    const ev = db.eventos.find(item => item.id_evento === e.target.value);
                    if (ev) {
                      setNovoProdutoNome(ev.produto_nome || ev.nome);
                      const vMensal = Number(ev.produto_valor_mensal) || 0;
                      const parc = Math.max(1, Number(ev.produto_parcelas) || 1);
                      const vTotal = Number(ev.produto_valor) || (vMensal * parc);
                      setNovoValorMensal(vMensal);
                      setNovoParcelas(parc);
                      if (vTotal > 0) {
                        setNovoValorEstimado(vTotal);
                      }
                    }
                  }}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                >
                  <option value="">Selecionar produto de um evento...</option>
                  {db.eventos.map(ev => (
                    <option key={ev.id_evento} value={ev.id_evento}>
                      {ev.produto_nome || ev.nome}{' '}
                      {ev.produto_valor
                        ? ev.produto_parcelas && ev.produto_parcelas > 1 && ev.produto_valor_mensal
                          ? `(${ev.produto_parcelas}x ${formatarMoedaBRL(ev.produto_valor_mensal)} = ${formatarMoedaBRL(ev.produto_valor)})`
                          : `(${formatarMoedaBRL(ev.produto_valor)})`
                        : ''}
                    </option>
                  ))}
                </select>
                {novoProdutoNome && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">
                    Produto selecionado: <strong>{novoProdutoNome}</strong>
                    {novoParcelas > 1 && novoValorMensal > 0
                      ? ` · ${novoParcelas}x de ${formatarMoedaBRL(novoValorMensal)}`
                      : ''}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Valor Estimado (R$)</label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={novoValorEstimado}
                    onChange={(e) => setNovoValorEstimado(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Responsável</label>
                  <select
                    value={novoResponsavel}
                    onChange={(e) => setNovoResponsavel(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  >
                    {db.usuarios.map(u => (
                      <option key={u.id_usuario} value={u.id_usuario}>
                        {u.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setModalNovoCard(false)}
                  className="px-3 py-2 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-lg"
                >
                  Criar na Entrada
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Confirmação de Perda Obrigatória */}
      {modalPerda && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/65 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-neutral-900 border-2 border-red-500/70 dark:border-red-600/70 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl text-neutral-900 dark:text-neutral-100">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <AlertOctagon className="w-5 h-5" />
                <h3 className="text-sm font-bold">Registrar Motivo da Perda</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalPerda(null);
                  setMotivosPerdaSelecionados([]);
                  setMotivoPerdaInput('');
                }}
                aria-label="Fechar modal"
                className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Selecione um ou mais motivos comuns abaixo ou descreva o que aconteceu para manter o histórico no card.
            </p>

            {/* Botões de motivos mais comuns */}
            <div className="space-y-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 block">
                Motivos mais comuns
              </span>
              <div className="grid grid-cols-1 gap-2">
                {MOTIVOS_PERDA_COMUNS.map((item) => {
                  const ativo = motivosPerdaSelecionados.includes(item.texto);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleMotivoPerdaComum(item.texto)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
                        ativo
                          ? 'bg-red-600 border-red-700 text-white shadow-sm shadow-red-600/25'
                          : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 hover:border-red-400 dark:hover:border-red-600 hover:bg-red-50/70 dark:hover:bg-red-950/30'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            ativo ? 'text-white' : 'text-neutral-300 dark:text-neutral-600'
                          }`}
                        />
                        <span className="text-xs font-semibold truncate">{item.label}</span>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                          ativo
                            ? 'bg-red-800/70 text-red-50'
                            : 'bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {item.categoria}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 block">
                Observação adicional (opcional)
              </label>
              <textarea
                rows={3}
                value={motivoPerdaInput}
                onChange={(e) => setMotivoPerdaInput(e.target.value)}
                placeholder="Ex: Pediu para retomar contato em março, optou por outra escola, etc."
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-red-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => {
                  setModalPerda(null);
                  setMotivosPerdaSelecionados([]);
                  setMotivoPerdaInput('');
                }}
                className="px-3 py-2 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-lg text-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmarPerda}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-xs cursor-pointer shadow-sm"
              >
                Confirmar Perda
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Registro de Pagamento e Confirmação de Ganho */}
      {modalGanho && (() => {
        const cardAlvo = db.crm.find(c => c.id_oportunidade === modalGanho.idOportunidade);
        if (!cardAlvo) return null;
        const ctxAlvo = getCardContext(cardAlvo);
        return (
          <GanhoPaymentModal
            card={cardAlvo}
            leadNome={ctxAlvo.leadNomeDisplay}
            evento={ctxAlvo.evento}
            onClose={() => setModalGanho(null)}
            onConfirm={handleConfirmarGanho}
          />
        );
      })()}

      {/* Tooltip leve de hover no ícone WhatsApp */}
      {whatsappPopover && !whatsappPopover.pinned && !whatsappBalloon && (
        <div
          style={{
            left: `${whatsappPopover.x}px`,
            top: `${whatsappPopover.y}px`,
            transform: whatsappPopover.above ? 'translateY(-100%)' : 'none'
          }}
          className="fixed z-50 w-[240px] p-2.5 rounded-xl bg-white dark:bg-neutral-900 border border-emerald-300 dark:border-emerald-700 shadow-xl text-xs space-y-1.5 pointer-events-none"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{whatsappPopover.leadNome}</span>
          </div>
          {whatsappPopover.waUrl ? (
            <>
              <div className="px-2 py-1 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 font-mono text-xs font-bold text-neutral-900 dark:text-emerald-100">
                {whatsappPopover.formattedPhone}
              </div>
              <p className="text-[10px] text-neutral-400 dark:text-neutral-500">
                Clique para escolher mensagem ou abrir WhatsApp
              </p>
            </>
          ) : (
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 italic">
              Nenhum número de WhatsApp cadastrado.
            </p>
          )}
        </div>
      )}

      {/* Balão interativo de mensagens padrão/avulsa do WhatsApp */}
      {whatsappBalloon && (
        <WhatsAppQuickSendPopover
          leadName={whatsappBalloon.leadName}
          rawPhone={whatsappBalloon.rawPhone}
          context={whatsappBalloon.context}
          anchorRect={whatsappBalloon.anchorRect}
          onClose={() => setWhatsappBalloon(null)}
        />
      )}

      {/* Card flutuante de visualização do comentário (Follow-up / Stand By) */}
      {comentarioPopover && (() => {
        const cardPop = db.crm.find(c => c.id_oportunidade === comentarioPopover.idOportunidade);
        if (!cardPop) return null;
        const modoPop = getCardSubStatus(cardPop);
        const motivoFollow = cardPop.motivo_followup?.trim();
        const motivoStand = cardPop.motivo_standby?.trim();
        const motivoPrincipal = modoPop === 'FOLLOW' ? motivoFollow : motivoStand;
        const motivoSecundario = modoPop === 'FOLLOW' ? motivoStand : motivoFollow;
        return (
          <>
            {comentarioPopover.pinned && (
              <div
                className="fixed inset-0 z-40"
                onClick={() => setComentarioPopover(null)}
              />
            )}
            <div
              style={{
                left: `${comentarioPopover.x}px`,
                top: `${comentarioPopover.y}px`,
                transform: comentarioPopover.above ? 'translateY(-100%)' : 'none'
              }}
              onClick={(e) => e.stopPropagation()}
              className={`fixed z-50 w-[272px] p-3 rounded-xl bg-white dark:bg-neutral-900 border shadow-xl text-xs space-y-2 ${
                comentarioPopover.pinned ? 'pointer-events-auto' : 'pointer-events-none'
              } ${
                modoPop === 'FOLLOW'
                  ? 'border-amber-300 dark:border-amber-700'
                  : 'border-neutral-300 dark:border-neutral-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                    modoPop === 'FOLLOW'
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-neutral-700 dark:text-neutral-200'
                  }`}
                >
                  {modoPop === 'FOLLOW' ? (
                    <>
                      <Zap className="w-3.5 h-3.5 text-amber-500" />
                      <span>Motivo do Follow-up</span>
                    </>
                  ) : (
                    <>
                      <PauseCircle className="w-3.5 h-3.5 text-neutral-500" />
                      <span>Motivo do Stand By</span>
                    </>
                  )}
                </span>
                {comentarioPopover.pinned && (
                  <button
                    type="button"
                    onClick={() => setComentarioPopover(null)}
                    aria-label="Fechar comentário"
                    className="p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {motivoPrincipal ? (
                <p className="text-[11.5px] text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap break-words leading-relaxed">
                  {motivoPrincipal}
                </p>
              ) : (
                <p className="text-[11px] text-neutral-400 dark:text-neutral-500 italic">
                  Nenhum comentário registrado para {modoPop === 'FOLLOW' ? 'Follow-up' : 'Stand By'} ainda.
                </p>
              )}

              {motivoSecundario && (
                <div className="pt-1.5 border-t border-neutral-100 dark:border-neutral-800 space-y-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                    {modoPop === 'FOLLOW' ? 'Último Stand By:' : 'Último Follow-up:'}
                  </p>
                  <p className="text-[10.5px] text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap break-words">
                    {motivoSecundario}
                  </p>
                </div>
              )}

              {comentarioPopover.pinned && (
                <div className="pt-1.5 border-t border-neutral-100 dark:border-neutral-800 flex justify-end">
                  <button
                    type="button"
                    onClick={() => openFollowStandModal(cardPop, modoPop)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                  >
                    <Edit className="w-3 h-3" />
                    <span>{motivoPrincipal ? 'Editar comentário' : 'Adicionar comentário'}</span>
                  </button>
                </div>
              )}
            </div>
          </>
        );
      })()}

      {/* Modal 3B: Comentário de Follow-up / Stand By */}
      {modalFollowStand && (() => {
        const cardAlvo = db.crm.find(c => c.id_oportunidade === modalFollowStand.idOportunidade);
        if (!cardAlvo) return null;
        const ctxAlvo = getCardContext(cardAlvo);
        const isFollow = modalFollowStand.modo === 'FOLLOW';
        return (
          <div
            className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/65 dark:bg-black/80 backdrop-blur-sm"
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalFollowStand(null);
            }}
          >
            <form
              onSubmit={handleConfirmarFollowStand}
              className={`bg-white dark:bg-neutral-900 border rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl text-neutral-900 dark:text-neutral-100 ${
                isFollow
                  ? 'border-amber-300 dark:border-amber-700'
                  : 'border-neutral-300 dark:border-neutral-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isFollow
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300'
                        : 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200'
                    }`}
                  >
                    {isFollow ? <Zap className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold truncate">
                      {isFollow ? 'Acompanhamento — Follow-up' : 'Em espera — Stand By'}
                    </h3>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      {ctxAlvo.leadNomeDisplay}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalFollowStand(null)}
                  className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Alternar rapidamente entre Follow-up e Stand By */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setModalFollowStand({ ...modalFollowStand, modo: 'FOLLOW' });
                    setMotivoFollowStandInput(cardAlvo.motivo_followup || '');
                  }}
                  className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    isFollow
                      ? 'bg-amber-400 text-amber-950 shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Follow-up</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalFollowStand({ ...modalFollowStand, modo: 'STAND' });
                    setMotivoFollowStandInput(cardAlvo.motivo_standby || '');
                  }}
                  className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    !isFollow
                      ? 'bg-neutral-700 text-white dark:bg-neutral-200 dark:text-neutral-900 shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900'
                  }`}
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>Stand By</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  {isFollow
                    ? 'Por que estamos acompanhando este lead?'
                    : 'Por que este lead está parado / em espera?'}
                </label>
                <textarea
                  autoFocus
                  rows={4}
                  value={motivoFollowStandInput}
                  onChange={(e) => setMotivoFollowStandInput(e.target.value)}
                  placeholder={
                    isFollow
                      ? 'Ex: Aguardando conversar com o responsável, retornar na sexta-feira com proposta de bolsa...'
                      : 'Ex: Sem disponibilidade financeira este mês, pediu para retomar contato em março...'
                  }
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-amber-500 resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModalFollowStand(null)}
                  className="px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs ${
                    isFollow
                      ? 'bg-amber-400 hover:bg-amber-300 text-amber-950'
                      : 'bg-neutral-800 hover:bg-neutral-700 dark:bg-neutral-200 dark:hover:bg-white text-white dark:text-neutral-900'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Salvar em {isFollow ? 'Follow-up' : 'Stand By'}</span>
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Modal 4: Detalhes, Controle do Agendamento, Anotações e Histórico */}
      {cardEmEdicao && (() => {
        const modalCtx = getCardContext(cardEmEdicao);
        const modalAgd = modalCtx.agendamento;
        const modalLead = modalCtx.lead;
        const modalEvt = modalCtx.evento;
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100 transition-colors">
            {/* Header */}
            <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold truncate">{modalCtx.leadNomeDisplay}</h3>
                  {cardEmEdicao.repick && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-400 dark:border-amber-600 bg-amber-200/90 dark:bg-amber-900/70 text-amber-950 dark:text-amber-100 text-[10px] font-bold uppercase tracking-wide shrink-0">
                      <RotateCcw className="w-3 h-3 shrink-0" />
                      <span>
                        Repick
                        {cardEmEdicao.repick_fase && cardEmEdicao.repick_fase > 1
                          ? ` · Fase ${cardEmEdicao.repick_fase}`
                          : ''}
                      </span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {modalEvt ? `Evento: ${modalEvt.nome}` : 'Oportunidade CRM'} · Estágio: {cardEmEdicao.estagio}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {modalLead && (
                  <button
                    type="button"
                    onClick={() => setLeadEmEdicaoCompleta(modalLead)}
                    title="Editar cadastro do lead e perguntas faltantes"
                    className="px-2.5 py-1.5 bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-900/50 border border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Editar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCardId(cardEmEdicao.id_oportunidade)}
                  title="Excluir card da linha de atendimento"
                  aria-label="Excluir card da linha de atendimento"
                  className="p-1.5 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-transparent hover:border-rose-200 dark:hover:border-rose-800/70 rounded-lg cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    setCardEmEdicao(null);
                    setConfirmDeleteCardId(null);
                    setConfirmCancelAgdId(null);
                  }}
                  className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="p-6 space-y-5 flex-1 overflow-y-auto">
              {/* Primeiras perguntas do formulário, Local e Contato do Lead */}
              {(modalCtx.primeirasDuasPerguntas.length > 0 || modalCtx.escolaLocal || modalLead?.whatsapp) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs">
                  {modalCtx.primeirasDuasPerguntas.map((pq, idx) => (
                    <div key={pq.id_campo}>
                      <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                        {idx === 0 && <GraduationCap className="w-3.5 h-3.5 text-orange-500 shrink-0" />}
                        <span className="truncate">{pq.label}</span>
                      </span>
                      <p className="font-semibold text-neutral-900 dark:text-white mt-0.5 break-words">
                        {pq.valor || 'Não informado'}
                      </p>
                    </div>
                  ))}
                  <div>
                    <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                      <span>{modalEvt?.label_local || 'Escola (Local)'}</span>
                    </span>
                    <p className="font-semibold text-neutral-900 dark:text-white mt-0.5 break-words">
                      {modalCtx.escolaLocal || 'Não informado'}
                    </p>
                  </div>
                  {modalLead?.whatsapp && (
                    <div className="sm:col-span-2 pt-2 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-600 dark:text-neutral-300">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-mono font-medium">WhatsApp: {formatarTelefoneBR(modalLead.whatsapp)}</span>
                        {modalLead.email && <span>E-mail: {modalLead.email}</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setWhatsappBalloon({
                              idOportunidade: cardEmEdicao?.id_oportunidade,
                              leadName: modalLead.nome,
                              rawPhone: modalLead.whatsapp,
                              context: {
                                nome: modalLead.nome,
                                whatsapp: modalLead.whatsapp,
                                evento: modalEvt?.nome,
                                edicao: modalEvt?.nome_edicao,
                                fase: modalAgd?.fase_numero || modalEvt?.fase_atual,
                                data: modalAgd?.data_agendamento,
                                hora: modalAgd?.hora_inicio,
                                aluno: modalAgd?.aluno_ganhador || modalLead.aluno_ganhador,
                                escola: modalCtx.escolaLocal || modalAgd?.local || modalLead.local
                              },
                              anchorRect: {
                                top: rect.top,
                                bottom: rect.bottom,
                                left: rect.left,
                                right: rect.right
                              }
                            });
                          }}
                          className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>Enviar WhatsApp</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Controle de Data, Hora e Status do Agendamento */}
              {modalAgd ? (
                <div className="p-4 bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/50 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-bold text-neutral-900 dark:text-white font-mono">
                        <Calendar className="w-4 h-4 text-orange-500" />
                        {formatarDataBR(normalizarDataIso(modalAgd.data_agendamento) || modalAgd.data_agendamento)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-bold text-orange-600 dark:text-orange-400 font-mono">
                        <Clock className="w-4 h-4" />
                        {(() => {
                          const hi = normalizarHoraHHMM(modalAgd.hora_inicio) || modalAgd.hora_inicio;
                          const hf = normalizarHoraHHMM(modalAgd.hora_fim) || modalAgd.hora_fim;
                          return `${hi || 'Sem horário'}${hf && hi && hf !== hi ? ` às ${hf}` : ''}`;
                        })()}
                      </span>
                      {modalAgd.tipo_atendimento === 'ENCAIXE' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-[10px] font-bold">
                          ENCAIXE EXTRA
                        </span>
                      )}
                      {modalAgd.tipo_atendimento === 'AVULSO' && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/70 border border-purple-300 dark:border-purple-700 text-purple-800 dark:text-purple-200 text-[10px] font-bold">
                          AVULSO
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                        {modalAgd.protocolo}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        crmScheduleOpen
                          ? setCrmScheduleOpen(false)
                          : openCrmScheduleEditor(modalLead, modalAgd)
                      }
                      className="px-2.5 py-1 bg-white dark:bg-neutral-900 hover:border-orange-500 border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-orange-300 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Clock className="w-3 h-3" />
                      <span>{crmScheduleOpen ? 'Fechar' : 'Alterar horário'}</span>
                    </button>
                  </div>

                  {crmScheduleOpen && (
                    <div className="pt-2 border-t border-orange-200/70 dark:border-orange-900/40 space-y-2.5 text-xs">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                          Evento
                        </label>
                        <select
                          value={crmScheduleEventoId}
                          onChange={(e) => {
                            const nextEv = e.target.value;
                            setCrmScheduleEventoId(nextEv);
                            const dates = nextEv ? storage.getEventSuggestedDates(nextEv) : [];
                            setCrmScheduleValue(prev => ({
                              ...prev,
                              enabled: true,
                              data: dates[0] || prev.data || new Date().toISOString().slice(0, 10),
                              hora_inicio: '',
                              hora_fim: ''
                            }));
                          }}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                        >
                          {db.eventos.map(ev => (
                            <option key={ev.id_evento} value={ev.id_evento}>
                              {ev.nome}
                            </option>
                          ))}
                        </select>
                      </div>

                      {crmScheduleEventoId && (
                        <EventSchedulePicker
                          eventoId={crmScheduleEventoId}
                          value={crmScheduleValue}
                          onChange={setCrmScheduleValue}
                          allowNone={false}
                          title="Novo dia / horário (lotados entram como encaixe extra)"
                        />
                      )}

                      {crmScheduleErro && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          {crmScheduleErro}
                        </p>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setCrmScheduleOpen(false)}
                          className="px-3 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveCrmSchedule(cardEmEdicao, modalLead, modalAgd)}
                          className="px-3.5 py-1.5 bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Salvar Horário</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-orange-200/70 dark:border-orange-900/40">
                    <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                      Status do Atendimento:
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['CONFIRMADO', 'REALIZADO', 'NO_SHOW', 'CANCELADO'] as StatusAgendamento[]).map((st) => {
                        const ativo = modalAgd.status === st;
                        const labelMap: Record<StatusAgendamento, string> = {
                          CONFIRMADO: 'Confirmado',
                          REALIZADO: 'Realizado',
                          NO_SHOW: 'Não compareceu',
                          CANCELADO: 'Cancelou'
                        };
                        const styleMap: Record<StatusAgendamento, { active: string; inactive: string }> = {
                          CONFIRMADO: {
                            active: 'bg-white text-neutral-900 border-neutral-400 ring-2 ring-neutral-400/50 shadow-xs',
                            inactive: 'bg-white/75 hover:bg-white text-neutral-700 border-neutral-300 dark:bg-neutral-900 dark:hover:bg-neutral-800 dark:text-neutral-200 dark:border-neutral-600'
                          },
                          REALIZADO: {
                            active: 'bg-emerald-600 text-white border-emerald-600 ring-2 ring-emerald-500/40 shadow-xs',
                            inactive: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 dark:text-emerald-300 dark:border-emerald-800'
                          },
                          NO_SHOW: {
                            active: 'bg-amber-400 text-amber-950 border-amber-500 ring-2 ring-amber-400/50 shadow-xs',
                            inactive: 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 dark:text-amber-300 dark:border-amber-800'
                          },
                          CANCELADO: {
                            active: 'bg-red-600 text-white border-red-600 ring-2 ring-red-500/40 shadow-xs',
                            inactive: 'bg-red-50 hover:bg-red-100 text-red-800 border-red-300 dark:bg-red-950/40 dark:hover:bg-red-900/60 dark:text-red-300 dark:border-red-800'
                          }
                        };
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleAlterarStatusAgendamento(modalAgd.id_agendamento, st)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                              ativo ? styleMap[st].active : styleMap[st].inactive
                            }`}
                          >
                            {labelMap[st]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Ação direta: Cancelar Agendamento e liberar novo agendamento */}
                  <div className="pt-2 border-t border-orange-200/70 dark:border-orange-900/40">
                    {modalAgd.status === 'CANCELADO' ? (
                      <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-[11px] text-emerald-800 dark:text-emerald-200 flex items-center gap-2 font-medium">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>
                          Agendamento cancelado: vaga liberada na agenda e novo agendamento já está liberado para este lead escolher outra data e hora.
                        </span>
                      </div>
                    ) : confirmCancelAgdId === modalAgd.id_agendamento ? (
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-rose-800 dark:text-rose-200">
                          Cancelar este agendamento e liberar o lead para reagendar outra data/hora?
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmCancelAgdId(null)}
                            className="px-2.5 py-1 rounded bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 font-medium cursor-pointer"
                          >
                            Voltar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAlterarStatusAgendamento(modalAgd.id_agendamento, 'CANCELADO')}
                            className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                          >
                            Confirmar Cancelamento
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-neutral-600 dark:text-neutral-400">
                          Precisa liberar o lead para escolher outro dia/horário?
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmCancelAgdId(modalAgd.id_agendamento)}
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-[11px] font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancelar Agendamento (Liberar Novo)</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : modalLead && db.eventos.length > 0 ? (
                <div className="p-4 bg-neutral-50 dark:bg-neutral-950 border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-300">
                      <Calendar className="w-4 h-4 text-orange-500" />
                      <span className="font-medium">Este card ainda não possui horário na agenda.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        crmScheduleOpen
                          ? setCrmScheduleOpen(false)
                          : openCrmScheduleEditor(modalLead, undefined)
                      }
                      className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{crmScheduleOpen ? 'Fechar' : 'Definir Horário / Encaixe'}</span>
                    </button>
                  </div>

                  {crmScheduleOpen && (
                    <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                          Evento
                        </label>
                        <select
                          value={crmScheduleEventoId}
                          onChange={(e) => {
                            const nextEv = e.target.value;
                            setCrmScheduleEventoId(nextEv);
                            const dates = nextEv ? storage.getEventSuggestedDates(nextEv) : [];
                            setCrmScheduleValue(prev => ({
                              ...prev,
                              enabled: true,
                              data: dates[0] || prev.data || new Date().toISOString().slice(0, 10),
                              hora_inicio: '',
                              hora_fim: ''
                            }));
                          }}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                        >
                          <option value="">Selecione um evento...</option>
                          {db.eventos.map(ev => (
                            <option key={ev.id_evento} value={ev.id_evento}>
                              {ev.nome}
                            </option>
                          ))}
                        </select>
                      </div>

                      {crmScheduleEventoId && (
                        <EventSchedulePicker
                          eventoId={crmScheduleEventoId}
                          value={crmScheduleValue}
                          onChange={setCrmScheduleValue}
                          allowNone={false}
                          title="Agenda de atendimento (Normal, Encaixe Extra ou Avulso)"
                        />
                      )}

                      {crmScheduleErro && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          {crmScheduleErro}
                        </p>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setCrmScheduleOpen(false)}
                          className="px-3 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveCrmSchedule(cardEmEdicao, modalLead, undefined)}
                          className="px-3.5 py-1.5 bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Salvar Horário</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Respostas do Formulário */}
              {modalCtx.respostasCard.length > 0 && (
                <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-orange-500" />
                    <span>Respostas do Formulário</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {modalCtx.respostasCard.map((resp) => {
                      const campo = camposById.get(resp.id_campo);
                      return (
                        <div key={resp.id_resposta} className="text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg px-2.5 py-1.5">
                          <p className="text-[10px] text-neutral-500 dark:text-neutral-400">{campo?.label || resp.id_campo}</p>
                          <p className="font-semibold text-neutral-900 dark:text-white">{resp.valor}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Controle Follow-up / Stand By + motivo dentro do Modal */}
              {isCardInColumn(cardEmEdicao, 'FOLLOW_UP_STAND_BY') && (() => {
                const subAtual = getCardSubStatus(cardEmEdicao);
                const motivoAtual =
                  subAtual === 'FOLLOW'
                    ? cardEmEdicao.motivo_followup?.trim()
                    : cardEmEdicao.motivo_standby?.trim();
                return (
                  <div
                    className={`p-3.5 border rounded-xl space-y-2.5 ${
                      subAtual === 'FOLLOW'
                        ? 'bg-amber-50/75 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/70'
                        : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          Modo da Oportunidade:
                        </span>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          Clique em Follow-up ou Stand By para definir o status e registrar o motivo
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openFollowStandModal(cardEmEdicao, 'FOLLOW')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                            subAtual === 'FOLLOW'
                              ? 'bg-amber-400 hover:bg-amber-300 text-amber-950 shadow-xs'
                              : 'bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-amber-50'
                          }`}
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>Follow-up</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openFollowStandModal(cardEmEdicao, 'STAND')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                            subAtual === 'STAND'
                              ? 'bg-neutral-700 hover:bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900 shadow-xs'
                              : 'bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100'
                          }`}
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>Stand By</span>
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-current/10 flex items-start justify-between gap-2 text-xs">
                      <div className="flex items-start gap-2 min-w-0">
                        <MessageSquareText className="w-3.5 h-3.5 mt-0.5 text-neutral-500 shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 block">
                            {subAtual === 'FOLLOW' ? 'Motivo do Follow-up:' : 'Motivo do Stand By:'}
                          </span>
                          {motivoAtual ? (
                            <p className="text-xs text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap break-words mt-0.5">
                              {motivoAtual}
                            </p>
                          ) : (
                            <p className="text-[11px] text-neutral-400 italic mt-0.5">
                              Nenhum comentário registrado ainda.
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openFollowStandModal(cardEmEdicao, subAtual)}
                        className="text-[11px] font-semibold text-orange-600 dark:text-orange-400 hover:underline shrink-0 cursor-pointer"
                      >
                        {motivoAtual ? 'Editar' : 'Adicionar'}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Motivo da Perda (para cards em Perdido) */}
              {cardEmEdicao.estagio === 'PERDIDO' && (
                <div className="p-3.5 rounded-xl bg-red-500/90 dark:bg-red-800/85 border border-red-600 dark:border-red-600 text-white space-y-1.5 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-50">
                      <AlertOctagon className="w-4 h-4 shrink-0" />
                      <span>Oportunidade Perdida · Motivo</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => openPerdaModal(cardEmEdicao.id_oportunidade, cardEmEdicao.motivo_perda)}
                      className="px-2.5 py-1 rounded-lg bg-red-700/70 hover:bg-red-800 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                    >
                      {cardEmEdicao.motivo_perda?.trim() ? 'Editar motivo' : 'Informar motivo'}
                    </button>
                  </div>
                  <p className="text-xs font-medium text-white whitespace-pre-wrap break-words leading-relaxed">
                    {cardEmEdicao.motivo_perda?.trim() || 'Sem motivo detalhado informado.'}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs">
                <div>
                  <span className="text-neutral-500 dark:text-neutral-400">Valor Estimado:</span>
                  <p className="font-mono text-base font-bold text-neutral-900 dark:text-white mt-0.5">
                    {formatarMoedaBRL(cardEmEdicao.valor_estimado)}
                  </p>
                  {cardEmEdicao.produto_nome && (
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                      {cardEmEdicao.produto_nome}
                      {cardEmEdicao.produto_parcelas && cardEmEdicao.produto_parcelas > 1 && cardEmEdicao.produto_valor_mensal
                        ? ` (${cardEmEdicao.produto_parcelas}x ${formatarMoedaBRL(cardEmEdicao.produto_valor_mensal)})`
                        : ''}
                    </p>
                  )}
                </div>
                <div>
                  <span className="text-neutral-500 dark:text-neutral-400">Valor Fechado:</span>
                  <p className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {formatarMoedaBRL(cardEmEdicao.valor_fechado)}
                  </p>
                </div>
                <div>
                  <span className="text-neutral-500 dark:text-neutral-400">Follow-up:</span>
                  <p className="font-mono text-neutral-800 dark:text-neutral-200 mt-0.5">
                    {formatarDataBR(cardEmEdicao.data_proximo_followup)}
                  </p>
                </div>
              </div>

              {/* Pagamento registrado (para cards em Ganho) */}
              {cardEmEdicao.estagio === 'GANHO' && (() => {
                const pgPendente = isGanhoPagamentoPendente(cardEmEdicao);
                const pgReg = cardEmEdicao.pagamento_ganho;
                return (
                  <div
                    className={`p-4 border rounded-xl space-y-2.5 text-xs ${
                      pgPendente
                        ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/80'
                        : 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        className={`flex items-center gap-1.5 font-bold ${
                          pgPendente
                            ? 'text-amber-900 dark:text-amber-200'
                            : 'text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        <DollarSign className="w-4 h-4 shrink-0" />
                        <span>
                          {pgReg
                            ? pgPendente
                              ? pgReg.pagamento_agendado
                                ? `Pagamento Agendado${
                                    pgReg.data_agendamento_pagamento
                                      ? ` para ${formatarDataBR(pgReg.data_agendamento_pagamento)}`
                                      : ''
                                  } · Recebido: ${formatarMoedaBRL(pgReg.total_recebido_agora)}`
                                : `Pagamento Pendente · Recebido no ato: ${formatarMoedaBRL(pgReg.total_recebido_agora)}`
                              : `Pagamento Registrado · Recebido no ato: ${formatarMoedaBRL(pgReg.total_recebido_agora)}`
                            : 'Pagamento ainda não detalhado'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setModalGanho({
                            idOportunidade: cardEmEdicao.id_oportunidade,
                            estagio: 'GANHO'
                          })
                        }
                        className={`px-2.5 py-1 bg-white dark:bg-neutral-900 border rounded-lg text-[11px] font-semibold cursor-pointer ${
                          pgPendente
                            ? 'border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 dark:hover:bg-amber-950/40'
                            : 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                        }`}
                      >
                        {pgPendente
                          ? 'Confirmar / Editar pagamento'
                          : pgReg
                            ? 'Editar pagamento'
                            : 'Registrar pagamento'}
                      </button>
                    </div>
                    {pgReg && (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {pgReg.itens
                          .filter((i) => !i.isento || i.tipo === 'MATRICULA')
                          .map((item) => {
                            const isItemPendente =
                              (item.tipo === 'MATRICULA' || item.tipo === 'OUTRO_CUSTO') &&
                              !item.isento &&
                              item.valor > 0 &&
                              !item.pago;
                            return (
                              <span
                                key={item.id}
                                className={`px-2 py-0.5 rounded-md border font-mono ${
                                  item.isento
                                    ? 'bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                                    : item.pago
                                      ? 'bg-emerald-100 dark:bg-emerald-900/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                                      : isItemPendente
                                        ? 'bg-amber-200/80 dark:bg-amber-900/50 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-100'
                                        : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                                }`}
                              >
                                {item.nome}:{' '}
                                {item.isento ? 'Isento' : formatarMoedaBRL(item.valor)}
                                {item.forma_pagamento
                                  ? ` · ${FORMA_PAGAMENTO_LABELS[item.forma_pagamento]}`
                                  : ''}
                                {item.pago && !item.isento
                                  ? ' (Pago)'
                                  : isItemPendente
                                    ? ' (Pendente)'
                                    : ''}
                              </span>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Registro de Nova Interação */}
              <div className="p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Registrar Nova Interação Comercial
                </h4>
                <form onSubmit={handleAddAnotacao} className="space-y-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTipoNota('NOTA')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                        tipoNota === 'NOTA'
                          ? 'bg-orange-600 text-white'
                          : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-400'
                      }`}
                    >
                      Anotação
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipoNota('LIGACAO')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                        tipoNota === 'LIGACAO'
                          ? 'bg-orange-600 text-white'
                          : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-400'
                      }`}
                    >
                      Ligação
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipoNota('REUNIAO')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                        tipoNota === 'REUNIAO'
                          ? 'bg-orange-600 text-white'
                          : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-400'
                      }`}
                    >
                      Reunião Realizada
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipoNota('PROPOSTA')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                        tipoNota === 'PROPOSTA'
                          ? 'bg-orange-600 text-white'
                          : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-400'
                      }`}
                    >
                      Proposta Enviada
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    required
                    value={novaNota}
                    onChange={(e) => setNovaNota(e.target.value)}
                    placeholder="Descreva o que foi conversado ou acordado..."
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  />

                  <div className="text-right">
                    <button
                      type="submit"
                      className="px-4 py-1.5 bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold rounded-lg"
                    >
                      Registrar no Histórico
                    </button>
                  </div>
                </form>
              </div>

              {/* Linha do Tempo */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Trilha de Auditoria e Histórico ({historicoDoCard.length})
                </h4>

                <div className="space-y-2">
                  {historicoDoCard.map((item) => (
                    <div
                      key={item.id_historico}
                      className="p-3 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-lg text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-neutral-500 dark:text-neutral-400">
                        <span className="font-mono text-orange-600 dark:text-orange-400 font-semibold">{item.tipo}</span>
                        <span className="font-mono text-[10px]">{formatarDataHoraBR(item.criado_em)}</span>
                      </div>
                      <p className="text-neutral-800 dark:text-neutral-200">{item.descricao}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {modalNovoLeadOpen && (
        <NewLeadModal
          defaultCreateInCrm={true}
          onClose={() => setModalNovoLeadOpen(false)}
          onCreated={() => {
            setRefreshKey(k => k + 1);
          }}
        />
      )}

      {leadEmEdicaoCompleta && (
        <EditLeadModal
          lead={leadEmEdicaoCompleta}
          onClose={() => setLeadEmEdicaoCompleta(null)}
          onSaved={() => {
            setRefreshKey(k => k + 1);
          }}
        />
      )}

      {/* Modal de Confirmação de Exclusão do Card CRM */}
      {confirmDeleteCardId && (() => {
        const cardParaExcluir = db.crm.find(c => c.id_oportunidade === confirmDeleteCardId);
        const ctxExcluir = cardParaExcluir ? getCardContext(cardParaExcluir) : null;
        return (
          <div
            className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/65 dark:bg-black/80 backdrop-blur-sm"
            onClick={(e) => {
              if (e.target === e.currentTarget) setConfirmDeleteCardId(null);
            }}
          >
            <div className="bg-white dark:bg-neutral-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl text-neutral-900 dark:text-neutral-100">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800/80 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    Tem certeza que deseja excluir este card?
                  </h3>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                    Você está removendo{' '}
                    <strong className="text-neutral-900 dark:text-white">
                      {ctxExcluir?.leadNomeDisplay || 'esta oportunidade'}
                    </strong>{' '}
                    da linha de atendimento do CRM Kanban. Essa ação não pode ser desfeita, mas o cadastro do lead continuará salvo na aba <strong>Leads</strong>.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCardId(null)}
                  className="px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => handleExcluirCardKanban(confirmDeleteCardId)}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Sim, excluir card</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
