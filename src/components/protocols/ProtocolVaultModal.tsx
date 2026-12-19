import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { EventoEntity } from '../../types/database';
import { ProtocolVaultCard } from '../../types/api';
import { storage } from '../../services/storageService';
import {
  isCloudActive,
  fetchEventProtocolsVault,
  lookupProtocolVault,
  backfillEventProtocolsVault,
  ProtocolVaultFileMeta
} from '../../services/driveSyncService';
import { getLoggedInUser } from '../../services/authService';
import { formatarDataBR, formatarTelefoneBR } from '../../utils/formatters';
import { buildEventProtocolPrefix, downloadJsonFile } from '../../utils/protocol';
import {
  X,
  Lock,
  Search,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ExternalLink,
  RotateCcw,
  FileJson,
  ShieldCheck,
  Loader2,
  Eye,
  EyeOff,
  LayoutGrid,
  List
} from 'lucide-react';

interface ProtocolVaultModalProps {
  /** 'public_admin' = aberto pela página pública (exige senha antes de exibir qualquer busca/dado)
   *  'system_event' = aberto pelo painel administrativo dentro de um evento */
  mode: 'public_admin' | 'system_event';
  evento?: EventoEntity | null;
  onClose: () => void;
  onRestored?: () => void;
}

interface EnrichedProtocolCard extends ProtocolVaultCard {
  inVaultJson: boolean;
  inMainDb: boolean;
  missingDataInMainDb?: boolean;
}

function getStatusPillClasses(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'CANCELADO') {
    return 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700';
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
  if (s === 'CANCELADO') return 'Cancelado';
  if (s === 'REALIZADO') return 'Realizado';
  if (s === 'NO_SHOW') return 'Não compareceu';
  return 'Confirmado';
}

function formatDateTimeBr(iso?: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-BR', {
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

export const ProtocolVaultModal: React.FC<ProtocolVaultModalProps> = ({
  mode,
  evento,
  onClose,
  onRestored
}) => {
  const cloudEnabled = isCloudActive();
  const loggedUser = useMemo(() => (mode === 'system_event' ? getLoggedInUser() : null), [mode]);

  // Credenciais para autenticar no endpoint protegido do Apps Script
  const [adminEmail, setAdminEmail] = useState<string>(() => loggedUser?.email || '');
  const [adminPassword, setAdminPassword] = useState<string>(() => loggedUser?.senha || '');
  const [showPassword, setShowPassword] = useState(false);
  const [initialProtocolQuery, setInitialProtocolQuery] = useState('');

  const [isUnlocked, setIsUnlocked] = useState<boolean>(mode === 'system_event');
  const [cloudVerified, setCloudVerified] = useState<boolean>(false);
  const [authBannerNeeded, setAuthBannerNeeded] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [backfilling, setBackfilling] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [vaultCards, setVaultCards] = useState<ProtocolVaultCard[]>([]);
  const [vaultFiles, setVaultFiles] = useState<ProtocolVaultFileMeta[]>([]);
  const [vaultFolderUrl, setVaultFolderUrl] = useState<string>('');
  const [singleLookupCard, setSingleLookupCard] = useState<EnrichedProtocolCard | null>(null);

  // Filtros e pesquisa (EXCLUSIVOS PARA ADMIN AUTENTICADO)
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('TODOS');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [timeFilter, setTimeFilter] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<'TODOS' | 'ONLY_VAULT' | 'ONLY_DB'>('TODOS');

  // Acordeão (recolhido por padrão, expande na seta)
  const [expandedProtocols, setExpandedProtocols] = useState<Record<string, boolean>>({});
  const [copiedProtocol, setCopiedProtocol] = useState<string | null>(null);
  const [restoringProtocol, setRestoringProtocol] = useState<string | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [viewMode, setViewMode] = useState<'cards' | 'lista'>(() => {
    try {
      const saved = window.localStorage.getItem('agenda_ativa_protocols_view_mode');
      return saved === 'lista' ? 'lista' : 'cards';
    } catch {
      return 'cards';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('agenda_ativa_protocols_view_mode', viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  const toggleExpand = (protocolo: string) => {
    setExpandedProtocols((prev) => ({ ...prev, [protocolo]: !prev[protocolo] }));
  };

  const handleCopyProtocol = (protocolo: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(protocolo).catch(() => {});
    }
    setCopiedProtocol(protocolo);
    setTimeout(() => setCopiedProtocol((cur) => (cur === protocolo ? null : cur)), 1800);
  };

  const loadCloudVault = useCallback(
    async (pwd: string, email: string, silentOnAuthFail = false) => {
      if (!cloudEnabled) return false;
      if (!pwd.trim()) {
        if (!silentOnAuthFail) {
          setErrorMsg('Informe a senha de administrador para consultar o cofre JSON na nuvem.');
        } else {
          setAuthBannerNeeded(true);
        }
        return false;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchEventProtocolsVault({
          adminPassword: pwd.trim(),
          adminEmail: email.trim() || undefined,
          id_evento: evento?.id_evento,
          slug: evento?.slug
        });
        setVaultCards(Array.isArray(res.vault?.protocolos) ? res.vault.protocolos : []);
        setVaultFiles(Array.isArray(res.vault?.files) ? res.vault.files : []);
        setVaultFolderUrl(res.vault?.folderUrl || '');
        setCloudVerified(true);
        setAuthBannerNeeded(false);
        setIsUnlocked(true);
        return true;
      } catch (err: any) {
        const msg = err?.message || 'Não foi possível acessar o cofre JSON na nuvem.';
        if (silentOnAuthFail && /inv[áa]lid|autoriz|senha|401/i.test(msg)) {
          setAuthBannerNeeded(true);
          return false;
        }
        setErrorMsg(msg);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [cloudEnabled, evento?.id_evento, evento?.slug]
  );

  // No modo painel admin (system_event), tenta carregar o cofre automaticamente usando a senha do usuário logado
  useEffect(() => {
    if (mode !== 'system_event' || !cloudEnabled) return;
    if (loggedUser?.senha) {
      loadCloudVault(loggedUser.senha, loggedUser.email || '', true);
    } else {
      setAuthBannerNeeded(true);
    }
  }, [mode, cloudEnabled, loggedUser?.senha, loggedUser?.email, loadCloudVault]);

  const handlePublicUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSingleLookupCard(null);

    if (!adminPassword.trim()) {
      setErrorMsg('Digite a senha de administrador.');
      return;
    }

    if (!cloudEnabled) {
      setErrorMsg('A nuvem Google Drive não está conectada neste ambiente.');
      return;
    }

    const protQuery = initialProtocolQuery.trim().toUpperCase();
    if (protQuery) {
      setLoading(true);
      try {
        const res = await lookupProtocolVault({
          adminPassword: adminPassword.trim(),
          adminEmail: adminEmail.trim() || undefined,
          protocolo: protQuery,
          id_evento: evento?.id_evento,
          slug: evento?.slug
        });
        const card = res.card as ProtocolVaultCard;
        setSingleLookupCard({
          ...card,
          inVaultJson: res.source === 'vault_json',
          inMainDb: Boolean(res.existsInMainDb)
        });
        setExpandedProtocols({ [card.protocolo]: true });
        setCloudVerified(true);
        setIsUnlocked(true);
        // Carrega também a lista completa do evento em segundo plano para permitir alternar
        fetchEventProtocolsVault({
          adminPassword: adminPassword.trim(),
          adminEmail: adminEmail.trim() || undefined,
          id_evento: evento?.id_evento,
          slug: evento?.slug
        })
          .then((listRes) => {
            setVaultCards(Array.isArray(listRes.vault?.protocolos) ? listRes.vault.protocolos : []);
            setVaultFiles(Array.isArray(listRes.vault?.files) ? listRes.vault.files : []);
            setVaultFolderUrl(listRes.vault?.folderUrl || '');
          })
          .catch(() => {});
      } catch (err: any) {
        setErrorMsg(err?.message || 'Erro ao consultar protocolo.');
      } finally {
        setLoading(false);
      }
      return;
    }

    await loadCloudVault(adminPassword, adminEmail, false);
  };

  const handleBackfill = async () => {
    if (!cloudEnabled || !adminPassword.trim()) {
      setAuthBannerNeeded(true);
      setErrorMsg('Informe sua senha de administrador para sincronizar o cofre JSON na nuvem.');
      return;
    }
    setBackfilling(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await backfillEventProtocolsVault({
        adminPassword: adminPassword.trim(),
        adminEmail: adminEmail.trim() || undefined,
        id_evento: evento?.id_evento,
        slug: evento?.slug
      });
      setVaultCards(Array.isArray(res.vault?.protocolos) ? res.vault.protocolos : []);
      setVaultFiles(Array.isArray(res.vault?.files) ? res.vault.files : []);
      setVaultFolderUrl(res.vault?.folderUrl || '');
      setCloudVerified(true);
      setAuthBannerNeeded(false);
      const qtd = Number(res.added) || 0;
      setSuccessMsg(
        qtd > 0
          ? `${qtd} protocolo(s) antigo(s) espelhado(s) com segurança no arquivo JSON separado do Google Drive.`
          : 'Todos os protocolos existentes já estavam salvos no arquivo JSON separado.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao sincronizar protocolos antigos.');
    } finally {
      setBackfilling(false);
    }
  };

  const handleRestoreCard = async (card: EnrichedProtocolCard) => {
    if (mode !== 'system_event') return;
    setRestoringProtocol(card.protocolo);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const out = storage.restoreBookingFromProtocolCard(card);
      setLocalRefresh((k) => k + 1);
      setSuccessMsg(
        out.action === 'created'
          ? `Protocolo ${out.protocolo} recadastrado no sistema (Lead, Agendamento, Respostas e CRM)!`
          : `Dados faltantes do protocolo ${out.protocolo} completados no sistema!`
      );
      onRestored?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao restaurar protocolo.');
    } finally {
      setRestoringProtocol(null);
    }
  };

  // Mescla os cards do Cofre JSON (nuvem) com os cards locais do banco (no modo system_event)
  const mergedCards = useMemo<EnrichedProtocolCard[]>(() => {
    const map = new Map<string, EnrichedProtocolCard>();

    for (const vc of vaultCards) {
      const key = String(vc.protocolo || '').trim().toUpperCase();
      if (!key) continue;
      map.set(key, {
        ...vc,
        inVaultJson: true,
        inMainDb: Boolean((vc as any).existsInMainDb)
      });
    }

    if (mode === 'system_event' && evento?.id_evento) {
      const localCards = storage.buildLocalProtocolCardsForEvent(evento.id_evento);
      for (const lc of localCards) {
        const key = String(lc.protocolo || '').trim().toUpperCase();
        if (!key) continue;
        const existing = map.get(key);
        if (existing) {
          const missingLocal =
            (Boolean(existing.dados_cliente?.local) && !lc.dados_cliente?.local) ||
            (Boolean(existing.dados_cliente?.aluno_ganhador) && !lc.dados_cliente?.aluno_ganhador) ||
            ((existing.respostas?.length || 0) > (lc.respostas?.length || 0));
          map.set(key, {
            ...existing,
            inMainDb: true,
            missingDataInMainDb: missingLocal,
            status: lc.status || existing.status
          });
        } else {
          map.set(key, {
            ...lc,
            inVaultJson: false,
            inMainDb: true
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      String(b.criado_em || '').localeCompare(String(a.criado_em || ''))
    );
  }, [vaultCards, mode, evento?.id_evento, localRefresh]);

  const availableDates = useMemo(() => {
    const set = new Set<string>();
    mergedCards.forEach((c) => {
      if (c.data_agendamento) set.add(c.data_agendamento);
    });
    return Array.from(set).sort();
  }, [mergedCards]);

  const availableTimes = useMemo(() => {
    const set = new Set<string>();
    mergedCards.forEach((c) => {
      if (dateFilter && c.data_agendamento !== dateFilter) return;
      if (c.hora_inicio) set.add(c.hora_inicio);
    });
    return Array.from(set).sort();
  }, [mergedCards, dateFilter]);

  const filteredCards = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');

    return mergedCards.filter((c) => {
      if (statusFilter !== 'TODOS' && String(c.status || '').toUpperCase() !== statusFilter) return false;
      if (dateFilter && c.data_agendamento !== dateFilter) return false;
      if (timeFilter && c.hora_inicio !== timeFilter) return false;
      if (sourceFilter === 'ONLY_VAULT' && c.inMainDb) return false;
      if (sourceFilter === 'ONLY_DB' && c.inVaultJson) return false;

      if (q) {
        const hay = [
          c.protocolo,
          c.evento_nome,
          c.dados_cliente?.nome,
          c.dados_cliente?.email,
          c.dados_cliente?.local,
          c.dados_cliente?.aluno_ganhador,
          ...(c.respostas || []).map((r) => `${r.label} ${r.valor}`)
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        const zapDigits = String(c.dados_cliente?.whatsapp || '').replace(/\D/g, '');
        const matchText = hay.includes(q);
        const matchZap = Boolean(qDigits && zapDigits.includes(qDigits));
        if (!matchText && !matchZap) return false;
      }
      return true;
    });
  }, [mergedCards, searchTerm, statusFilter, dateFilter, timeFilter, sourceFilter]);

  const handleDownloadEventJson = () => {
    const slugBase = evento?.slug || evento?.id_evento || 'todos_eventos';
    downloadJsonFile(`Protocolos_${slugBase}.json`, {
      versao: '1.0',
      exportado_em: new Date().toISOString(),
      id_evento: evento?.id_evento || '',
      slug_evento: evento?.slug || '',
      evento_nome: evento?.nome || 'Todos os Eventos',
      prefixo: evento ? buildEventProtocolPrefix(evento.nome) : '',
      total_protocolos: filteredCards.length,
      protocolos: filteredCards.map(({ inVaultJson: _a, inMainDb: _b, missingDataInMainDb: _c, ...raw }) => raw)
    });
  };

  const handleDownloadSingleJson = (card: EnrichedProtocolCard) => {
    const { inVaultJson: _a, inMainDb: _b, missingDataInMainDb: _c, ...raw } = card;
    const safeProt = String(card.protocolo || 'protocolo').replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadJsonFile(`Protocolo_${safeProt}.json`, raw);
  };

  const renderProtocolCard = (card: EnrichedProtocolCard) => {
    const isExpanded = Boolean(expandedProtocols[card.protocolo]);
    const isCopied = copiedProtocol === card.protocolo;
    const isRestoring = restoringProtocol === card.protocolo;
    const primaryFile = vaultFiles.find((f) => f.id_evento === card.id_evento);

    return (
      <div
        key={card.protocolo}
        className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs sm:text-sm font-bold text-orange-600 dark:text-orange-400">
                {card.protocolo}
              </span>
              <button
                type="button"
                onClick={() => handleCopyProtocol(card.protocolo)}
                title="Copiar protocolo"
                className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <span
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide ${getStatusPillClasses(
                  card.status
                )}`}
              >
                {getStatusLabel(card.status)}
              </span>
              {card.inVaultJson && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  JSON na Nuvem
                </span>
              )}
              {!card.inMainDb && (
                <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                  Faltando no Sistema
                </span>
              )}
              {card.inMainDb && card.missingDataInMainDb && (
                <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  Dados incompletos no Sistema
                </span>
              )}
            </div>
            <p className="text-sm font-bold text-neutral-900 dark:text-white truncate">
              {card.dados_cliente?.nome || 'Sem nome'}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
              {card.evento_nome} · {formatarDataBR(card.data_agendamento)} às {card.hora_inicio}
              {card.hora_fim && card.hora_fim !== card.hora_inicio ? `–${card.hora_fim}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleDownloadSingleJson(card)}
              title="Baixar JSON deste protocolo"
              className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-orange-500" />
              <span>JSON</span>
            </button>

            {mode === 'system_event' && (!card.inMainDb || card.missingDataInMainDb) && (
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => handleRestoreCard(card)}
                className="px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {isRestoring ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>{card.inMainDb ? 'Completar dados' : 'Recadastrar'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Seta para expandir / recolher todas as respostas */}
        <button
          type="button"
          onClick={() => toggleExpand(card.protocolo)}
          className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950/70 hover:bg-neutral-100 dark:hover:bg-neutral-800/80 border border-neutral-200/80 dark:border-neutral-800 flex items-center justify-between text-xs font-semibold text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
        >
          <span>
            {isExpanded ? 'Ocultar dados e respostas do protocolo' : 'Ver todos os dados e respostas do protocolo'}
          </span>
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-orange-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
          )}
        </button>

        {isExpanded && (
          <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                  Nome Completo
                </span>
                <span className="font-semibold text-neutral-900 dark:text-white">
                  {card.dados_cliente?.nome || '-'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                  WhatsApp
                </span>
                <span className="font-mono text-neutral-900 dark:text-white">
                  {card.dados_cliente?.whatsapp ? formatarTelefoneBR(card.dados_cliente.whatsapp) : '-'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                  E-mail
                </span>
                <span className="text-neutral-900 dark:text-white break-all">
                  {card.dados_cliente?.email || '-'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                  Local / Escola
                </span>
                <span className="text-neutral-900 dark:text-white">
                  {card.dados_cliente?.local || '-'}
                </span>
              </div>
              {card.dados_cliente?.aluno_ganhador && (
                <div>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                    Aluno Premiado / Ganhador
                  </span>
                  <span className="font-semibold text-neutral-900 dark:text-white">
                    {card.dados_cliente.aluno_ganhador}
                  </span>
                </div>
              )}
              <div>
                <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                  Emitido em
                </span>
                <span className="font-mono text-neutral-600 dark:text-neutral-300">
                  {formatDateTimeBr(card.criado_em)}
                </span>
              </div>
            </div>

            {Array.isArray(card.respostas) && card.respostas.length > 0 && (
              <div className="pt-2.5 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                <span className="text-[10px] uppercase tracking-wider font-bold text-orange-600 dark:text-orange-400 block">
                  Respostas do Formulário ({card.respostas.length})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {card.respostas.map((r, idx) => (
                    <div
                      key={`${card.protocolo}-${r.id_campo}-${idx}`}
                      className="p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800"
                    >
                      <span className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 block">
                        {r.label || r.id_campo}
                      </span>
                      <span className="text-xs font-medium text-neutral-900 dark:text-white break-words">
                        {r.valor || '-'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {card.motivo_cancelamento && (
              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-rose-600 dark:text-rose-400">
                <strong>Motivo do cancelamento:</strong> {card.motivo_cancelamento}
              </div>
            )}

            {primaryFile?.fileUrl && (
              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[11px] text-neutral-500">
                <span className="truncate font-mono">{primaryFile.fileName}</span>
                <a
                  href={primaryFile.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-orange-600 dark:text-orange-400 hover:underline flex items-center gap-1 shrink-0 font-semibold"
                >
                  <span>Abrir JSON no Drive</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-sm">
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 sm:px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-900 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
              {isUnlocked ? <FileJson className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white truncate">
                {evento
                  ? `Protocolos (JSON) · ${evento.nome}`
                  : 'Cofre de Protocolos (Acesso Administrativo)'}
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                {evento
                  ? `Padrão: ${buildEventProtocolPrefix(evento.nome)}-0001/${new Date().getFullYear()} · Arquivo JSON independente no Google Drive`
                  : 'Consulta restrita à equipe — arquivos JSON separados por evento no Google Drive'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {!isUnlocked ? (
            /* TELA DE LOGIN ADMIN NA PÁGINA PÚBLICA (sem expor nenhuma busca/filtro para o cliente) */
            <form onSubmit={handlePublicUnlockSubmit} className="max-w-md mx-auto py-4 space-y-4">
              <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 flex items-start gap-2.5 text-xs text-neutral-600 dark:text-neutral-300">
                <ShieldCheck className="w-4 h-4 text-orange-500 shrink-0 mt-0.5" />
                <span>
                  Área exclusiva da equipe. Informe sua senha de administrador e, se quiser, o número do protocolo para abrir o card salvo no cofre JSON da nuvem.
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 block">
                  Login / E-mail do Admin <span className="text-neutral-400 font-normal">(opcional)</span>
                </label>
                <input
                  type="text"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="Ex: admin ou seu@email.com"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-sm text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 block">
                  Senha de Administrador *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-sm text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 block">
                  Protocolo específico <span className="text-neutral-400 font-normal">(deixe em branco para ver todos do evento)</span>
                </label>
                <input
                  type="text"
                  value={initialProtocolQuery}
                  onChange={(e) => setInitialProtocolQuery(e.target.value.toUpperCase())}
                  placeholder={evento ? `Ex: ${buildEventProtocolPrefix(evento.nome)}-0001/${new Date().getFullYear()}` : 'Ex: AN10-0001/2026'}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-sm font-mono uppercase text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>{initialProtocolQuery.trim() ? 'Abrir Protocolo' : 'Desbloquear Cofre de Protocolos'}</span>
              </button>
            </form>
          ) : (
            /* VISUALIZAÇÃO AUTENTICADA (PESQUISAS, FILTROS, CARDS E DOWNLOAD JSON) */
            <>
              {/* Banner para informar senha caso o usuário logado no painel ainda não tenha validado na nuvem */}
              {mode === 'system_event' && cloudEnabled && authBannerNeeded && !cloudVerified && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <span className="text-xs text-amber-900 dark:text-amber-200 flex-1">
                    Confirme sua senha de administrador para carregar também os arquivos JSON separados do Google Drive:
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Senha admin"
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-neutral-950 border border-amber-300 dark:border-amber-700 text-xs text-neutral-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => loadCloudVault(adminPassword, adminEmail, false)}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {loading ? 'Validando...' : 'Conectar Cofre'}
                    </button>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* Se abriu um protocolo específico pela página pública, mostra ele em destaque com opção de ver todos */}
              {singleLookupCard && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                      Protocolo Localizado
                    </span>
                    <button
                      type="button"
                      onClick={() => setSingleLookupCard(null)}
                      className="text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-orange-600 cursor-pointer"
                    >
                      Ver todos os protocolos ({mergedCards.length})
                    </button>
                  </div>
                  {renderProtocolCard(singleLookupCard)}
                </div>
              )}

              {!singleLookupCard && (
                <>
                  {/* Barra de ações do cofre */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                      <span className="font-semibold text-neutral-900 dark:text-white">
                        {filteredCards.length} de {mergedCards.length} protocolo(s)
                      </span>
                      {vaultFolderUrl && (
                        <a
                          href={vaultFolderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-orange-600 dark:text-orange-400 hover:underline inline-flex items-center gap-1 font-medium"
                        >
                          <span>Pasta no Drive</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700">
                        <button
                          type="button"
                          onClick={() => setViewMode('cards')}
                          aria-pressed={viewMode === 'cards'}
                          title="Visualizar em cards"
                          className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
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
                          className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            viewMode === 'lista'
                              ? 'bg-white dark:bg-neutral-950 text-orange-600 dark:text-orange-400 shadow-2xs'
                              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                          }`}
                        >
                          <List className="w-3.5 h-3.5" />
                          <span>Lista</span>
                        </button>
                      </div>

                      {cloudEnabled && (
                        <>
                          <button
                            type="button"
                            disabled={loading || !adminPassword.trim()}
                            onClick={() => loadCloudVault(adminPassword, adminEmail, false)}
                            className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50 text-xs font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5 cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                            <span>Atualizar</span>
                          </button>

                          <button
                            type="button"
                            disabled={backfilling || !adminPassword.trim()}
                            onClick={handleBackfill}
                            title="Espelhar agendamentos antigos para o arquivo JSON separado no Google Drive"
                            className="px-3 py-1.5 rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 hover:bg-orange-100 dark:hover:bg-orange-900/40 disabled:opacity-50 text-xs font-semibold text-orange-700 dark:text-orange-300 flex items-center gap-1.5 cursor-pointer"
                          >
                            {backfilling ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FileJson className="w-3.5 h-3.5" />
                            )}
                            <span>Salvar antigos no JSON</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={filteredCards.length === 0}
                        onClick={handleDownloadEventJson}
                        className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Baixar JSON ({filteredCards.length})</span>
                      </button>
                    </div>
                  </div>

                  {/* Pesquisas e filtros (SOMENTE PARA ADMIN AUTENTICADO) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                    <div className="relative sm:col-span-2">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Buscar protocolo, nome, WhatsApp, aluno, turma..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                      />
                    </div>

                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                    >
                      <option value="TODOS">Status: Todos</option>
                      <option value="CONFIRMADO">Confirmado</option>
                      <option value="REALIZADO">Realizado</option>
                      <option value="CANCELADO">Cancelado</option>
                      <option value="NO_SHOW">Não compareceu</option>
                    </select>

                    <select
                      value={dateFilter}
                      onChange={(e) => {
                        setDateFilter(e.target.value);
                        setTimeFilter('');
                      }}
                      className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                    >
                      <option value="">Data: Todas</option>
                      {availableDates.map((d) => (
                        <option key={d} value={d}>
                          {formatarDataBR(d)}
                        </option>
                      ))}
                    </select>

                    <select
                      value={timeFilter}
                      onChange={(e) => setTimeFilter(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-white"
                    >
                      <option value="">Horário: Todos</option>
                      {availableTimes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  {mode === 'system_event' && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSourceFilter('TODOS')}
                        className={`px-2.5 py-1 rounded-lg border font-medium cursor-pointer ${
                          sourceFilter === 'TODOS'
                            ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-transparent'
                            : 'bg-white dark:bg-neutral-950 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        Todos ({mergedCards.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSourceFilter('ONLY_VAULT')}
                        className={`px-2.5 py-1 rounded-lg border font-medium cursor-pointer ${
                          sourceFilter === 'ONLY_VAULT'
                            ? 'bg-rose-600 text-white border-transparent'
                            : 'bg-white dark:bg-neutral-950 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        Faltando no sistema ({mergedCards.filter((c) => !c.inMainDb).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSourceFilter('ONLY_DB')}
                        className={`px-2.5 py-1 rounded-lg border font-medium cursor-pointer ${
                          sourceFilter === 'ONLY_DB'
                            ? 'bg-amber-600 text-white border-transparent'
                            : 'bg-white dark:bg-neutral-950 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        Ainda não salvos no JSON ({mergedCards.filter((c) => !c.inVaultJson).length})
                      </button>
                    </div>
                  )}

                  {/* Lista de cards de protocolo */}
                  {loading && mergedCards.length === 0 ? (
                    <div className="py-12 text-center text-xs text-neutral-500 flex flex-col items-center gap-2">
                      <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
                      <span>Carregando protocolos do cofre JSON...</span>
                    </div>
                  ) : filteredCards.length === 0 ? (
                    <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 space-y-1">
                      <p className="font-semibold text-neutral-700 dark:text-neutral-300">
                        Nenhum protocolo encontrado
                      </p>
                      <p>
                        {mergedCards.length > 0
                          ? 'Tente ajustar os filtros de busca, status, data ou horário.'
                          : 'Os novos agendamentos serão gravados automaticamente em JSON separado na nuvem.'}
                      </p>
                    </div>
                  ) : viewMode === 'lista' ? (
                    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                              <th className="py-2.5 px-3 whitespace-nowrap">Protocolo</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Participante</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Evento</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Data / Horário</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                              <th className="py-2.5 px-3 whitespace-nowrap">Respostas</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Ações</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                            {filteredCards.map((card) => {
                              const isExpanded = Boolean(expandedProtocols[card.protocolo]);
                              const isCopied = copiedProtocol === card.protocolo;
                              const isRestoring = restoringProtocol === card.protocolo;
                              const primaryFile = vaultFiles.find((f) => f.id_evento === card.id_evento);

                              return (
                                <React.Fragment key={card.protocolo}>
                                  <tr className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/40 transition-colors align-top">
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <div className="flex items-center gap-1">
                                        <span className="font-mono font-bold text-orange-600 dark:text-orange-400">
                                          {card.protocolo}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleCopyProtocol(card.protocolo)}
                                          title="Copiar protocolo"
                                          className="p-1 rounded text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                                        >
                                          {isCopied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                        </button>
                                      </div>
                                      {!card.inMainDb && (
                                        <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                                          Faltando no Sistema
                                        </span>
                                      )}
                                      {card.inMainDb && card.missingDataInMainDb && (
                                        <span className="mt-1 inline-block px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                          Incompleto
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 min-w-[160px]">
                                      <div className="font-semibold text-neutral-900 dark:text-white">
                                        {card.dados_cliente?.nome || 'Sem nome'}
                                      </div>
                                      {card.dados_cliente?.whatsapp && (
                                        <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                                          {formatarTelefoneBR(card.dados_cliente.whatsapp)}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 min-w-[140px]">
                                      <div className="font-medium text-neutral-900 dark:text-white">
                                        {card.evento_nome}
                                      </div>
                                      {card.dados_cliente?.local && (
                                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                          {card.dados_cliente.local}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums">
                                      <div className="font-medium text-neutral-900 dark:text-white">
                                        {formatarDataBR(card.data_agendamento)}
                                      </div>
                                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                        {card.hora_inicio}
                                        {card.hora_fim && card.hora_fim !== card.hora_inicio ? `–${card.hora_fim}` : ''}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <span
                                        className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide ${getStatusPillClasses(
                                          card.status
                                        )}`}
                                      >
                                        {getStatusLabel(card.status)}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => toggleExpand(card.protocolo)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-[11px] font-semibold cursor-pointer"
                                      >
                                        <span>{isExpanded ? 'Ocultar' : 'Ver'}</span>
                                        {isExpanded ? (
                                          <ChevronUp className="w-3.5 h-3.5 text-orange-500" />
                                        ) : (
                                          <ChevronDown className="w-3.5 h-3.5 text-neutral-400" />
                                        )}
                                      </button>
                                    </td>
                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleDownloadSingleJson(card)}
                                          title="Baixar JSON deste protocolo"
                                          className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 cursor-pointer"
                                        >
                                          <Download className="w-3.5 h-3.5 text-orange-500" />
                                        </button>
                                        {mode === 'system_event' && (!card.inMainDb || card.missingDataInMainDb) && (
                                          <button
                                            type="button"
                                            disabled={isRestoring}
                                            onClick={() => handleRestoreCard(card)}
                                            className="px-2 py-1 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                          >
                                            {isRestoring ? (
                                              <Loader2 className="w-3 h-3 animate-spin" />
                                            ) : (
                                              <RotateCcw className="w-3 h-3" />
                                            )}
                                            <span>{card.inMainDb ? 'Completar' : 'Recadastrar'}</span>
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                  {isExpanded && (
                                    <tr className="bg-neutral-50/70 dark:bg-neutral-950/70">
                                      <td colSpan={7} className="p-3.5 border-t border-neutral-100 dark:border-neutral-800 space-y-2.5">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                                          <div>
                                            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                                              Nome Completo
                                            </span>
                                            <span className="font-semibold text-neutral-900 dark:text-white">
                                              {card.dados_cliente?.nome || '-'}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                                              WhatsApp
                                            </span>
                                            <span className="font-mono text-neutral-900 dark:text-white">
                                              {card.dados_cliente?.whatsapp ? formatarTelefoneBR(card.dados_cliente.whatsapp) : '-'}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                                              E-mail
                                            </span>
                                            <span className="text-neutral-900 dark:text-white break-all">
                                              {card.dados_cliente?.email || '-'}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                                              Local / Escola
                                            </span>
                                            <span className="text-neutral-900 dark:text-white">
                                              {card.dados_cliente?.local || '-'}
                                            </span>
                                          </div>
                                          {card.dados_cliente?.aluno_ganhador && (
                                            <div>
                                              <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                                                Aluno Premiado / Ganhador
                                              </span>
                                              <span className="font-semibold text-neutral-900 dark:text-white">
                                                {card.dados_cliente.aluno_ganhador}
                                              </span>
                                            </div>
                                          )}
                                          <div>
                                            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
                                              Emitido em
                                            </span>
                                            <span className="font-mono text-neutral-600 dark:text-neutral-300">
                                              {formatDateTimeBr(card.criado_em)}
                                            </span>
                                          </div>
                                        </div>
                                        {Array.isArray(card.respostas) && card.respostas.length > 0 && (
                                          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-1.5">
                                            <span className="text-[10px] uppercase tracking-wider font-bold text-orange-600 dark:text-orange-400 block">
                                              Respostas do Formulário ({card.respostas.length})
                                            </span>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                              {card.respostas.map((r, idx) => (
                                                <div
                                                  key={`${card.protocolo}-row-${r.id_campo}-${idx}`}
                                                  className="p-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800"
                                                >
                                                  <span className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 block">
                                                    {r.label || r.id_campo}
                                                  </span>
                                                  <span className="text-xs font-medium text-neutral-900 dark:text-white break-words">
                                                    {r.valor || '-'}
                                                  </span>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                        {card.motivo_cancelamento && (
                                          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-rose-600 dark:text-rose-400">
                                            <strong>Motivo do cancelamento:</strong> {card.motivo_cancelamento}
                                          </div>
                                        )}
                                        {primaryFile?.fileUrl && (
                                          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[11px] text-neutral-500">
                                            <span className="truncate font-mono">{primaryFile.fileName}</span>
                                            <a
                                              href={primaryFile.fileUrl}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="text-orange-600 dark:text-orange-400 hover:underline flex items-center gap-1 shrink-0 font-semibold"
                                            >
                                              <span>Abrir JSON no Drive</span>
                                              <ExternalLink className="w-3 h-3" />
                                            </a>
                                          </div>
                                        )}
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
                    <div className="space-y-3">{filteredCards.map(renderProtocolCard)}</div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 sm:px-6 py-3 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 bg-neutral-50/70 dark:bg-neutral-950/50">
          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Isolado do banco principal · Pasta <strong className="font-mono">Protocolos_Eventos</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-neutral-200/80 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-xs font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
