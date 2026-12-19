import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { storage } from '../../services/storageService';
import {
  buildPublicEventPath,
  fetchEventProtocolsVault,
  isCloudActive
} from '../../services/driveSyncService';
import { getLoggedInUser } from '../../services/authService';
import { ProtocolVaultCard } from '../../types/api';
import {
  formatarDataBR,
  formatarTelefoneBR,
  normalizarDataIso,
  normalizarHoraHHMM
} from '../../utils/formatters';
import { downloadJsonFile } from '../../utils/protocol';
import {
  Search,
  Filter,
  Calendar,
  Clock,
  MapPin,
  Phone,
  Mail,
  Award,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Download,
  Upload,
  RefreshCw,
  ExternalLink,
  RotateCcw,
  FileJson,
  FileText,
  CheckCircle2,
  AlertCircle,
  X,
  Lock,
  Loader2,
  Eye,
  EyeOff,
  SlidersHorizontal,
  LayoutGrid,
  List
} from 'lucide-react';

type UnifiedCard = ProtocolVaultCard & {
  inMainDb: boolean;
  inLocalArchive: boolean;
  inCloudVault: boolean;
  missingDataInMainDb: boolean;
};

type DatePreset = 'TODAS' | 'HOJE' | '7_DIAS' | 'MES_ATUAL' | 'PROXIMOS';
type SortMode = 'CRIADO_DESC' | 'DATA_DESC' | 'DATA_ASC' | 'NOME_ASC' | 'PROTOCOLO_DESC';
type ViewMode = 'cards' | 'lista';

const PROTOCOLS_VIEW_MODE_KEY = 'agenda_ativa_protocols_view_mode';

function normalizeSearchText(value?: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatDateTimeBr(iso?: string): string {
  if (!iso) return '—';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

function getStatusClasses(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'CANCELADO') {
    return 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
  if (s === 'REALIZADO') {
    return 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
  }
  if (s === 'NO_SHOW') {
    return 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  }
  return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
}

function getStatusLabel(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'CANCELADO') return 'CANCELADO';
  if (s === 'REALIZADO') return 'REALIZADO';
  if (s === 'NO_SHOW') return 'NÃO COMPARECEU';
  return 'CONFIRMADO';
}

function extractCardsFromImportedJson(parsed: unknown): ProtocolVaultCard[] {
  if (!parsed) return [];
  if (Array.isArray(parsed)) {
    return parsed.filter((c): c is ProtocolVaultCard => Boolean(c && typeof c === 'object' && 'protocolo' in c));
  }
  if (typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.protocolos)) {
      return obj.protocolos.filter((c): c is ProtocolVaultCard => Boolean(c && typeof c === 'object' && 'protocolo' in c));
    }
    if (Array.isArray(obj.cards)) {
      return obj.cards.filter((c): c is ProtocolVaultCard => Boolean(c && typeof c === 'object' && 'protocolo' in c));
    }
    if ('protocolo' in obj && typeof obj.protocolo === 'string') {
      return [obj as unknown as ProtocolVaultCard];
    }
  }
  return [];
}

export const InternalPublicPageView: React.FC = () => {
  const [refreshKey, setRefreshKey] = useState(0);
  const [cloudCards, setCloudCards] = useState<ProtocolVaultCard[]>([]);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [showCloudAuthBox, setShowCloudAuthBox] = useState(false);
  const [cloudPassword, setCloudPassword] = useState(() => getLoggedInUser()?.senha || '');
  const [cloudEmail, setCloudEmail] = useState(() => getLoggedInUser()?.email || '');
  const [showPwd, setShowPwd] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro' | 'info'; texto: string } | null>(null);

  // Pesquisa e filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [eventoFilter, setEventoFilter] = useState('TODOS');
  const [statusFilter, setStatusFilter] = useState('TODOS');
  const [localFilter, setLocalFilter] = useState('TODOS');
  const [datePreset, setDatePreset] = useState<DatePreset>('TODAS');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timeFilter, setTimeFilter] = useState('TODOS');
  const [onlyPendingOrBackup, setOnlyPendingOrBackup] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('CRIADO_DESC');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(PROTOCOLS_VIEW_MODE_KEY);
      return saved === 'lista' ? 'lista' : 'cards';
    } catch {
      return 'cards';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(PROTOCOLS_VIEW_MODE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  // Acordeões & ações por card
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copiedExternalLink, setCopiedExternalLink] = useState(false);
  const [confirmRestoreProtocol, setConfirmRestoreProtocol] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const cloudEnabled = isCloudActive();
  const db = storage.getDatabase();

  useEffect(() => {
    const unsub = storage.subscribe(() => setRefreshKey(k => k + 1));
    return unsub;
  }, []);

  const allCards: UnifiedCard[] = useMemo(() => {
    return storage.getUnifiedInternalProtocolCards(cloudCards);
  }, [cloudCards, db.agendamentos, db.leads, db.respostas, db.eventos, db.campos_formulario, refreshKey]);

  const applyDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const today = getTodayIso();
    if (preset === 'TODAS') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'HOJE') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7_DIAS') {
      setDateFrom(addDaysIso(today, -6));
      setDateTo(today);
    } else if (preset === 'MES_ATUAL') {
      const [y, m] = today.split('-');
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      setDateFrom(`${y}-${m}-01`);
      setDateTo(`${y}-${m}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'PROXIMOS') {
      setDateFrom(today);
      setDateTo('');
    }
  };

  // Opções dinâmicas de filtro (eventos do sistema + eventos só existentes em cards salvos)
  const eventoOptions = useMemo(() => {
    const map = new Map<string, { value: string; label: string }>();
    for (const ev of db.eventos) {
      map.set(ev.id_evento, { value: ev.id_evento, label: ev.nome });
    }
    for (const c of allCards) {
      const key = c.id_evento || c.evento_nome;
      if (key && !map.has(key)) {
        map.set(key, { value: key, label: c.evento_nome || key });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [db.eventos, allCards]);

  const localOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of allCards) {
      const loc = String(c.dados_cliente?.local || '').trim();
      if (loc) set.add(loc);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [allCards]);

  const timeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of allCards) {
      const hhmm = normalizarHoraHHMM(c.hora_inicio) || String(c.hora_inicio || '').trim();
      if (hhmm) set.add(hhmm);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allCards]);

  // Monta lista completa de perguntas para um card (combinando campos ativos do evento + respostas salvas)
  const buildCardFullQuestions = useCallback(
    (card: UnifiedCard) => {
      const activeCampos = db.campos_formulario
        .filter(c => c.id_evento === card.id_evento && c.ativo)
        .sort((a, b) => a.ordem - b.ordem);
      const savedList = card.respostas || [];
      const seenIds = new Set<string>();
      const seenLabels = new Set<string>();
      const rows: Array<{ id: string; label: string; valor: string; obrigatorio?: boolean }> = [];

      for (const c of activeCampos) {
        seenIds.add(c.id_campo);
        const cleanLabel = String(c.label || c.nome_campo || '').replace(/\s*\*+\s*$/, '').trim();
        seenLabels.add(normalizeSearchText(cleanLabel));
        const match = savedList.find(
          r =>
            r.id_campo === c.id_campo ||
            normalizeSearchText(r.label) === normalizeSearchText(cleanLabel)
        );
        rows.push({
          id: c.id_campo,
          label: cleanLabel || c.id_campo,
          valor: String(match?.valor || '').trim(),
          obrigatorio: c.obrigatorio
        });
      }

      for (const r of savedList) {
        const cleanLabel = String(r.label || r.id_campo || '').replace(/\s*\*+\s*$/, '').trim();
        if (seenIds.has(r.id_campo) || (cleanLabel && seenLabels.has(normalizeSearchText(cleanLabel)))) {
          continue;
        }
        seenIds.add(r.id_campo);
        rows.push({
          id: r.id_campo || cleanLabel,
          label: cleanLabel || r.id_campo,
          valor: String(r.valor || '').trim()
        });
      }

      return rows;
    },
    [db.campos_formulario]
  );

  const cardHasBlankQuestions = useCallback(
    (card: UnifiedCard) => {
      const qs = buildCardFullQuestions(card);
      if (qs.some(q => !q.valor)) return true;
      if (!String(card.dados_cliente?.nome || '').trim()) return true;
      return false;
    },
    [buildCardFullQuestions]
  );

  const filteredCards = useMemo(() => {
    const q = normalizeSearchText(searchTerm);
    const qDigits = searchTerm.replace(/\D/g, '');

    const list = allCards.filter(card => {
      if (eventoFilter !== 'TODOS') {
        const matchEv = card.id_evento === eventoFilter || card.evento_nome === eventoFilter;
        if (!matchEv) return false;
      }

      if (statusFilter !== 'TODOS') {
        if (String(card.status || 'CONFIRMADO').toUpperCase() !== statusFilter) return false;
      }

      if (localFilter !== 'TODOS') {
        if (String(card.dados_cliente?.local || '').trim() !== localFilter) return false;
      }

      const dataIso = normalizarDataIso(card.data_agendamento) || String(card.data_agendamento || '');
      if (dateFrom && dataIso && dataIso < dateFrom) return false;
      if (dateTo && dataIso && dataIso > dateTo) return false;

      if (timeFilter !== 'TODOS') {
        const hhmm = normalizarHoraHHMM(card.hora_inicio) || String(card.hora_inicio || '').trim();
        if (hhmm !== timeFilter) return false;
      }

      if (onlyPendingOrBackup) {
        const needsAttention = !card.inMainDb || card.missingDataInMainDb || cardHasBlankQuestions(card);
        if (!needsAttention) return false;
      }

      if (q) {
        const dataBr = dataIso ? formatarDataBR(dataIso) : '';
        const criadoBr = formatDateTimeBr(card.criado_em);
        const respsText = (card.respostas || []).map(r => `${r.label} ${r.valor}`).join(' ');
        const haystack = normalizeSearchText(
          [
            card.protocolo,
            card.evento_nome,
            card.slug_evento,
            card.dados_cliente?.nome,
            card.dados_cliente?.email,
            card.dados_cliente?.local,
            card.dados_cliente?.aluno_ganhador,
            dataIso,
            dataBr,
            criadoBr,
            card.hora_inicio,
            respsText
          ].join(' ')
        );
        const phoneDigits = String(card.dados_cliente?.whatsapp || '').replace(/\D/g, '');
        const textMatches = haystack.includes(q);
        const phoneMatches = qDigits.length >= 3 && phoneDigits.includes(qDigits);
        if (!textMatches && !phoneMatches) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (sortMode === 'DATA_DESC') {
        const ka = `${normalizarDataIso(a.data_agendamento) || ''} ${normalizarHoraHHMM(a.hora_inicio) || ''}`;
        const kb = `${normalizarDataIso(b.data_agendamento) || ''} ${normalizarHoraHHMM(b.hora_inicio) || ''}`;
        return kb.localeCompare(ka);
      }
      if (sortMode === 'DATA_ASC') {
        const ka = `${normalizarDataIso(a.data_agendamento) || ''} ${normalizarHoraHHMM(a.hora_inicio) || ''}`;
        const kb = `${normalizarDataIso(b.data_agendamento) || ''} ${normalizarHoraHHMM(b.hora_inicio) || ''}`;
        return ka.localeCompare(kb);
      }
      if (sortMode === 'NOME_ASC') {
        return String(a.dados_cliente?.nome || '').localeCompare(String(b.dados_cliente?.nome || ''), 'pt-BR');
      }
      if (sortMode === 'PROTOCOLO_DESC') {
        return String(b.protocolo || '').localeCompare(String(a.protocolo || ''), 'pt-BR');
      }
      return String(b.criado_em || b.data_agendamento || '').localeCompare(
        String(a.criado_em || a.data_agendamento || '')
      );
    });

    return list;
  }, [
    allCards,
    searchTerm,
    eventoFilter,
    statusFilter,
    localFilter,
    dateFrom,
    dateTo,
    timeFilter,
    onlyPendingOrBackup,
    sortMode,
    cardHasBlankQuestions
  ]);

  // Métricas rápidas
  const stats = useMemo(() => {
    let ativos = 0;
    let cancelados = 0;
    let pendentesOuBackup = 0;
    for (const c of allCards) {
      const s = String(c.status || 'CONFIRMADO').toUpperCase();
      if (s === 'CANCELADO' || s === 'NO_SHOW') cancelados += 1;
      else ativos += 1;
      if (!c.inMainDb || c.missingDataInMainDb || cardHasBlankQuestions(c)) {
        pendentesOuBackup += 1;
      }
    }
    return {
      total: allCards.length,
      ativos,
      cancelados,
      pendentesOuBackup
    };
  }, [allCards, cardHasBlankQuestions]);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    eventoFilter !== 'TODOS' ||
    statusFilter !== 'TODOS' ||
    localFilter !== 'TODOS' ||
    timeFilter !== 'TODOS' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    onlyPendingOrBackup;

  const clearFilters = () => {
    setSearchTerm('');
    setEventoFilter('TODOS');
    setStatusFilter('TODOS');
    setLocalFilter('TODOS');
    setTimeFilter('TODOS');
    setDatePreset('TODAS');
    setDateFrom('');
    setDateTo('');
    setOnlyPendingOrBackup(false);
  };

  const allExpanded =
    filteredCards.length > 0 && filteredCards.every(c => Boolean(expandedMap[c.protocolo]));

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedMap({});
    } else {
      const next: Record<string, boolean> = {};
      for (const c of filteredCards) next[c.protocolo] = true;
      setExpandedMap(next);
    }
  };

  const handleCopyText = (key: string, text: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(cur => (cur === key ? null : cur)), 1800);
  };

  const externalPublicPath = useMemo(() => {
    const selectedEv = db.eventos.find(e => e.id_evento === eventoFilter);
    const targetEv = selectedEv || db.eventos[0];
    return buildPublicEventPath(targetEv?.slug, undefined, targetEv?.fase_atual);
  }, [db.eventos, eventoFilter]);

  const handleCopyExternalLink = () => {
    const fullUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${externalPublicPath}`
        : externalPublicPath;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(fullUrl).catch(() => {});
    }
    setCopiedExternalLink(true);
    setTimeout(() => setCopiedExternalLink(false), 1800);
  };

  const handleSyncCloud = async (explicitPassword?: string) => {
    setFeedback(null);
    setSyncingCloud(true);
    try {
      // 1. Sempre atualiza os agendamentos/respostas do Google Sheets primeiro
      if (cloudEnabled) {
        try {
          await storage.pullFromCloud(true);
        } catch {
          // continua mesmo se falhar o pull geral
        }
      }

      const pwd = (explicitPassword !== undefined ? explicitPassword : cloudPassword).trim();
      if (!cloudEnabled) {
        setRefreshKey(k => k + 1);
        setFeedback({
          tipo: 'info',
          texto: 'Google Sheets/Drive não está conectado. Exibindo todos os cards salvos localmente no sistema.'
        });
        return;
      }

      if (!pwd) {
        setShowCloudAuthBox(true);
        setRefreshKey(k => k + 1);
        setFeedback({
          tipo: 'info',
          texto: 'Dados do Google Sheets atualizados. Para também puxar o cofre JSON extra do Drive, informe sua senha de admin abaixo.'
        });
        return;
      }

      const res = await fetchEventProtocolsVault({
        adminPassword: pwd,
        adminEmail: cloudEmail.trim() || undefined
      });
      const fetched: ProtocolVaultCard[] = Array.isArray(res.vault?.protocolos) ? res.vault.protocolos : [];
      setCloudCards(fetched);
      if (fetched.length > 0) {
        storage.archiveProtocolCards(fetched);
      }
      setShowCloudAuthBox(false);
      setRefreshKey(k => k + 1);
      setFeedback({
        tipo: 'sucesso',
        texto: `Sincronização concluída! ${fetched.length} card(s) carregado(s) do cofre JSON na nuvem e salvos na página interna.`
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      const isAuthErr = /senha|credencia|autoriz|permiss/i.test(msg);
      if (isAuthErr) {
        setShowCloudAuthBox(true);
      }
      setRefreshKey(k => k + 1);
      setFeedback({
        tipo: isAuthErr ? 'erro' : 'info',
        texto: isAuthErr
          ? `Senha não aceita para o cofre JSON da nuvem (${msg}). Os cards do Google Sheets continuam disponíveis abaixo.`
          : 'Cards do sistema/Google Sheets atualizados. O cofre JSON extra do Drive ainda não respondeu (caso não tenha republicado o Apps Script, todos os protocolos continuam salvos aqui localmente).'
      });
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleExportFilteredJson = () => {
    const today = getTodayIso();
    const selectedEv = db.eventos.find(e => e.id_evento === eventoFilter);
    const slugPart = selectedEv?.slug ? selectedEv.slug : 'todos_eventos';
    downloadJsonFile(`protocolos_${slugPart}_${today}.json`, {
      exportado_em: new Date().toISOString(),
      total: filteredCards.length,
      filtro_evento: selectedEv?.nome || 'Todos os eventos',
      protocolos: filteredCards.map(
        ({ inMainDb: _a, inLocalArchive: _b, inCloudVault: _c, missingDataInMainDb: _d, ...raw }) => raw
      )
    });
    setFeedback({
      tipo: 'sucesso',
      texto: `${filteredCards.length} card(s) de protocolo exportado(s) em JSON.`
    });
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const cards = extractCardsFromImportedJson(parsed);
        if (cards.length === 0) {
          setFeedback({
            tipo: 'erro',
            texto: 'Nenhum card de protocolo válido encontrado neste arquivo JSON.'
          });
          return;
        }
        storage.archiveProtocolCards(cards);
        setRefreshKey(k => k + 1);
        setFeedback({
          tipo: 'sucesso',
          texto: `${cards.length} card(s) importado(s) e salvo(s) na Página Pública Interna.`
        });
      } catch {
        setFeedback({
          tipo: 'erro',
          texto: 'Arquivo JSON inválido. Verifique se o arquivo foi exportado pelo sistema.'
        });
      }
    };
    reader.readAsText(file);
  };

  const handleRestoreCard = (card: UnifiedCard) => {
    try {
      const out = storage.restoreBookingFromProtocolCard(card);
      setConfirmRestoreProtocol(null);
      setRefreshKey(k => k + 1);
      setFeedback({
        tipo: 'sucesso',
        texto:
          out.action === 'created'
            ? `Protocolo ${out.protocolo} recadastrado no sistema (Lead, Agendamento, Respostas e CRM).`
            : `Protocolo ${out.protocolo} atualizado/completado com os dados salvos no card.`
      });
    } catch (err) {
      setConfirmRestoreProtocol(null);
      setFeedback({
        tipo: 'erro',
        texto: err instanceof Error ? err.message : 'Erro ao restaurar protocolo.'
      });
    }
  };

  const buildPlainSummary = (card: UnifiedCard) => {
    const qs = buildCardFullQuestions(card);
    const lines = [
      `PROTOCOLO: ${card.protocolo}`,
      `EVENTO: ${card.evento_nome}`,
      `DATA: ${formatarDataBR(card.data_agendamento)} às ${normalizarHoraHHMM(card.hora_inicio) || card.hora_inicio}`,
      `STATUS: ${getStatusLabel(card.status)}`,
      `NOME: ${card.dados_cliente?.nome || 'Em branco'}`,
      `WHATSAPP: ${card.dados_cliente?.whatsapp ? formatarTelefoneBR(card.dados_cliente.whatsapp) : 'Em branco'}`
    ];
    if (card.dados_cliente?.email) lines.push(`E-MAIL: ${card.dados_cliente.email}`);
    if (card.dados_cliente?.local) lines.push(`ESCOLA / LOCAL: ${card.dados_cliente.local}`);
    if (card.dados_cliente?.aluno_ganhador) lines.push(`ALUNO: ${card.dados_cliente.aluno_ganhador}`);
    if (qs.length > 0) {
      lines.push('', 'RESPOSTAS DO FORMULÁRIO:');
      for (const q of qs) {
        lines.push(`- ${q.label}: ${q.valor || 'Em branco'}`);
      }
    }
    return lines.join('\n');
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho / Separação clara: Interna vs Externa */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-orange-100 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300 text-[11px] font-semibold">
              <Lock className="w-3 h-3" />
              <span>Acesso Interno (Admin)</span>
            </span>
            <span className="text-xs text-neutral-400">·</span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              Todos os cards salvos automaticamente
            </span>
          </div>
          <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
            Central Interna de Protocolos
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-2xl">
            Esta é a versão interna da página pública com todos os cards de protocolos arquivados, pesquisa e filtros. A página pública externa enviada aos clientes continua limpa e sem pesquisas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyExternalLink}
            className="px-3 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-medium text-neutral-800 dark:text-neutral-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedExternalLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span>Link Externo Copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-neutral-500" />
                <span>Copiar Link Externo</span>
              </>
            )}
          </button>

          <a
            href={externalPublicPath}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-100 text-white dark:text-neutral-900 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Página Externa (Clientes)</span>
          </a>

          <button
            type="button"
            onClick={() => handleSyncCloud()}
            disabled={syncingCloud}
            className="px-3 py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-60 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {syncingCloud ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Sincronizar</span>
          </button>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            title="Importar backup de protocolos em JSON"
            className="px-3 py-2 bg-white dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importar JSON</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJsonFile}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleExportFilteredJson}
            disabled={filteredCards.length === 0}
            title="Baixar os cards filtrados em JSON"
            className="px-3 py-2 bg-white dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50 border border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar JSON ({filteredCards.length})</span>
          </button>
        </div>
      </div>

      {/* Barra opcional de senha para cofre JSON do Drive */}
      {showCloudAuthBox && (
        <div className="p-4 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl flex flex-col sm:flex-row sm:items-end gap-3 text-xs">
          <div className="flex-1 space-y-1">
            <label className="block font-semibold text-amber-900 dark:text-amber-200">
              E-mail do Admin (opcional)
            </label>
            <input
              type="email"
              value={cloudEmail}
              onChange={(e) => setCloudEmail(e.target.value)}
              placeholder="admin@empresa.com"
              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-amber-300 dark:border-amber-700 rounded-lg text-neutral-900 dark:text-white"
            />
          </div>
          <div className="flex-1 space-y-1">
            <label className="block font-semibold text-amber-900 dark:text-amber-200">
              Senha de Administrador (para cofre JSON no Drive)
            </label>
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                value={cloudPassword}
                onChange={(e) => setCloudPassword(e.target.value)}
                placeholder="Digite sua senha de admin..."
                className="w-full px-3 py-2 pr-9 bg-white dark:bg-neutral-900 border border-amber-300 dark:border-amber-700 rounded-lg text-neutral-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPwd(v => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
              >
                {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSyncCloud(cloudPassword)}
              disabled={syncingCloud || !cloudPassword.trim()}
              className="px-4 py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
            >
              Conectar Cofre
            </button>
            <button
              type="button"
              onClick={() => setShowCloudAuthBox(false)}
              className="p-2 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Feedback inline */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.tipo === 'sucesso'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : feedback.tipo === 'erro'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            {feedback.tipo === 'sucesso' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {feedback.texto}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Resumo numérico */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Protocolos Salvos
          </span>
          <p className="text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white mt-1">
            {stats.total}
          </p>
        </div>
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Confirmados / Realizados
          </span>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-1">
            {stats.ativos}
          </p>
        </div>
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
            Cancelados / Faltas
          </span>
          <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300 mt-1">
            {stats.cancelados}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOnlyPendingOrBackup(v => !v)}
          className={`text-left border rounded-2xl p-4 transition-colors cursor-pointer ${
            onlyPendingOrBackup
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700'
              : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:border-amber-300 dark:hover:border-amber-800'
          }`}
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Em Branco / Backup
          </span>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300 mt-1">
            {stats.pendentesOuBackup}
          </p>
        </button>
      </div>

      {/* Barra de Pesquisa e Filtros */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar por nome, protocolo (ex: AN10-0001/2026), evento, data (DD/MM/AAAA), aluno, turma ou WhatsApp..."
              className="w-full pl-10 pr-9 py-2.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-orange-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['TODAS', 'Todas'],
                ['HOJE', 'Hoje'],
                ['7_DIAS', '7 dias'],
                ['MES_ATUAL', 'Este mês'],
                ['PROXIMOS', 'Próximos']
              ] as Array<[DatePreset, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyDatePreset(key)}
                className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  datePreset === key
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
              Evento
            </label>
            <select
              value={eventoFilter}
              onChange={(e) => setEventoFilter(e.target.value)}
              className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
            >
              <option value="TODOS">Todos os eventos</option>
              {eventoOptions.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
              Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
            >
              <option value="TODOS">Todos</option>
              <option value="CONFIRMADO">Confirmado</option>
              <option value="REALIZADO">Realizado</option>
              <option value="NO_SHOW">Não compareceu</option>
              <option value="CANCELADO">Cancelado</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
              Escola / Local
            </label>
            <select
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
            >
              <option value="TODOS">Todos os locais</option>
              {localOptions.map(loc => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
              Data inicial
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setDatePreset('TODAS');
              }}
              className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
              Data final
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setDatePreset('TODAS');
              }}
              className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
              Horário
            </label>
            <select
              value={timeFilter}
              onChange={(e) => setTimeFilter(e.target.value)}
              className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
            >
              <option value="TODOS">Todos horários</option>
              {timeOptions.map(t => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-200">
              <Filter className="w-3.5 h-3.5 text-orange-500" />
              <span>
                Exibindo <strong className="font-mono">{filteredCards.length}</strong> de{' '}
                <strong className="font-mono">{allCards.length}</strong> protocolo(s)
              </span>
            </span>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyPendingOrBackup}
                onChange={(e) => setOnlyPendingOrBackup(e.target.checked)}
                className="accent-orange-600"
              />
              <span>Apenas com respostas em branco / backup</span>
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-orange-600 dark:text-orange-400 hover:underline font-medium cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-pressed={viewMode === 'cards'}
                title="Visualizar em cards"
                className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white dark:bg-neutral-950 text-orange-600 dark:text-orange-400 shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('lista')}
                aria-pressed={viewMode === 'lista'}
                title="Visualizar em lista"
                className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'lista'
                    ? 'bg-white dark:bg-neutral-950 text-orange-600 dark:text-orange-400 shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Lista</span>
              </button>
            </div>

            <div className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-neutral-400" />
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-lg text-xs text-neutral-700 dark:text-neutral-300"
              >
                <option value="CRIADO_DESC">Mais recentes (criação)</option>
                <option value="DATA_DESC">Data agendada (mais nova)</option>
                <option value="DATA_ASC">Data agendada (mais antiga)</option>
                <option value="NOME_ASC">Nome (A–Z)</option>
                <option value="PROTOCOLO_DESC">Protocolo (Z–A)</option>
              </select>
            </div>

            {filteredCards.length > 0 && (
              <button
                type="button"
                onClick={toggleExpandAll}
                className="px-2.5 py-1 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                {allExpanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Recolher respostas</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Expandir respostas</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lista de Cards de Protocolo (visual inspirado no comprovante público) */}
      {filteredCards.length === 0 ? (
        <div className="bg-white dark:bg-neutral-900 border border-dashed border-neutral-300 dark:border-neutral-700 rounded-2xl p-12 text-center space-y-2">
          <FileText className="w-10 h-10 text-neutral-300 dark:text-neutral-600 mx-auto" />
          <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-200">
            {allCards.length === 0
              ? 'Nenhum protocolo salvo ainda.'
              : 'Nenhum protocolo encontrado com esses filtros.'}
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {allCards.length === 0
              ? 'Assim que agendamentos forem feitos pela página pública ou sincronizados do Google Sheets, os cards aparecerão automaticamente aqui.'
              : 'Tente limpar os filtros ou pesquisar por outro nome, protocolo, evento ou data.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-2 px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold cursor-pointer"
            >
              Mostrar todos os protocolos
            </button>
          )}
        </div>
      ) : viewMode === 'lista' ? (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  <th className="py-3 px-4 whitespace-nowrap">Protocolo</th>
                  <th className="py-3 px-4 whitespace-nowrap">Participante</th>
                  <th className="py-3 px-4 whitespace-nowrap">Evento / Local</th>
                  <th className="py-3 px-4 whitespace-nowrap">Data / Horário</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Respostas</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredCards.map((card) => {
                  const isExpanded = Boolean(expandedMap[card.protocolo]);
                  const questions = buildCardFullQuestions(card);
                  const filledCount = questions.filter(q => Boolean(q.valor)).length;
                  const totalCount = questions.length;
                  const hasBlank = questions.some(q => !q.valor);
                  const dataBr = formatarDataBR(card.data_agendamento);
                  const horaIni = normalizarHoraHHMM(card.hora_inicio) || card.hora_inicio;
                  const horaFim = normalizarHoraHHMM(card.hora_fim) || card.hora_fim;
                  const needsRestore = !card.inMainDb || card.missingDataInMainDb;

                  return (
                    <React.Fragment key={card.protocolo}>
                      <tr className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/40 transition-colors align-top">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-orange-600 dark:text-orange-400">
                              {card.protocolo}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(`prot:${card.protocolo}`, card.protocolo)}
                              title="Copiar protocolo"
                              className="p-1 text-neutral-400 hover:text-neutral-800 dark:hover:text-white rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                            >
                              {copiedKey === `prot:${card.protocolo}` ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                          {!card.inMainDb ? (
                            <span className="mt-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              Somente no Backup
                            </span>
                          ) : card.missingDataInMainDb ? (
                            <span className="mt-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              Dados extras no Backup
                            </span>
                          ) : null}
                        </td>

                        <td className="py-3 px-4 min-w-[180px]">
                          <div className="font-semibold text-neutral-900 dark:text-white">
                            {card.dados_cliente?.nome || (
                              <span className="italic text-amber-600 dark:text-amber-400 font-normal">
                                Nome em branco
                              </span>
                            )}
                          </div>
                          {card.dados_cliente?.whatsapp && (
                            <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 mt-0.5">
                              {formatarTelefoneBR(card.dados_cliente.whatsapp)}
                            </div>
                          )}
                          {card.dados_cliente?.aluno_ganhador && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                              Aluno: {card.dados_cliente.aluno_ganhador}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 min-w-[170px]">
                          <div className="font-medium text-neutral-900 dark:text-white">
                            {card.evento_nome}
                          </div>
                          {card.dados_cliente?.local && (
                            <div className="text-[11px] text-orange-700 dark:text-orange-300 mt-0.5">
                              {card.dados_cliente.local}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums">
                          <div className="font-medium text-neutral-900 dark:text-white">{dataBr}</div>
                          <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {horaIni}
                            {horaFim ? ` às ${horaFim}` : ''}
                          </div>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wide ${getStatusClasses(card.status)}`}
                          >
                            {getStatusLabel(card.status)}
                          </span>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMap(prev => ({ ...prev, [card.protocolo]: !prev[card.protocolo] }))
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 font-medium text-[11px] transition-colors cursor-pointer"
                          >
                            {totalCount > 0 && (
                              <span
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                                  hasBlank
                                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                    : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                                }`}
                              >
                                {filledCount}/{totalCount}
                              </span>
                            )}
                            <span>{isExpanded ? 'Ocultar' : 'Detalhes'}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-neutral-400" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-neutral-400" />
                            )}
                          </button>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCopyText(`sum:${card.protocolo}`, buildPlainSummary(card))}
                              title="Copiar resumo"
                              className="p-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 cursor-pointer"
                            >
                              {copiedKey === `sum:${card.protocolo}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const safeFile = card.protocolo.replace(/[^a-zA-Z0-9_-]/g, '_');
                                const {
                                  inMainDb: _a,
                                  inLocalArchive: _b,
                                  inCloudVault: _c,
                                  missingDataInMainDb: _d,
                                  ...rawCard
                                } = card;
                                downloadJsonFile(`protocolo_${safeFile}.json`, rawCard);
                              }}
                              title="Baixar JSON"
                              className="p-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 cursor-pointer"
                            >
                              <FileJson className="w-3.5 h-3.5" />
                            </button>
                            {needsRestore && (
                              confirmRestoreProtocol === card.protocolo ? (
                                <div className="inline-flex items-center gap-1 bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 rounded-lg px-1.5 py-0.5 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() => handleRestoreCard(card)}
                                    className="px-1.5 py-0.5 bg-orange-600 hover:bg-orange-500 text-white rounded font-semibold cursor-pointer"
                                  >
                                    Sim
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRestoreProtocol(null)}
                                    className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                                  >
                                    Não
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRestoreProtocol(card.protocolo)}
                                  title={card.inMainDb ? 'Completar no Sistema' : 'Restaurar no Sistema'}
                                  className="px-2 py-1 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{card.inMainDb ? 'Completar' : 'Restaurar'}</span>
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-neutral-50/60 dark:bg-neutral-950/60">
                          <td colSpan={7} className="p-4 border-t border-neutral-100 dark:border-neutral-800">
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                                <span>
                                  Salvo em <strong className="font-mono text-neutral-700 dark:text-neutral-300">{formatDateTimeBr(card.criado_em)}</strong>
                                </span>
                                {card.inCloudVault && (
                                  <span className="px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 font-medium">
                                    Sheets + Cofre Drive
                                  </span>
                                )}
                              </div>

                              {card.status === 'CANCELADO' && card.motivo_cancelamento && (
                                <div className="px-3 py-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-[11px] text-rose-800 dark:text-rose-200">
                                  <strong>Motivo do cancelamento:</strong> {card.motivo_cancelamento}
                                </div>
                              )}

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                <div className="p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                                  <span className="block text-[10px] text-neutral-500">Nome Completo</span>
                                  <span className="font-semibold text-neutral-900 dark:text-white">
                                    {card.dados_cliente?.nome || 'Em branco'}
                                  </span>
                                </div>
                                <div className="p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                                  <span className="block text-[10px] text-neutral-500">WhatsApp</span>
                                  <span className="font-semibold font-mono text-neutral-900 dark:text-white">
                                    {card.dados_cliente?.whatsapp
                                      ? formatarTelefoneBR(card.dados_cliente.whatsapp)
                                      : 'Em branco'}
                                  </span>
                                </div>
                                <div className="p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                                  <span className="block text-[10px] text-neutral-500">E-mail</span>
                                  <span className="font-semibold text-neutral-900 dark:text-white wrap-break-word">
                                    {card.dados_cliente?.email || 'Em branco'}
                                  </span>
                                </div>
                                <div className="p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800">
                                  <span className="block text-[10px] text-neutral-500">Escola / Local</span>
                                  <span className="font-semibold text-neutral-900 dark:text-white">
                                    {card.dados_cliente?.local || 'Em branco'}
                                  </span>
                                </div>
                                {card.dados_cliente?.aluno_ganhador && (
                                  <div className="p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800 sm:col-span-2">
                                    <span className="block text-[10px] text-neutral-500">Aluno Ganhador / Premiado</span>
                                    <span className="font-semibold text-neutral-900 dark:text-white">
                                      {card.dados_cliente.aluno_ganhador}
                                    </span>
                                  </div>
                                )}
                              </div>

                              {questions.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                                    Perguntas do Evento
                                  </p>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {questions.map(q => (
                                      <div
                                        key={`${card.protocolo}-row-${q.id}`}
                                        className={`p-2 rounded-lg border ${
                                          q.valor
                                            ? 'bg-white dark:bg-neutral-900 border-neutral-200/70 dark:border-neutral-800'
                                            : 'bg-amber-50/40 dark:bg-amber-950/15 border-dashed border-amber-300 dark:border-amber-800/60'
                                        }`}
                                      >
                                        <span className="block text-[10px] text-neutral-500 dark:text-neutral-400">
                                          {q.label}
                                        </span>
                                        {q.valor ? (
                                          <span className="font-semibold text-neutral-900 dark:text-white wrap-break-word">
                                            {q.valor}
                                          </span>
                                        ) : (
                                          <span className="italic text-[11px] text-amber-700/80 dark:text-amber-400/80">
                                            Em branco — não preenchido
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredCards.map((card) => {
            const isExpanded = Boolean(expandedMap[card.protocolo]);
            const questions = buildCardFullQuestions(card);
            const filledCount = questions.filter(q => Boolean(q.valor)).length;
            const totalCount = questions.length;
            const hasBlank = questions.some(q => !q.valor);
            const dataBr = formatarDataBR(card.data_agendamento);
            const horaIni = normalizarHoraHHMM(card.hora_inicio) || card.hora_inicio;
            const horaFim = normalizarHoraHHMM(card.hora_fim) || card.hora_fim;
            const needsRestore = !card.inMainDb || card.missingDataInMainDb;

            return (
              <article
                key={card.protocolo}
                className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4 transition-colors"
              >
                <div className="space-y-3">
                  {/* Topo do card: Protocolo + Status + Origem */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-orange-600 dark:text-orange-400 tracking-tight">
                        {card.protocolo}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyText(`prot:${card.protocolo}`, card.protocolo)}
                        title="Copiar protocolo"
                        className="p-1 text-neutral-400 hover:text-neutral-800 dark:hover:text-white rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        {copiedKey === `prot:${card.protocolo}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {!card.inMainDb ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          Somente no Backup
                        </span>
                      ) : card.missingDataInMainDb ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          Dados extras no Backup
                        </span>
                      ) : card.inCloudVault ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                          Sheets + Cofre Drive
                        </span>
                      ) : null}
                    </div>

                    <span
                      className={`px-2.5 py-0.5 rounded-md border text-[10px] font-bold tracking-wide ${getStatusClasses(card.status)}`}
                    >
                      {getStatusLabel(card.status)}
                    </span>
                  </div>

                  {/* Evento + Data/Hora */}
                  <div>
                    <h3 className="text-base font-bold text-neutral-900 dark:text-white leading-snug">
                      {card.evento_nome}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400 mt-1 font-mono">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-orange-500" />
                        <span>{dataBr}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-orange-500" />
                        <span>
                          {horaIni}
                          {horaFim ? ` às ${horaFim}` : ''}
                        </span>
                      </span>
                      <span className="font-sans text-[11px] text-neutral-400">
                        Salvo em {formatDateTimeBr(card.criado_em)}
                      </span>
                    </div>
                  </div>

                  {/* Resumo principal do cliente */}
                  <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200/80 dark:border-neutral-800 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-neutral-900 dark:text-white text-sm">
                        {card.dados_cliente?.nome || (
                          <span className="italic text-amber-600 dark:text-amber-400 font-normal">
                            Nome em branco
                          </span>
                        )}
                      </span>
                      {card.dados_cliente?.whatsapp && (
                        <span className="inline-flex items-center gap-1 font-mono text-neutral-600 dark:text-neutral-300">
                          <Phone className="w-3 h-3 text-orange-500" />
                          {formatarTelefoneBR(card.dados_cliente.whatsapp)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-600 dark:text-neutral-400">
                      {card.dados_cliente?.email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3 h-3 text-blue-500" />
                          {card.dados_cliente.email}
                        </span>
                      )}
                      {card.dados_cliente?.local && (
                        <span className="inline-flex items-center gap-1 text-orange-700 dark:text-orange-300 font-medium">
                          <MapPin className="w-3 h-3 text-orange-500 shrink-0" />
                          {card.dados_cliente.local}
                        </span>
                      )}
                      {card.dados_cliente?.aluno_ganhador && (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                          <Award className="w-3 h-3 text-amber-500 shrink-0" />
                          Aluno: {card.dados_cliente.aluno_ganhador}
                        </span>
                      )}
                    </div>
                  </div>

                  {card.status === 'CANCELADO' && card.motivo_cancelamento && (
                    <div className="px-3 py-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-[11px] text-rose-800 dark:text-rose-200">
                      <strong>Motivo do cancelamento:</strong> {card.motivo_cancelamento}
                    </div>
                  )}

                  {/* Acordeão recolhido por padrão com TODAS as respostas */}
                  <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMap(prev => ({ ...prev, [card.protocolo]: !prev[card.protocolo] }))
                      }
                      className="w-full px-3.5 py-2.5 bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-950 dark:hover:bg-neutral-800/70 flex items-center justify-between gap-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <span>Ver todas as respostas do protocolo</span>
                        {totalCount > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                              hasBlank
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {filledCount}/{totalCount}
                          </span>
                        )}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-neutral-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-neutral-400" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="p-3.5 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200/70 dark:border-neutral-800">
                            <span className="block text-[10px] text-neutral-500">Nome Completo</span>
                            <span className="font-semibold text-neutral-900 dark:text-white">
                              {card.dados_cliente?.nome || 'Em branco'}
                            </span>
                          </div>
                          <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200/70 dark:border-neutral-800">
                            <span className="block text-[10px] text-neutral-500">WhatsApp</span>
                            <span className="font-semibold font-mono text-neutral-900 dark:text-white">
                              {card.dados_cliente?.whatsapp
                                ? formatarTelefoneBR(card.dados_cliente.whatsapp)
                                : 'Em branco'}
                            </span>
                          </div>
                          <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200/70 dark:border-neutral-800">
                            <span className="block text-[10px] text-neutral-500">E-mail</span>
                            <span className="font-semibold text-neutral-900 dark:text-white wrap-break-word">
                              {card.dados_cliente?.email || 'Em branco'}
                            </span>
                          </div>
                          <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200/70 dark:border-neutral-800">
                            <span className="block text-[10px] text-neutral-500">Escola / Local</span>
                            <span className="font-semibold text-neutral-900 dark:text-white">
                              {card.dados_cliente?.local || 'Em branco'}
                            </span>
                          </div>
                          {card.dados_cliente?.aluno_ganhador && (
                            <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200/70 dark:border-neutral-800 sm:col-span-2">
                              <span className="block text-[10px] text-neutral-500">Aluno Ganhador / Premiado</span>
                              <span className="font-semibold text-neutral-900 dark:text-white">
                                {card.dados_cliente.aluno_ganhador}
                              </span>
                            </div>
                          )}
                        </div>

                        {questions.length > 0 && (
                          <div className="space-y-1.5 pt-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                              Perguntas do Evento
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {questions.map(q => (
                                <div
                                  key={`${card.protocolo}-${q.id}`}
                                  className={`p-2 rounded-lg border ${
                                    q.valor
                                      ? 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200/70 dark:border-neutral-800'
                                      : 'bg-amber-50/40 dark:bg-amber-950/15 border-dashed border-amber-300 dark:border-amber-800/60'
                                  }`}
                                >
                                  <span className="block text-[10px] text-neutral-500 dark:text-neutral-400">
                                    {q.label}
                                  </span>
                                  {q.valor ? (
                                    <span className="font-semibold text-neutral-900 dark:text-white wrap-break-word">
                                      {q.valor}
                                    </span>
                                  ) : (
                                    <span className="italic text-[11px] text-amber-700/80 dark:text-amber-400/80">
                                      Em branco — não preenchido
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Rodapé de ações do card */}
                <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyText(`sum:${card.protocolo}`, buildPlainSummary(card))}
                      className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 rounded-lg font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === `sum:${card.protocolo}` ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span>Resumo copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copiar resumo</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const safeFile = card.protocolo.replace(/[^a-zA-Z0-9_-]/g, '_');
                        const {
                          inMainDb: _a,
                          inLocalArchive: _b,
                          inCloudVault: _c,
                          missingDataInMainDb: _d,
                          ...rawCard
                        } = card;
                        downloadJsonFile(`protocolo_${safeFile}.json`, rawCard);
                      }}
                      className="px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 rounded-lg font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FileJson className="w-3 h-3" />
                      <span>Baixar JSON</span>
                    </button>
                  </div>

                  {needsRestore && (
                    confirmRestoreProtocol === card.protocolo ? (
                      <div className="inline-flex items-center gap-1.5 bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 rounded-lg px-2 py-1">
                        <span className="text-orange-800 dark:text-orange-200 font-semibold">
                          {card.inMainDb ? 'Completar dados?' : 'Recadastrar?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRestoreCard(card)}
                          className="px-2 py-0.5 bg-orange-600 hover:bg-orange-500 text-white rounded font-semibold cursor-pointer"
                        >
                          Sim
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRestoreProtocol(null)}
                          className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreProtocol(card.protocolo)}
                        className="px-2.5 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{card.inMainDb ? 'Completar no Sistema' : 'Restaurar no Sistema'}</span>
                      </button>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
