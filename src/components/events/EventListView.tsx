import React, { useState, useEffect, useMemo } from 'react';
import { EventoEntity, EventoFaseHistorico, StatusAgendamento } from '../../types/database';
import { storage } from '../../services/storageService';
import {
  buildPublicEventPath,
  buildPublicEventRoutePath,
  subscribeRuntimeConfig
} from '../../services/driveSyncService';
import {
  formatarDataBR,
  formatarMoedaBRL,
  formatarTelefoneBR,
  normalizarDataIso,
  normalizarHoraHHMM
} from '../../utils/formatters';
import { EventModal, EventModalTab } from './EventModal';
import { NewEditionModal } from './NewEditionModal';
import { RepickPhaseModal } from './RepickPhaseModal';
import { ProtocolVaultModal } from '../protocols/ProtocolVaultModal';
import { WhatsAppQuickSendPopover } from '../whatsapp/WhatsAppQuickSendPopover';
import { WhatsAppLeadContext } from '../../services/whatsappTemplatesService';
import {
  Calendar,
  Clock,
  Users,
  Copy,
  Edit,
  Trash2,
  QrCode,
  ExternalLink,
  Plus,
  Play,
  Pause,
  FileSpreadsheet,
  FileJson,
  Tag,
  Repeat,
  MapPin,
  X,
  Layers,
  RotateCcw,
  MessageCircle,
  CheckCircle2,
  History,
  Check,
  Link2
} from 'lucide-react';

interface EventListViewProps {
  onOpenPublicEvent: (slug: string) => void;
  onOpenQrCode: (evento: EventoEntity) => void;
  onOpenFormBuilder: (eventoId: string) => void;
  onOpenAvailability: (eventoId: string) => void;
}

function formatDatasEventoResumo(ev: EventoEntity): string {
  if (ev.modo_datas === 'DATAS_ESPECIFICAS') {
    const list = Array.isArray(ev.datas_especificas) ? [...ev.datas_especificas].sort() : [];
    if (list.length === 0) return 'Sem datas definidas';
    if (list.length <= 4) return list.map((d) => formatarDataBR(d)).join(', ');
    return `${list.slice(0, 3).map((d) => formatarDataBR(d)).join(', ')} +${list.length - 3}`;
  }
  if (ev.recorrencia_ativa || ev.modo_datas === 'RECORRENTE') {
    return `Recorrente (${(ev.dias_semana || []).join(', ')}) · Contínuo`;
  }
  if (ev.data_inicio && ev.data_fim) {
    return `${formatarDataBR(ev.data_inicio)} até ${formatarDataBR(ev.data_fim)} (${(ev.dias_semana || []).join(', ')})`;
  }
  return ev.data_inicio ? `A partir de ${formatarDataBR(ev.data_inicio)}` : 'Agenda recorrente';
}

function formatDatasFaseHistorico(h: EventoFaseHistorico): string {
  if (Array.isArray(h.datas_especificas) && h.datas_especificas.length > 0) {
    const sorted = [...h.datas_especificas].sort();
    if (sorted.length <= 4) return sorted.map((d) => formatarDataBR(d)).join(', ');
    return `${sorted.slice(0, 3).map((d) => formatarDataBR(d)).join(', ')} +${sorted.length - 3}`;
  }
  if (h.data_inicio && h.data_fim) {
    return `${formatarDataBR(h.data_inicio)} até ${formatarDataBR(h.data_fim)}`;
  }
  if (h.data_inicio) {
    return `A partir de ${formatarDataBR(h.data_inicio)}`;
  }
  return 'Agenda recorrente';
}

export const EventListView: React.FC<EventListViewProps> = ({
  onOpenQrCode
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [modalInitialTab, setModalInitialTab] = useState<EventModalTab>('geral');
  const [editingEvent, setEditingEvent] = useState<EventoEntity | null>(null);
  const [newEditionParent, setNewEditionParent] = useState<EventoEntity | null>(null);
  const [repickModalEvento, setRepickModalEvento] = useState<EventoEntity | null>(null);
  const [repickModalMode, setRepickModalMode] = useState<'create_next' | 'edit_current'>('create_next');
  const [agendadosModalEvento, setAgendadosModalEvento] = useState<EventoEntity | null>(null);
  const [agendadosFaseFiltro, setAgendadosFaseFiltro] = useState<number | 'TODAS'>('TODAS');
  const [protocolosModalEvento, setProtocolosModalEvento] = useState<EventoEntity | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteAgdId, setConfirmDeleteAgdId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [whatsappBalloon, setWhatsappBalloon] = useState<{
    leadName: string;
    rawPhone: string;
    context?: WhatsAppLeadContext;
    anchorRect?: { top: number; bottom: number; left: number; right: number } | null;
  } | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const unsub = storage.subscribe(() => setRefreshKey((k) => k + 1));
    const unsubRuntime = subscribeRuntimeConfig(() => setRefreshKey((k) => k + 1));
    return () => {
      unsub();
      unsubRuntime();
    };
  }, []);

  const db = storage.getDatabase();
  const eventos = db.eventos;

  const { rootEventos, edicoesByPai } = useMemo(() => {
    const byId = new Map(eventos.map((e) => [e.id_evento, e]));
    const roots: EventoEntity[] = [];
    const grouped = new Map<string, EventoEntity[]>();

    for (const ev of eventos) {
      if (ev.id_evento_pai && byId.has(ev.id_evento_pai)) {
        const list = grouped.get(ev.id_evento_pai) || [];
        list.push(ev);
        grouped.set(ev.id_evento_pai, list);
      } else {
        roots.push(ev);
      }
    }

    for (const [paiId, list] of grouped.entries()) {
      list.sort((a, b) => (a.numero_edicao ?? 999) - (b.numero_edicao ?? 999));
      grouped.set(paiId, list);
    }

    return { rootEventos: roots, edicoesByPai: grouped };
  }, [eventos, refreshKey]);

  const fasesDisponiveisAgendados = useMemo(() => {
    if (!agendadosModalEvento) return [];
    const set = new Set<number>();
    set.add(Math.max(1, Number(agendadosModalEvento.fase_atual) || 1));
    for (const h of agendadosModalEvento.fases_historico || []) {
      set.add(h.fase);
    }
    for (const a of db.agendamentos) {
      if (a.id_evento === agendadosModalEvento.id_evento) {
        set.add(Math.max(1, Number(a.fase_numero) || 1));
      }
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [agendadosModalEvento, db.agendamentos, refreshKey]);

  const pessoasAgendadasDoModal = useMemo(() => {
    if (!agendadosModalEvento) return [];
    const leadsMap = new Map(db.leads.map((l) => [l.id_lead, l]));
    return db.agendamentos
      .filter((a) => {
        if (a.id_evento !== agendadosModalEvento.id_evento) return false;
        const lead = leadsMap.get(a.id_lead);
        if (lead?.excluido) return false;
        const agdFase = Math.max(1, Number(a.fase_numero) || 1);
        if (agendadosFaseFiltro !== 'TODAS' && agdFase !== agendadosFaseFiltro) return false;
        return true;
      })
      .sort((a, b) => {
        const keyA = `${normalizarDataIso(a.data_agendamento)} ${normalizarHoraHHMM(a.hora_inicio)}`;
        const keyB = `${normalizarDataIso(b.data_agendamento)} ${normalizarHoraHHMM(b.hora_inicio)}`;
        return keyA.localeCompare(keyB);
      })
      .map((agd) => {
        const lead = leadsMap.get(agd.id_lead);
        const dataIso = normalizarDataIso(agd.data_agendamento) || agd.data_agendamento;
        const hi = normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio;
        const hf = normalizarHoraHHMM(agd.hora_fim) || agd.hora_fim;
        return {
          id_agendamento: agd.id_agendamento,
          nome: lead?.nome?.trim() || 'Não informado',
          rawWhatsapp: lead?.whatsapp || '',
          telefone: lead?.whatsapp ? formatarTelefoneBR(lead.whatsapp) : '-',
          dataIso,
          horaInicio: hi,
          dia: formatarDataBR(dataIso),
          hora: hi ? `${hi}${hf && hf !== hi ? `–${hf}` : ''}` : '-',
          status: agd.status,
          faseNumero: Math.max(1, Number(agd.fase_numero) || 1),
          aluno: agd.aluno_ganhador || lead?.aluno_ganhador,
          local: agd.local || lead?.local
        };
      });
  }, [agendadosModalEvento, agendadosFaseFiltro, db.agendamentos, db.leads, refreshKey]);

  const showToast = (msg: string) => {
    setFeedbackBanner(msg);
    window.setTimeout(() => setFeedbackBanner((curr) => (curr === msg ? null : curr)), 4000);
  };

  const handleEdit = (ev: EventoEntity, tab: EventModalTab = 'geral') => {
    setEditingEvent(ev);
    setModalInitialTab(tab);
    setModalOpen(true);
  };

  const handleDuplicate = (id: string) => {
    storage.duplicateEvento(id);
    setRefreshKey((k) => k + 1);
  };

  const handleDeleteConfirm = (id: string) => {
    storage.deleteEvento(id);
    setConfirmDeleteId(null);
    setRefreshKey((k) => k + 1);
  };

  const handleStatusChange = (ev: EventoEntity, newStatus: EventoEntity['status']) => {
    const updated: EventoEntity = {
      ...ev,
      status: newStatus,
      agenda_publica_ativa: newStatus === 'PUBLICADO',
      atualizado_em: new Date().toISOString()
    };
    const horarios = db.horarios.filter((h) => h.id_evento === ev.id_evento);
    const campos = db.campos_formulario.filter((c) => c.id_evento === ev.id_evento);
    storage.saveEvento(updated, horarios, campos);
    setRefreshKey((k) => k + 1);
  };

  const getStatusLabel = (status: EventoEntity['status']) => {
    switch (status) {
      case 'PUBLICADO':
        return (
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            Publicado (Aberto)
          </span>
        );
      case 'PAUSADO':
        return (
          <span className="text-amber-600 dark:text-amber-400 font-semibold">
            Pausado
          </span>
        );
      case 'ENCERRADO':
        return (
          <span className="text-rose-600 dark:text-rose-400 font-semibold">
            Encerrado
          </span>
        );
      default:
        return (
          <span className="text-neutral-500 dark:text-neutral-400 font-semibold">
            Rascunho
          </span>
        );
    }
  };

  const openAgendados = (ev: EventoEntity, faseFiltro: number | 'TODAS' = 'TODAS') => {
    setAgendadosFaseFiltro(faseFiltro);
    setAgendadosModalEvento(ev);
  };

  const renderEventCard = (ev: EventoEntity, isChildEdition: boolean, childEdicoesCount: number = 0) => {
    const horariosDoEvento = db.horarios.filter((h) => h.id_evento === ev.id_evento && h.ativo);
    const leadsMap = new Map(db.leads.map((l) => [l.id_lead, l]));
    const agendamentosAtivos = db.agendamentos.filter(
      (a) => a.id_evento === ev.id_evento && a.status !== 'CANCELADO' && !leadsMap.get(a.id_lead)?.excluido
    );
    const totalAgendamentos = agendamentosAtivos.length;
    const camposCount = db.campos_formulario.filter((c) => c.id_evento === ev.id_evento && c.ativo).length;
    const faseAtual = Math.max(1, Number(ev.fase_atual) || 1);
    const fasesHistorico = Array.isArray(ev.fases_historico) ? ev.fases_historico : [];
    const agendamentosFaseAtual = agendamentosAtivos.filter(
      (a) => Math.max(1, Number(a.fase_numero) || 1) === faseAtual
    ).length;
    const totalEtapas = fasesHistorico.length + 1;
    const localResumo =
      isChildEdition && Array.isArray(ev.local_opcoes) && ev.local_opcoes.length > 0
        ? ev.local_opcoes[0]
        : ev.label_local?.trim() || 'Local';
    const etapaRoutePath = buildPublicEventRoutePath(ev.slug, faseAtual);
    const etapaPublicPath = buildPublicEventPath(ev.slug, undefined, faseAtual);
    const etapaFullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${etapaPublicPath}` : etapaPublicPath;

    return (
      <article
        key={ev.id_evento}
        className={`p-5 sm:p-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors space-y-4 ${
          isChildEdition ? 'bg-neutral-50/40 dark:bg-neutral-900/90' : ''
        }`}
      >
        {/* 1. CABEÇALHO DO CARD: Identidade + Barra Principal de Ações */}
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
              {isChildEdition && (
                <>
                  <span className="font-semibold text-orange-600 dark:text-orange-400">
                    Edição #{ev.numero_edicao || 1}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {getStatusLabel(ev.status)}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{ev.id_evento}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Fase {faseAtual}
                {faseAtual > 1 ? ' (Repick)' : ''}
              </span>
              {!isChildEdition && childEdicoesCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-orange-600 dark:text-orange-400">
                    Portal com {childEdicoesCount} edição{childEdicoesCount !== 1 ? 'ões' : ''}
                  </span>
                </>
              )}
            </div>

            <h3 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white tracking-tight text-balance">
              {ev.nome}
            </h3>
          </div>

          {/* Ações Principais + Utilitários */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {!isChildEdition && (
              <button
                type="button"
                onClick={() => setNewEditionParent(ev)}
                title="Criar nova Edição herdando tudo deste evento"
                className="px-3 py-1.5 bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/50 dark:hover:bg-orange-900/60 border border-orange-200 dark:border-orange-800 rounded-lg text-xs font-semibold text-orange-700 dark:text-orange-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>+ Nova Edição</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openAgendados(ev, 'TODAS')}
              title="Ver lista de pessoas agendadas neste evento"
              className="px-3 py-1.5 bg-neutral-50 hover:bg-orange-50 dark:bg-neutral-950 dark:hover:bg-orange-950/40 border border-neutral-200 dark:border-neutral-800 hover:border-orange-300 dark:hover:border-orange-800 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5 text-orange-500 shrink-0" />
              <span>Agendados</span>
              <span className="font-mono tabular-nums font-bold text-neutral-900 dark:text-white">
                ({totalAgendamentos})
              </span>
            </button>

            <a
              href={etapaPublicPath}
              target="_blank"
              rel="noopener noreferrer"
              title={
                !isChildEdition && childEdicoesCount > 0
                  ? 'Abrir Portal do Evento com todas as Edições'
                  : 'Abrir página pública em nova aba'
              }
              className="px-3 py-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>{!isChildEdition && childEdicoesCount > 0 ? 'Portal' : 'Página Pública'}</span>
            </a>

            <button
              type="button"
              onClick={() => onOpenQrCode(ev)}
              title="Ver QR Code e Compartilhar Link"
              className="px-2.5 py-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5 text-orange-500 shrink-0" />
              <span>QR Code</span>
            </button>

            <span className="hidden sm:inline-block w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-0.5" aria-hidden="true" />

            {/* Utilitários */}
            {ev.status === 'PUBLICADO' ? (
              <button
                type="button"
                onClick={() => handleStatusChange(ev, 'PAUSADO')}
                title="Pausar agendamentos"
                className="p-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-amber-500 transition-colors cursor-pointer"
              >
                <Pause className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleStatusChange(ev, 'PUBLICADO')}
                title="Publicar e abrir agendamentos"
                className="p-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-emerald-500 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setProtocolosModalEvento(ev)}
              title="Ver protocolos salvos deste evento"
              className="p-1.5 bg-neutral-50 hover:bg-emerald-50 dark:bg-neutral-950 dark:hover:bg-emerald-950/40 border border-neutral-200 dark:border-neutral-800 hover:border-emerald-300 dark:hover:border-emerald-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors cursor-pointer"
            >
              <FileJson className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => handleEdit(ev, 'disponibilidade')}
              title="Configurar Dias, Horários e Bloqueios"
              className="p-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <Clock className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => handleEdit(ev, 'formulario')}
              title={`Editar formulário exclusivo (${camposCount} campos)`}
              className="p-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
            </button>

            {!isChildEdition && (
              <button
                type="button"
                onClick={() => handleDuplicate(ev.id_evento)}
                title="Duplicar Evento como independente"
                className="p-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                <Copy className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => handleEdit(ev)}
              title="Editar Evento"
              className="p-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <Edit className="w-4 h-4" />
            </button>

            {confirmDeleteId === ev.id_evento ? (
              <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-2 py-1 text-[11px]">
                <span className="text-rose-700 dark:text-rose-300 font-semibold">Excluir?</span>
                <button
                  type="button"
                  onClick={() => handleDeleteConfirm(ev.id_evento)}
                  className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded font-semibold cursor-pointer"
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                >
                  Não
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(ev.id_evento)}
                title="Excluir Evento"
                className="p-1.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-rose-500 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 2. DESCRIÇÃO E METADADOS ESTRUTURADOS (largura total, sem esmagamento) */}
        <div className="space-y-2.5 pt-3 border-t border-neutral-100 dark:border-neutral-800">
          {ev.descricao && (
            <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2 max-w-4xl whitespace-pre-line break-words leading-relaxed">
              {ev.descricao}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-neutral-600 dark:text-neutral-300">
            {(ev.produto_nome || (ev.produto_valor && ev.produto_valor > 0)) && (
              <div className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold">{ev.produto_nome || 'Produto'}</span>
                {ev.produto_valor && ev.produto_valor > 0 ? (
                  <span className="font-mono tabular-nums font-bold">
                    {ev.produto_parcelas && ev.produto_parcelas > 1 && ev.produto_valor_mensal && ev.produto_valor_mensal > 0
                      ? `· ${ev.produto_parcelas}x de ${formatarMoedaBRL(ev.produto_valor_mensal)} (Total ${formatarMoedaBRL(ev.produto_valor)})`
                      : `· ${formatarMoedaBRL(ev.produto_valor)}`}
                  </span>
                ) : null}
              </div>
            )}

            <div className="inline-flex items-center gap-1.5 text-neutral-700 dark:text-neutral-300">
              <MapPin className="w-3.5 h-3.5 text-orange-500 shrink-0" />
              <span>{localResumo}</span>
            </div>

            <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
              <Clock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span>{ev.duracao_minutos} min</span>
            </div>

            <div className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
              <Users className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span className="font-mono tabular-nums">
                <strong className="text-orange-600 dark:text-orange-400">{ev.capacidade_padrao} vagas</strong>/horário
              </span>
            </div>

            <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
              {horariosDoEvento.length} horário{horariosDoEvento.length !== 1 ? 's' : ''} ativos
            </span>

            <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
              {totalAgendamentos} agendamento{totalAgendamentos !== 1 ? 's' : ''} no total
            </span>
          </div>
        </div>

        {/* 3. HISTÓRICO DE ETAPAS / FASES + ETAPA VIGENTE COM REPICK */}
        <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-700 dark:text-neutral-200">
              <History className="w-3.5 h-3.5 text-orange-500 shrink-0" />
              <span>Etapas do Evento</span>
            </span>
            <span className="font-mono tabular-nums">
              {totalEtapas} {totalEtapas === 1 ? 'etapa registrada' : 'etapas registradas'}
            </span>
          </div>

          <div className="divide-y divide-neutral-200/70 dark:divide-neutral-800/80 border border-neutral-200/80 dark:border-neutral-800 rounded-xl bg-neutral-50/60 dark:bg-neutral-950/50 overflow-hidden">
            {/* Etapas Anteriores (Histórico) */}
            {fasesHistorico.map((h) => {
              const countFaseHistorico = Math.max(
                Number(h.total_agendamentos) || 0,
                agendamentosAtivos.filter((a) => Math.max(1, Number(a.fase_numero) || 1) === h.fase).length
              );
              return (
                <div
                  key={`hist-${ev.id_evento}-${h.fase}`}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-300"
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                    <span className="font-mono tabular-nums font-semibold text-neutral-700 dark:text-neutral-200">
                      Fase {h.fase}
                    </span>
                    <span className="text-neutral-400">Encerrada</span>
                    {h.rotulo && (
                      <>
                        <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                        <span className="text-neutral-700 dark:text-neutral-200 truncate">{h.rotulo}</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>{formatDatasFaseHistorico(h)}</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => openAgendados(ev, h.fase)}
                      className="text-[11px] font-mono tabular-nums text-neutral-600 dark:text-neutral-300 hover:text-orange-600 dark:hover:text-orange-400 underline underline-offset-2 cursor-pointer"
                    >
                      {countFaseHistorico} agendamento{countFaseHistorico !== 1 ? 's' : ''}
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Etapa Vigente (Atual) + Botão de Repick e Editar Horários */}
            <div className="px-3.5 py-3 bg-white dark:bg-neutral-900/90 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 text-xs">
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  Etapa vigente · Fase {faseAtual}
                </span>
                {faseAtual > 1 && (
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    (Repick)
                  </span>
                )}
                {ev.fase_rotulo && (
                  <>
                    <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                    <span className="font-medium text-neutral-800 dark:text-neutral-100">
                      {ev.fase_rotulo}
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-neutral-700 dark:text-neutral-200">
                  {ev.recorrencia_ativa || ev.modo_datas === 'RECORRENTE' ? (
                    <Repeat className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <Calendar className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                  )}
                  <span>{formatDatasEventoResumo(ev)}</span>
                </span>
                <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                <button
                  type="button"
                  onClick={() => openAgendados(ev, faseAtual)}
                  className="font-mono tabular-nums text-neutral-600 dark:text-neutral-300 hover:text-orange-600 dark:hover:text-orange-400 underline underline-offset-2 cursor-pointer"
                >
                  {agendamentosFaseAtual} agendamento{agendamentosFaseAtual !== 1 ? 's' : ''} nesta etapa
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setRepickModalMode('edit_current');
                    setRepickModalEvento(ev);
                  }}
                  title="Editar datas, horários e questionário da etapa vigente"
                  className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-lg text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Edit className="w-3 h-3 text-orange-500 shrink-0" />
                  <span>Editar Etapa</span>
                </button>

                <div className="inline-flex items-center bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden max-w-full">
                  <a
                    href={etapaPublicPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Abrir link da agenda desta etapa: ${etapaFullUrl}`}
                    className="px-2.5 py-1.5 text-[11px] font-mono text-blue-700 dark:text-blue-400 hover:bg-neutral-200/70 dark:hover:bg-neutral-700/70 inline-flex items-center gap-1.5 transition-colors truncate max-w-[230px] sm:max-w-[300px]"
                  >
                    <Link2 className="w-3 h-3 text-blue-500 shrink-0" />
                    <span className="truncate">{etapaRoutePath}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(etapaFullUrl).catch(() => {});
                      setCopiedLinkId(ev.id_evento);
                      window.setTimeout(
                        () => setCopiedLinkId((curr) => (curr === ev.id_evento ? null : curr)),
                        2000
                      );
                      showToast(`Link da agenda copiado: ${etapaFullUrl}`);
                    }}
                    title="Copiar link completo da agenda desta etapa"
                    className="px-2 py-1.5 border-l border-neutral-200 dark:border-neutral-700 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  >
                    {copiedLinkId === ev.id_evento ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span className="text-emerald-600 dark:text-emerald-400">Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 shrink-0" />
                        <span>Copiar</span>
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleEdit(ev, 'disponibilidade')}
                  className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-lg text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Clock className="w-3 h-3 text-orange-500 shrink-0" />
                  <span>Horários ({horariosDoEvento.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleEdit(ev, 'formulario')}
                  className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-lg text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3 h-3 text-orange-500 shrink-0" />
                  <span>Questionário ({camposCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRepickModalMode('create_next');
                    setRepickModalEvento(ev);
                  }}
                  title="Reativar esta etapa em uma nova Fase (Repick) com novas datas e horários"
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" />
                  <span>Repick (Fase {faseAtual + 1})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Action */}
      <div className="p-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm transition-colors">
        <div>
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white tracking-tight">
            Eventos, Edições &amp; Fases (Repick)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-2xl">
            Crie o evento principal e adicione <strong>Edições</strong> (ex: por escola ou turma) herdando tudo automaticamente, ou reative o mesmo evento em uma <strong>Nova Fase (Repick)</strong> gerando novas datas e horários sem duplicar cadastros.
          </p>
        </div>

        <button
          onClick={() => {
            setEditingEvent(null);
            setModalInitialTab('geral');
            setModalOpen(true);
          }}
          className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-orange-600/30 transition-all flex items-center gap-2 self-start sm:self-auto shrink-0 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Criar Novo Evento</span>
        </button>
      </div>

      {feedbackBanner && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{feedbackBanner}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-emerald-600 hover:text-emerald-900 dark:text-emerald-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Lista Agrupada de Eventos e Edições */}
      {eventos.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm">
          <Calendar className="w-10 h-10 text-neutral-400 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
            Nenhum evento criado ainda
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 mb-4">
            Crie o primeiro evento para começar a gerar links públicos e captar agendamentos.
          </p>
          <button
            onClick={() => {
              setEditingEvent(null);
              setModalInitialTab('geral');
              setModalOpen(true);
            }}
            className="px-4 py-2 bg-orange-600 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            Criar Primeiro Evento
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {rootEventos.map((root) => {
            const edicoes = edicoesByPai.get(root.id_evento) || [];
            return (
              <div key={root.id_evento} className="space-y-3">
                {renderEventCard(root, false, edicoes.length)}

                {edicoes.length > 0 && (
                  <div className="pl-4 sm:pl-8 space-y-3">
                    {edicoes.map((ed) => renderEventCard(ed, true, 0))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Lista de Pessoas Agendadas */}
      {agendadosModalEvento && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100">
            <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Users className="w-5 h-5 text-orange-500 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold truncate">
                    Agendados — {agendadosModalEvento.nome}
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {pessoasAgendadasDoModal.length} registro{pessoasAgendadasDoModal.length !== 1 ? 's' : ''} exibido{pessoasAgendadasDoModal.length !== 1 ? 's' : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {fasesDisponiveisAgendados.length > 1 && (
                  <select
                    value={agendadosFaseFiltro === 'TODAS' ? 'TODAS' : String(agendadosFaseFiltro)}
                    onChange={(e) =>
                      setAgendadosFaseFiltro(
                        e.target.value === 'TODAS' ? 'TODAS' : Number(e.target.value)
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-white focus:outline-none focus:border-orange-500"
                  >
                    <option value="TODAS">Todas as fases</option>
                    {fasesDisponiveisAgendados.map((f) => (
                      <option key={f} value={f}>
                        Fase {f}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setAgendadosModalEvento(null);
                    setConfirmDeleteAgdId(null);
                  }}
                  className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {pessoasAgendadasDoModal.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-500 dark:text-neutral-400">
                  Nenhuma pessoa agendada para este filtro até o momento.
                </div>
              ) : (
                <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 font-semibold uppercase tracking-wider">
                        <th className="py-3 px-4">Nome</th>
                        <th className="py-3 px-4">Telefone</th>
                        <th className="py-3 px-4">Fase</th>
                        <th className="py-3 px-4">Dia</th>
                        <th className="py-3 px-4">Hora</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      {pessoasAgendadasDoModal.map((pessoa) => {
                        const statusStyle =
                          pessoa.status === 'REALIZADO'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                            : pessoa.status === 'CANCELADO'
                            ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200';

                        return (
                          <tr
                            key={pessoa.id_agendamento}
                            className={`transition-colors ${
                              pessoa.status === 'CANCELADO'
                                ? 'bg-neutral-50/70 dark:bg-neutral-950/40 opacity-80'
                                : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                            }`}
                          >
                            <td className="py-3 px-4 font-semibold text-neutral-900 dark:text-white">
                              {pessoa.nome}
                            </td>
                            <td className="py-3 px-4 font-mono text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <span>{pessoa.telefone}</span>
                                {pessoa.rawWhatsapp && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      setWhatsappBalloon({
                                        leadName: pessoa.nome,
                                        rawPhone: pessoa.rawWhatsapp,
                                        context: {
                                          nome: pessoa.nome,
                                          whatsapp: pessoa.rawWhatsapp,
                                          evento: agendadosModalEvento.nome,
                                          edicao: agendadosModalEvento.nome_edicao,
                                          fase: pessoa.faseNumero,
                                          data: pessoa.dataIso,
                                          hora: pessoa.horaInicio,
                                          aluno: pessoa.aluno,
                                          escola: pessoa.local
                                        },
                                        anchorRect: {
                                          top: rect.top,
                                          bottom: rect.bottom,
                                          left: rect.left,
                                          right: rect.right
                                        }
                                      });
                                    }}
                                    title="Escolher mensagem ou enviar WhatsApp"
                                    className="p-1 rounded text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                              Fase {pessoa.faseNumero}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                              {pessoa.dia}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums font-semibold text-orange-600 dark:text-orange-400 whitespace-nowrap">
                              {pessoa.hora}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <select
                                value={pessoa.status}
                                onChange={(e) => {
                                  storage.updateAgendamentoStatus(
                                    pessoa.id_agendamento,
                                    e.target.value as StatusAgendamento
                                  );
                                  setRefreshKey((k) => k + 1);
                                }}
                                aria-label={`Status de ${pessoa.nome}`}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 cursor-pointer ${statusStyle}`}
                              >
                                <option value="CONFIRMADO">Agendado</option>
                                <option value="REALIZADO">Realizado</option>
                                <option value="CANCELADO">Cancelado</option>
                                {pessoa.status === 'NO_SHOW' && (
                                  <option value="NO_SHOW">Não Compareceu</option>
                                )}
                              </select>
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              {confirmDeleteAgdId === pessoa.id_agendamento ? (
                                <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-lg px-2 py-1 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      storage.deleteAgendamento(pessoa.id_agendamento);
                                      setConfirmDeleteAgdId(null);
                                      setRefreshKey((k) => k + 1);
                                    }}
                                    className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded font-semibold cursor-pointer"
                                  >
                                    Excluir
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAgdId(null)}
                                    className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                                  >
                                    Não
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAgdId(pessoa.id_agendamento)}
                                  title="Excluir agendamento"
                                  className="p-1.5 bg-neutral-50 hover:bg-rose-50 dark:bg-neutral-950 dark:hover:bg-rose-950/40 border border-neutral-200 dark:border-neutral-800 hover:border-rose-300 dark:hover:border-rose-800 rounded-lg text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-neutral-200 dark:border-neutral-800 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setAgendadosModalEvento(null);
                  setConfirmDeleteAgdId(null);
                }}
                className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cofre de Protocolos */}
      {protocolosModalEvento && (
        <ProtocolVaultModal
          mode="system_event"
          evento={protocolosModalEvento}
          onClose={() => setProtocolosModalEvento(null)}
          onRestored={() => setRefreshKey((k) => k + 1)}
        />
      )}

      {/* Modal de Criação / Edição */}
      {modalOpen && (
        <EventModal
          eventoParaEditar={editingEvent}
          initialTab={modalInitialTab}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            const wasEditing = Boolean(editingEvent);
            setModalOpen(false);
            setRefreshKey((k) => k + 1);
            showToast(
              wasEditing
                ? 'Alterações do evento, horários e questionário salvas com sucesso!'
                : 'Novo evento criado com sucesso!'
            );
          }}
        />
      )}

      {/* Modal Nova Edição */}
      {newEditionParent && (
        <NewEditionModal
          parentEvento={newEditionParent}
          onClose={() => setNewEditionParent(null)}
          onCreated={(edicao) => {
            setNewEditionParent(null);
            setRefreshKey((k) => k + 1);
            showToast(`Edição "${edicao.nome}" criada com link próprio (${buildPublicEventRoutePath(edicao.slug, edicao.fase_atual)})!`);
          }}
        />
      )}

      {/* Modal Reativar em Nova Fase (Repick) ou Editar Etapa Vigente */}
      {repickModalEvento && (
        <RepickPhaseModal
          evento={repickModalEvento}
          mode={repickModalMode}
          onClose={() => setRepickModalEvento(null)}
          onReactivated={(updated) => {
            const wasEditCurrent = repickModalMode === 'edit_current';
            setRepickModalEvento(null);
            setRefreshKey((k) => k + 1);
            showToast(
              wasEditCurrent
                ? `Etapa vigente (Fase ${updated.fase_atual || 1}) de "${updated.nome}" atualizada com sucesso!`
                : `Evento "${updated.nome}" reativado na Fase ${updated.fase_atual || 2} com novas datas e horários!`
            );
          }}
        />
      )}

      {/* Balão WhatsApp nos Agendados */}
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
