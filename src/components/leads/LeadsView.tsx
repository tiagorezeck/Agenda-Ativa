import React, { useState, useMemo, useEffect, useRef } from 'react';
import { storage } from '../../services/storageService';
import { getLoggedInUser, podeAcessarTodoCrm } from '../../services/authService';
import { WhatsAppQuickSendPopover } from '../whatsapp/WhatsAppQuickSendPopover';
import { WhatsAppLeadContext } from '../../services/whatsappTemplatesService';
import {
  AgendamentoEntity,
  CampoFormularioEntity,
  LeadEntity,
  StatusClienteLead,
  UsuarioEntity
} from '../../types/database';
import {
  formatarDataBR,
  formatarDataHoraBR,
  formatarTelefoneBR,
  formatarMoedaBRL,
  aplicarMascaraTelefoneBR,
  isTelefoneBRValido,
  sanitizarEmailInput,
  isEmailValido,
  normalizarDataIso,
  normalizarHoraHHMM,
  normalizarWhatsApp
} from '../../utils/formatters';
import {
  buildLeadsCsvContent,
  buildLeadsCsvTemplate,
  CsvParseResult,
  downloadCsvFile,
  parseLeadsCsvText
} from '../../utils/leadCsv';
import {
  Users,
  Search,
  Filter,
  Calendar,
  FileSpreadsheet,
  Edit,
  X,
  Phone,
  Mail,
  MessageCircle,
  ExternalLink,
  Check,
  Trash2,
  RotateCcw,
  AlertTriangle,
  ShoppingBag,
  Award,
  Tag,
  UserCheck,
  MapPin,
  Download,
  Upload,
  CheckCircle2,
  XCircle,
  UserPlus,
  Clock,
  Plus
} from 'lucide-react';
import { NewLeadModal } from './NewLeadModal';
import {
  EventSchedulePicker,
  SchedulePickerValue,
  createEmptyScheduleValue
} from './EventSchedulePicker';

export const LeadsView: React.FC = () => {
  const [refreshKey, setRefreshKey] = useState(0);
  const [currentUser, setCurrentUser] = useState<UsuarioEntity>(() => getLoggedInUser());
  const db = storage.getDatabase();

  useEffect(() => {
    const handleAuth = () => setCurrentUser(getLoggedInUser());
    window.addEventListener('auth_user_changed', handleAuth);
    const unsub = storage.subscribe(() => setRefreshKey(k => k + 1));
    return () => {
      window.removeEventListener('auth_user_changed', handleAuth);
      unsub();
    };
  }, []);

  const canAccessAll = podeAcessarTodoCrm(currentUser);

  const isLeadVisibleForUser = (l: LeadEntity) => {
    if (canAccessAll) return true;
    if (l.responsavel_id === currentUser.id_usuario) return true;
    const firstAgd = db.agendamentos.find(a => a.id_lead === l.id_lead);
    const ev = db.eventos.find(e => e.id_evento === (l.origem_primeiro_evento || firstAgd?.id_evento));
    return ev?.responsavel_id === currentUser.id_usuario;
  };

  const leadsAtivos = useMemo(
    () => db.leads.filter(l => !l.excluido && isLeadVisibleForUser(l)),
    [db.leads, db.eventos, db.agendamentos, refreshKey, canAccessAll, currentUser.id_usuario]
  );
  const leadsLixeira = useMemo(
    () =>
      db.leads
        .filter(l => l.excluido && isLeadVisibleForUser(l))
        .sort((a, b) => (b.excluido_em || '').localeCompare(a.excluido_em || '')),
    [db.leads, db.eventos, db.agendamentos, refreshKey, canAccessAll, currentUser.id_usuario]
  );

  const [abaAtiva, setAbaAtiva] = useState<'ATIVOS' | 'LIXEIRA'>('ATIVOS');
  const [busca, setBusca] = useState('');
  const [eventoFiltro, setEventoFiltro] = useState('todos');
  const [statusFiltro, setStatusFiltro] = useState<'todos' | StatusClienteLead>('todos');
  const [localFiltro, setLocalFiltro] = useState('todos');
  const [leadSelecionado, setLeadSelecionado] = useState<LeadEntity | null>(null);
  const [modalEdicaoOpen, setModalEdicaoOpen] = useState(false);
  const [modalNovoLeadOpen, setModalNovoLeadOpen] = useState(false);

  // Confirmações inline e feedback (sem window.alert / confirm)
  const [confirmActiveDeleteId, setConfirmActiveDeleteId] = useState<string | null>(null);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [confirmCancelAgdId, setConfirmCancelAgdId] = useState<string | null>(null);
  const [ultimoMovidoLixeira, setUltimoMovidoLixeira] = useState<LeadEntity | null>(null);
  const [csvFeedback, setCsvFeedback] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [whatsappBalloon, setWhatsappBalloon] = useState<{
    leadName: string;
    rawPhone: string;
    context?: WhatsAppLeadContext;
    anchorRect?: { top: number; bottom: number; left: number; right: number } | null;
  } | null>(null);

  useEffect(() => {
    if (!leadSelecionado) return;
    const latest = storage.getDatabase().leads.find(l => l.id_lead === leadSelecionado.id_lead);
    if (!latest) {
      setLeadSelecionado(null);
      setModalEdicaoOpen(false);
    } else if (latest !== leadSelecionado) {
      setLeadSelecionado(latest);
    }
  }, [refreshKey, db.leads]);

  // Modal e estados de Importação CSV
  const [modalImportCsvOpen, setModalImportCsvOpen] = useState(false);
  const [csvFileName, setCsvFileName] = useState('');
  const [csvParseResult, setCsvParseResult] = useState<CsvParseResult | null>(null);
  const [csvImportError, setCsvImportError] = useState<string | null>(null);
  const [duplicateStrategy, setDuplicateStrategy] = useState<'UPSERT' | 'SKIP'>('UPSERT');
  const [createCrmForNew, setCreateCrmForNew] = useState(false);
  const [defaultEventoImportId, setDefaultEventoImportId] = useState('');
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  // Estados de Edição do Lead (Nome do Aluno fica exclusivamente nas perguntas do evento)
  const [editNome, setEditNome] = useState('');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editLocal, setEditLocal] = useState('');
  const [editOrigemEvento, setEditOrigemEvento] = useState('');
  const [editStatusCliente, setEditStatusCliente] = useState<StatusClienteLead>('LEAD');
  const [editObservacoes, setEditObservacoes] = useState('');
  const [editRespostas, setEditRespostas] = useState<Record<string, string>>({});
  const [editErro, setEditErro] = useState<string | null>(null);
  const [editSucesso, setEditSucesso] = useState<string | null>(null);

  // Editor inline de horário / encaixe / avulso no detalhe do Lead
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false);
  const [scheduleEditorAgdId, setScheduleEditorAgdId] = useState<string | undefined>(undefined);
  const [scheduleEditorEventoId, setScheduleEditorEventoId] = useState<string>('');
  const [scheduleEditorValue, setScheduleEditorValue] = useState<SchedulePickerValue>(() =>
    createEmptyScheduleValue()
  );
  const [scheduleEditorErro, setScheduleEditorErro] = useState<string | null>(null);

  const resolveLeadDetails = (lead: LeadEntity) => {
    const agendamentosLead = db.agendamentos
      .filter(a => a.id_lead === lead.id_lead)
      .sort((a, b) => {
        const keyA = `${normalizarDataIso(a.data_agendamento) || ''} ${normalizarHoraHHMM(a.hora_inicio) || ''} ${a.criado_em || ''}`;
        const keyB = `${normalizarDataIso(b.data_agendamento) || ''} ${normalizarHoraHHMM(b.hora_inicio) || ''} ${b.criado_em || ''}`;
        return keyB.localeCompare(keyA);
      });
    const ultimoAgd = agendamentosLead[0];
    const primeiroAgd = agendamentosLead[agendamentosLead.length - 1];
    const agdIds = new Set(agendamentosLead.map(a => a.id_agendamento));

    const resolvedEventoId =
      lead.origem_primeiro_evento || primeiroAgd?.id_evento || ultimoAgd?.id_evento || '';
    const eventoOrigem = resolvedEventoId
      ? db.eventos.find(e => e.id_evento === resolvedEventoId)
      : undefined;

    const respostasLead = db.respostas.filter(
      r => r.id_lead === lead.id_lead || (r.id_agendamento && agdIds.has(r.id_agendamento))
    );

    let localResolvido = (lead.local || '').trim();
    let alunoGanhadorResolvido = (lead.aluno_ganhador || '').trim();

    if (!localResolvido || !alunoGanhadorResolvido) {
      for (const agdItem of agendamentosLead) {
        if (!localResolvido && agdItem.local?.trim()) localResolvido = agdItem.local.trim();
        if (!alunoGanhadorResolvido && agdItem.aluno_ganhador?.trim()) {
          alunoGanhadorResolvido = agdItem.aluno_ganhador.trim();
        }
      }
    }

    if (!localResolvido || !alunoGanhadorResolvido) {
      let bestAlunoScore = 0;
      for (const resp of respostasLead) {
        const val = String(resp.valor || '').trim();
        if (!val) continue;
        const campo = db.campos_formulario.find(c => c.id_campo === resp.id_campo);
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

    const totalAgendamentos =
      agendamentosLead.length > 0 ? agendamentosLead.length : Number(lead.total_agendamentos) || 0;
    const ultimaInteracao =
      lead.data_ultimo_agendamento || ultimoAgd?.criado_em || ultimoAgd?.data_agendamento || lead.criado_em || '';

    return {
      agendamentosLead,
      ultimoAgd,
      primeiroAgd,
      agdIds,
      resolvedEventoId,
      eventoOrigem,
      respostasLead,
      localResolvido,
      alunoGanhadorResolvido,
      totalAgendamentos,
      ultimaInteracao
    };
  };

  const getResumoFinanceiroLead = (lead: LeadEntity, detailsParam?: ReturnType<typeof resolveLeadDetails>) => {
    const details = detailsParam || resolveLeadDetails(lead);
    const crmDoLead = db.crm.filter(
      c => c.id_lead === lead.id_lead || (c.id_agendamento_origem && details.agdIds.has(c.id_agendamento_origem))
    );
    const comprasGanhas = crmDoLead.filter(c => c.estagio === 'GANHO');
    const totalInvestido = comprasGanhas.reduce(
      (acc, c) => acc + (Number(c.valor_fechado) || Number(c.valor_estimado) || 0),
      0
    );
    const oportunidadesAbertas = crmDoLead.filter(
      c => c.estagio !== 'GANHO' && c.estagio !== 'PERDIDO' && c.estagio !== 'CANCELADO'
    );
    const potencialAberto = oportunidadesAbertas.reduce(
      (acc, c) => acc + (Number(c.valor_estimado) || 0),
      0
    );

    const cardRef = oportunidadesAbertas[0] || comprasGanhas[0] || crmDoLead[0];
    const eventoOrigem = details.eventoOrigem;
    const produtoNome = cardRef?.produto_nome || eventoOrigem?.produto_nome || eventoOrigem?.nome || '';
    const produtoValorMensal = cardRef?.produto_valor_mensal ?? eventoOrigem?.produto_valor_mensal ?? 0;
    const produtoParcelas = cardRef?.produto_parcelas ?? eventoOrigem?.produto_parcelas ?? 1;
    const produtoValorTotal = cardRef
      ? (Number(cardRef.valor_fechado) || Number(cardRef.valor_estimado) || 0)
      : (Number(eventoOrigem?.produto_valor) || 0);

    const isCliente = lead.status_cliente === 'CLIENTE' || comprasGanhas.length > 0;
    const statusComercial: StatusClienteLead = isCliente ? 'CLIENTE' : 'LEAD';

    return {
      crmDoLead,
      comprasGanhas,
      totalInvestido,
      oportunidadesAbertas,
      potencialAberto,
      produtoNome,
      produtoValorMensal,
      produtoParcelas,
      produtoValorTotal,
      statusComercial
    };
  };

  const baseLista = abaAtiva === 'ATIVOS' ? leadsAtivos : leadsLixeira;

  const locaisDisponiveis = useMemo(() => {
    const setLocais = new Set<string>();
    baseLista.forEach((l) => {
      const det = resolveLeadDetails(l);
      if (det.localResolvido) {
        setLocais.add(det.localResolvido);
      }
    });
    return Array.from(setLocais).sort((a, b) => a.localeCompare(b));
  }, [baseLista, db.agendamentos, db.respostas, db.campos_formulario]);

  const leadsFiltrados = useMemo(() => {
    return baseLista.filter((lead) => {
      const det = resolveLeadDetails(lead);
      if (eventoFiltro !== 'todos' && det.resolvedEventoId !== eventoFiltro) return false;
      if (localFiltro !== 'todos' && det.localResolvido !== localFiltro) return false;
      if (statusFiltro !== 'todos') {
        const resumo = getResumoFinanceiroLead(lead, det);
        if (resumo.statusComercial !== statusFiltro) return false;
      }
      if (!busca.trim()) return true;

      const termo = busca.toLowerCase();
      return (
        lead.nome.toLowerCase().includes(termo) ||
        lead.whatsapp.includes(termo) ||
        formatarTelefoneBR(lead.whatsapp).toLowerCase().includes(termo) ||
        (lead.email && lead.email.toLowerCase().includes(termo)) ||
        (det.localResolvido && det.localResolvido.toLowerCase().includes(termo)) ||
        (det.alunoGanhadorResolvido && det.alunoGanhadorResolvido.toLowerCase().includes(termo)) ||
        (det.eventoOrigem?.nome && det.eventoOrigem.nome.toLowerCase().includes(termo)) ||
        (det.ultimoAgd?.protocolo && det.ultimoAgd.protocolo.toLowerCase().includes(termo))
      );
    });
  }, [baseLista, busca, eventoFiltro, localFiltro, statusFiltro, db.crm, db.eventos, db.agendamentos, db.respostas, db.campos_formulario]);

  const handleDeleteLeadPermanentFromActive = (lead: LeadEntity) => {
    storage.permanentlyDeleteLead(lead.id_lead);
    setConfirmActiveDeleteId(null);
    if (leadSelecionado?.id_lead === lead.id_lead) {
      setLeadSelecionado(null);
      setModalEdicaoOpen(false);
    }
    setCsvFeedback({
      tipo: 'sucesso',
      texto: `Lead "${lead.nome}" e seus registros vinculados foram excluídos definitivamente do banco de dados.`
    });
    setRefreshKey(k => k + 1);
  };

  const handleRestoreLead = (idLead: string) => {
    storage.restoreLeadFromTrash(idLead);
    if (ultimoMovidoLixeira?.id_lead === idLead) {
      setUltimoMovidoLixeira(null);
    }
    setConfirmPurgeId(null);
    setRefreshKey(k => k + 1);
  };

  const handlePermanentDelete = (idLead: string) => {
    storage.permanentlyDeleteLead(idLead);
    setConfirmPurgeId(null);
    setCsvFeedback({
      tipo: 'sucesso',
      texto: 'Lead excluído definitivamente do banco de dados.'
    });
    setRefreshKey(k => k + 1);
  };

  const handleEmptyTrash = () => {
    storage.emptyLeadsTrash();
    setConfirmEmptyTrash(false);
    setConfirmPurgeId(null);
    setUltimoMovidoLixeira(null);
    setCsvFeedback({
      tipo: 'sucesso',
      texto: 'Todos os leads da lixeira foram excluídos definitivamente do banco de dados.'
    });
    setRefreshKey(k => k + 1);
  };

  const handleCancelarAgendamentoDoLead = (idAgendamento: string) => {
    storage.adminCancelAgendamento(
      idAgendamento,
      'Cancelado no cadastro do lead para permitir novo agendamento',
      currentUser.id_usuario
    );
    setConfirmCancelAgdId(null);
    setRefreshKey(k => k + 1);
  };

  const getRespostaKey = (idAgendamento: string, idCampo: string) =>
    `${idAgendamento || 'LEAD'}::${idCampo}`;

  const isTurmaCampoLabel = (txt: string) => {
    const n = txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /\b(turma|serie|ano escolar|classe|sala|turno|periodo|grau)\b/.test(n);
  };

  const isAlunoNomeCampoLabel = (txt: string) => {
    if (isTurmaCampoLabel(txt)) return false;
    const n = txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /(aluno|ganhador|premiado|estudante|filho|crianca)/.test(n);
  };

  const buildEventQuestionGroups = (
    lead: LeadEntity,
    agds: AgendamentoEntity[],
    origemEventoOverride?: string
  ) => {
    type QuestionItem = {
      id_campo: string;
      label: string;
      nome_campo: string;
      tipo: CampoFormularioEntity['tipo'];
      obrigatorio: boolean;
      placeholder?: string;
      opcoes?: string[];
      valorAtual: string;
      isLegacy?: boolean;
    };

    type QuestionGroup = {
      groupKey: string;
      idEvento: string;
      eventoNome: string;
      idAgendamento: string;
      agendamento?: AgendamentoEntity;
      campos: QuestionItem[];
    };

    const groups: QuestionGroup[] = [];
    const coveredRespostaIds = new Set<string>();
    const agdIdsSet = new Set(agds.map(a => a.id_agendamento));
    const allLeadRespostas = db.respostas.filter(
      r => r.id_lead === lead.id_lead || (r.id_agendamento && agdIdsSet.has(r.id_agendamento))
    );

    const eventosComAgendamento = new Set<string>();

    for (const agd of agds) {
      eventosComAgendamento.add(agd.id_evento);
      const ev = db.eventos.find(e => e.id_evento === agd.id_evento);
      const activeCampos = db.campos_formulario
        .filter(c => c.id_evento === agd.id_evento && c.ativo)
        .sort((a, b) => a.ordem - b.ordem);

      const seenCampoIds = new Set<string>();
      const campos: QuestionItem[] = [];

      for (const c of activeCampos) {
        seenCampoIds.add(c.id_campo);
        const exactResp = allLeadRespostas.find(
          r => r.id_agendamento === agd.id_agendamento && r.id_campo === c.id_campo
        );
        const legacyResp =
          !exactResp
            ? allLeadRespostas.find(
                r => r.id_lead === lead.id_lead && !r.id_agendamento && r.id_campo === c.id_campo
              )
            : undefined;
        const matched = exactResp || legacyResp;
        if (matched) coveredRespostaIds.add(matched.id_resposta);
        campos.push({
          id_campo: c.id_campo,
          label: c.label,
          nome_campo: c.nome_campo,
          tipo: c.tipo,
          obrigatorio: c.obrigatorio,
          placeholder: c.placeholder,
          opcoes: c.opcoes,
          valorAtual: (matched?.valor || '').trim()
        });
      }

      // Inclui respostas antigas/inativas vinculadas a este agendamento
      for (const r of allLeadRespostas) {
        if (r.id_agendamento === agd.id_agendamento && !seenCampoIds.has(r.id_campo)) {
          seenCampoIds.add(r.id_campo);
          coveredRespostaIds.add(r.id_resposta);
          const campoDef = db.campos_formulario.find(c => c.id_campo === r.id_campo);
          campos.push({
            id_campo: r.id_campo,
            label: campoDef?.label || r.id_campo,
            nome_campo: campoDef?.nome_campo || r.id_campo,
            tipo: campoDef?.tipo || 'TEXTO_CURTO',
            obrigatorio: Boolean(campoDef?.obrigatorio),
            placeholder: campoDef?.placeholder,
            opcoes: campoDef?.opcoes,
            valorAtual: (r.valor || '').trim(),
            isLegacy: true
          });
        }
      }

      groups.push({
        groupKey: `agd-${agd.id_agendamento}`,
        idEvento: agd.id_evento,
        eventoNome: ev?.nome || 'Evento',
        idAgendamento: agd.id_agendamento,
        agendamento: agd,
        campos
      });
    }

    const origemId =
      origemEventoOverride !== undefined ? origemEventoOverride : lead.origem_primeiro_evento;

    if (origemId && !eventosComAgendamento.has(origemId)) {
      const ev = db.eventos.find(e => e.id_evento === origemId);
      const activeCampos = db.campos_formulario
        .filter(c => c.id_evento === origemId && c.ativo)
        .sort((a, b) => a.ordem - b.ordem);
      const campos: QuestionItem[] = activeCampos.map(c => {
        const matched = allLeadRespostas.find(
          r => r.id_lead === lead.id_lead && !r.id_agendamento && r.id_campo === c.id_campo
        );
        if (matched) coveredRespostaIds.add(matched.id_resposta);
        return {
          id_campo: c.id_campo,
          label: c.label,
          nome_campo: c.nome_campo,
          tipo: c.tipo,
          obrigatorio: c.obrigatorio,
          placeholder: c.placeholder,
          opcoes: c.opcoes,
          valorAtual: (matched?.valor || '').trim()
        };
      });

      if (ev || campos.length > 0) {
        groups.push({
          groupKey: `ev-${origemId}`,
          idEvento: origemId,
          eventoNome: ev?.nome || 'Evento Vinculado',
          idAgendamento: '',
          campos
        });
      }
    }

    // Respostas avulsas/órfãs ainda não cobertas
    const orphanRespostas = allLeadRespostas.filter(r => !coveredRespostaIds.has(r.id_resposta));
    if (orphanRespostas.length > 0) {
      const orphanCampos: QuestionItem[] = [];
      const seenOrphan = new Set<string>();
      for (const r of orphanRespostas) {
        const key = getRespostaKey(r.id_agendamento || '', r.id_campo);
        if (seenOrphan.has(key)) continue;
        seenOrphan.add(key);
        const campoDef = db.campos_formulario.find(c => c.id_campo === r.id_campo);
        orphanCampos.push({
          id_campo: r.id_campo,
          label: campoDef?.label || r.id_campo,
          nome_campo: campoDef?.nome_campo || r.id_campo,
          tipo: campoDef?.tipo || 'TEXTO_CURTO',
          obrigatorio: Boolean(campoDef?.obrigatorio),
          placeholder: campoDef?.placeholder,
          opcoes: campoDef?.opcoes,
          valorAtual: (r.valor || '').trim(),
          isLegacy: true
        });
      }
      if (orphanCampos.length > 0) {
        groups.push({
          groupKey: 'orphan-respostas',
          idEvento: '',
          eventoNome: 'Outras Respostas Registradas',
          idAgendamento: '',
          campos: orphanCampos
        });
      }
    }

    return groups;
  };

  const populateEditStateForLead = (lead: LeadEntity) => {
    const details = resolveLeadDetails(lead);
    const resumo = getResumoFinanceiroLead(lead, details);
    const origemInicial = lead.origem_primeiro_evento || details.eventoOrigem?.id_evento || '';

    setEditNome(lead.nome);
    setEditWhatsapp(aplicarMascaraTelefoneBR(lead.whatsapp));
    setEditEmail(lead.email || '');
    setEditLocal(details.localResolvido || '');
    setEditOrigemEvento(origemInicial);
    setEditStatusCliente(resumo.statusComercial);
    setEditObservacoes(lead.observacoes || '');

    const groups = buildEventQuestionGroups(lead, details.agendamentosLead, origemInicial);
    const initialRespostas: Record<string, string> = {};
    for (const grp of groups) {
      for (const c of grp.campos) {
        initialRespostas[getRespostaKey(grp.idAgendamento, c.id_campo)] = c.valorAtual;
      }
    }
    setEditRespostas(initialRespostas);
    setEditErro(null);
  };

  const handleOpenDetalhes = (lead: LeadEntity) => {
    setLeadSelecionado(lead);
    setEditSucesso(null);
    setScheduleEditorOpen(false);
    setScheduleEditorErro(null);
    populateEditStateForLead(lead);
  };

  const openScheduleEditorForLead = (lead: LeadEntity, agd?: AgendamentoEntity) => {
    const evId =
      agd?.id_evento ||
      lead.origem_primeiro_evento ||
      db.eventos[0]?.id_evento ||
      '';
    const dates = evId ? storage.getEventSuggestedDates(evId) : [];
    const dataInicial =
      (agd ? normalizarDataIso(agd.data_agendamento) || agd.data_agendamento : '') ||
      dates[0] ||
      new Date().toISOString().slice(0, 10);
    const tipoAtual = agd?.tipo_atendimento || 'NORMAL';
    setScheduleEditorAgdId(agd?.id_agendamento);
    setScheduleEditorEventoId(evId);
    setScheduleEditorValue({
      enabled: true,
      mode: tipoAtual === 'AVULSO' ? 'AVULSO' : 'AGENDA',
      data: dataInicial,
      hora_inicio: agd ? normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio : '',
      hora_fim: agd ? normalizarHoraHHMM(agd.hora_fim) || agd.hora_fim : '',
      status: agd?.status && agd.status !== 'CANCELADO' ? agd.status : 'CONFIRMADO',
      tipo_atendimento: tipoAtual
    });
    setScheduleEditorErro(null);
    setScheduleEditorOpen(true);
  };

  const handleSaveLeadSchedule = () => {
    if (!leadSelecionado) return;
    setScheduleEditorErro(null);
    if (!scheduleEditorEventoId) {
      setScheduleEditorErro('Selecione o evento para agendar.');
      return;
    }
    if (!scheduleEditorValue.data || !scheduleEditorValue.hora_inicio) {
      setScheduleEditorErro('Escolha a data e o horário do atendimento.');
      return;
    }
    try {
      const savedAgd = storage.upsertManualAgendamentoForLead({
        id_lead: leadSelecionado.id_lead,
        id_evento: scheduleEditorEventoId,
        id_agendamento: scheduleEditorAgdId,
        data_agendamento: scheduleEditorValue.data,
        hora_inicio: scheduleEditorValue.hora_inicio,
        hora_fim: scheduleEditorValue.hora_fim || undefined,
        status: scheduleEditorValue.status,
        tipo_atendimento: scheduleEditorValue.tipo_atendimento
      });
      setScheduleEditorOpen(false);
      setScheduleEditorAgdId(undefined);
      const tipoLabel =
        savedAgd.tipo_atendimento === 'ENCAIXE'
          ? ' (Encaixe Extra)'
          : savedAgd.tipo_atendimento === 'AVULSO'
            ? ' (Avulso)'
            : '';
      setEditSucesso(
        `Horário salvo: ${formatarDataBR(savedAgd.data_agendamento)} às ${savedAgd.hora_inicio}${tipoLabel} — Protocolo ${savedAgd.protocolo}.`
      );
      setRefreshKey(k => k + 1);
    } catch (err) {
      setScheduleEditorErro(err instanceof Error ? err.message : 'Erro ao salvar horário.');
    }
  };

  const handleOpenEditModal = (lead: LeadEntity) => {
    setLeadSelecionado(lead);
    setEditSucesso(null);
    populateEditStateForLead(lead);
    setModalEdicaoOpen(true);
  };

  const handleChangeEditOrigemEvento = (novoEventoId: string) => {
    setEditOrigemEvento(novoEventoId);
    if (!leadSelecionado) return;
    const details = resolveLeadDetails(leadSelecionado);
    const groups = buildEventQuestionGroups(leadSelecionado, details.agendamentosLead, novoEventoId);
    setEditRespostas(prev => {
      const next = { ...prev };
      for (const grp of groups) {
        for (const c of grp.campos) {
          const key = getRespostaKey(grp.idAgendamento, c.id_campo);
          if (!(key in next)) {
            next[key] = c.valorAtual;
          }
        }
      }
      return next;
    });
  };

  const handleToggleClientStatus = (lead: LeadEntity, novoStatus: StatusClienteLead) => {
    storage.updateLeadClientStatus(lead.id_lead, novoStatus);
    const updatedLead: LeadEntity = { ...lead, status_cliente: novoStatus, atualizado_em: new Date().toISOString() };
    setLeadSelecionado(updatedLead);
    setEditStatusCliente(novoStatus);
    setRefreshKey(k => k + 1);
  };

  const handleSalvarEdicao = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadSelecionado) return;
    setEditErro(null);

    if (!editNome.trim()) {
      setEditErro('Informe o nome do lead.');
      return;
    }

    if (!isTelefoneBRValido(editWhatsapp)) {
      setEditErro('Informe um WhatsApp válido no padrão (XX) XXXXX-XXXX.');
      return;
    }

    if (editEmail.trim() && !isEmailValido(editEmail)) {
      setEditErro('Informe um e-mail válido contendo @ (ex: seuemail@exemplo.com).');
      return;
    }

    const groups = buildEventQuestionGroups(leadSelecionado, agendamentosDoLead, editOrigemEvento);
    const respostaEntries: Array<{ id_agendamento: string; id_campo: string; valor: string }> = [];
    for (const grp of groups) {
      for (const c of grp.campos) {
        const key = getRespostaKey(grp.idAgendamento, c.id_campo);
        respostaEntries.push({
          id_agendamento: grp.idAgendamento,
          id_campo: c.id_campo,
          valor: (editRespostas[key] ?? '').trim()
        });
      }
    }

    const leadAtualizado: LeadEntity = {
      ...leadSelecionado,
      nome: editNome.trim(),
      whatsapp: normalizarWhatsApp(editWhatsapp),
      email: editEmail.trim().toLowerCase(),
      local: editLocal.trim() || undefined,
      origem_primeiro_evento: editOrigemEvento || leadSelecionado.origem_primeiro_evento || '',
      status_cliente: editStatusCliente,
      observacoes: editObservacoes.trim(),
      atualizado_em: new Date().toISOString()
    };

    const saved = storage.updateLeadWithRespostas(leadAtualizado, respostaEntries);
    setLeadSelecionado(saved || leadAtualizado);
    setModalEdicaoOpen(false);
    setEditSucesso('Dados do lead e respostas dos eventos salvos com sucesso.');
    setRefreshKey(k => k + 1);
  };

  const agendamentosDoLead = useMemo(() => {
    if (!leadSelecionado) return [];
    return db.agendamentos
      .filter(a => a.id_lead === leadSelecionado.id_lead)
      .sort((a, b) => {
        const keyA = `${normalizarDataIso(a.data_agendamento)} ${normalizarHoraHHMM(a.hora_inicio)}`;
        const keyB = `${normalizarDataIso(b.data_agendamento)} ${normalizarHoraHHMM(b.hora_inicio)}`;
        return keyB.localeCompare(keyA);
      });
  }, [leadSelecionado, db.agendamentos, refreshKey]);

  const questionGroupsDoLead = useMemo(() => {
    if (!leadSelecionado) return [];
    return buildEventQuestionGroups(leadSelecionado, agendamentosDoLead);
  }, [leadSelecionado, agendamentosDoLead, db.campos_formulario, db.respostas, db.eventos, refreshKey]);

  const editQuestionGroups = useMemo(() => {
    if (!leadSelecionado || !modalEdicaoOpen) return [];
    return buildEventQuestionGroups(leadSelecionado, agendamentosDoLead, editOrigemEvento);
  }, [
    leadSelecionado,
    modalEdicaoOpen,
    agendamentosDoLead,
    editOrigemEvento,
    db.campos_formulario,
    db.respostas,
    db.eventos,
    refreshKey
  ]);

  const localOpcoesSugeridas = useMemo(() => {
    const set = new Set<string>();
    const eventoIds = new Set<string>(agendamentosDoLead.map(a => a.id_evento));
    if (editOrigemEvento) eventoIds.add(editOrigemEvento);
    for (const ev of db.eventos) {
      if (eventoIds.size === 0 || eventoIds.has(ev.id_evento)) {
        for (const opt of ev.local_opcoes || []) {
          const clean = opt.trim();
          if (clean) set.add(clean);
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [agendamentosDoLead, editOrigemEvento, db.eventos]);

  const handleExportCsv = () => {
    const listaExportar = leadsFiltrados;
    if (listaExportar.length === 0) {
      setCsvFeedback({
        tipo: 'erro',
        texto: 'Não há leads para exportar com os filtros atuais.'
      });
      return;
    }

    const csvContent = buildLeadsCsvContent({
      leads: listaExportar,
      eventos: db.eventos,
      usuarios: db.usuarios || [],
      crm: db.crm,
      agendamentos: db.agendamentos,
      respostas: db.respostas,
      campos: db.campos_formulario
    });

    const today = new Date().toISOString().slice(0, 10);
    const suffix = abaAtiva === 'LIXEIRA' ? 'lixeira' : 'completo';
    downloadCsvFile(`leads_agenda_ativa_${suffix}_${today}.csv`, csvContent);
    setCsvFeedback({
      tipo: 'sucesso',
      texto: `${listaExportar.length} lead(s) exportado(s) em CSV com todos os dados cadastrais, eventos, CRM, agendamentos e respostas.`
    });
  };

  const handleOpenImportModal = () => {
    setCsvFileName('');
    setCsvParseResult(null);
    setCsvImportError(null);
    setDuplicateStrategy('UPSERT');
    setCreateCrmForNew(false);
    setDefaultEventoImportId(eventoFiltro !== 'todos' ? eventoFiltro : (db.eventos[0]?.id_evento || ''));
    setModalImportCsvOpen(true);
  };

  const handleProcessCsvFile = async (file: File) => {
    setCsvImportError(null);
    setCsvFileName(file.name);
    try {
      const text = await file.text();
      const parsed = parseLeadsCsvText(text);
      if (parsed.rows.length === 0) {
        setCsvParseResult(null);
        setCsvImportError('O arquivo CSV está vazio ou não contém linhas de dados após o cabeçalho.');
        return;
      }
      setCsvParseResult(parsed);
    } catch (err: any) {
      setCsvParseResult(null);
      setCsvImportError(err?.message || 'Não foi possível ler o arquivo CSV selecionado.');
    }
  };

  const handleConfirmImportCsv = () => {
    if (!csvParseResult || csvParseResult.validRows.length === 0) {
      setCsvImportError('Nenhuma linha válida encontrada para importar.');
      return;
    }

    const summary = storage.importLeadsBatch(csvParseResult.rows, {
      duplicateStrategy,
      createCrmForNew,
      defaultResponsavelId: currentUser.id_usuario || 'USR-001',
      defaultEventoId: defaultEventoImportId || undefined
    });

    setModalImportCsvOpen(false);
    setCsvParseResult(null);
    setRefreshKey(k => k + 1);
    setCsvFeedback({
      tipo: 'sucesso',
      texto: `Importação CSV concluída: ${summary.created} criado(s), ${summary.updated} atualizado(s)${summary.skipped > 0 ? ` e ${summary.skipped} ignorado(s)` : ''}.`
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Banner com Abas Ativos / Lixeira */}
      <div className="p-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm transition-colors">
        <div>
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white tracking-tight">
            Base Centralizada de Leads
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setModalNovoLeadOpen(true)}
            title="Cadastrar um novo lead manualmente"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 bg-orange-600 hover:bg-orange-500 text-white shadow-sm transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Novo Lead</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            title="Exportar lista de leads filtrada em CSV com todos os dados"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-200 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Exportar CSV</span>
          </button>

          <button
            type="button"
            onClick={handleOpenImportModal}
            title="Importar lista de leads de um arquivo CSV"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-200 hover:border-orange-500 hover:text-orange-600 dark:hover:text-orange-400 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4 text-orange-600 dark:text-orange-400" />
            <span>Importar CSV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAbaAtiva('ATIVOS');
              setConfirmEmptyTrash(false);
              setConfirmPurgeId(null);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
              abaAtiva === 'ATIVOS'
                ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-orange-500'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Leads Ativos</span>
            <span className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
              abaAtiva === 'ATIVOS' ? 'bg-white/20 text-white' : 'bg-neutral-200 dark:bg-neutral-800'
            }`}>
              {leadsAtivos.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAbaAtiva('LIXEIRA');
              setUltimoMovidoLixeira(null);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
              abaAtiva === 'LIXEIRA'
                ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-rose-500'
            }`}
          >
            <Trash2 className="w-4 h-4" />
            <span>Lixeira</span>
            <span className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
              abaAtiva === 'LIXEIRA' ? 'bg-white/20 text-white' : 'bg-neutral-200 dark:bg-neutral-800'
            }`}>
              {leadsLixeira.length}
            </span>
          </button>
        </div>
      </div>

      {/* Feedback de Exportação / Importação CSV */}
      {csvFeedback && (
        <div
          className={`p-3.5 rounded-xl flex items-center justify-between gap-3 text-xs border ${
            csvFeedback.tipo === 'sucesso'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {csvFeedback.tipo === 'sucesso' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{csvFeedback.texto}</span>
          </div>
          <button
            type="button"
            onClick={() => setCsvFeedback(null)}
            className="p-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Feedback ao mover lead para Lixeira (com desfazer rápido) */}
      {ultimoMovidoLixeira && abaAtiva === 'ATIVOS' && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <Trash2 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>{ultimoMovidoLixeira.nome}</strong> foi movido para a Lixeira.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleRestoreLead(ultimoMovidoLixeira.id_lead)}
              className="px-2.5 py-1 bg-white dark:bg-neutral-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg font-semibold flex items-center gap-1 hover:bg-amber-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Desfazer</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAbaAtiva('LIXEIRA');
                setUltimoMovidoLixeira(null);
              }}
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-semibold cursor-pointer"
            >
              Abrir Lixeira
            </button>
            <button
              type="button"
              onClick={() => setUltimoMovidoLixeira(null)}
              className="p-1 text-amber-700 dark:text-amber-300 hover:opacity-75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Alerta & Botão Limpar Lixeira */}
      {abaAtiva === 'LIXEIRA' && (
        <div className="p-4 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-rose-900 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Lixeira de Leads ({leadsLixeira.length})</p>
              <p className="text-[11px] opacity-80">
                Você pode restaurar leads para a base ativa ou apagá-los definitivamente (isso remove também agendamentos e cards vinculados a eles).
              </p>
            </div>
          </div>

          {leadsLixeira.length > 0 && (
            confirmEmptyTrash ? (
              <div className="flex items-center gap-2 bg-white dark:bg-neutral-900 border border-rose-300 dark:border-rose-800 rounded-xl px-3 py-1.5 shrink-0">
                <span className="text-rose-700 dark:text-rose-300 font-semibold">
                  Apagar todos os {leadsLixeira.length}?
                </span>
                <button
                  type="button"
                  onClick={handleEmptyTrash}
                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-semibold cursor-pointer"
                >
                  Sim, Limpar Tudo
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEmptyTrash(false)}
                  className="px-2.5 py-1 bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 rounded-lg font-medium cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEmptyTrash(true)}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-semibold flex items-center gap-1.5 shrink-0 shadow-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpar Lixeira (Apagar Tudo)</span>
              </button>
            )
          )}
        </div>
      )}

      {/* Barra de Busca e Filtros */}
      <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex flex-wrap items-center justify-between gap-4 shadow-sm transition-colors">
        <div className="flex-1 min-w-[260px] relative">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={
              abaAtiva === 'ATIVOS'
                ? 'Buscar por nome, WhatsApp, e-mail, escola, aluno ou protocolo...'
                : 'Buscar na lixeira por nome, WhatsApp, e-mail, escola ou aluno...'
            }
            className="w-full pl-9 pr-4 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white placeholder-neutral-400 focus:outline-none focus:border-orange-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Filter className="w-4 h-4 text-neutral-400" />
          <select
            value={statusFiltro}
            onChange={(e) => setStatusFiltro(e.target.value as any)}
            className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500"
          >
            <option value="todos">Status: Todos (Leads + Clientes)</option>
            <option value="LEAD">Somente Leads</option>
            <option value="CLIENTE">Somente Clientes (Compraram)</option>
          </select>

          <select
            value={localFiltro}
            onChange={(e) => setLocalFiltro(e.target.value)}
            className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500"
          >
            <option value="todos">Local: Todos os Locais</option>
            {locaisDisponiveis.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <select
            value={eventoFiltro}
            onChange={(e) => setEventoFiltro(e.target.value)}
            className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500"
          >
            <option value="todos">Todos os Eventos de Origem</option>
            {db.eventos.map(ev => (
              <option key={ev.id_evento} value={ev.id_evento}>
                {ev.nome}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabela de Leads */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden shadow-sm transition-colors">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950/60 text-neutral-500 dark:text-neutral-400 font-semibold uppercase tracking-wider">
                <th className="py-3 px-4">Participante / Origem</th>
                <th className="py-3 px-4">Contato</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Produto / Valor</th>
                <th className="py-3 px-4">Já Investido</th>
                <th className="py-3 px-4 text-center">Agend.</th>
                <th className="py-3 px-4">
                  {abaAtiva === 'ATIVOS' ? 'Agendamento / Interação' : 'Excluído em'}
                </th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/60">
              {leadsFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-neutral-400">
                    {abaAtiva === 'LIXEIRA'
                      ? 'A lixeira de leads está vazia.'
                      : 'Nenhum contato encontrado para os filtros aplicados.'}
                  </td>
                </tr>
              ) : (
                leadsFiltrados.map((lead) => {
                  const details = resolveLeadDetails(lead);
                  const resumo = getResumoFinanceiroLead(lead, details);
                  const agdData = details.ultimoAgd
                    ? (normalizarDataIso(details.ultimoAgd.data_agendamento) || details.ultimoAgd.data_agendamento)
                    : '';
                  const agdHora = details.ultimoAgd
                    ? (normalizarHoraHHMM(details.ultimoAgd.hora_inicio) || details.ultimoAgd.hora_inicio)
                    : '';
                  return (
                  <tr
                    key={lead.id_lead}
                    className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-medium text-neutral-900 dark:text-white">
                      <div className="space-y-1">
                        <p className="font-semibold text-neutral-900 dark:text-neutral-100">{lead.nome}</p>
                        {details.eventoOrigem?.nome && (
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {details.eventoOrigem.nome}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {details.alunoGanhadorResolvido && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 px-1.5 py-0.5 rounded">
                              <Award className="w-2.5 h-2.5 shrink-0" />
                              <span>{details.alunoGanhadorResolvido}</span>
                            </span>
                          )}
                          {details.localResolvido && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 px-1.5 py-0.5 rounded">
                              <MapPin className="w-2.5 h-2.5 shrink-0" />
                              <span>{details.localResolvido}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <p className="font-mono text-neutral-800 dark:text-neutral-200">{formatarTelefoneBR(lead.whatsapp)}</p>
                          {lead.whatsapp && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setWhatsappBalloon({
                                  leadName: lead.nome,
                                  rawPhone: lead.whatsapp,
                                  context: {
                                    nome: lead.nome,
                                    whatsapp: lead.whatsapp,
                                    evento: details.eventoOrigem?.nome,
                                    edicao: details.eventoOrigem?.nome_edicao,
                                    fase: details.ultimoAgd?.fase_numero || details.eventoOrigem?.fase_atual,
                                    data: details.ultimoAgd?.data_agendamento,
                                    hora: details.ultimoAgd?.hora_inicio,
                                    aluno: details.alunoGanhadorResolvido,
                                    escola: details.localResolvido
                                  },
                                  anchorRect: {
                                    top: rect.top,
                                    bottom: rect.bottom,
                                    left: rect.left,
                                    right: rect.right
                                  }
                                });
                              }}
                              title="Escolher mensagem ou enviar no WhatsApp"
                              aria-label="Abrir mensagens do WhatsApp"
                              className="p-1 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate max-w-[180px]">
                          {lead.email || '-'}
                        </p>
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      {resumo.statusComercial === 'CLIENTE' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold text-[10px]">
                          <UserCheck className="w-3 h-3" />
                          <span>CLIENTE</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 font-semibold text-[10px]">
                          <span>LEAD</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {resumo.produtoValorTotal > 0 || resumo.produtoNome ? (
                        <div className="space-y-0.5">
                          <p className="text-neutral-800 dark:text-neutral-200 font-medium truncate max-w-[170px]" title={resumo.produtoNome}>
                            {resumo.produtoNome || 'Produto'}
                          </p>
                          <p className="font-mono font-bold text-neutral-900 dark:text-white text-[11px]">
                            {formatarMoedaBRL(resumo.potencialAberto > 0 ? resumo.potencialAberto : resumo.produtoValorTotal)}
                            {resumo.produtoParcelas > 1 && resumo.produtoValorMensal > 0 && (
                              <span className="text-[10px] font-normal text-neutral-500 dark:text-neutral-400 ml-1">
                                ({resumo.produtoParcelas}x {formatarMoedaBRL(resumo.produtoValorMensal)})
                              </span>
                            )}
                          </p>
                        </div>
                      ) : (
                        <span className="text-neutral-400">-</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {resumo.totalInvestido > 0 ? (
                        <div className="space-y-0.5">
                          <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {formatarMoedaBRL(resumo.totalInvestido)}
                          </p>
                          <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                            {resumo.comprasGanhas.length} produto{resumo.comprasGanhas.length !== 1 ? 's' : ''}
                          </p>
                        </div>
                      ) : (
                        <span className="font-mono text-neutral-400">R$ 0,00</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-center font-mono tabular-nums font-bold text-orange-600 dark:text-orange-400">
                      {details.totalAgendamentos}
                    </td>

                    <td className="py-3.5 px-4 text-neutral-600 dark:text-neutral-300">
                      {abaAtiva === 'ATIVOS' ? (
                        details.ultimoAgd ? (
                          <div className="space-y-0.5">
                            <p className="font-mono text-[11px] font-semibold text-neutral-800 dark:text-neutral-100 whitespace-nowrap">
                              {agdData ? formatarDataBR(agdData) : '-'}
                              {agdHora ? ` às ${agdHora}` : ''}
                            </p>
                            <span
                              className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                details.ultimoAgd.status === 'CANCELADO'
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                  : details.ultimoAgd.status === 'REALIZADO'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : details.ultimoAgd.status === 'NO_SHOW'
                                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                  : 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                              }`}
                            >
                              {details.ultimoAgd.status === 'CONFIRMADO'
                                ? 'Agendado'
                                : details.ultimoAgd.status === 'REALIZADO'
                                ? 'Realizado'
                                : details.ultimoAgd.status === 'CANCELADO'
                                ? 'Cancelado'
                                : 'Não compareceu'}
                            </span>
                          </div>
                        ) : (
                          <span>{formatarDataBR(details.ultimaInteracao)}</span>
                        )
                      ) : (
                        formatarDataHoraBR(lead.excluido_em)
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      {abaAtiva === 'ATIVOS' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDetalhes(lead)}
                            className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                          >
                            Ver Cadastro
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(lead)}
                            title="Editar dados do lead e respostas dos eventos"
                            className="p-1.5 bg-neutral-50 hover:bg-orange-50 dark:bg-neutral-950 dark:hover:bg-orange-950/50 border border-neutral-300 dark:border-neutral-700 text-neutral-600 hover:text-orange-600 dark:text-neutral-400 dark:hover:text-orange-400 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {confirmActiveDeleteId === lead.id_lead ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 rounded-lg px-2 py-1 text-[11px]">
                              <span className="text-rose-700 dark:text-rose-300 font-semibold">Excluir?</span>
                              <button
                                type="button"
                                onClick={() => handleDeleteLeadPermanentFromActive(lead)}
                                className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded font-semibold cursor-pointer"
                              >
                                Sim
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmActiveDeleteId(null)}
                                className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmActiveDeleteId(lead.id_lead)}
                              title="Excluir lead definitivamente do banco de dados"
                              className="p-1.5 bg-neutral-50 hover:bg-rose-50 dark:bg-neutral-950 dark:hover:bg-rose-950/60 border border-neutral-300 dark:border-neutral-700 text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleRestoreLead(lead.id_lead)}
                            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restaurar</span>
                          </button>

                          {confirmPurgeId === lead.id_lead ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 rounded-lg px-2 py-1 text-[11px]">
                              <span className="text-rose-700 dark:text-rose-300 font-semibold">Apagar?</span>
                              <button
                                type="button"
                                onClick={() => handlePermanentDelete(lead.id_lead)}
                                className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded font-semibold cursor-pointer"
                              >
                                Sim
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmPurgeId(null)}
                                className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmPurgeId(lead.id_lead)}
                              title="Apagar definitivamente"
                              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Apagar</span>
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Detalhes do Lead */}
      {leadSelecionado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100 transition-colors">
            {/* Header Modal */}
            <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-orange-500" />
                <h3 className="text-base font-semibold">
                  Cadastro Completo do Lead
                </h3>
              </div>
              <button
                onClick={() => setLeadSelecionado(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Conteúdo */}
            {(() => {
              const detailsLead = resolveLeadDetails(leadSelecionado);
              const resumoLead = getResumoFinanceiroLead(leadSelecionado, detailsLead);
              return (
            <div className="p-6 space-y-6 flex-1 overflow-y-auto">
              <div className="p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-base font-bold text-neutral-900 dark:text-white">{leadSelecionado.nome}</h4>
                    {resumoLead.statusComercial === 'CLIENTE' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold text-[10px]">
                        <Award className="w-3 h-3" />
                        <span>CLIENTE</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 font-semibold text-[10px]">
                        <span>LEAD</span>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400 pt-1">
                    <span className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-orange-500" />
                      <span>{formatarTelefoneBR(leadSelecionado.whatsapp)}</span>
                      {leadSelecionado.whatsapp && (
                        <button
                          type="button"
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setWhatsappBalloon({
                              leadName: leadSelecionado.nome,
                              rawPhone: leadSelecionado.whatsapp,
                              context: {
                                nome: leadSelecionado.nome,
                                whatsapp: leadSelecionado.whatsapp,
                                evento: detailsLead.eventoOrigem?.nome,
                                edicao: detailsLead.eventoOrigem?.nome_edicao,
                                fase: detailsLead.ultimoAgd?.fase_numero || detailsLead.eventoOrigem?.fase_atual,
                                data: detailsLead.ultimoAgd?.data_agendamento,
                                hora: detailsLead.ultimoAgd?.hora_inicio,
                                aluno: detailsLead.alunoGanhadorResolvido,
                                escola: detailsLead.localResolvido
                              },
                              anchorRect: {
                                top: rect.top,
                                bottom: rect.bottom,
                                left: rect.left,
                                right: rect.right
                              }
                            });
                          }}
                          className="ml-1 px-2.5 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>Enviar WhatsApp</span>
                        </button>
                      )}
                    </span>
                    <span>·</span>
                    <span className="flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-blue-500" />
                      {leadSelecionado.email || 'Sem e-mail'}
                    </span>
                    {detailsLead.localResolvido && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 text-orange-800 dark:text-orange-300 font-medium">
                          <MapPin className="w-3 h-3 text-orange-500 shrink-0" />
                          <span>Escola / Local: {detailsLead.localResolvido}</span>
                        </span>
                      </>
                    )}
                    {detailsLead.alunoGanhadorResolvido && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 font-medium">
                          <Award className="w-3 h-3 text-amber-500 shrink-0" />
                          <span>Aluno ganhador: {detailsLead.alunoGanhadorResolvido}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleClientStatus(
                        leadSelecionado,
                        resumoLead.statusComercial === 'CLIENTE' ? 'LEAD' : 'CLIENTE'
                      )
                    }
                    className={`px-3 py-1.5 border rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      resumoLead.statusComercial === 'CLIENTE'
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      {resumoLead.statusComercial === 'CLIENTE' ? 'Voltar para Lead' : 'Marcar como Cliente'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(leadSelecionado)}
                    className="px-3 py-1.5 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-300 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Editar</span>
                  </button>
                  {!leadSelecionado.excluido && (
                    confirmActiveDeleteId === leadSelecionado.id_lead ? (
                      <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-1 text-xs">
                        <span className="text-rose-700 dark:text-rose-300 font-semibold">Excluir do banco?</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteLeadPermanentFromActive(leadSelecionado)}
                          className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded font-semibold cursor-pointer"
                        >
                          Sim
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmActiveDeleteId(null)}
                          className="px-2 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmActiveDeleteId(leadSelecionado.id_lead)}
                        className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Excluir Definitivamente</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Resumo Comercial & Financeiro do Lead */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-xl">
                  <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                    Total Já Investido
                  </span>
                  <p className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {formatarMoedaBRL(resumoLead.totalInvestido)}
                  </p>
                  <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                    {resumoLead.comprasGanhas.length} produto{resumoLead.comprasGanhas.length !== 1 ? 's' : ''} comprado{resumoLead.comprasGanhas.length !== 1 ? 's' : ''}
                  </p>
                </div>

                <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                  <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                    Potencial / Produto
                  </span>
                  <p className="text-lg font-bold font-mono text-neutral-900 dark:text-white mt-0.5">
                    {formatarMoedaBRL(resumoLead.potencialAberto > 0 ? resumoLead.potencialAberto : resumoLead.produtoValorTotal)}
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 truncate" title={resumoLead.produtoNome}>
                    {resumoLead.produtoNome || 'Sem produto atrelado'}
                    {resumoLead.produtoParcelas > 1 && resumoLead.produtoValorMensal > 0
                      ? ` (${resumoLead.produtoParcelas}x ${formatarMoedaBRL(resumoLead.produtoValorMensal)})`
                      : ''}
                  </p>
                </div>

                <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                  <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                    Status Comercial
                  </span>
                  <p className="text-lg font-bold text-neutral-900 dark:text-white mt-0.5">
                    {resumoLead.statusComercial === 'CLIENTE' ? 'Cliente Ativo' : 'Lead em Funil'}
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {resumoLead.oportunidadesAbertas.length} oportunidade(s) em aberto no CRM
                  </p>
                </div>
              </div>

              {/* Produtos Comprados & Histórico de Investimentos */}
              <div className="space-y-3">
                <h5 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-emerald-500" />
                  <span>Produtos Comprados &amp; Investimentos ({resumoLead.comprasGanhas.length})</span>
                </h5>

                {resumoLead.comprasGanhas.length === 0 ? (
                  <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-500 dark:text-neutral-400">
                    Nenhuma compra concluída ainda. Quando uma oportunidade deste lead for movida para <strong>4. Ganho</strong> no CRM Kanban, o status mudará automaticamente para <strong>Cliente</strong> e o produto aparecerá aqui.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {resumoLead.comprasGanhas.map((compra) => {
                      const valorPago = Number(compra.valor_fechado) || Number(compra.valor_estimado) || 0;
                      return (
                        <div
                          key={compra.id_oportunidade}
                          className="p-3 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 rounded-xl flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-neutral-900 dark:text-white truncate">
                              {compra.produto_nome || compra.titulo}
                            </p>
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono mt-0.5">
                              {compra.id_oportunidade}
                              {compra.data_fechamento ? ` · Fechado em ${formatarDataBR(compra.data_fechamento)}` : ''}
                              {compra.produto_parcelas && compra.produto_parcelas > 1 && compra.produto_valor_mensal
                                ? ` · ${compra.produto_parcelas}x de ${formatarMoedaBRL(compra.produto_valor_mensal)}`
                                : ''}
                            </p>
                          </div>
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 text-sm shrink-0">
                            {formatarMoedaBRL(valorPago)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Histórico de Agendamentos */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-orange-500" />
                    <span>Histórico de Agendamentos ({agendamentosDoLead.length})</span>
                  </h5>
                  {db.eventos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openScheduleEditorForLead(leadSelecionado)}
                      className="px-2.5 py-1 bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-950/70 border border-orange-200 dark:border-orange-900/60 text-orange-700 dark:text-orange-300 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Definir / Encaixar Horário</span>
                    </button>
                  )}
                </div>

                {scheduleEditorOpen && (
                  <div className="p-3.5 rounded-xl bg-orange-50/50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/60 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-neutral-900 dark:text-white">
                        {scheduleEditorAgdId ? 'Alterar Horário do Agendamento' : 'Novo Horário / Encaixe / Avulso'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleEditorOpen(false);
                          setScheduleEditorAgdId(undefined);
                        }}
                        className="text-neutral-400 hover:text-neutral-800 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Evento
                      </label>
                      <select
                        value={scheduleEditorEventoId}
                        onChange={(e) => {
                          const nextEv = e.target.value;
                          setScheduleEditorEventoId(nextEv);
                          const dates = nextEv ? storage.getEventSuggestedDates(nextEv) : [];
                          setScheduleEditorValue(prev => ({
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

                    {scheduleEditorEventoId && (
                      <EventSchedulePicker
                        eventoId={scheduleEditorEventoId}
                        value={scheduleEditorValue}
                        onChange={setScheduleEditorValue}
                        allowNone={false}
                        title="Escolha o dia e horário (lotados entram como encaixe extra)"
                      />
                    )}

                    {scheduleEditorErro && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                        {scheduleEditorErro}
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleEditorOpen(false);
                          setScheduleEditorAgdId(undefined);
                        }}
                        className="px-3 py-1.5 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveLeadSchedule}
                        className="px-3.5 py-1.5 bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Salvar Horário</span>
                      </button>
                    </div>
                  </div>
                )}

                {agendamentosDoLead.length === 0 ? (
                  <p className="text-xs text-neutral-400">Nenhum agendamento registrado.</p>
                ) : (
                  <div className="space-y-2">
                    {agendamentosDoLead.map((agd) => {
                      const ev = db.eventos.find(e => e.id_evento === agd.id_evento);
                      const crmOrigem = db.crm.find(c => c.id_agendamento_origem === agd.id_agendamento);
                      const valEvento = crmOrigem?.valor_estimado ?? ev?.produto_valor ?? 0;
                      const prodNomeEv = crmOrigem?.produto_nome || ev?.produto_nome;
                      const parcEv = crmOrigem?.produto_parcelas || ev?.produto_parcelas || 1;
                      const mensEv = crmOrigem?.produto_valor_mensal || ev?.produto_valor_mensal || 0;
                      return (
                        <div
                          key={agd.id_agendamento}
                          className="p-3 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-semibold text-neutral-900 dark:text-white">{ev?.nome || agd.id_evento}</p>
                              {agd.tipo_atendimento === 'ENCAIXE' && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-[9px] font-bold">
                                  ENCAIXE EXTRA
                                </span>
                              )}
                              {agd.tipo_atendimento === 'AVULSO' && (
                                <span className="px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/60 border border-purple-300 dark:border-purple-700 text-purple-800 dark:text-purple-200 text-[9px] font-bold">
                                  AVULSO
                                </span>
                              )}
                            </div>
                            <p className="text-neutral-400 font-mono mt-0.5">
                              Protocolo: {agd.protocolo}
                            </p>
                            {(prodNomeEv || valEvento > 0) && (
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-1 flex items-center gap-1">
                                <Tag className="w-3 h-3 shrink-0" />
                                <span>
                                  {prodNomeEv || 'Produto'}:{' '}
                                  <strong className="font-mono">{formatarMoedaBRL(valEvento)}</strong>
                                  {parcEv > 1 && mensEv > 0 ? ` (${parcEv}x de ${formatarMoedaBRL(mensEv)})` : ''}
                                </span>
                              </p>
                            )}
                          </div>
                          <div className="text-right space-y-1.5 shrink-0 flex flex-col items-end">
                            <p className="font-mono text-neutral-800 dark:text-neutral-200">
                              {formatarDataBR(normalizarDataIso(agd.data_agendamento) || agd.data_agendamento)} às {normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio || '-'}
                            </p>
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openScheduleEditorForLead(leadSelecionado, agd)}
                                title="Alterar data, horário ou tipo (normal/encaixe/avulso)"
                                className="px-2 py-0.5 bg-white dark:bg-neutral-900 hover:border-orange-400 border border-neutral-300 dark:border-neutral-700 rounded text-[10px] font-semibold text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Clock className="w-2.5 h-2.5 text-orange-500" />
                                <span>Alterar</span>
                              </button>
                              <select
                                value={agd.status}
                                onChange={(e) => {
                                  storage.updateAgendamentoStatus(agd.id_agendamento, e.target.value as any);
                                  setRefreshKey((k) => k + 1);
                                }}
                                className="px-2 py-0.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded text-[10px] font-mono font-semibold text-neutral-800 dark:text-neutral-200"
                              >
                                <option value="CONFIRMADO">CONFIRMADO</option>
                                <option value="REALIZADO">REALIZADO</option>
                                <option value="NO_SHOW">NO_SHOW</option>
                                <option value="CANCELADO">CANCELADO</option>
                              </select>

                              {agd.status !== 'CANCELADO' && (
                                confirmCancelAgdId === agd.id_agendamento ? (
                                  <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 rounded px-2 py-0.5 text-[10px]">
                                    <span className="text-rose-700 dark:text-rose-300 font-semibold">Cancelar e liberar novo?</span>
                                    <button
                                      type="button"
                                      onClick={() => handleCancelarAgendamentoDoLead(agd.id_agendamento)}
                                      className="px-1.5 py-0.5 bg-rose-600 text-white rounded font-semibold cursor-pointer"
                                    >
                                      Sim
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelAgdId(null)}
                                      className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                                    >
                                      Não
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmCancelAgdId(agd.id_agendamento)}
                                    title="Cancelar agendamento e liberar novo agendamento"
                                    className="px-2 py-0.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white dark:bg-rose-950/50 dark:hover:bg-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded text-[10px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    <span>Cancelar</span>
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Feedback pós-edição */}
              {editSucesso && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    {editSucesso}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditSucesso(null)}
                    className="text-emerald-600 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Perguntas e Respostas dos Formulários por Evento */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-orange-500" />
                    <span>Perguntas e Respostas dos Eventos</span>
                    {(() => {
                      const totalCampos = questionGroupsDoLead.reduce((acc, g) => acc + g.campos.length, 0);
                      const preenchidos = questionGroupsDoLead.reduce(
                        (acc, g) => acc + g.campos.filter(c => Boolean(c.valorAtual)).length,
                        0
                      );
                      if (totalCampos === 0) return null;
                      return (
                        <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 font-mono text-[10px] normal-case">
                          {preenchidos}/{totalCampos} preenchidas
                        </span>
                      );
                    })()}
                  </h5>
                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(leadSelecionado)}
                    className="px-2.5 py-1 bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-950/70 border border-orange-200 dark:border-orange-900/60 text-orange-700 dark:text-orange-300 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Edit className="w-3 h-3" />
                    <span>Editar / Preencher</span>
                  </button>
                </div>

                {questionGroupsDoLead.length === 0 ? (
                  <p className="text-xs text-neutral-400">
                    Nenhum evento vinculado ainda. Clique em &ldquo;Editar / Preencher&rdquo; para vincular um evento.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {questionGroupsDoLead.map((grp) => (
                      <div
                        key={grp.groupKey}
                        className="p-3.5 bg-neutral-50/70 dark:bg-neutral-950/60 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-200/80 dark:border-neutral-800">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-neutral-900 dark:text-white">
                              {grp.eventoNome}
                            </span>
                            {grp.agendamento ? (
                              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
                                {formatarDataBR(grp.agendamento.data_agendamento)} · {normalizarHoraHHMM(grp.agendamento.hora_inicio)} · {grp.agendamento.protocolo}
                              </span>
                            ) : grp.idEvento ? (
                              <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                Evento de origem (sem agendamento)
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {grp.campos.length === 0 ? (
                          <p className="text-[11px] text-neutral-400 italic">
                            Este evento não possui perguntas personalizadas configuradas.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {grp.campos.map((campo) => {
                              const temValor = Boolean(campo.valorAtual);
                              return (
                                <div
                                  key={`${grp.groupKey}-${campo.id_campo}`}
                                  className={`p-2.5 rounded-lg text-xs space-y-0.5 border ${
                                    temValor
                                      ? 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'
                                      : 'bg-amber-50/40 dark:bg-amber-950/15 border-dashed border-amber-300/80 dark:border-amber-800/60'
                                  }`}
                                >
                                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-medium flex items-center justify-between gap-1">
                                    <span>
                                      {campo.label}
                                      {campo.obrigatorio && (
                                        <span className="text-orange-500 ml-0.5" title="Obrigatório na página pública">*</span>
                                      )}
                                    </span>
                                    {campo.isLegacy && (
                                      <span className="text-[9px] uppercase tracking-wide text-neutral-400">antigo</span>
                                    )}
                                  </p>
                                  {temValor ? (
                                    <p className="text-neutral-900 dark:text-white font-semibold wrap-break-word">
                                      {campo.valorAtual}
                                    </p>
                                  ) : (
                                    <p className="text-amber-700/80 dark:text-amber-400/80 italic text-[11px]">
                                      Em branco — não preenchido
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Observações */}
              {leadSelecionado.observacoes && (
                <div className="p-3 bg-neutral-50 dark:bg-neutral-950/70 border border-neutral-200 dark:border-neutral-800 rounded-lg text-xs space-y-1">
                  <p className="text-neutral-500 dark:text-neutral-400 font-semibold">Anotações Internas:</p>
                  <p className="text-neutral-800 dark:text-neutral-200">{leadSelecionado.observacoes}</p>
                </div>
              )}
            </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Sub-modal de Edição */}
      {modalEdicaoOpen && leadSelecionado && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl text-neutral-900 dark:text-neutral-100">
            <div className="px-6 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0">
              <div>
                <h4 className="text-sm font-bold">Editar Dados do Lead e Perguntas</h4>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Corrija ou complete informações. Perguntas sem resposta podem ficar em branco.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalEdicaoOpen(false)}
                className="text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSalvarEdicao} className="flex flex-col min-h-0 flex-1 text-xs">
              <div className="p-6 space-y-5 overflow-y-auto flex-1">
                {/* Dados Principais */}
                <div className="space-y-3">
                  <h5 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Dados Principais
                  </h5>

                  <div>
                    <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      Nome Completo *
                    </label>
                    <input
                      type="text"
                      required
                      value={editNome}
                      onChange={(e) => setEditNome(e.target.value)}
                      className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        WhatsApp *
                      </label>
                      <input
                        type="tel"
                        inputMode="tel"
                        required
                        maxLength={15}
                        pattern="\(\d{2}\)\s?\d{4,5}-\d{4}"
                        title="Informe o WhatsApp no padrão (XX) XXXXX-XXXX"
                        placeholder="(11) 99999-9999"
                        value={editWhatsapp}
                        onChange={(e) => setEditWhatsapp(aplicarMascaraTelefoneBR(e.target.value))}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        E-mail
                      </label>
                      <input
                        type="email"
                        inputMode="email"
                        pattern="[^@\s]+@[^@\s]+\.[^@\s]+"
                        title="Informe um e-mail válido contendo @"
                        placeholder="seuemail@exemplo.com"
                        value={editEmail}
                        onChange={(e) => setEditEmail(sanitizarEmailInput(e.target.value))}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      Escola / Local (Escola, Bairro, Unidade)
                    </label>
                    <input
                      type="text"
                      list="lead-edit-locais-list"
                      value={editLocal}
                      onChange={(e) => setEditLocal(e.target.value)}
                      placeholder="Deixe em branco ou selecione/digite..."
                      className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                    />
                    {localOpcoesSugeridas.length > 0 && (
                      <datalist id="lead-edit-locais-list">
                        {localOpcoesSugeridas.map((opt) => (
                          <option key={opt} value={opt} />
                        ))}
                      </datalist>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Evento de Origem / Vinculado
                      </label>
                      <select
                        value={editOrigemEvento}
                        onChange={(e) => handleChangeEditOrigemEvento(e.target.value)}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                      >
                        <option value="">— Nenhum evento selecionado —</option>
                        {db.eventos.map((ev) => (
                          <option key={ev.id_evento} value={ev.id_evento}>
                            {ev.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Status Comercial
                      </label>
                      <select
                        value={editStatusCliente}
                        onChange={(e) => setEditStatusCliente(e.target.value as StatusClienteLead)}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                      >
                        <option value="LEAD">Lead (Em Prospecção / Funil)</option>
                        <option value="CLIENTE">Cliente (Já Comprou)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      Observações Comerciais
                    </label>
                    <textarea
                      rows={2}
                      value={editObservacoes}
                      onChange={(e) => setEditObservacoes(e.target.value)}
                      placeholder="Anotações internas sobre este lead..."
                      className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                    />
                  </div>
                </div>

                {/* Perguntas dos Eventos */}
                <div className="space-y-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                  <div>
                    <h5 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-orange-500" />
                      <span>Perguntas dos Eventos</span>
                    </h5>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                      Nenhuma pergunta abaixo é obrigatória na edição — deixe em branco as que ainda não foram respondidas para perguntar e preencher depois.
                    </p>
                  </div>

                  {editQuestionGroups.length === 0 ? (
                    <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 text-[11px]">
                      Selecione um &ldquo;Evento de Origem / Vinculado&rdquo; acima para visualizar e preencher as perguntas do formulário.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {editQuestionGroups.map((grp) => (
                        <div
                          key={grp.groupKey}
                          className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-200 dark:border-neutral-800">
                            <span className="font-bold text-neutral-900 dark:text-white">
                              {grp.eventoNome}
                            </span>
                            {grp.agendamento ? (
                              <span className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">
                                {formatarDataBR(grp.agendamento.data_agendamento)} · {normalizarHoraHHMM(grp.agendamento.hora_inicio)} · {grp.agendamento.protocolo}
                              </span>
                            ) : grp.idEvento ? (
                              <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                                Respostas do evento vinculado
                              </span>
                            ) : null}
                          </div>

                          {grp.campos.length === 0 ? (
                            <p className="text-[11px] text-neutral-400 italic">
                              Este evento não possui perguntas personalizadas.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {grp.campos.map((campo) => {
                                const key = getRespostaKey(grp.idAgendamento, campo.id_campo);
                                const val = editRespostas[key] ?? '';
                                const isFullWidth =
                                  campo.tipo === 'TEXTO_LONGO' || campo.tipo === 'SELECAO_MULTIPLA';

                                const handleFieldChange = (novoValor: string) => {
                                  setEditRespostas(prev => ({ ...prev, [key]: novoValor }));
                                };

                                const opcoesLista = campo.opcoes || [];
                                const selectedMulti = val
                                  ? val.split(',').map(s => s.trim()).filter(Boolean)
                                  : [];

                                return (
                                  <div key={key} className={isFullWidth ? 'sm:col-span-2' : ''}>
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                      <label className="font-medium text-neutral-700 dark:text-neutral-300">
                                        {campo.label}
                                        {!campo.obrigatorio && (
                                          <span className="ml-1 text-[10px] font-normal text-neutral-400">
                                            (opcional)
                                          </span>
                                        )}
                                      </label>
                                      {val.trim() !== '' && (
                                        <button
                                          type="button"
                                          onClick={() => handleFieldChange('')}
                                          className="text-[10px] text-neutral-400 hover:text-rose-500 cursor-pointer shrink-0"
                                        >
                                          Limpar
                                        </button>
                                      )}
                                    </div>

                                    {campo.tipo === 'TEXTO_LONGO' ? (
                                      <textarea
                                        rows={2}
                                        value={val}
                                        onChange={(e) => handleFieldChange(e.target.value)}
                                        placeholder={campo.placeholder || 'Deixar em branco se não preenchido...'}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                      />
                                    ) : campo.tipo === 'SELECAO_UNICA' ? (
                                      <select
                                        value={val}
                                        onChange={(e) => handleFieldChange(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                      >
                                        <option value="">— Deixar em branco —</option>
                                        {val && !opcoesLista.includes(val) && (
                                          <option value={val}>{val}</option>
                                        )}
                                        {opcoesLista.map((opt) => (
                                          <option key={opt} value={opt}>
                                            {opt}
                                          </option>
                                        ))}
                                      </select>
                                    ) : campo.tipo === 'SIM_NAO' ? (
                                      <select
                                        value={val}
                                        onChange={(e) => handleFieldChange(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                      >
                                        <option value="">— Deixar em branco —</option>
                                        <option value="Sim">Sim</option>
                                        <option value="Não">Não</option>
                                        {val && val !== 'Sim' && val !== 'Não' && (
                                          <option value={val}>{val}</option>
                                        )}
                                      </select>
                                    ) : campo.tipo === 'SELECAO_MULTIPLA' ? (
                                      <div className="flex flex-wrap gap-2 p-2.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg">
                                        {opcoesLista.length === 0 ? (
                                          <input
                                            type="text"
                                            value={val}
                                            onChange={(e) => handleFieldChange(e.target.value)}
                                            placeholder="Deixar em branco..."
                                            className="w-full bg-transparent text-neutral-900 dark:text-white outline-none"
                                          />
                                        ) : (
                                          opcoesLista.map((opt) => {
                                            const checked = selectedMulti.includes(opt);
                                            return (
                                              <label
                                                key={opt}
                                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] cursor-pointer transition-colors ${
                                                  checked
                                                    ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-300 dark:border-orange-700 text-orange-800 dark:text-orange-200 font-semibold'
                                                    : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                                                }`}
                                              >
                                                <input
                                                  type="checkbox"
                                                  checked={checked}
                                                  onChange={(e) => {
                                                    const nextList = e.target.checked
                                                      ? [...selectedMulti, opt]
                                                      : selectedMulti.filter(item => item !== opt);
                                                    handleFieldChange(nextList.join(', '));
                                                  }}
                                                  className="accent-orange-600"
                                                />
                                                <span>{opt}</span>
                                              </label>
                                            );
                                          })
                                        )}
                                      </div>
                                    ) : campo.tipo === 'TELEFONE' ? (
                                      <input
                                        type="tel"
                                        inputMode="tel"
                                        maxLength={15}
                                        value={val}
                                        onChange={(e) =>
                                          handleFieldChange(
                                            e.target.value.trim()
                                              ? aplicarMascaraTelefoneBR(e.target.value)
                                              : ''
                                          )
                                        }
                                        placeholder={campo.placeholder || 'Deixar em branco...'}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                                      />
                                    ) : campo.tipo === 'DATA' ? (
                                      <input
                                        type="date"
                                        value={val}
                                        onChange={(e) => handleFieldChange(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                      />
                                    ) : campo.tipo === 'NUMERO' ? (
                                      <input
                                        type="number"
                                        value={val}
                                        onChange={(e) => handleFieldChange(e.target.value)}
                                        placeholder={campo.placeholder || 'Deixar em branco...'}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                      />
                                    ) : campo.tipo === 'EMAIL' ? (
                                      <input
                                        type="text"
                                        inputMode="email"
                                        value={val}
                                        onChange={(e) => handleFieldChange(sanitizarEmailInput(e.target.value))}
                                        placeholder={campo.placeholder || 'Deixar em branco...'}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                      />
                                    ) : (
                                      <input
                                        type="text"
                                        value={val}
                                        onChange={(e) => handleFieldChange(e.target.value)}
                                        placeholder={campo.placeholder || 'Deixar em branco se não preenchido...'}
                                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {editErro && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                    {editErro}
                  </p>
                )}
              </div>

              <div className="px-6 py-3.5 flex items-center justify-end gap-2 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalEdicaoOpen(false)}
                  className="px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Salvar Dados e Respostas</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Importação de Leads via CSV */}
      {modalImportCsvOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100 transition-colors">
            <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Upload className="w-5 h-5 text-orange-500" />
                <div>
                  <h3 className="text-base font-semibold">Importar Lista de Leads em CSV</h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Compatível com arquivos exportados pelo sistema ou planilhas externas (; , ou TAB)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalImportCsvOpen(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 flex-1 overflow-y-auto text-xs">
              {/* Modelo + Seleção do Arquivo */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                <div className="space-y-1">
                  <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                    1. Selecione seu arquivo .CSV
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Colunas aceitas: nome, whatsapp/telefone, email, local/escola, aluno_ganhador, status_cliente, observacoes e demais campos do sistema.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadCsvFile('modelo_importacao_leads.csv', buildLeadsCsvTemplate())}
                    className="px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 hover:border-emerald-500 text-neutral-700 dark:text-neutral-200 rounded-lg font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Baixar Modelo</span>
                  </button>

                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,text/csv,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleProcessCsvFile(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{csvFileName ? 'Trocar Arquivo' : 'Escolher CSV'}</span>
                  </button>
                </div>
              </div>

              {csvImportError && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{csvImportError}</span>
                </div>
              )}

              {csvParseResult && (
                <>
                  {/* Resumo do Arquivo */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                      <p className="text-[10px] uppercase tracking-wider text-neutral-500 font-semibold">Arquivo</p>
                      <p className="font-semibold truncate mt-0.5" title={csvFileName}>{csvFileName}</p>
                    </div>
                    <div className="p-3 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                      <p className="text-[10px] uppercase tracking-wider text-neutral-500 font-semibold">Total de Linhas</p>
                      <p className="text-base font-bold font-mono mt-0.5">{csvParseResult.rows.length}</p>
                    </div>
                    <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-xl">
                      <p className="text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300 font-semibold">Válidas</p>
                      <p className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
                        {csvParseResult.validRows.length}
                      </p>
                    </div>
                    <div className="p-3 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl">
                      <p className="text-[10px] uppercase tracking-wider text-amber-700 dark:text-amber-300 font-semibold">Ignoradas</p>
                      <p className="text-base font-bold font-mono text-amber-700 dark:text-amber-300 mt-0.5">
                        {csvParseResult.invalidRows.length}
                      </p>
                    </div>
                  </div>

                  {/* Opções de Importação */}
                  <div className="p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
                    <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                      2. Regras de Importação
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                          Leads duplicados (mesmo ID, WhatsApp ou E-mail)
                        </label>
                        <select
                          value={duplicateStrategy}
                          onChange={(e) => setDuplicateStrategy(e.target.value as 'UPSERT' | 'SKIP')}
                          className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                        >
                          <option value="UPSERT">Atualizar existentes e criar novos (Recomendado)</option>
                          <option value="SKIP">Pular duplicados (Importar somente novos)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                          Evento de origem padrão (se não houver na planilha)
                        </label>
                        <select
                          value={defaultEventoImportId}
                          onChange={(e) => setDefaultEventoImportId(e.target.value)}
                          className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                        >
                          <option value="">Sem evento padrão específico</option>
                          {db.eventos.map(ev => (
                            <option key={ev.id_evento} value={ev.id_evento}>
                              {ev.nome}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={createCrmForNew}
                        onChange={(e) => setCreateCrmForNew(e.target.checked)}
                        className="rounded border-neutral-300 text-orange-600 focus:ring-orange-500"
                      />
                      <span className="text-neutral-700 dark:text-neutral-300">
                        Criar card automático na coluna <strong>Entrada</strong> do CRM Kanban para cada novo lead importado
                      </span>
                    </label>
                  </div>

                  {/* Pré-visualização */}
                  <div className="space-y-2">
                    <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                      Pré-visualização ({Math.min(10, csvParseResult.rows.length)} de {csvParseResult.rows.length} linha(s))
                    </p>
                    <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                            <th className="py-2 px-3">Linha</th>
                            <th className="py-2 px-3">Nome</th>
                            <th className="py-2 px-3">WhatsApp</th>
                            <th className="py-2 px-3">E-mail</th>
                            <th className="py-2 px-3">Escola / Local</th>
                            <th className="py-2 px-3">Aluno Ganhador</th>
                            <th className="py-2 px-3">Situação</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                          {csvParseResult.rows.slice(0, 10).map((row) => (
                            <tr key={row.rowNumber} className={!row.isValid ? 'bg-rose-50/50 dark:bg-rose-950/20' : ''}>
                              <td className="py-2 px-3 font-mono text-neutral-500">{row.rowNumber}</td>
                              <td className="py-2 px-3 font-medium">{row.nome || '-'}</td>
                              <td className="py-2 px-3 font-mono">{row.whatsapp ? formatarTelefoneBR(row.whatsapp) : '-'}</td>
                              <td className="py-2 px-3">{row.email || '-'}</td>
                              <td className="py-2 px-3">{row.local || '-'}</td>
                              <td className="py-2 px-3">{row.aluno_ganhador || '-'}</td>
                              <td className="py-2 px-3">
                                {row.isValid ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Válido</span>
                                ) : (
                                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                    {row.errors.join(', ')}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-4 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalImportCsvOpen(false)}
                className="px-4 py-2 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-xl text-xs font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!csvParseResult || csvParseResult.validRows.length === 0}
                onClick={handleConfirmImportCsv}
                className="px-4 py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  Importar {csvParseResult ? `${csvParseResult.validRows.length} Lead(s)` : 'CSV'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {modalNovoLeadOpen && (
        <NewLeadModal
          defaultCreateInCrm={false}
          onClose={() => setModalNovoLeadOpen(false)}
          onCreated={({ lead, crmCard, action }) => {
            setAbaAtiva('ATIVOS');
            setRefreshKey(k => k + 1);
            setCsvFeedback({
              tipo: 'sucesso',
              texto:
                action === 'created'
                  ? `Lead "${lead.nome}" cadastrado com sucesso${crmCard ? ' e adicionado ao CRM' : ''}.`
                  : `Lead "${lead.nome}" atualizado com sucesso${crmCard ? ' e adicionado ao CRM' : ''}.`
            });
          }}
        />
      )}
      {whatsappBalloon && (
        <WhatsAppQuickSendPopover
          leadName={whatsappBalloon.leadName}
          rawPhone={whatsappBalloon.rawPhone}
          context={whatsappBalloon.context}
          anchorRect={whatsappBalloon.anchorRect}
          onClose={() => setWhatsappBalloon(null)}
        />
      )}
    </div>
  );
};
