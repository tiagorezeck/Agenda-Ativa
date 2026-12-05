import React, { useState, useMemo, useEffect } from 'react';
import { storage } from '../../services/storageService';
import {
  formatarDataBR,
  formatarMoedaBRL,
  normalizarDataIso,
  normalizarHoraHHMM,
  obterDiaSemanaAbrev
} from '../../utils/formatters';
import {
  FORMA_PAGAMENTO_LABELS,
  getCrmCardVendaBreakdown
} from '../../utils/produtoCustos';
import type { FormaPagamentoVenda } from '../../types/database';
import {
  Calendar,
  Users,
  CheckCircle,
  XCircle,
  AlertCircle,
  DollarSign,
  TrendingUp,
  Percent,
  Clock,
  Filter,
  BarChart3,
  Award,
  ChevronDown,
  Target
} from 'lucide-react';

function getBrazilDateISO(offsetDays: number = 0): string {
  const target = new Date(Date.now() + offsetDays * 86400000);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(target);
  } catch {
    const y = target.getFullYear();
    const m = String(target.getMonth() + 1).padStart(2, '0');
    const d = String(target.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

function isoTimestampToBrazilDate(isoOrDate?: string): string {
  if (!isoOrDate) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate.slice(0, 10);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(parsed);
  } catch {
    return isoOrDate.slice(0, 10);
  }
}

export const DashboardView: React.FC = () => {
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    const unsubStorage = storage.subscribe(() => setSyncTick((t) => t + 1));
    const handleAuth = () => setSyncTick((t) => t + 1);
    window.addEventListener('auth_user_changed', handleAuth);
    return () => {
      unsubStorage();
      window.removeEventListener('auth_user_changed', handleAuth);
    };
  }, []);

  const db = storage.getDatabase();

  // Filtros
  const [periodo, setPeriodo] = useState<'todos' | 'hoje' | '7dias' | '30dias'>('todos');
  const [eventoFiltro, setEventoFiltro] = useState<string>('todos');
  const [responsavelFiltro, setResponsavelFiltro] = useState<string>('todos');
  const [statusFiltro, setStatusFiltro] = useState<string>('todos');

  // Expansão / recolhimento de detalhes nos cards de Vendas e Conversão
  const [vendasExpandido, setVendasExpandido] = useState(false);
  const [conversaoExpandida, setConversaoExpandida] = useState(false);
  const [detalhamentoVendasExpandido, setDetalhamentoVendasExpandido] = useState(false);
  const [metasExpandido, setMetasExpandido] = useState(true);

  const hojeStr = getBrazilDateISO(0);
  const seteDiasAtras = getBrazilDateISO(-7);
  const trintaDiasAtras = getBrazilDateISO(-30);

  const matchesPeriodo = (dateIso: string): boolean => {
    if (periodo === 'todos') return true;
    if (!dateIso) return false;
    if (periodo === 'hoje') return dateIso === hojeStr;
    if (periodo === '7dias') return dateIso >= seteDiasAtras;
    if (periodo === '30dias') return dateIso >= trintaDiasAtras;
    return true;
  };

  // Mapas de relacionamento (excluindo leads removidos)
  const activeLeads = useMemo(() => (db.leads || []).filter((l) => !l.excluido), [db.leads]);
  const leadById = useMemo(() => new Map(activeLeads.map((l) => [l.id_lead, l])), [activeLeads]);
  const eventoById = useMemo(() => new Map((db.eventos || []).map((e) => [e.id_evento, e])), [db.eventos]);
  const agdById = useMemo(() => new Map((db.agendamentos || []).map((a) => [a.id_agendamento, a])), [db.agendamentos]);

  // Filtragem dos Agendamentos
  const agendamentosFiltrados = useMemo(() => {
    return (db.agendamentos || []).filter((agd) => {
      const lead = leadById.get(agd.id_lead);
      if (!lead) return false;

      if (eventoFiltro !== 'todos' && agd.id_evento !== eventoFiltro) return false;
      if (statusFiltro !== 'todos' && agd.status !== statusFiltro) return false;

      if (responsavelFiltro !== 'todos') {
        const evento = eventoById.get(agd.id_evento);
        const matchesResp =
          lead.responsavel_id === responsavelFiltro || evento?.responsavel_id === responsavelFiltro;
        if (!matchesResp) return false;
      }

      if (periodo !== 'todos') {
        const agdData = normalizarDataIso(agd.data_agendamento) || agd.data_agendamento;
        const cancelDate = agd.status === 'CANCELADO' ? isoTimestampToBrazilDate(agd.cancelado_em) : '';
        if (!matchesPeriodo(agdData) && !(cancelDate && matchesPeriodo(cancelDate))) {
          return false;
        }
      }

      return true;
    });
  }, [db.agendamentos, leadById, eventoById, periodo, eventoFiltro, responsavelFiltro, statusFiltro, hojeStr, seteDiasAtras, trintaDiasAtras]);

  // Filtragem das Oportunidades do CRM (respeitando TODOS os filtros + exclusão de leads deletados)
  const crmFiltrado = useMemo(() => {
    return (db.crm || []).filter((c) => {
      const lead = leadById.get(c.id_lead);
      if (!lead) return false;

      const agdOrigem = c.id_agendamento_origem ? agdById.get(c.id_agendamento_origem) : undefined;
      const eventoIdCard = agdOrigem?.id_evento || lead.origem_primeiro_evento;

      if (eventoFiltro !== 'todos' && eventoIdCard !== eventoFiltro) return false;
      if (responsavelFiltro !== 'todos' && c.responsavel_id !== responsavelFiltro) return false;

      if (statusFiltro !== 'todos') {
        if (statusFiltro === 'CANCELADO') {
          const isCancelado = c.estagio === 'CANCELADO' || agdOrigem?.status === 'CANCELADO';
          if (!isCancelado) return false;
        } else {
          if (!agdOrigem || agdOrigem.status !== statusFiltro) return false;
        }
      }

      if (periodo !== 'todos') {
        const refDate =
          normalizarDataIso(agdOrigem?.data_agendamento) ||
          isoTimestampToBrazilDate(c.atualizado_em || c.criado_em);
        const cancelDate =
          agdOrigem?.status === 'CANCELADO'
            ? isoTimestampToBrazilDate(agdOrigem.cancelado_em)
            : c.estagio === 'CANCELADO'
            ? isoTimestampToBrazilDate(c.atualizado_em)
            : '';
        if (!matchesPeriodo(refDate) && !(cancelDate && matchesPeriodo(cancelDate))) {
          return false;
        }
      }

      return true;
    });
  }, [db.crm, leadById, agdById, periodo, eventoFiltro, responsavelFiltro, statusFiltro, hojeStr, seteDiasAtras, trintaDiasAtras]);

  // Filtragem de Leads respeitando Evento & Responsável
  const leadsFiltrados = useMemo(() => {
    return activeLeads.filter((l) => {
      if (responsavelFiltro !== 'todos' && l.responsavel_id !== responsavelFiltro) return false;
      if (eventoFiltro !== 'todos') {
        const hasAgdInEvent = (db.agendamentos || []).some(
          (a) => a.id_lead === l.id_lead && a.id_evento === eventoFiltro
        );
        const hasCrmInEvent = (db.crm || []).some((c) => {
          if (c.id_lead !== l.id_lead) return false;
          const agd = c.id_agendamento_origem ? agdById.get(c.id_agendamento_origem) : undefined;
          return agd?.id_evento === eventoFiltro;
        });
        if (l.origem_primeiro_evento !== eventoFiltro && !hasAgdInEvent && !hasCrmInEvent) {
          return false;
        }
      }
      return true;
    });
  }, [activeLeads, db.agendamentos, db.crm, agdById, responsavelFiltro, eventoFiltro]);

  // Cálculos de Indicadores Oficiais
  const totalAgendamentos = agendamentosFiltrados.length;
  const totalLeads = leadsFiltrados.length;
  const totalClientes = leadsFiltrados.filter((l) => l.status_cliente === 'CLIENTE').length;

  const vagasPreenchidas = agendamentosFiltrados.filter(
    (a) => a.status === 'CONFIRMADO' || a.status === 'REALIZADO'
  ).length;

  // Capacidade real considerando slots ativos, eventos filtrados e datas aplicáveis
  const { capacidadeTotalSlots, capacidadePorHora } = useMemo(() => {
    let totalCap = 0;
    const capHoraMap = new Map<string, number>();

    const eventosAlvo = (db.eventos || []).filter((ev) => {
      if (eventoFiltro !== 'todos' && ev.id_evento !== eventoFiltro) return false;
      if (responsavelFiltro !== 'todos' && ev.responsavel_id !== responsavelFiltro) return false;
      return true;
    });

    for (const ev of eventosAlvo) {
      const slotsEv = (db.horarios || []).filter(
        (h) => h.id_evento === ev.id_evento && h.ativo !== false
      );
      if (slotsEv.length === 0) continue;

      const datasAgendadasEv = new Set<string>(
        agendamentosFiltrados
          .filter((a) => a.id_evento === ev.id_evento && a.status !== 'CANCELADO')
          .map((a) => normalizarDataIso(a.data_agendamento) || a.data_agendamento)
          .filter(Boolean)
      );

      if (ev.modo_datas === 'DATAS_ESPECIFICAS' && Array.isArray(ev.datas_especificas)) {
        for (const d of ev.datas_especificas) {
          const dNorm = normalizarDataIso(d) || d;
          if (dNorm && (periodo === 'todos' || matchesPeriodo(dNorm))) {
            datasAgendadasEv.add(dNorm);
          }
        }
      }

      if (datasAgendadasEv.size > 0) {
        for (const dataIso of datasAgendadasEv) {
          const diaAbr = obterDiaSemanaAbrev(dataIso);
          for (const slot of slotsEv) {
            const diasSlot =
              Array.isArray(slot.dias_aplicaveis) && slot.dias_aplicaveis.length > 0
                ? slot.dias_aplicaveis
                : ev.dias_semana || [];
            if (diasSlot.length > 0 && !diasSlot.includes(diaAbr)) continue;
            const cap = Math.max(1, Number(slot.capacidade) || ev.capacidade_padrao || 1);
            const horaKey = normalizarHoraHHMM(slot.hora_inicio) || slot.hora_inicio;
            totalCap += cap;
            capHoraMap.set(horaKey, (capHoraMap.get(horaKey) || 0) + cap);
          }
        }
      } else {
        for (const slot of slotsEv) {
          const cap = Math.max(1, Number(slot.capacidade) || ev.capacidade_padrao || 1);
          const horaKey = normalizarHoraHHMM(slot.hora_inicio) || slot.hora_inicio;
          totalCap += cap;
          capHoraMap.set(horaKey, (capHoraMap.get(horaKey) || 0) + cap);
        }
      }
    }

    return { capacidadeTotalSlots: totalCap, capacidadePorHora: capHoraMap };
  }, [db.eventos, db.horarios, agendamentosFiltrados, eventoFiltro, responsavelFiltro, periodo, hojeStr, seteDiasAtras, trintaDiasAtras]);

  const taxaOcupacao =
    capacidadeTotalSlots > 0
      ? Math.min(100, Math.round((vagasPreenchidas / capacidadeTotalSlots) * 100))
      : 0;

  const atendimentosRealizados = agendamentosFiltrados.filter((a) => a.status === 'REALIZADO').length;
  const noShows = agendamentosFiltrados.filter((a) => a.status === 'NO_SHOW').length;

  // Motor unificado de Cancelamentos (página pública + operador + cards movidos para Cancelado no CRM sem duplicar)
  const {
    cancelamentos,
    cancelamentosCliente,
    cancelamentosOperador
  } = useMemo(() => {
    const agdsCancelados = agendamentosFiltrados.filter((a) => a.status === 'CANCELADO');
    const agdsFiltradosIds = new Set(agendamentosFiltrados.map((a) => a.id_agendamento));

    const crmCanceladosExtras = crmFiltrado.filter(
      (c) =>
        c.estagio === 'CANCELADO' &&
        (!c.id_agendamento_origem || !agdsFiltradosIds.has(c.id_agendamento_origem))
    );

    let clienteCount = 0;
    let operadorCount = 0;

    for (const a of agdsCancelados) {
      const m = (a.motivo_cancelamento || '').toLowerCase();
      if (m.includes('cliente') || m.includes('pública') || m.includes('publica') || m.includes('portal')) {
        clienteCount++;
      } else {
        operadorCount++;
      }
    }

    operadorCount += crmCanceladosExtras.length;

    return {
      cancelamentos: agdsCancelados.length + crmCanceladosExtras.length,
      cancelamentosCliente: clienteCount,
      cancelamentosOperador: operadorCount
    };
  }, [agendamentosFiltrados, crmFiltrado]);

  // Métricas do CRM (filtradas) com detalhamento: Matrícula + Parcelas + Outros Custos
  const resumoVendas = useMemo(() => {
    const ganhas = crmFiltrado.filter((c) => c.estagio === 'GANHO');
    let matriculaTotal = 0;
    let matriculasPagasCount = 0;
    let matriculasIsentasCount = 0;
    let parceladoTotal = 0;
    let outrosCustosTotal = 0;
    let outrosCustosPagos = 0;
    let totalRecebidoAgora = 0;
    let totalAcumulado = 0;
    const outrosPorNome = new Map<string, number>();
    const pagamentosPorFormaMap = new Map<FormaPagamentoVenda, number>();

    for (const card of ganhas) {
      const agd = card.id_agendamento_origem
        ? db.agendamentos.find((a) => a.id_agendamento === card.id_agendamento_origem)
        : undefined;
      const lead = db.leads.find((l) => l.id_lead === card.id_lead);
      let eventoRef = agd?.id_evento
        ? db.eventos.find((e) => e.id_evento === agd.id_evento)
        : undefined;
      if (!eventoRef && card.produto_nome) {
        eventoRef = db.eventos.find(
          (e) => e.produto_nome === card.produto_nome || e.nome === card.produto_nome
        );
      }
      if (!eventoRef && lead?.origem_primeiro_evento) {
        eventoRef = db.eventos.find((e) => e.id_evento === lead.origem_primeiro_evento);
      }

      const br = getCrmCardVendaBreakdown(card, eventoRef);
      matriculaTotal += br.matriculaValor;
      if (br.matriculaValor > 0) {
        matriculasPagasCount += 1;
      } else {
        matriculasIsentasCount += 1;
      }
      parceladoTotal += br.parcelasTotal;
      outrosCustosTotal += br.outrosCustosTotal;
      outrosCustosPagos += br.outrosCustosPagos;
      totalRecebidoAgora += br.totalRecebidoAgora;
      totalAcumulado += br.total;

      for (const item of br.outrosCustos) {
        if (item.valor <= 0) continue;
        const label = item.nome.trim() || 'Outro custo';
        outrosPorNome.set(label, (outrosPorNome.get(label) || 0) + item.valor);
      }

      for (const pg of br.pagamentosPorForma) {
        if (pg.valor <= 0) continue;
        pagamentosPorFormaMap.set(
          pg.forma,
          (pagamentosPorFormaMap.get(pg.forma) || 0) + pg.valor
        );
      }
    }

    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    return {
      quantidade: ganhas.length,
      matriculaTotal: r2(matriculaTotal),
      matriculasPagasCount,
      matriculasIsentasCount,
      parceladoTotal: r2(parceladoTotal),
      outrosCustosTotal: r2(outrosCustosTotal),
      outrosCustosPagos: r2(outrosCustosPagos),
      totalRecebidoAgora: r2(totalRecebidoAgora),
      outrosDetalhes: Array.from(outrosPorNome.entries()).map(([nome, valor]) => ({
        nome,
        valor: r2(valor)
      })),
      pagamentosPorForma: Array.from(pagamentosPorFormaMap.entries())
        .map(([forma, valor]) => ({ forma, valor: r2(valor) }))
        .sort((a, b) => b.valor - a.valor),
      totalAcumulado: r2(totalAcumulado)
    };
  }, [crmFiltrado, db.agendamentos, db.eventos, db.leads]);

  const totalOportunidadesCrm = crmFiltrado.length;
  const totalGanhas = resumoVendas.quantidade;
  const taxaConversaoAtendimentos =
    atendimentosRealizados > 0
      ? Math.round((totalGanhas / atendimentosRealizados) * 100)
      : 0;
  const taxaConversaoLeads =
    totalOportunidadesCrm > 0
      ? Math.round((totalGanhas / totalOportunidadesCrm) * 100)
      : 0;

  // Agrupamento por Dia
  const agendamentosPorDia = useMemo(() => {
    const map: Record<string, { ativos: number; cancelados: number }> = {};
    agendamentosFiltrados.forEach((a) => {
      const dataKey = normalizarDataIso(a.data_agendamento) || a.data_agendamento || 'Sem data';
      if (!map[dataKey]) {
        map[dataKey] = { ativos: 0, cancelados: 0 };
      }
      if (a.status === 'CANCELADO') {
        map[dataKey].cancelados += 1;
      } else {
        map[dataKey].ativos += 1;
      }
    });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [agendamentosFiltrados]);

  // Agrupamento por Horário (com capacidade real do slot)
  const agendamentosPorHorario = useMemo(() => {
    const map: Record<string, { ativos: number; cancelados: number }> = {};
    agendamentosFiltrados.forEach((a) => {
      const horaKey = normalizarHoraHHMM(a.hora_inicio) || a.hora_inicio || 'Sem horário';
      if (!map[horaKey]) {
        map[horaKey] = { ativos: 0, cancelados: 0 };
      }
      if (a.status === 'CANCELADO') {
        map[horaKey].cancelados += 1;
      } else {
        map[horaKey].ativos += 1;
      }
    });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [agendamentosFiltrados]);

  // Agrupamento por Etapas do CRM (6 Etapas com Follow-up / Stand By consolidado)
  const crmPorEtapa = useMemo(() => {
    const etapas = [
      { id: 'ENTRADA', label: 'Entrada' },
      { id: 'REUNIAO', label: 'Reunião' },
      { id: 'FOLLOW_UP_STAND_BY', label: 'Follow-up / Stand By' },
      { id: 'GANHO', label: 'Ganho' },
      { id: 'PERDIDO', label: 'Perdido' },
      { id: 'CANCELADO', label: 'Cancelado' }
    ] as const;

    return etapas.map((etapa) => {
      const cards = crmFiltrado.filter((c) => {
        if (etapa.id === 'FOLLOW_UP_STAND_BY') {
          return c.estagio === 'FOLLOW_UP_STAND_BY' || c.estagio === 'FOLLOW_UP' || c.estagio === 'STAND_BY';
        }
        return c.estagio === etapa.id;
      });
      const totalValor = cards.reduce((acc, c) => acc + (c.valor_fechado || c.valor_estimado || 0), 0);
      return {
        etapa: etapa.label,
        quantidade: cards.length,
        valor: totalValor
      };
    });
  }, [crmFiltrado]);

  // Todas as Metas com classificação de cor:
  // Azul: >= 115% (15% ou mais acima da meta)
  // Verde: 100% a 114% (bateu a meta até 14% acima)
  // Vermelho: < 100% (não bateu a meta)
  const getMetaStatusStyle = (pctReal: number) => {
    if (pctReal >= 115) {
      return {
        tier: 'SUPEROU' as const,
        label: `+${pctReal - 100}% acima`,
        card: 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800/70',
        text: 'text-blue-700 dark:text-blue-300',
        badge: 'bg-blue-600 text-white',
        bar: 'bg-blue-600 dark:bg-blue-500'
      };
    }
    if (pctReal >= 100) {
      return {
        tier: 'BATEU' as const,
        label: pctReal === 100 ? 'Meta batida' : `+${pctReal - 100}% (batida)`,
        card: 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70',
        text: 'text-emerald-700 dark:text-emerald-300',
        badge: 'bg-emerald-600 text-white',
        bar: 'bg-emerald-600 dark:bg-emerald-500'
      };
    }
    return {
      tier: 'ABAIXO' as const,
      label: 'Abaixo da meta',
      card: 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70',
      text: 'text-rose-700 dark:text-rose-300',
      badge: 'bg-rose-600 text-white',
      bar: 'bg-rose-600 dark:bg-rose-500'
    };
  };

  const metasResumo = useMemo(() => {
    const allMetas = db.metas || [];
    const activeLeadIds = new Set(activeLeads.map((l) => l.id_lead));
    const calcPct = (atual: number, alvo: number) => {
      if (alvo > 0) return Math.round((atual / alvo) * 100);
      return atual > 0 ? 100 : 0;
    };

    return allMetas.map((meta) => {
      const responsavel = (db.usuarios || []).find((u) => u.id_usuario === meta.responsavel_id);
      const responsavelNome = responsavel?.nome || 'Geral (Equipe)';

      if (meta.tipo === 'EVENTO') {
        const evento = meta.id_evento ? eventoById.get(meta.id_evento) : undefined;
        const visitas = Number(evento?.visitas) || 0;
        const agdsDoEvento = (db.agendamentos || []).filter(
          (a) => a.id_evento === meta.id_evento && activeLeadIds.has(a.id_lead)
        );
        const agdIdsDoEvento = new Set(agdsDoEvento.map((a) => a.id_agendamento));
        const leadsDoEventoIds = new Set<string>();
        agdsDoEvento.forEach((a) => leadsDoEventoIds.add(a.id_lead));
        activeLeads.forEach((l) => {
          if (l.origem_primeiro_evento === meta.id_evento) leadsDoEventoIds.add(l.id_lead);
        });
        const leadsCount = leadsDoEventoIds.size;
        const atendidosCount = agdsDoEvento.filter((a) => a.status === 'REALIZADO').length;

        const crmDoEvento = (db.crm || []).filter((c) => {
          if (!activeLeadIds.has(c.id_lead)) return false;
          if (c.id_agendamento_origem) return agdIdsDoEvento.has(c.id_agendamento_origem);
          const leadObj = leadById.get(c.id_lead);
          return leadObj?.origem_primeiro_evento === meta.id_evento;
        });
        const totalFunil = crmDoEvento.length;
        const ganhosFunil = crmDoEvento.filter((c) => c.estagio === 'GANHO').length;
        const baseAgendado = totalFunil > 0 ? totalFunil : agdsDoEvento.length;
        const convAgendadosPct =
          baseAgendado > 0 ? Math.round((ganhosFunil / baseAgendado) * 1000) / 10 : 0;
        const convAtendidosPct =
          atendidosCount > 0 ? Math.round((ganhosFunil / atendidosCount) * 1000) / 10 : 0;

        const alvoVisitas = Number(meta.meta_visitas) || 0;
        const alvoLeads = Number(meta.meta_leads) || 0;
        const alvoConversao = Number(meta.meta_conversao) || 0;

        const pctVisitas = calcPct(visitas, alvoVisitas);
        const pctLeads = calcPct(leadsCount, alvoLeads);
        const pctConvAtendidos = calcPct(convAtendidosPct, alvoConversao);

        const ativos: number[] = [];
        if (alvoVisitas > 0) ativos.push(pctVisitas);
        if (alvoLeads > 0) ativos.push(pctLeads);
        if (alvoConversao > 0) ativos.push(pctConvAtendidos);
        const pctGeral = ativos.length > 0 ? Math.min(...ativos) : 0;

        return {
          meta,
          responsavelNome,
          pctGeral,
          isEvento: true as const,
          itens: [
            {
              label: 'Visitas',
              atualTexto: String(visitas),
              alvoTexto: String(alvoVisitas),
              pct: pctVisitas
            },
            {
              label: 'Leads',
              atualTexto: String(leadsCount),
              alvoTexto: String(alvoLeads),
              pct: pctLeads
            },
            {
              label: 'Conv. Atendidos',
              atualTexto: `${convAtendidosPct}%`,
              alvoTexto: `${alvoConversao}%`,
              pct: pctConvAtendidos,
              extra: `${ganhosFunil}/${atendidosCount} · Agend.: ${convAgendadosPct}% (${ganhosFunil}/${baseAgendado})`
            }
          ]
        };
      }

      let atual = 0;
      if (meta.tipo === 'DINHEIRO') {
        atual = (db.crm || [])
          .filter(
            (c) =>
              c.estagio === 'GANHO' &&
              (meta.responsavel_id === 'GERAL' || c.responsavel_id === meta.responsavel_id)
          )
          .reduce((acc, c) => acc + (c.valor_fechado || c.valor_estimado || 0), 0);
      } else if (meta.tipo === 'NUMERO') {
        atual = (db.agendamentos || []).filter((a) => {
          if (meta.responsavel_id === 'GERAL') return true;
          const lead = leadById.get(a.id_lead);
          const ev = eventoById.get(a.id_evento);
          return (
            lead?.responsavel_id === meta.responsavel_id ||
            ev?.responsavel_id === meta.responsavel_id
          );
        }).length;
      } else {
        atual = Number(meta.valor_manual) || 0;
      }

      const alvo = Number(meta.meta_alvo) || 0;
      const pctGeral = calcPct(atual, alvo);

      return {
        meta,
        responsavelNome,
        pctGeral,
        isEvento: false as const,
        atualTexto:
          meta.tipo === 'DINHEIRO' ? formatarMoedaBRL(atual) : String(atual),
        alvoTexto:
          meta.tipo === 'DINHEIRO' ? formatarMoedaBRL(alvo) : String(alvo)
      };
    });
  }, [syncTick, db.metas, db.usuarios, db.agendamentos, db.crm, activeLeads, eventoById, leadById]);

  return (
    <div className="space-y-6">
      {/* Barra de Filtros */}
      <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex flex-wrap items-center justify-between gap-4 transition-colors">
        <div className="flex items-center gap-2 text-xs font-medium text-neutral-600 dark:text-neutral-400">
          <Filter className="w-4 h-4 text-orange-500" />
          <span>Filtros do Painel:</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Período */}
          <select
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value as any)}
            className="px-3 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500"
          >
            <option value="todos">Todo o Período</option>
            <option value="hoje">Hoje</option>
            <option value="7dias">Últimos 7 dias</option>
            <option value="30dias">Últimos 30 dias</option>
          </select>

          {/* Evento */}
          <select
            value={eventoFiltro}
            onChange={(e) => setEventoFiltro(e.target.value)}
            className="px-3 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500 max-w-[200px] truncate"
          >
            <option value="todos">Todos os Eventos</option>
            {db.eventos.map((ev) => (
              <option key={ev.id_evento} value={ev.id_evento}>
                {ev.nome}
              </option>
            ))}
          </select>

          {/* Status */}
          <select
            value={statusFiltro}
            onChange={(e) => setStatusFiltro(e.target.value)}
            className="px-3 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500"
          >
            <option value="todos">Todos os Status</option>
            <option value="CONFIRMADO">Confirmado</option>
            <option value="REALIZADO">Realizado</option>
            <option value="CANCELADO">Cancelado</option>
            <option value="NO_SHOW">Não Compareceu</option>
          </select>

          {/* Responsável */}
          <select
            value={responsavelFiltro}
            onChange={(e) => setResponsavelFiltro(e.target.value)}
            className="px-3 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500"
          >
            <option value="todos">Todos os Responsáveis</option>
            {db.usuarios.map((u) => (
              <option key={u.id_usuario} value={u.id_usuario}>
                {u.nome}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Grid com os 10 Indicadores Oficiais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {/* 1. Total Agendamentos */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Total de Agendamentos</p>
            <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
              {totalAgendamentos}
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">Registros filtrados</p>
          </div>
          <div className="p-2 rounded-lg bg-orange-50 dark:bg-neutral-800 text-orange-600 dark:text-orange-400">
            <Calendar className="w-5 h-5" />
          </div>
        </div>

        {/* 2. Total Leads */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Leads Captados</p>
            <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
              {totalLeads}
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">Contatos ativos</p>
          </div>
          <div className="p-2 rounded-lg bg-blue-50 dark:bg-neutral-800 text-blue-600 dark:text-blue-400">
            <Users className="w-5 h-5" />
          </div>
        </div>

        {/* 3. Vagas Preenchidas */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Vagas Preenchidas</p>
            <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
              {vagasPreenchidas}
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
              De {capacidadeTotalSlots} vagas totais
            </p>
          </div>
          <div className="p-2 rounded-lg bg-amber-50 dark:bg-neutral-800 text-amber-600 dark:text-amber-400">
            <CheckCircle className="w-5 h-5" />
          </div>
        </div>

        {/* 4. Taxa de Ocupação */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Taxa de Ocupação</p>
            <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
              {taxaOcupacao}%
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">Lotação dos horários</p>
          </div>
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-neutral-800 text-emerald-600 dark:text-emerald-400">
            <Percent className="w-5 h-5" />
          </div>
        </div>

        {/* 5. Atendimentos Realizados */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Atendimentos Realizados</p>
            <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
              {atendimentosRealizados}
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">Sessões concluídas</p>
          </div>
          <div className="p-2 rounded-lg bg-indigo-50 dark:bg-neutral-800 text-indigo-600 dark:text-indigo-400">
            <CheckCircle className="w-5 h-5" />
          </div>
        </div>

        {/* 6. Cancelamentos (Página Pública + Operador + CRM) */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Cancelamentos</p>
            <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1 font-mono tabular-nums">
              {cancelamentos}
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
              {cancelamentos > 0
                ? `${cancelamentosCliente} cliente · ${cancelamentosOperador} operador/CRM`
                : 'Público, operador e CRM'}
            </p>
          </div>
          <div className="p-2 rounded-lg bg-rose-50 dark:bg-neutral-800 text-rose-600 dark:text-rose-400">
            <XCircle className="w-5 h-5" />
          </div>
        </div>

        {/* 7. Não comparecimentos (No-show) */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Não Comparecimentos</p>
            <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
              {noShows}
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">Ausências registradas</p>
          </div>
          <div className="p-2 rounded-lg bg-yellow-50 dark:bg-neutral-800 text-yellow-600 dark:text-yellow-400">
            <AlertCircle className="w-5 h-5" />
          </div>
        </div>

        {/* 8. Vendas Conquistadas (Matrículas pagas em destaque + Parcelas + Outros = Total) */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm transition-colors self-start">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                Vendas Conquistadas
              </p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 font-mono tabular-nums truncate">
                {formatarMoedaBRL(resumoVendas.matriculaTotal)}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-neutral-800 text-emerald-600 dark:text-emerald-400 shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <button
            type="button"
            onClick={() => setVendasExpandido((prev) => !prev)}
            aria-expanded={vendasExpandido}
            title={vendasExpandido ? 'Recolher detalhes' : 'Expandir detalhes'}
            className="mt-1 w-full flex items-center justify-between gap-1 text-left group cursor-pointer"
          >
            <span className="text-[11px] font-medium text-emerald-600/80 dark:text-emerald-400/80 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors">
              Matrículas pagas
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-200 transition-transform duration-200 shrink-0 ${
                vendasExpandido ? 'rotate-180' : ''
              }`}
            />
          </button>
          {vendasExpandido && (
            <div className="mt-2 pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              <div className="flex items-center justify-between gap-2">
                <span>Parcelas</span>
                <span className="font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                  {formatarMoedaBRL(resumoVendas.parceladoTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Materiais / Outros</span>
                <span className="font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                  {formatarMoedaBRL(resumoVendas.outrosCustosTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-neutral-100 dark:border-neutral-800 font-semibold text-neutral-800 dark:text-neutral-100">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {formatarMoedaBRL(resumoVendas.totalAcumulado)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 9. Taxa de Conversão Comercial (Atendimentos realizados + Leads prospectados) */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm transition-colors self-start">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                Taxa de Conversão Comercial
              </p>
              <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
                {taxaConversaoAtendimentos}%
              </p>
            </div>
            <div className="p-2 rounded-lg bg-orange-50 dark:bg-neutral-800 text-orange-600 dark:text-orange-400 shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConversaoExpandida((prev) => !prev)}
            aria-expanded={conversaoExpandida}
            title={conversaoExpandida ? 'Recolher detalhes' : 'Expandir detalhes'}
            className="mt-1 w-full flex items-center justify-between gap-1 text-left group cursor-pointer"
          >
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400 group-hover:text-neutral-700 dark:group-hover:text-neutral-200 transition-colors truncate">
              Atendimento ➔ Venda ({totalGanhas}/{atendimentosRealizados})
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-200 transition-transform duration-200 shrink-0 ${
                conversaoExpandida ? 'rotate-180' : ''
              }`}
            />
          </button>
          {conversaoExpandida && (
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              Leads prospectados:{' '}
              <span className="font-mono tabular-nums font-semibold text-neutral-600 dark:text-neutral-300">
                {taxaConversaoLeads}%
              </span>{' '}
              ({totalGanhas}/{totalOportunidadesCrm})
            </p>
          )}
        </div>

        {/* 10. Clientes Convertidos */}
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-start justify-between shadow-sm transition-colors">
          <div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Clientes Convertidos</p>
            <p className="text-2xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
              {totalClientes}
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">Leads com venda fechada</p>
          </div>
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-neutral-800 text-emerald-600 dark:text-emerald-400">
            <Award className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Detalhamento de Vendas: Matrícula Paga + Valor Parcelado + Outros Custos = Total Acumulado */}
      <div className="p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm transition-colors">
        <button
          type="button"
          onClick={() => setDetalhamentoVendasExpandido((prev) => !prev)}
          aria-expanded={detalhamentoVendasExpandido}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left group cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              Detalhamento de Vendas (Etapa Ganho)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
              Matrícula + Total de Parcelas + Outros Custos
            </span>
            <ChevronDown
              className={`w-4 h-4 text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-200 transition-transform duration-200 shrink-0 ${
                detalhamentoVendasExpandido ? 'rotate-180' : ''
              }`}
            />
          </div>
        </button>

        {detalhamentoVendasExpandido && (
          <div className="mt-3 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Matrícula Paga */}
          <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Matrícula Paga
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
              {formatarMoedaBRL(resumoVendas.matriculaTotal)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {resumoVendas.quantidade === 0
                ? 'Nenhuma venda fechada no filtro'
                : resumoVendas.matriculasPagasCount > 0
                  ? `${resumoVendas.matriculasPagasCount} paga${resumoVendas.matriculasPagasCount !== 1 ? 's' : ''}${
                      resumoVendas.matriculasIsentasCount > 0
                        ? ` · ${resumoVendas.matriculasIsentasCount} isenta${resumoVendas.matriculasIsentasCount !== 1 ? 's' : ''}`
                        : ''
                    }`
                  : `${resumoVendas.matriculasIsentasCount} venda${resumoVendas.matriculasIsentasCount !== 1 ? 's' : ''} isenta${resumoVendas.matriculasIsentasCount !== 1 ? 's' : ''} de matrícula`}
            </p>
          </div>

          {/* Valor Parcelado */}
          <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Valor Parcelado
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
              {formatarMoedaBRL(resumoVendas.parceladoTotal)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Soma das mensalidades / parcelas das vendas fechadas
            </p>
          </div>

          {/* Outros Custos */}
          <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Outros Custos
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
              {formatarMoedaBRL(resumoVendas.outrosCustosTotal)}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate" title={
              resumoVendas.outrosDetalhes.map(d => `${d.nome}: ${formatarMoedaBRL(d.valor)}`).join(' · ')
            }>
              {resumoVendas.outrosDetalhes.length > 0
                ? `${resumoVendas.outrosCustosPagos > 0 ? `Pago: ${formatarMoedaBRL(resumoVendas.outrosCustosPagos)} · ` : ''}${resumoVendas.outrosDetalhes
                    .map((d) => `${d.nome}: ${formatarMoedaBRL(d.valor)}`)
                    .join(' · ')}`
                : 'Material, certificação e taxas extras'}
            </p>
          </div>

          {/* Valor Total Acumulado */}
          <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              Valor Total Acumulado
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatarMoedaBRL(resumoVendas.totalAcumulado)}
            </p>
            <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
              {resumoVendas.quantidade} venda{resumoVendas.quantidade !== 1 ? 's' : ''} conquistada{resumoVendas.quantidade !== 1 ? 's' : ''} (matrícula + parcelas + extras)
            </p>
          </div>
        </div>

        {(resumoVendas.totalRecebidoAgora > 0 || resumoVendas.pagamentosPorForma.length > 0) && (
          <div className="pt-2.5 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-400">
            <div>
              <span className="font-medium text-neutral-700 dark:text-neutral-300">
                Recebido no ato:
              </span>{' '}
              <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                {formatarMoedaBRL(resumoVendas.totalRecebidoAgora)}
              </span>
            </div>
            {resumoVendas.pagamentosPorForma.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums">
                {resumoVendas.pagamentosPorForma.map((pg) => (
                  <span key={pg.forma} className="text-neutral-600 dark:text-neutral-300">
                    {FORMA_PAGAMENTO_LABELS[pg.forma]}: <strong>{formatarMoedaBRL(pg.valor)}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
          </div>
        )}
      </div>

      {/* Card de Metas (Todas — layout horizontal compacto, sincronizado automaticamente) */}
      <div className="px-5 py-3.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm transition-colors">
        <button
          type="button"
          onClick={() => setMetasExpandido((prev) => !prev)}
          aria-expanded={metasExpandido}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left group cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-orange-600 dark:text-orange-400" />
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              Metas ({metasResumo.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="hidden sm:flex items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-600" />
                ≥15% acima
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                Batida (100–114%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-600" />
                Não batida
              </span>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-200 transition-transform duration-200 shrink-0 ${
                metasExpandido ? 'rotate-180' : ''
              }`}
            />
          </div>
        </button>

        {metasExpandido && (
          <div className="mt-3 space-y-2.5">
            {metasResumo.length === 0 ? (
              <p className="text-xs text-neutral-400 dark:text-neutral-500 py-3 text-center">
                Nenhuma meta cadastrada ainda. Crie metas na aba Metas para acompanhar aqui automaticamente.
              </p>
            ) : (
              <>
                {/* Metas de Evento — cada meta em uma faixa horizontal com indicadores lado a lado */}
                {metasResumo
                  .filter((item) => item.isEvento)
                  .map((item) => {
                    if (!item.isEvento) return null;
                    const st = getMetaStatusStyle(item.pctGeral);
                    return (
                      <div
                        key={item.meta.id_meta}
                        className="p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 flex flex-col lg:flex-row lg:items-center gap-2.5"
                      >
                        <div className="lg:w-56 shrink-0 flex items-center justify-between lg:justify-start gap-2.5 px-1">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-neutral-900 dark:text-white truncate" title={item.meta.titulo}>
                              {item.meta.titulo}
                            </p>
                            <p className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
                              {item.responsavelNome}
                              {item.meta.periodo ? ` · ${item.meta.periodo}` : ''}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono tabular-nums shrink-0 ${st.badge}`}
                            title={st.label}
                          >
                            {item.pctGeral}%
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1 min-w-0">
                          {item.itens.map((sub) => {
                            const subSt = getMetaStatusStyle(sub.pct);
                            return (
                              <div
                                key={sub.label}
                                className={`px-3 py-2 rounded-lg border space-y-1 min-w-0 ${subSt.card}`}
                              >
                                <div className="flex items-center justify-between gap-1.5 text-[11px]">
                                  <span className="font-semibold text-neutral-700 dark:text-neutral-200 truncate">
                                    {sub.label}
                                  </span>
                                  <span className="font-mono tabular-nums text-neutral-800 dark:text-neutral-100 shrink-0">
                                    <strong>{sub.atualTexto}</strong>
                                    <span className="text-neutral-400">/{sub.alvoTexto}</span>{' '}
                                    <span className={`font-bold ${subSt.text}`}>({sub.pct}%)</span>
                                  </span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-white/80 dark:bg-neutral-800 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${subSt.bar}`}
                                    style={{ width: `${Math.min(100, Math.max(0, sub.pct))}%` }}
                                  />
                                </div>
                                {sub.extra && (
                                  <p className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono truncate" title={sub.extra}>
                                    {sub.extra}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                {/* Metas Gerais (Financeira, Numérica, Manual) — lado a lado na horizontal */}
                {metasResumo.some((item) => !item.isEvento) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                    {metasResumo
                      .filter((item) => !item.isEvento)
                      .map((item) => {
                        if (item.isEvento) return null;
                        const st = getMetaStatusStyle(item.pctGeral);
                        return (
                          <div
                            key={item.meta.id_meta}
                            className={`px-3 py-2.5 rounded-xl border space-y-1.5 min-w-0 transition-colors ${st.card}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-neutral-900 dark:text-white truncate" title={item.meta.titulo}>
                                  {item.meta.titulo}
                                </p>
                                <p className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
                                  {item.responsavelNome}
                                  {item.meta.periodo ? ` · ${item.meta.periodo}` : ''}
                                </p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono tabular-nums shrink-0 ${st.badge}`}
                              >
                                {item.pctGeral}%
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-white/80 dark:bg-neutral-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${st.bar}`}
                                style={{ width: `${Math.min(100, Math.max(0, item.pctGeral))}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between text-[10px] gap-2">
                              <span className={`font-semibold truncate ${st.text}`}>{st.label}</span>
                              <span className="font-mono tabular-nums text-neutral-700 dark:text-neutral-200 shrink-0">
                                <strong>{item.atualTexto}</strong>
                                <span className="text-neutral-400"> / {item.alvoTexto}</span>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Gráficos e Distribuições Visuais */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Gráfico 1: Agendamentos por Horário */}
        <div className="p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm transition-colors">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-orange-500" />
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-200">
                Distribuição de Agendamentos por Horário
              </h3>
            </div>
            <span className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">
              Capacidade real por horário
            </span>
          </div>

          <div className="space-y-3 pt-2">
            {agendamentosPorHorario.length === 0 ? (
              <p className="text-xs text-neutral-400 dark:text-neutral-500 py-6 text-center">Nenhum agendamento para o filtro selecionado.</p>
            ) : (
              agendamentosPorHorario.map(([hora, counts]) => {
                const capReal = Math.max(1, capacidadePorHora.get(hora) || counts.ativos || 1);
                const qtdBarra = statusFiltro === 'CANCELADO' ? counts.cancelados : counts.ativos;
                const perc = Math.min(100, Math.round((qtdBarra / capReal) * 100));
                return (
                  <div key={hora} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-mono font-medium text-neutral-800 dark:text-neutral-300">{hora}</span>
                      <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400 text-right">
                        {statusFiltro === 'CANCELADO' ? (
                          `${counts.cancelados} cancelado${counts.cancelados !== 1 ? 's' : ''}`
                        ) : (
                          <>
                            {counts.ativos}/{capReal} ativo{counts.ativos !== 1 ? 's' : ''} ({perc}% ocupado)
                            {counts.cancelados > 0 ? ` · ${counts.cancelados} canc.` : ''}
                          </>
                        )}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all rounded-full ${
                          statusFiltro === 'CANCELADO'
                            ? 'bg-rose-500'
                            : perc >= 100
                            ? 'bg-rose-500'
                            : perc >= 60
                            ? 'bg-orange-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${qtdBarra === 0 ? 0 : Math.max(8, perc)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Gráfico 2: Agendamentos por Dia */}
        <div className="p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm transition-colors">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-orange-500" />
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-200">
                Agendamentos por Data
              </h3>
            </div>
            <span className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">Datas ativas</span>
          </div>

          <div className="space-y-3 pt-2">
            {agendamentosPorDia.length === 0 ? (
              <p className="text-xs text-neutral-400 dark:text-neutral-500 py-6 text-center">Nenhum agendamento registrado.</p>
            ) : (
              agendamentosPorDia.map(([data, counts]) => {
                const qtdBarra = statusFiltro === 'CANCELADO' ? counts.cancelados : counts.ativos;
                return (
                  <div key={data} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-neutral-800 dark:text-neutral-300">{formatarDataBR(data)}</span>
                      <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400 text-right">
                        {statusFiltro === 'CANCELADO' ? (
                          `${counts.cancelados} cancelado${counts.cancelados !== 1 ? 's' : ''}`
                        ) : (
                          <>
                            {counts.ativos} ativo{counts.ativos !== 1 ? 's' : ''}
                            {counts.cancelados > 0 ? ` · ${counts.cancelados} cancelado${counts.cancelados !== 1 ? 's' : ''}` : ''}
                          </>
                        )}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          statusFiltro === 'CANCELADO' ? 'bg-rose-500' : 'bg-orange-500'
                        }`}
                        style={{ width: `${qtdBarra === 0 ? 0 : Math.min(100, Math.max(12, qtdBarra * 20))}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Gráfico 3: Funil de Leads por Etapa do CRM */}
      <div className="p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm transition-colors">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-orange-500" />
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-200">
              Funil Comercial — Oportunidades por Etapa do CRM
            </h3>
          </div>
          <span className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">
            {totalOportunidadesCrm} Oportunidades Totais
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
          {crmPorEtapa.map((item) => (
            <div
              key={item.etapa}
              className="p-3 bg-neutral-50 dark:bg-neutral-950/70 border border-neutral-200 dark:border-neutral-800 rounded-lg text-center"
            >
              <p className="text-[10px] font-semibold tracking-wider text-neutral-500 dark:text-neutral-400 uppercase truncate">
                {item.etapa}
              </p>
              <p className="text-xl font-bold text-neutral-900 dark:text-white mt-1 font-mono tabular-nums">
                {item.quantidade}
              </p>
              <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono mt-0.5 truncate font-medium">
                {formatarMoedaBRL(item.valor)}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
