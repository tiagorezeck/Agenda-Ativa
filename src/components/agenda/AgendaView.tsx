import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  CalendarDays,
  CalendarCheck,
  ListTodo,
  Clock,
  FileSpreadsheet,
  ExternalLink,
  Plus,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  MapPin,
  CheckCircle2,
  Circle,
  Trash2,
  Edit3,
  QrCode,
  Search,
  Lock,
  Unlock,
  Phone,
  User,
  X,
  AlertCircle
} from 'lucide-react';
import { storage } from '../../services/storageService';
import { getLoggedInUser, DEFAULT_USERS } from '../../services/authService';
import {
  AgendamentoEntity,
  EventoEntity,
  StatusAgendamento,
  TarefaEntity
} from '../../types/database';
import {
  formatarDataBR,
  formatarTelefoneBR,
  normalizarDataIso,
  normalizarHoraHHMM
} from '../../utils/formatters';
import { EventModal } from '../events/EventModal';

type AgendaTopTab = 'calendario' | 'agendamentos' | 'eventos' | 'tarefas';
type DayDetailTab = 'tarefas' | 'eventos' | 'outros';

interface AgendaViewProps {
  onCreateEvent: () => void;
  onOpenAvailability: (eventoId?: string) => void;
  onOpenFormularios: (eventoId?: string) => void;
  onOpenPublicPortal: () => void;
  onOpenPublicEvent: (slug: string) => void;
  onOpenQrCode: (evento: EventoEntity) => void;
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro'
];

const WEEKDAY_HEADERS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

const WEEKDAY_FULL = [
  'Domingo',
  'Segunda-Feira',
  'Terça-Feira',
  'Quarta-Feira',
  'Quinta-Feira',
  'Sexta-Feira',
  'Sábado'
];

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDateSafe(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  return new Date();
}

export const AgendaView: React.FC<AgendaViewProps> = ({
  onCreateEvent,
  onOpenAvailability,
  onOpenFormularios,
  onOpenPublicPortal,
  onOpenPublicEvent,
  onOpenQrCode
}) => {
  const todayIso = useMemo(() => toLocalIsoDate(new Date()), []);
  const todayDate = useMemo(() => parseIsoDateSafe(todayIso), [todayIso]);

  const [refreshKey, setRefreshKey] = useState(0);
  const [topTab, setTopTab] = useState<AgendaTopTab>('calendario');
  const [dayDetailTab, setDayDetailTab] = useState<DayDetailTab>('tarefas');

  const [viewYear, setViewYear] = useState<number>(() => todayDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => todayDate.getMonth()); // 0-11
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedResponsavelId, setSelectedResponsavelId] = useState<string>('ALL');

  // Filtros das sub-abas
  const [agendamentoBusca, setAgendamentoBusca] = useState('');
  const [agendamentoStatusFilter, setAgendamentoStatusFilter] = useState<'TODOS' | StatusAgendamento>('TODOS');
  const [agendamentoEventoFilter, setAgendamentoEventoFilter] = useState<string>('ALL');
  const [confirmDeleteAgdId, setConfirmDeleteAgdId] = useState<string | null>(null);

  const [tarefaFilter, setTarefaFilter] = useState<'TODAS' | 'PENDENTES' | 'CONCLUIDAS' | 'ATRASADAS'>('TODAS');
  const [tarefaBusca, setTarefaBusca] = useState('');

  // Modal Nova / Editar Tarefa
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskTitulo, setTaskTitulo] = useState('');
  const [taskData, setTaskData] = useState(todayIso);
  const [taskResponsavelId, setTaskResponsavelId] = useState(() => getLoggedInUser().id_usuario || 'USR-001');
  const [taskLeadId, setTaskLeadId] = useState('');
  const [taskDescricao, setTaskDescricao] = useState('');
  const [taskError, setTaskError] = useState('');

  // Modal Bloqueio Rápido
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [blockEventoId, setBlockEventoId] = useState('*');
  const [blockData, setBlockData] = useState(todayIso);
  const [blockHora, setBlockHora] = useState('ALL_DAY');
  const [blockMotivo, setBlockMotivo] = useState('');

  // Modal Editar Evento
  const [editingEvento, setEditingEvento] = useState<EventoEntity | null>(null);

  useEffect(() => {
    const unsub = storage.subscribe(() => setRefreshKey((k) => k + 1));
    return () => unsub();
  }, []);

  const db = storage.getDatabase();

  const usuariosAtivos = useMemo(() => {
    const list = (db.usuarios && db.usuarios.length > 0 ? db.usuarios : DEFAULT_USERS).filter(
      (u) => u.ativo !== false
    );
    return list;
  }, [db.usuarios, refreshKey]);

  const userById = useMemo(() => {
    const map = new Map<string, string>();
    usuariosAtivos.forEach((u) => map.set(u.id_usuario, u.nome));
    (db.usuarios || []).forEach((u) => {
      if (!map.has(u.id_usuario)) map.set(u.id_usuario, u.nome);
    });
    return map;
  }, [usuariosAtivos, db.usuarios]);

  const leadsAtivos = useMemo(
    () => (db.leads || []).filter((l) => !l.excluido),
    [db.leads, refreshKey]
  );

  const leadById = useMemo(() => {
    const map = new Map(leadsAtivos.map((l) => [l.id_lead, l]));
    return map;
  }, [leadsAtivos]);

  const eventoById = useMemo(() => {
    const map = new Map((db.eventos || []).map((e) => [e.id_evento, e]));
    return map;
  }, [db.eventos, refreshKey]);

  // Itens filtrados pelo responsável selecionado
  const eventosFiltrados = useMemo(() => {
    return (db.eventos || []).filter(
      (ev) => selectedResponsavelId === 'ALL' || ev.responsavel_id === selectedResponsavelId
    );
  }, [db.eventos, selectedResponsavelId, refreshKey]);

  const agendamentosFiltrados = useMemo(() => {
    return (db.agendamentos || []).filter((agd) => {
      const lead = leadById.get(agd.id_lead);
      if (!lead && (db.leads || []).some((l) => l.id_lead === agd.id_lead && l.excluido)) {
        return false;
      }
      if (selectedResponsavelId === 'ALL') return true;
      const ev = eventoById.get(agd.id_evento);
      return ev?.responsavel_id === selectedResponsavelId || lead?.responsavel_id === selectedResponsavelId;
    });
  }, [db.agendamentos, db.leads, leadById, eventoById, selectedResponsavelId, refreshKey]);

  const tarefasFiltradas = useMemo(() => {
    return (db.tarefas || []).filter(
      (t) => selectedResponsavelId === 'ALL' || t.responsavel_id === selectedResponsavelId
    );
  }, [db.tarefas, selectedResponsavelId, refreshKey]);

  const crmFollowupsFiltrados = useMemo(() => {
    return (db.crm || []).filter((c) => {
      if (!c.data_proximo_followup) return false;
      if (c.estagio === 'GANHO' || c.estagio === 'PERDIDO' || c.estagio === 'CANCELADO') return false;
      if (selectedResponsavelId !== 'ALL' && c.responsavel_id !== selectedResponsavelId) return false;
      const lead = leadById.get(c.id_lead);
      if (!lead && (db.leads || []).some((l) => l.id_lead === c.id_lead && l.excluido)) return false;
      return true;
    });
  }, [db.crm, db.leads, leadById, selectedResponsavelId, refreshKey]);

  // Grade 6x7 do calendário
  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstDayOfMonth.getDay(); // 0=DOM .. 6=SAB
    const gridStart = new Date(viewYear, viewMonth, 1 - startWeekday);

    const cells: {
      dateIso: string;
      dayNum: number;
      inCurrentMonth: boolean;
      isToday: boolean;
      year: number;
      month: number;
    }[] = [];

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const iso = toLocalIsoDate(cellDate);
      cells.push({
        dateIso: iso,
        dayNum: cellDate.getDate(),
        inCurrentMonth: cellDate.getMonth() === viewMonth && cellDate.getFullYear() === viewYear,
        isToday: iso === todayIso,
        year: cellDate.getFullYear(),
        month: cellDate.getMonth()
      });
    }
    return cells;
  }, [viewYear, viewMonth, todayIso]);

  // Indexação por data (YYYY-MM-DD) para a grade visível
  const dayDataMap = useMemo(() => {
    const map = new Map<
      string,
      {
        agendamentosAtivos: AgendamentoEntity[];
        agendamentosRealizados: AgendamentoEntity[];
        eventosAbertos: EventoEntity[];
        tarefasPendentes: TarefaEntity[];
        tarefasConcluidas: TarefaEntity[];
        bloqueios: typeof db.bloqueios;
        followups: typeof crmFollowupsFiltrados;
      }
    >();

    const ensure = (iso: string) => {
      let entry = map.get(iso);
      if (!entry) {
        entry = {
          agendamentosAtivos: [],
          agendamentosRealizados: [],
          eventosAbertos: [],
          tarefasPendentes: [],
          tarefasConcluidas: [],
          bloqueios: [],
          followups: []
        };
        map.set(iso, entry);
      }
      return entry;
    };

    for (const agd of agendamentosFiltrados) {
      if (agd.status === 'CANCELADO') continue;
      const dIso = normalizarDataIso(agd.data_agendamento) || agd.data_agendamento;
      if (!dIso) continue;
      const entry = ensure(dIso);
      if (agd.status === 'REALIZADO') {
        entry.agendamentosRealizados.push(agd);
      } else {
        entry.agendamentosAtivos.push(agd);
      }
    }

    for (const t of tarefasFiltradas) {
      const dIso = normalizarDataIso(t.data_vencimento) || t.data_vencimento;
      if (!dIso) continue;
      const entry = ensure(dIso);
      if (t.concluida) {
        entry.tarefasConcluidas.push(t);
      } else {
        entry.tarefasPendentes.push(t);
      }
    }

    for (const blk of db.bloqueios || []) {
      const dIso = normalizarDataIso(blk.data) || blk.data;
      if (!dIso) continue;
      if (selectedResponsavelId !== 'ALL' && blk.id_evento !== '*') {
        const ev = eventoById.get(blk.id_evento);
        if (ev && ev.responsavel_id !== selectedResponsavelId) continue;
      }
      ensure(dIso).bloqueios.push(blk);
    }

    for (const crmCard of crmFollowupsFiltrados) {
      const dIso = normalizarDataIso(crmCard.data_proximo_followup || '');
      if (!dIso) continue;
      ensure(dIso).followups.push(crmCard);
    }

    // Verificar quais dias da grade têm eventos publicados com horários disponíveis
    const publishedEvents = eventosFiltrados.filter(
      (ev) => ev.status === 'PUBLICADO' && ev.agenda_publica_ativa !== false
    );
    if (publishedEvents.length > 0) {
      for (const cell of calendarCells) {
        for (const ev of publishedEvents) {
          const slots = storage.getDisponibilidade(ev.id_evento, cell.dateIso);
          if (slots.length > 0) {
            ensure(cell.dateIso).eventosAbertos.push(ev);
          }
        }
      }
    }

    return map;
  }, [
    agendamentosFiltrados,
    tarefasFiltradas,
    db.bloqueios,
    crmFollowupsFiltrados,
    eventosFiltrados,
    eventoById,
    selectedResponsavelId,
    calendarCells
  ]);

  // Totais do mês exibido no rodapé do calendário
  const monthSummary = useMemo(() => {
    let evCount = 0;
    let tarCount = 0;
    let outCount = 0;
    for (const cell of calendarCells) {
      if (!cell.inCurrentMonth) continue;
      const d = dayDataMap.get(cell.dateIso);
      if (!d) continue;
      evCount += d.agendamentosAtivos.length + d.agendamentosRealizados.length;
      tarCount += d.tarefasPendentes.length + d.tarefasConcluidas.length;
      outCount += d.bloqueios.length + d.followups.length;
    }
    return { evCount, tarCount, outCount };
  }, [calendarCells, dayDataMap]);

  // Dados completos do dia selecionado (painel direito)
  const selectedDayInfo = useMemo(() => {
    const dt = parseIsoDateSafe(selectedDate);
    const weekdayName = WEEKDAY_FULL[dt.getDay()] || '';
    const monthName = MONTH_NAMES[dt.getMonth()] || '';
    const dayPad = String(dt.getDate()).padStart(2, '0');
    const yearNum = dt.getFullYear();

    const raw = dayDataMap.get(selectedDate);
    const tarefasDia = [
      ...(raw?.tarefasPendentes || []),
      ...(raw?.tarefasConcluidas || [])
    ];

    const agendamentosDia = agendamentosFiltrados
      .filter((a) => (normalizarDataIso(a.data_agendamento) || a.data_agendamento) === selectedDate)
      .sort((a, b) =>
        (normalizarHoraHHMM(a.hora_inicio) || a.hora_inicio).localeCompare(
          normalizarHoraHHMM(b.hora_inicio) || b.hora_inicio
        )
      );

    const eventosComAgendaNoDia = raw?.eventosAbertos || [];
    const bloqueiosDia = raw?.bloqueios || [];
    const followupsDia = raw?.followups || [];

    const eventosTotalDia = agendamentosDia.filter((a) => a.status !== 'CANCELADO').length;
    const outrosTotalDia = bloqueiosDia.length + followupsDia.length;

    return {
      weekdayName,
      monthName,
      dayPad,
      yearNum,
      isToday: selectedDate === todayIso,
      tarefasDia,
      agendamentosDia,
      eventosComAgendaNoDia,
      bloqueiosDia,
      followupsDia,
      eventosTotalDia,
      outrosTotalDia
    };
  }, [selectedDate, todayIso, dayDataMap, agendamentosFiltrados]);

  // Navegação de mês/ano
  const handleChangeMonthYear = (newYear: number, newMonth: number) => {
    let targetYear = newYear;
    let targetMonth = newMonth;
    while (targetMonth < 0) {
      targetMonth += 12;
      targetYear -= 1;
    }
    while (targetMonth > 11) {
      targetMonth -= 12;
      targetYear += 1;
    }
    setViewYear(targetYear);
    setViewMonth(targetMonth);
  };

  const handleGoToday = () => {
    const dt = parseIsoDateSafe(todayIso);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
    setSelectedDate(todayIso);
  };

  const handleSelectCell = (cell: (typeof calendarCells)[number]) => {
    setSelectedDate(cell.dateIso);
    if (!cell.inCurrentMonth) {
      setViewYear(cell.year);
      setViewMonth(cell.month);
    }
  };

  // Ações de Tarefa
  const openNewTaskModal = (defaultDate?: string) => {
    setEditingTaskId(null);
    setTaskTitulo('');
    setTaskData(defaultDate || selectedDate || todayIso);
    setTaskResponsavelId(
      selectedResponsavelId !== 'ALL'
        ? selectedResponsavelId
        : getLoggedInUser().id_usuario || 'USR-001'
    );
    setTaskLeadId('');
    setTaskDescricao('');
    setTaskError('');
    setTaskModalOpen(true);
  };

  const openEditTaskModal = (t: TarefaEntity) => {
    setEditingTaskId(t.id_tarefa);
    setTaskTitulo(t.titulo);
    setTaskData(normalizarDataIso(t.data_vencimento) || todayIso);
    setTaskResponsavelId(t.responsavel_id || 'USR-001');
    setTaskLeadId(t.id_lead || '');
    setTaskDescricao(t.descricao || '');
    setTaskError('');
    setTaskModalOpen(true);
  };

  const handleSaveTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitulo.trim()) {
      setTaskError('Informe o título da tarefa.');
      return;
    }
    if (!taskData) {
      setTaskError('Selecione a data da tarefa.');
      return;
    }
    storage.saveTarefa({
      id_tarefa: editingTaskId || undefined,
      titulo: taskTitulo.trim(),
      data_vencimento: taskData,
      responsavel_id: taskResponsavelId || 'USR-001',
      id_lead: taskLeadId || undefined,
      descricao: taskDescricao.trim() || undefined
    });
    setSelectedDate(taskData);
    const dt = parseIsoDateSafe(taskData);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
    setTaskModalOpen(false);
    setRefreshKey((k) => k + 1);
  };

  // Ação de Bloqueio Rápido
  const openQuickBlockModal = () => {
    setBlockEventoId('*');
    setBlockData(selectedDate || todayIso);
    setBlockHora('ALL_DAY');
    setBlockMotivo('');
    setBlockModalOpen(true);
  };

  const handleSaveQuickBlock = (e: React.FormEvent) => {
    e.preventDefault();
    storage.toggleSlotBlock(
      blockEventoId || '*',
      blockData || selectedDate,
      blockHora || 'ALL_DAY',
      blockMotivo.trim() || 'Bloqueio administrativo pela Agenda'
    );
    setBlockModalOpen(false);
    setRefreshKey((k) => k + 1);
  };

  // Contagens para o switcher superior
  const totalAgendamentosAtivos = useMemo(
    () => agendamentosFiltrados.filter((a) => a.status !== 'CANCELADO').length,
    [agendamentosFiltrados]
  );
  const totalTarefasPendentes = useMemo(
    () => tarefasFiltradas.filter((t) => !t.concluida).length,
    [tarefasFiltradas]
  );
  const calendarHeaderCount =
    monthSummary.evCount + monthSummary.tarCount + monthSummary.outCount;

  // Lista filtrada para a sub-aba Agendamentos
  const listaAgendamentosSubTab = useMemo(() => {
    const q = agendamentoBusca.trim().toLowerCase();
    return agendamentosFiltrados
      .filter((agd) => {
        if (agendamentoStatusFilter !== 'TODOS' && agd.status !== agendamentoStatusFilter) {
          return false;
        }
        if (agendamentoEventoFilter !== 'ALL' && agd.id_evento !== agendamentoEventoFilter) {
          return false;
        }
        if (!q) return true;
        const lead = leadById.get(agd.id_lead);
        const ev = eventoById.get(agd.id_evento);
        const hay = [
          lead?.nome,
          lead?.whatsapp,
          lead?.email,
          lead?.aluno_ganhador,
          ev?.nome,
          agd.protocolo,
          formatarDataBR(agd.data_agendamento)
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const ka = `${normalizarDataIso(a.data_agendamento)} ${normalizarHoraHHMM(a.hora_inicio)}`;
        const kb = `${normalizarDataIso(b.data_agendamento)} ${normalizarHoraHHMM(b.hora_inicio)}`;
        return kb.localeCompare(ka);
      });
  }, [
    agendamentosFiltrados,
    agendamentoBusca,
    agendamentoStatusFilter,
    agendamentoEventoFilter,
    leadById,
    eventoById
  ]);

  // Lista filtrada para a sub-aba Tarefas
  const listaTarefasSubTab = useMemo(() => {
    const q = tarefaBusca.trim().toLowerCase();
    return tarefasFiltradas
      .filter((t) => {
        if (tarefaFilter === 'PENDENTES' && t.concluida) return false;
        if (tarefaFilter === 'CONCLUIDAS' && !t.concluida) return false;
        if (tarefaFilter === 'ATRASADAS' && (t.concluida || t.data_vencimento >= todayIso)) {
          return false;
        }
        if (!q) return true;
        const lead = t.id_lead ? leadById.get(t.id_lead) : undefined;
        const hay = `${t.titulo} ${t.descricao || ''} ${lead?.nome || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (a.concluida !== b.concluida) return a.concluida ? 1 : -1;
        return (a.data_vencimento || '').localeCompare(b.data_vencimento || '');
      });
  }, [tarefasFiltradas, tarefaFilter, tarefaBusca, todayIso, leadById]);

  const yearOptions = useMemo(() => {
    const base = todayDate.getFullYear();
    const list: number[] = [];
    for (let y = base - 2; y <= base + 4; y++) list.push(y);
    if (!list.includes(viewYear)) list.push(viewYear);
    return list.sort((a, b) => a - b);
  }, [todayDate, viewYear]);

  const getAgendamentoStatusClasses = (status: StatusAgendamento) => {
    switch (status) {
      case 'CONFIRMADO':
        return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800';
      case 'REALIZADO':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
      case 'CANCELADO':
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
      case 'NO_SHOW':
      default:
        return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
    }
  };

  return (
    <div className="space-y-5">
      {/* Barra Superior: Switcher de Abas à esquerda + Botões de Ação à direita */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Switcher de Abas */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-1 inline-flex flex-wrap items-center gap-1 shadow-xs self-start">
          {(
            [
              {
                id: 'calendario' as AgendaTopTab,
                label: 'Calendário',
                icon: CalendarDays,
                count: calendarHeaderCount
              },
              {
                id: 'agendamentos' as AgendaTopTab,
                label: 'Agendamentos',
                icon: CalendarCheck,
                count: totalAgendamentosAtivos
              },
              {
                id: 'eventos' as AgendaTopTab,
                label: 'Eventos',
                icon: Calendar,
                count: eventosFiltrados.length
              },
              {
                id: 'tarefas' as AgendaTopTab,
                label: 'Tarefas',
                icon: ListTodo,
                count: totalTarefasPendentes
              }
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = topTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTopTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-white border border-neutral-200 dark:border-neutral-700 shadow-xs font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white border border-transparent'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${
                    active ? 'text-orange-500' : 'text-neutral-400 dark:text-neutral-500'
                  }`}
                />
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                    active
                      ? 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                      : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Botões de Ação Rápida */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCreateEvent}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 shadow-sm shadow-orange-600/20 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Criar Evento</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenAvailability()}
            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-orange-300 dark:hover:border-orange-700 text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            <Clock className="w-3.5 h-3.5 text-orange-500" />
            <span>Disponibilidade</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenFormularios()}
            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-emerald-300 dark:hover:border-emerald-700 text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Formulários</span>
          </button>

          <button
            type="button"
            onClick={onOpenPublicPortal}
            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-blue-300 dark:hover:border-blue-700 text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            <ExternalLink className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Página Pública</span>
          </button>

          <button
            type="button"
            onClick={() => openNewTaskModal()}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 shadow-sm shadow-orange-600/20 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Tarefa</span>
          </button>
        </div>
      </div>

      {/* CONTEÚDO DA ABA 1: CALENDÁRIO (LAYOUT 2 COLUNAS FIEL À REFERÊNCIA) */}
      {topTab === 'calendario' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* COLUNA ESQUERDA: GRADE DO CALENDÁRIO */}
          <div className="xl:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
            <div>
              {/* Header de Navegação de Mês/Ano & Filtro da Equipe */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                <div className="flex items-center gap-1 sm:gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleChangeMonthYear(viewYear - 1, viewMonth)}
                    title="Ano anterior"
                    className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeMonthYear(viewYear, viewMonth - 1)}
                    title="Mês anterior"
                    className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <select
                    value={viewMonth}
                    onChange={(e) => setViewMonth(Number(e.target.value))}
                    aria-label="Selecionar mês"
                    className="px-2 py-1 bg-transparent text-sm font-bold text-neutral-900 dark:text-white rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 focus:outline-none cursor-pointer"
                  >
                    {MONTH_NAMES.map((nome, idx) => (
                      <option key={nome} value={idx} className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white">
                        {nome}
                      </option>
                    ))}
                  </select>

                  <select
                    value={viewYear}
                    onChange={(e) => setViewYear(Number(e.target.value))}
                    aria-label="Selecionar ano"
                    className="px-2 py-1 bg-transparent text-sm font-semibold font-mono text-neutral-700 dark:text-neutral-200 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 focus:outline-none cursor-pointer"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y} className="bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white">
                        {y}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleChangeMonthYear(viewYear, viewMonth + 1)}
                    title="Próximo mês"
                    className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeMonthYear(viewYear + 1, viewMonth)}
                    title="Próximo ano"
                    className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    <ChevronsRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={selectedResponsavelId}
                    onChange={(e) => setSelectedResponsavelId(e.target.value)}
                    aria-label="Filtrar equipe"
                    className="px-3 py-1.5 bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-medium text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500 cursor-pointer"
                  >
                    <option value="ALL">Toda a Equipe</option>
                    {usuariosAtivos.map((u) => (
                      <option key={u.id_usuario} value={u.id_usuario}>
                        {u.nome}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handleGoToday}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-950/60 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800/70 transition-colors cursor-pointer"
                  >
                    Hoje
                  </button>
                </div>
              </div>

              {/* Cabeçalho dos dias da semana */}
              <div className="grid grid-cols-7 gap-2 pb-2">
                {WEEKDAY_HEADERS.map((w) => (
                  <div
                    key={w}
                    className="text-center text-[11px] font-semibold tracking-wider text-neutral-400 dark:text-neutral-500 py-1"
                  >
                    {w}
                  </div>
                ))}
              </div>

              {/* Grade 6x7 dos dias */}
              <div className="grid grid-cols-7 gap-2">
                {calendarCells.map((cell) => {
                  const isSelected = cell.dateIso === selectedDate;
                  const info = dayDataMap.get(cell.dateIso);

                  const eventosDiaCount = info ? info.agendamentosAtivos.length : 0;
                  const tarefasFazerCount = info ? info.tarefasPendentes.length : 0;
                  const concluidasCount = info
                    ? info.tarefasConcluidas.length + info.agendamentosRealizados.length
                    : 0;
                  const outrosCount = info
                    ? info.bloqueios.length + info.followups.length
                    : 0;

                  if (!cell.inCurrentMonth) {
                    return (
                      <button
                        key={cell.dateIso}
                        type="button"
                        onClick={() => handleSelectCell(cell)}
                        className="min-h-[68px] sm:min-h-[74px] p-2 rounded-xl text-left flex flex-col justify-between text-neutral-400 dark:text-neutral-600 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-medium pl-0.5 tabular-nums">
                          {cell.dayNum}
                        </span>
                        {(eventosDiaCount > 0 || tarefasFazerCount > 0 || concluidasCount > 0 || outrosCount > 0) && (
                          <div className="flex items-center gap-1 opacity-55">
                            {eventosDiaCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />}
                            {tarefasFazerCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                            {concluidasCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                            {outrosCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />}
                          </div>
                        )}
                      </button>
                    );
                  }

                  return (
                    <button
                      key={cell.dateIso}
                      type="button"
                      onClick={() => handleSelectCell(cell)}
                      className={`min-h-[68px] sm:min-h-[74px] p-2 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                        cell.isToday
                          ? `bg-orange-50/75 dark:bg-orange-950/30 border-orange-300 dark:border-orange-700 ${
                              isSelected ? 'ring-2 ring-orange-500/35' : ''
                            }`
                          : isSelected
                          ? 'bg-orange-50/30 dark:bg-orange-950/15 border-orange-500 ring-2 ring-orange-500/20'
                          : 'bg-white dark:bg-neutral-900/70 border-neutral-200/80 dark:border-neutral-800 hover:border-orange-300 dark:hover:border-orange-700'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        {cell.isToday ? (
                          <span className="w-6 h-6 rounded-full bg-orange-600 text-white text-xs font-bold flex items-center justify-center tabular-nums shadow-xs">
                            {cell.dayNum}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 pl-0.5 tabular-nums">
                            {cell.dayNum}
                          </span>
                        )}

                        {info && info.eventosAbertos.length > 0 && eventosDiaCount === 0 && (
                          <span
                            title={`${info.eventosAbertos.length} evento(s) com agenda aberta`}
                            className="w-1.5 h-1.5 rounded-full bg-sky-400/70"
                          />
                        )}
                      </div>

                      {/* Indicadores coloridos do dia */}
                      {(eventosDiaCount > 0 ||
                        tarefasFazerCount > 0 ||
                        concluidasCount > 0 ||
                        outrosCount > 0) && (
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {eventosDiaCount > 0 && (
                            <span
                              title={`${eventosDiaCount} agendamento(s)`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[10px] font-semibold tabular-nums"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                              <span>{eventosDiaCount}</span>
                            </span>
                          )}
                          {tarefasFazerCount > 0 && (
                            <span
                              title={`${tarefasFazerCount} tarefa(s) a fazer`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-semibold tabular-nums"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                              <span>{tarefasFazerCount}</span>
                            </span>
                          )}
                          {concluidasCount > 0 && (
                            <span
                              title={`${concluidasCount} concluída(s)`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold tabular-nums"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                              <span>{concluidasCount}</span>
                            </span>
                          )}
                          {outrosCount > 0 && (
                            <span
                              title={`${outrosCount} outro(s)`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 text-[10px] font-semibold tabular-nums"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0" />
                              <span>{outrosCount}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Legenda & Contadores do Mês */}
            <div className="pt-4 mt-4 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-orange-500" />
                  <span>Hoje</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-sky-500" />
                  <span>Eventos</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>Tarefas a fazer</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>Concluídas</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-purple-500" />
                  <span>Outros</span>
                </span>
              </div>

              <div className="font-mono text-[11px] text-neutral-400 dark:text-neutral-500 tabular-nums">
                {monthSummary.evCount} ev · {monthSummary.tarCount} tar · {monthSummary.outCount} out
              </div>
            </div>
          </div>

          {/* COLUNA DIREITA: DETALHES DO DIA SELECIONADO */}
          <div className="xl:col-span-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm flex flex-col overflow-hidden">
            {/* Header do Dia */}
            <div className="p-5 pb-4 border-b border-neutral-100 dark:border-neutral-800 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                  <Calendar className="w-3.5 h-3.5 text-orange-500" />
                  <span>{selectedDayInfo.weekdayName}</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">{selectedDayInfo.yearNum}</span>
                  {selectedDayInfo.isToday && (
                    <>
                      <span>·</span>
                      <span className="font-bold text-orange-600 dark:text-orange-400 tracking-wide">
                        HOJE
                      </span>
                    </>
                  )}
                </div>
                <h3 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
                  {selectedDayInfo.dayPad} De {selectedDayInfo.monthName}
                </h3>
              </div>

              {/* Sub-abas Tarefas / Eventos / Outros */}
              <div className="bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-1 grid grid-cols-3 gap-1">
                {(
                  [
                    {
                      id: 'tarefas' as DayDetailTab,
                      label: 'Tarefas',
                      icon: ListTodo,
                      count: selectedDayInfo.tarefasDia.length
                    },
                    {
                      id: 'eventos' as DayDetailTab,
                      label: 'Eventos',
                      icon: Calendar,
                      count: selectedDayInfo.eventosTotalDia
                    },
                    {
                      id: 'outros' as DayDetailTab,
                      label: 'Outros',
                      icon: MapPin,
                      count: selectedDayInfo.outrosTotalDia
                    }
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = dayDetailTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setDayDetailTab(sub.id)}
                      className={`py-2 px-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white shadow-xs border border-neutral-200/80 dark:border-neutral-700 font-semibold'
                          : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          active ? 'text-orange-500' : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      />
                      <span>{sub.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                          active
                            ? 'bg-neutral-100 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200'
                            : 'bg-neutral-200/70 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {sub.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Corpo do Dia Selecionado */}
            <div className="p-5 flex-1 flex flex-col gap-4 overflow-y-auto max-h-[560px]">
              {/* SUB-ABA TAREFAS DO DIA */}
              {dayDetailTab === 'tarefas' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">
                      <strong className="text-neutral-800 dark:text-neutral-200 font-mono tabular-nums">
                        {selectedDayInfo.tarefasDia.length}
                      </strong>{' '}
                      tarefa(s) em{' '}
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200 font-mono">
                        {formatarDataBR(selectedDate)}
                      </span>
                    </span>

                    <button
                      type="button"
                      onClick={() => openNewTaskModal(selectedDate)}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nova Tarefa</span>
                    </button>
                  </div>

                  {selectedDayInfo.tarefasDia.length === 0 ? (
                    <div className="flex-1 min-h-[240px] border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col items-center justify-center text-center gap-2">
                      <ListTodo className="w-7 h-7 text-neutral-300 dark:text-neutral-600 mb-1" />
                      <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                        Nenhuma tarefa para este dia
                      </p>
                      <p className="text-xs text-neutral-400 dark:text-neutral-500 max-w-xs">
                        Clique em Nova Tarefa para agendar um acompanhamento nesta data.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedDayInfo.tarefasDia.map((t) => {
                        const lead = t.id_lead ? leadById.get(t.id_lead) : undefined;
                        const respNome = userById.get(t.responsavel_id) || 'Equipe';
                        return (
                          <div
                            key={t.id_tarefa}
                            className={`p-3.5 rounded-xl border transition-all flex items-start justify-between gap-3 ${
                              t.concluida
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200/80 dark:border-emerald-900/50 opacity-80'
                                : 'bg-neutral-50/70 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => {
                                  storage.toggleTarefaConcluida(t.id_tarefa);
                                  setRefreshKey((k) => k + 1);
                                }}
                                title={t.concluida ? 'Reabrir tarefa' : 'Marcar como concluída'}
                                className="mt-0.5 text-neutral-400 hover:text-emerald-600 cursor-pointer shrink-0"
                              >
                                {t.concluida ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Circle className="w-4 h-4 text-amber-500" />
                                )}
                              </button>
                              <div className="min-w-0 space-y-1">
                                <p
                                  className={`text-xs font-semibold ${
                                    t.concluida
                                      ? 'line-through text-neutral-500 dark:text-neutral-400'
                                      : 'text-neutral-900 dark:text-white'
                                  }`}
                                >
                                  {t.titulo}
                                </p>
                                {t.descricao && (
                                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 whitespace-pre-line">
                                    {t.descricao}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-2 text-[10px] text-neutral-400">
                                  <span className="inline-flex items-center gap-1">
                                    <User className="w-3 h-3" />
                                    {respNome}
                                  </span>
                                  {lead && (
                                    <span className="text-orange-600 dark:text-orange-400 font-medium">
                                      · Lead: {lead.nome}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditTaskModal(t)}
                                title="Editar tarefa"
                                className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-neutral-800 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  storage.deleteTarefa(t.id_tarefa);
                                  setRefreshKey((k) => k + 1);
                                }}
                                title="Excluir tarefa"
                                className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* SUB-ABA EVENTOS & AGENDAMENTOS DO DIA */}
              {dayDetailTab === 'eventos' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">
                      <strong className="text-neutral-800 dark:text-neutral-200 font-mono tabular-nums">
                        {selectedDayInfo.agendamentosDia.length}
                      </strong>{' '}
                      agendamento(s) em{' '}
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200 font-mono">
                        {formatarDataBR(selectedDate)}
                      </span>
                    </span>

                    <button
                      type="button"
                      onClick={onCreateEvent}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Criar Evento</span>
                    </button>
                  </div>

                  {selectedDayInfo.agendamentosDia.length === 0 &&
                  selectedDayInfo.eventosComAgendaNoDia.length === 0 ? (
                    <div className="flex-1 min-h-[240px] border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col items-center justify-center text-center gap-2">
                      <Calendar className="w-7 h-7 text-neutral-300 dark:text-neutral-600 mb-1" />
                      <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                        Nenhum agendamento ou evento para este dia
                      </p>
                      <p className="text-xs text-neutral-400 dark:text-neutral-500 max-w-xs">
                        Quando clientes agendarem ou eventos estiverem programados nesta data, eles aparecerão aqui.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {selectedDayInfo.agendamentosDia.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                            Agendamentos do Dia
                          </p>
                          {selectedDayInfo.agendamentosDia.map((agd) => {
                            const lead = leadById.get(agd.id_lead);
                            const ev = eventoById.get(agd.id_evento);
                            const hi = normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio;
                            const hf = normalizarHoraHHMM(agd.hora_fim) || agd.hora_fim;
                            return (
                              <div
                                key={agd.id_agendamento}
                                className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950 space-y-2"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                                      {lead?.nome || agd.protocolo}
                                    </p>
                                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                                      {ev?.nome || 'Evento'} ·{' '}
                                      <span className="font-mono font-semibold text-neutral-700 dark:text-neutral-300">
                                        {hi}
                                        {hf && hf !== hi ? `–${hf}` : ''}
                                      </span>
                                    </p>
                                  </div>

                                  <select
                                    value={agd.status}
                                    onChange={(e) => {
                                      storage.updateAgendamentoStatus(
                                        agd.id_agendamento,
                                        e.target.value as StatusAgendamento
                                      );
                                      setRefreshKey((k) => k + 1);
                                    }}
                                    className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold cursor-pointer focus:outline-none ${getAgendamentoStatusClasses(
                                      agd.status
                                    )}`}
                                  >
                                    <option value="CONFIRMADO">Agendado</option>
                                    <option value="REALIZADO">Realizado</option>
                                    <option value="NO_SHOW">Não Compareceu</option>
                                    <option value="CANCELADO">Cancelado</option>
                                  </select>
                                </div>

                                <div className="flex items-center justify-between text-[11px] text-neutral-500">
                                  <span className="font-mono">
                                    {lead?.whatsapp ? formatarTelefoneBR(lead.whatsapp) : agd.protocolo}
                                  </span>
                                  {lead?.aluno_ganhador && (
                                    <span className="text-orange-600 dark:text-orange-400 truncate max-w-[160px]">
                                      Aluno: {lead.aluno_ganhador}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {selectedDayInfo.eventosComAgendaNoDia.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                            Eventos com Agenda Aberta Neste Dia
                          </p>
                          {selectedDayInfo.eventosComAgendaNoDia.map((ev) => {
                            const slotsDia = storage.getDisponibilidade(ev.id_evento, selectedDate);
                            const vagasLivres = slotsDia.reduce((acc, s) => acc + s.vagas_restantes, 0);
                            return (
                              <div
                                key={ev.id_evento}
                                className="p-3 rounded-xl border border-sky-200/80 dark:border-sky-900/50 bg-sky-50/40 dark:bg-sky-950/20 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                                    {ev.nome}
                                  </p>
                                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                    {slotsDia.length} horário(s) ·{' '}
                                    <span className="font-semibold text-sky-700 dark:text-sky-300 font-mono">
                                      {vagasLivres} vaga(s) livre(s)
                                    </span>
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onOpenPublicEvent(ev.slug)}
                                    title="Abrir Página Pública"
                                    className="p-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-blue-600 hover:border-blue-400 cursor-pointer"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenQrCode(ev)}
                                    title="Ver QR Code"
                                    className="p-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-orange-400 cursor-pointer"
                                  >
                                    <QrCode className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* SUB-ABA OUTROS (BLOQUEIOS & FOLLOW-UPS CRM) */}
              {dayDetailTab === 'outros' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">
                      <strong className="text-neutral-800 dark:text-neutral-200 font-mono tabular-nums">
                        {selectedDayInfo.outrosTotalDia}
                      </strong>{' '}
                      registro(s) em{' '}
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200 font-mono">
                        {formatarDataBR(selectedDate)}
                      </span>
                    </span>

                    <button
                      type="button"
                      onClick={openQuickBlockModal}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-purple-600 hover:bg-purple-500 shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Novo Bloqueio</span>
                    </button>
                  </div>

                  {selectedDayInfo.outrosTotalDia === 0 ? (
                    <div className="flex-1 min-h-[240px] border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col items-center justify-center text-center gap-2">
                      <MapPin className="w-7 h-7 text-neutral-300 dark:text-neutral-600 mb-1" />
                      <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                        Nenhum outro compromisso para este dia
                      </p>
                      <p className="text-xs text-neutral-400 dark:text-neutral-500 max-w-xs">
                        Bloqueios de horário e retornos agendados do CRM aparecem aqui.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {selectedDayInfo.followupsDia.map((card) => {
                        const lead = leadById.get(card.id_lead);
                        return (
                          <div
                            key={card.id_oportunidade}
                            className="p-3 rounded-xl border border-purple-200/80 dark:border-purple-900/50 bg-purple-50/40 dark:bg-purple-950/20 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase text-purple-700 dark:text-purple-300">
                                Follow-up CRM · {card.estagio}
                              </span>
                              <span className="text-[10px] font-mono text-neutral-500">
                                {userById.get(card.responsavel_id) || 'Equipe'}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-neutral-900 dark:text-white">
                              {lead?.nome || card.titulo}
                            </p>
                            {lead?.whatsapp && (
                              <p className="text-[11px] font-mono text-neutral-500">
                                {formatarTelefoneBR(lead.whatsapp)}
                              </p>
                            )}
                          </div>
                        );
                      })}

                      {selectedDayInfo.bloqueiosDia.map((blk) => {
                        const ev = blk.id_evento === '*' ? null : eventoById.get(blk.id_evento);
                        return (
                          <div
                            key={blk.id_bloqueio}
                            className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <span className="truncate">
                                  {blk.hora_inicio === 'ALL_DAY' ? 'Dia Inteiro Bloqueado' : `Horário ${blk.hora_inicio}`}
                                </span>
                              </p>
                              <p className="text-[11px] text-neutral-500 truncate">
                                {ev ? ev.nome : 'Todos os Eventos'} · {blk.motivo || 'Bloqueio administrativo'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                storage.toggleSlotBlock(blk.id_evento, blk.data, blk.hora_inicio, blk.motivo);
                                setRefreshKey((k) => k + 1);
                              }}
                              title="Desbloquear"
                              className="p-1.5 rounded-lg text-neutral-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer shrink-0"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO DA ABA 2: AGENDAMENTOS */}
      {topTab === 'agendamentos' && (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={agendamentoBusca}
                onChange={(e) => setAgendamentoBusca(e.target.value)}
                placeholder="Buscar por nome, WhatsApp, protocolo ou aluno..."
                className="w-full pl-9 pr-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={agendamentoStatusFilter}
                onChange={(e) => setAgendamentoStatusFilter(e.target.value as any)}
                className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500"
              >
                <option value="TODOS">Todos os Status</option>
                <option value="CONFIRMADO">Agendado</option>
                <option value="REALIZADO">Realizado</option>
                <option value="NO_SHOW">Não Compareceu</option>
                <option value="CANCELADO">Cancelado</option>
              </select>

              <select
                value={agendamentoEventoFilter}
                onChange={(e) => setAgendamentoEventoFilter(e.target.value)}
                className="px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500"
              >
                <option value="ALL">Todos os Eventos</option>
                {eventosFiltrados.map((ev) => (
                  <option key={ev.id_evento} value={ev.id_evento}>
                    {ev.nome}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {listaAgendamentosSubTab.length === 0 ? (
            <div className="py-12 border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl text-center space-y-1">
              <CalendarCheck className="w-8 h-8 text-neutral-300 dark:text-neutral-600 mx-auto mb-2" />
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                Nenhum agendamento encontrado
              </p>
              <p className="text-xs text-neutral-400">
                Ajuste os filtros ou aguarde novos agendamentos pela página pública.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 text-[11px] uppercase tracking-wider text-neutral-400">
                    <th className="py-2.5 px-3 font-semibold">Data / Hora</th>
                    <th className="py-2.5 px-3 font-semibold">Cliente / Contato</th>
                    <th className="py-2.5 px-3 font-semibold">Evento</th>
                    <th className="py-2.5 px-3 font-semibold">Protocolo</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                  {listaAgendamentosSubTab.map((agd) => {
                    const lead = leadById.get(agd.id_lead);
                    const ev = eventoById.get(agd.id_evento);
                    const hi = normalizarHoraHHMM(agd.hora_inicio) || agd.hora_inicio;
                    const hf = normalizarHoraHHMM(agd.hora_fim) || agd.hora_fim;
                    return (
                      <tr
                        key={agd.id_agendamento}
                        className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors"
                      >
                        <td className="py-3 px-3 font-mono whitespace-nowrap">
                          <div className="font-semibold text-neutral-900 dark:text-white">
                            {formatarDataBR(normalizarDataIso(agd.data_agendamento) || agd.data_agendamento)}
                          </div>
                          <div className="text-[11px] text-neutral-500">
                            {hi}
                            {hf && hf !== hi ? `–${hf}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-neutral-900 dark:text-white">
                            {lead?.nome || 'Participante'}
                          </div>
                          <div className="text-[11px] text-neutral-500 font-mono flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            <span>{lead?.whatsapp ? formatarTelefoneBR(lead.whatsapp) : '-'}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-neutral-800 dark:text-neutral-200">
                            {ev?.nome || '-'}
                          </div>
                          {lead?.local && (
                            <div className="text-[11px] text-neutral-400">{lead.local}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-neutral-500">
                          {agd.protocolo}
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={agd.status}
                            onChange={(e) => {
                              storage.updateAgendamentoStatus(
                                agd.id_agendamento,
                                e.target.value as StatusAgendamento
                              );
                              setRefreshKey((k) => k + 1);
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer focus:outline-none ${getAgendamentoStatusClasses(
                              agd.status
                            )}`}
                          >
                            <option value="CONFIRMADO">Agendado</option>
                            <option value="REALIZADO">Realizado</option>
                            <option value="NO_SHOW">Não Compareceu</option>
                            <option value="CANCELADO">Cancelado</option>
                          </select>
                        </td>
                        <td className="py-3 px-3 text-right">
                          {confirmDeleteAgdId === agd.id_agendamento ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  storage.deleteAgendamento(agd.id_agendamento);
                                  setConfirmDeleteAgdId(null);
                                  setRefreshKey((k) => k + 1);
                                }}
                                className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAgdId(null)}
                                className="px-2 py-1 rounded-lg bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-[10px] cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAgdId(agd.id_agendamento)}
                              title="Excluir agendamento"
                              className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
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
      )}

      {/* CONTEÚDO DA ABA 3: EVENTOS */}
      {topTab === 'eventos' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {eventosFiltrados.length === 0 ? (
            <div className="md:col-span-2 xl:col-span-3 bg-white dark:bg-neutral-900 border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl p-12 text-center space-y-3">
              <Calendar className="w-8 h-8 text-neutral-300 dark:text-neutral-600 mx-auto" />
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                Nenhum evento cadastrado
              </p>
              <button
                type="button"
                onClick={onCreateEvent}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 cursor-pointer"
              >
                + Criar Primeiro Evento
              </button>
            </div>
          ) : (
            eventosFiltrados.map((ev) => {
              const confirmadosEv = agendamentosFiltrados.filter(
                (a) => a.id_evento === ev.id_evento && a.status !== 'CANCELADO'
              ).length;
              return (
                <div
                  key={ev.id_evento}
                  className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                        {ev.nome}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          ev.status === 'PUBLICADO'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                        }`}
                      >
                        {ev.status}
                      </span>
                    </div>
                    {ev.descricao && (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2 whitespace-pre-line">
                        {ev.descricao}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-neutral-500 font-mono">
                      <span>{confirmadosEv} agendamento(s)</span>
                      <span>·</span>
                      <span>{ev.duracao_minutos} min</span>
                      <span>·</span>
                      <span>{userById.get(ev.responsavel_id) || 'Equipe'}</span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingEvento(ev)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAvailability(ev.id_evento)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 hover:bg-orange-100 cursor-pointer"
                      >
                        Horários
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenQrCode(ev)}
                        title="QR Code"
                        className="p-1.5 rounded-lg text-neutral-500 hover:text-orange-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPublicEvent(ev.slug)}
                        title="Abrir Página Pública"
                        className="p-1.5 rounded-lg text-neutral-500 hover:text-blue-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* CONTEÚDO DA ABA 4: TAREFAS */}
      {topTab === 'tarefas' && (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'TODAS', label: 'Todas' },
                  { id: 'PENDENTES', label: 'A fazer' },
                  { id: 'ATRASADAS', label: 'Atrasadas' },
                  { id: 'CONCLUIDAS', label: 'Concluídas' }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTarefaFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                    tarefaFilter === f.id
                      ? 'bg-orange-600 text-white font-semibold'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tarefaBusca}
                  onChange={(e) => setTarefaBusca(e.target.value)}
                  placeholder="Buscar tarefa..."
                  className="pl-9 pr-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <button
                type="button"
                onClick={() => openNewTaskModal()}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nova Tarefa</span>
              </button>
            </div>
          </div>

          {listaTarefasSubTab.length === 0 ? (
            <div className="py-12 border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl text-center space-y-2">
              <ListTodo className="w-8 h-8 text-neutral-300 dark:text-neutral-600 mx-auto" />
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                Nenhuma tarefa encontrada
              </p>
              <p className="text-xs text-neutral-400">
                Crie uma nova tarefa para acompanhar clientes ou pendências da equipe.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {listaTarefasSubTab.map((t) => {
                const lead = t.id_lead ? leadById.get(t.id_lead) : undefined;
                const atrasada = !t.concluida && t.data_vencimento < todayIso;
                return (
                  <div
                    key={t.id_tarefa}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                      t.concluida
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200/80 dark:border-emerald-900/50 opacity-80'
                        : atrasada
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-200/80 dark:border-rose-900/50'
                        : 'bg-neutral-50/70 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          storage.toggleTarefaConcluida(t.id_tarefa);
                          setRefreshKey((k) => k + 1);
                        }}
                        className="mt-0.5 cursor-pointer shrink-0"
                      >
                        {t.concluida ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Circle className="w-4 h-4 text-amber-500" />
                        )}
                      </button>
                      <div className="min-w-0 space-y-0.5">
                        <p
                          className={`text-xs font-semibold ${
                            t.concluida
                              ? 'line-through text-neutral-500'
                              : 'text-neutral-900 dark:text-white'
                          }`}
                        >
                          {t.titulo}
                        </p>
                        {t.descricao && (
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {t.descricao}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                          <span className={`font-mono ${atrasada ? 'text-rose-600 font-bold' : ''}`}>
                            {formatarDataBR(t.data_vencimento)}
                            {atrasada ? ' (Atrasada)' : ''}
                          </span>
                          <span>·</span>
                          <span>{userById.get(t.responsavel_id) || 'Equipe'}</span>
                          {lead && (
                            <>
                              <span>·</span>
                              <span className="text-orange-600 dark:text-orange-400 font-medium">
                                Lead: {lead.nome}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditTaskModal(t)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          storage.deleteTarefa(t.id_tarefa);
                          setRefreshKey((k) => k + 1);
                        }}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL NOVA / EDITAR TAREFA */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ListTodo className="w-4 h-4 text-orange-500" />
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  {editingTaskId ? 'Editar Tarefa' : 'Nova Tarefa na Agenda'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTaskModalOpen(false)}
                className="p-1 rounded-lg text-neutral-400 hover:text-neutral-800 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="p-5 space-y-4">
              {taskError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{taskError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Título da Tarefa *
                </label>
                <input
                  type="text"
                  value={taskTitulo}
                  onChange={(e) => setTaskTitulo(e.target.value)}
                  placeholder="Ex: Ligar para confirmar atendimento"
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Data *
                  </label>
                  <input
                    type="date"
                    value={taskData}
                    onChange={(e) => setTaskData(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white font-mono focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Responsável
                  </label>
                  <select
                    value={taskResponsavelId}
                    onChange={(e) => setTaskResponsavelId(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  >
                    {usuariosAtivos.map((u) => (
                      <option key={u.id_usuario} value={u.id_usuario}>
                        {u.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Vincular Lead (Opcional)
                </label>
                <select
                  value={taskLeadId}
                  onChange={(e) => setTaskLeadId(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                >
                  <option value="">Nenhum lead vinculado</option>
                  {leadsAtivos.map((l) => (
                    <option key={l.id_lead} value={l.id_lead}>
                      {l.nome} {l.whatsapp ? `(${formatarTelefoneBR(l.whatsapp)})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Observações
                </label>
                <textarea
                  rows={3}
                  value={taskDescricao}
                  onChange={(e) => setTaskDescricao(e.target.value)}
                  placeholder="Detalhes ou instruções de acompanhamento..."
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTaskModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 shadow-sm cursor-pointer"
                >
                  {editingTaskId ? 'Salvar Alterações' : 'Salvar Tarefa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL BLOQUEIO RÁPIDO */}
      {blockModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-purple-600" />
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Bloquear Data ou Horário
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBlockModalOpen(false)}
                className="p-1 rounded-lg text-neutral-400 hover:text-neutral-800 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickBlock} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Evento
                </label>
                <select
                  value={blockEventoId}
                  onChange={(e) => setBlockEventoId(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-purple-500"
                >
                  <option value="*">Todos os Eventos</option>
                  {(db.eventos || []).map((ev) => (
                    <option key={ev.id_evento} value={ev.id_evento}>
                      {ev.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Data
                  </label>
                  <input
                    type="date"
                    value={blockData}
                    onChange={(e) => setBlockData(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white font-mono focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Escopo / Horário
                  </label>
                  <select
                    value={blockHora}
                    onChange={(e) => setBlockHora(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white font-mono focus:outline-none focus:border-purple-500"
                  >
                    <option value="ALL_DAY">Dia Inteiro</option>
                    {['08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'].map(
                      (hh) => (
                        <option key={hh} value={hh}>
                          {hh}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Motivo do Bloqueio
                </label>
                <input
                  type="text"
                  value={blockMotivo}
                  onChange={(e) => setBlockMotivo(e.target.value)}
                  placeholder="Ex: Feriado, Reunião interna..."
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBlockModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-purple-600 hover:bg-purple-500 shadow-sm cursor-pointer"
                >
                  Confirmar Bloqueio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDITAR EVENTO */}
      {editingEvento && (
        <EventModal
          eventoParaEditar={editingEvento}
          onClose={() => setEditingEvento(null)}
          onSaved={() => {
            setEditingEvento(null);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
};
