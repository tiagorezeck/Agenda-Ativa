import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FolderArchive,
  RotateCcw,
  Search,
  Trash2,
  User,
  X,
  Zap
} from 'lucide-react';
import { storage } from '../../services/storageService';
import { NotificacaoBackupAnual, NotificacaoEntity } from '../../types/database';
import { formatarDataBR } from '../../utils/formatters';
import {
  MESES_PT_BR,
  NOTIFICACOES_BACKUP_FOLDER,
  downloadBackupNotificacoesJson,
  downloadNotificacoesCsv,
  getBrazilTodayIso,
  getNotificationYearMonth
} from './notificationArchiveHelpers';

interface NotificationsArchiveViewProps {
  onBack?: () => void;
}

type TipoFiltro = 'TODOS' | NotificacaoEntity['tipo'];
type StatusFiltro = 'TODAS' | 'NAO_LIDAS' | 'LIDAS';

const TIPO_LABEL: Record<NotificacaoEntity['tipo'], string> = {
  AGENDAMENTO: 'Agendamento',
  CRM_GANHO: 'Venda Ganha',
  LEAD: 'Lead',
  SISTEMA: 'Sistema'
};

export const NotificationsArchiveView: React.FC<NotificationsArchiveViewProps> = ({ onBack }) => {
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    const unsub = storage.subscribe(() => setSyncTick((t) => t + 1));
    return unsub;
  }, []);

  const todayIso = getBrazilTodayIso();
  const [todayYearStr, todayMonthStr] = todayIso.split('-');
  const anoAtual = Number(todayYearStr) || new Date().getFullYear();

  const [anoSelecionado, setAnoSelecionado] = useState<number>(anoAtual);
  const [mesSelecionado, setMesSelecionado] = useState<string>(todayMonthStr || '01'); // '01'..'12' ou 'TODOS'
  const [tipoFiltro, setTipoFiltro] = useState<TipoFiltro>('TODOS');
  const [statusFiltro, setStatusFiltro] = useState<StatusFiltro>('TODAS');
  const [busca, setBusca] = useState('');

  // Pasta de backups anuais
  const [backupsAberto, setBackupsAberto] = useState(false);
  const [backupVisualizando, setBackupVisualizando] = useState<NotificacaoBackupAnual | null>(null);
  const [confirmDeleteBackupId, setConfirmDeleteBackupId] = useState<string | null>(null);

  // Modal de encerramento anual (backup + zerar ano)
  const [modalEncerrarAno, setModalEncerrarAno] = useState<number | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  const arquivoCompleto = useMemo(
    () => storage.getNotificacoesArquivoAnual(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syncTick]
  );

  const backups = useMemo(
    () => storage.getBackupsNotificacoes(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syncTick]
  );

  const anosDisponiveis = useMemo(() => {
    const set = new Set<number>([anoAtual]);
    for (const n of arquivoCompleto) {
      const { ano } = getNotificationYearMonth(n.criado_em);
      if (ano > 2000) set.add(ano);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [arquivoCompleto, anoAtual]);

  // Detecta se existem notificações de anos anteriores ainda não encerrados
  const anosAnterioresPendentes = useMemo(
    () => anosDisponiveis.filter((a) => a < anoAtual),
    [anosDisponiveis, anoAtual]
  );

  const notificacoesDoAno = useMemo(
    () => arquivoCompleto.filter((n) => getNotificationYearMonth(n.criado_em).ano === anoSelecionado),
    [arquivoCompleto, anoSelecionado]
  );

  const contagemPorMes = useMemo(() => {
    const map: Record<string, { total: number; naoLidas: number }> = {};
    for (const m of MESES_PT_BR) map[m.num] = { total: 0, naoLidas: 0 };
    for (const n of notificacoesDoAno) {
      const { mes } = getNotificationYearMonth(n.criado_em);
      if (!map[mes]) map[mes] = { total: 0, naoLidas: 0 };
      map[mes].total += 1;
      if (!n.lida) map[mes].naoLidas += 1;
    }
    return map;
  }, [notificacoesDoAno]);

  const notificacoesFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return notificacoesDoAno.filter((n) => {
      const { mes } = getNotificationYearMonth(n.criado_em);
      if (mesSelecionado !== 'TODOS' && mes !== mesSelecionado) return false;
      if (tipoFiltro !== 'TODOS' && n.tipo !== tipoFiltro) return false;
      if (statusFiltro === 'NAO_LIDAS' && n.lida) return false;
      if (statusFiltro === 'LIDAS' && !n.lida) return false;
      if (q) {
        const hay = `${n.titulo} ${n.mensagem} ${n.tipo} ${n.id_notificacao}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notificacoesDoAno, mesSelecionado, tipoFiltro, statusFiltro, busca]);

  const agrupadasPorDia = useMemo(() => {
    const map = new Map<string, NotificacaoEntity[]>();
    for (const n of notificacoesFiltradas) {
      const { dateIso } = getNotificationYearMonth(n.criado_em);
      const list = map.get(dateIso) || [];
      list.push(n);
      map.set(dateIso, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [notificacoesFiltradas]);

  const totalNaoLidasAno = useMemo(
    () => notificacoesDoAno.filter((n) => !n.lida).length,
    [notificacoesDoAno]
  );

  const isDezembro = todayMonthStr === '12';
  const mesInfoAtual = MESES_PT_BR.find((m) => m.num === mesSelecionado);

  const handleSalvarBackupSemZerar = (ano: number) => {
    const bkp = storage.salvarBackupAnualNotificacoes(ano, false);
    downloadBackupNotificacoesJson(bkp);
    setBackupsAberto(true);
    showToast(
      `Backup de ${ano} salvo (${bkp.total_notificacoes} notificações) e baixado em JSON.`
    );
  };

  const handleConfirmarEncerrarAno = () => {
    if (modalEncerrarAno === null) return;
    const ano = modalEncerrarAno;
    const bkp = storage.salvarBackupAnualNotificacoes(ano, true);
    downloadBackupNotificacoesJson(bkp);
    setModalEncerrarAno(null);
    setBackupsAberto(true);
    setAnoSelecionado(anoAtual);
    setMesSelecionado(todayMonthStr || '01');
    showToast(
      `Backup de ${ano} salvo (${bkp.total_notificacoes} notificações). Ano ${ano === anoAtual ? anoAtual : anoAtual} pronto do zero.`
    );
  };

  const renderTipoIcon = (tipo: NotificacaoEntity['tipo']) => {
    if (tipo === 'AGENDAMENTO') return <Calendar size={16} className="text-orange-500" />;
    if (tipo === 'CRM_GANHO') return <Zap size={16} className="text-emerald-500" />;
    if (tipo === 'LEAD') return <User size={16} className="text-blue-500" />;
    return <AlertCircle size={16} className="text-amber-500" />;
  };

  const formatHoraBR = (iso: string) => {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  return (
    <div className="space-y-5">
      {/* Feedback rápido */}
      {toastMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-medium flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            {toastMsg}
          </span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-emerald-600 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Aviso automático de virada de ano ou fechamento de dezembro */}
      {anosAnterioresPendentes.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-100">
            <FolderArchive className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <div>
              <p className="font-bold">
                Virada de ano detectada ({anosAnterioresPendentes.join(', ')})
              </p>
              <p className="text-[11px] text-amber-800/85 dark:text-amber-200/80">
                Salve o backup anual de {anosAnterioresPendentes[0]} na pasta dedicada e reinicie o histórico para manter apenas os 12 meses de {anoAtual}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setModalEncerrarAno(anosAnterioresPendentes[0])}
            className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-amber-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Salvar backup {anosAnterioresPendentes[0]} e zerar</span>
          </button>
        </div>
      )}

      {/* Cabeçalho principal */}
      <div className="p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              title="Voltar"
              className="p-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Bell className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0" />
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                Notificações do Mês · Arquivo Anual ({anoSelecionado})
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 text-[11px] font-mono font-bold">
                {notificacoesDoAno.length} no ano
              </span>
              {totalNaoLidasAno > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-orange-500/15 text-orange-600 dark:text-orange-400 text-[11px] font-mono font-bold">
                  {totalNaoLidasAno} não lida{totalNaoLidasAno !== 1 ? 's' : ''}
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              O sininho mostra apenas as notificações de hoje e as não lidas. Aqui ficam fixadas todas as notificações dos 12 meses até o backup de dezembro.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={anoSelecionado}
            onChange={(e) => setAnoSelecionado(Number(e.target.value))}
            aria-label="Selecionar ano"
            className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-xs font-mono font-bold text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
          >
            {anosDisponiveis.map((ano) => (
              <option key={ano} value={ano}>
                Ano {ano}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              downloadNotificacoesCsv(
                notificacoesFiltradas,
                `notificacoes_${anoSelecionado}_${mesSelecionado === 'TODOS' ? 'ano_todo' : mesSelecionado}.csv`
              )
            }
            disabled={notificacoesFiltradas.length === 0}
            className="px-3 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() => handleSalvarBackupSemZerar(anoSelecionado)}
            className="px-3 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Backup {anoSelecionado}</span>
          </button>

          <button
            type="button"
            onClick={() => setModalEncerrarAno(anoSelecionado)}
            title="Salva o backup completo do ano na pasta de backups e inicia o novo ano do zero"
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              isDezembro || anoSelecionado < anoAtual
                ? 'bg-orange-600 hover:bg-orange-500 text-white shadow-sm'
                : 'bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:border-orange-400'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Encerrar {anoSelecionado}</span>
          </button>
        </div>
      </div>

      {/* Seletor dos 12 meses (Jan–Dez + Ano todo) */}
      <div className="p-3 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm">
        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-13 gap-1.5">
          <button
            type="button"
            onClick={() => setMesSelecionado('TODOS')}
            className={`px-2 py-2 rounded-xl text-center transition-all cursor-pointer border ${
              mesSelecionado === 'TODOS'
                ? 'bg-orange-600 text-white border-orange-600 shadow-xs'
                : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-orange-400'
            }`}
          >
            <span className="block text-[11px] font-bold">Todos</span>
            <span
              className={`block text-[10px] font-mono tabular-nums ${
                mesSelecionado === 'TODOS' ? 'text-white/85' : 'text-neutral-400'
              }`}
            >
              {notificacoesDoAno.length}
            </span>
          </button>
          {MESES_PT_BR.map((m) => {
            const info = contagemPorMes[m.num] || { total: 0, naoLidas: 0 };
            const active = mesSelecionado === m.num;
            const isMesAtual = anoSelecionado === anoAtual && m.num === todayMonthStr;
            return (
              <button
                key={m.num}
                type="button"
                onClick={() => setMesSelecionado(m.num)}
                className={`relative px-2 py-2 rounded-xl text-center transition-all cursor-pointer border ${
                  active
                    ? 'bg-orange-600 text-white border-orange-600 shadow-xs'
                    : isMesAtual
                      ? 'bg-orange-50/70 dark:bg-orange-950/30 text-orange-800 dark:text-orange-200 border-orange-300 dark:border-orange-800 hover:border-orange-400'
                      : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-orange-400'
                }`}
              >
                <span className="block text-[11px] font-bold">{m.abrev}</span>
                <span
                  className={`block text-[10px] font-mono tabular-nums ${
                    active
                      ? 'text-white/90'
                      : info.total > 0
                        ? 'text-neutral-700 dark:text-neutral-200 font-semibold'
                        : 'text-neutral-400'
                  }`}
                >
                  {info.total}
                </span>
                {info.naoLidas > 0 && !active && (
                  <span
                    className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-orange-500"
                    title={`${info.naoLidas} não lida(s)`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filtros e busca */}
      <div className="p-3.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Pesquisar título, mensagem ou ID..."
            className="w-full pl-8 pr-3 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={tipoFiltro}
            onChange={(e) => setTipoFiltro(e.target.value as TipoFiltro)}
            className="px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500"
          >
            <option value="TODOS">Todos os tipos</option>
            <option value="AGENDAMENTO">Agendamento</option>
            <option value="CRM_GANHO">Venda Ganha</option>
            <option value="LEAD">Lead</option>
            <option value="SISTEMA">Sistema</option>
          </select>

          <select
            value={statusFiltro}
            onChange={(e) => setStatusFiltro(e.target.value as StatusFiltro)}
            className="px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-orange-500"
          >
            <option value="TODAS">Todas (lidas e não lidas)</option>
            <option value="NAO_LIDAS">Somente não lidas</option>
            <option value="LIDAS">Somente lidas</option>
          </select>

          {totalNaoLidasAno > 0 && (
            <button
              type="button"
              onClick={() => storage.marcarTodasNotificacoesLidas()}
              className="px-3 py-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-900/50 border border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Marcar todas lidas</span>
            </button>
          )}
        </div>
      </div>

      {/* Lista fixada de notificações agrupadas por dia */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-neutral-800 dark:text-neutral-200">
            {mesSelecionado === 'TODOS'
              ? `Todas as notificações de ${anoSelecionado}`
              : `${mesInfoAtual?.nome || mesSelecionado} de ${anoSelecionado}`}
          </span>
          <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
            {notificacoesFiltradas.length} registro{notificacoesFiltradas.length !== 1 ? 's' : ''}
          </span>
        </div>

        {agrupadasPorDia.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Bell className="w-7 h-7 text-neutral-300 dark:text-neutral-700 mx-auto" />
            <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
              Nenhuma notificação encontrada neste período.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {agrupadasPorDia.map(([dateIso, itens]) => {
              const isHoje = dateIso === todayIso;
              return (
                <div key={dateIso}>
                  <div className="px-5 py-2 bg-neutral-50/80 dark:bg-neutral-950/50 border-b border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-[11px]">
                    <span className="font-bold font-mono text-neutral-700 dark:text-neutral-300">
                      {formatarDataBR(dateIso)}
                      {isHoje && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-600 dark:text-orange-400 font-sans text-[10px] font-bold">
                          Hoje
                        </span>
                      )}
                    </span>
                    <span className="text-neutral-400 font-mono">{itens.length}</span>
                  </div>
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800/60">
                    {itens.map((notif) => (
                      <div
                        key={notif.id_notificacao}
                        onClick={() => {
                          if (!notif.lida) storage.marcarNotificacaoLida(notif.id_notificacao);
                        }}
                        className={`px-5 py-3 flex items-start gap-3 transition-colors ${
                          notif.lida
                            ? 'bg-white dark:bg-neutral-900'
                            : 'bg-orange-50/45 dark:bg-orange-950/20 cursor-pointer hover:bg-orange-50/80 dark:hover:bg-orange-950/35'
                        }`}
                      >
                        <div className="mt-0.5 shrink-0">{renderTipoIcon(notif.tipo)}</div>
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <h4 className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                                {notif.titulo}
                              </h4>
                              <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 text-[10px] font-medium shrink-0">
                                {TIPO_LABEL[notif.tipo]}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[10px] font-mono text-neutral-400 shrink-0">
                              <span>{formatHoraBR(notif.criado_em)}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded font-sans font-semibold ${
                                  notif.lida
                                    ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400'
                                    : 'bg-orange-500 text-white'
                                }`}
                              >
                                {notif.lida ? 'Lida' : 'Nova'}
                              </span>
                            </div>
                          </div>
                          <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed break-words">
                            {notif.mensagem}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pasta dedicada de Backups Anuais */}
      <div className="px-5 py-3.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm">
        <button
          type="button"
          onClick={() => setBackupsAberto((prev) => !prev)}
          aria-expanded={backupsAberto}
          className="w-full flex flex-wrap items-center justify-between gap-2 text-left group cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <FolderArchive className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              Pasta de Backups Anuais ({backups.length})
            </h3>
            <span className="hidden sm:inline text-[10.5px] font-mono text-neutral-400">
              /{NOTIFICACOES_BACKUP_FOLDER}
            </span>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-neutral-400 group-hover:text-neutral-700 dark:group-hover:text-neutral-200 transition-transform duration-200 ${
              backupsAberto ? 'rotate-180' : ''
            }`}
          />
        </button>

        {backupsAberto && (
          <div className="mt-3">
            {backups.length === 0 ? (
              <p className="text-xs text-neutral-400 dark:text-neutral-500 py-4 text-center">
                Nenhum backup anual salvo ainda. Use <strong>Backup {anoSelecionado}</strong> ou <strong>Encerrar {anoSelecionado}</strong> no final de dezembro para arquivar o ano.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {backups.map((bkp) => (
                  <div
                    key={bkp.id_backup}
                    className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-neutral-900 dark:text-white">
                          Backup Ano {bkp.ano}
                        </p>
                        <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono">
                          {bkp.total_notificacoes} notificações ·{' '}
                          {new Date(bkp.criado_em).toLocaleDateString('pt-BR', {
                            timeZone: 'America/Sao_Paulo'
                          })}
                        </p>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] font-mono font-bold">
                        {bkp.id_backup}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-neutral-200/70 dark:border-neutral-800">
                      <button
                        type="button"
                        onClick={() => setBackupVisualizando(bkp)}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 hover:border-orange-400 cursor-pointer"
                      >
                        Visualizar
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadBackupNotificacoesJson(bkp)}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:border-blue-400 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        JSON
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadNotificacoesCsv(
                            bkp.notificacoes,
                            `backup_notificacoes_${bkp.ano}.csv`
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:border-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3 h-3" />
                        CSV
                      </button>
                      {confirmDeleteBackupId === bkp.id_backup ? (
                        <div className="ml-auto inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              storage.excluirBackupNotificacoes(bkp.id_backup);
                              setConfirmDeleteBackupId(null);
                            }}
                            className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBackupId(null)}
                            className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBackupId(bkp.id_backup)}
                          title="Excluir backup"
                          className="ml-auto p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal de confirmação: Encerrar ano (salvar backup + zerar) */}
      {modalEncerrarAno !== null && (
        <div
          className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalEncerrarAno(null);
          }}
        >
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <Archive className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    Encerrar Ano {modalEncerrarAno} e Iniciar do Zero
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Fechamento anual (12 meses)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalEncerrarAno(null)}
                className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-700 dark:text-neutral-300 space-y-1.5">
              <p>
                1. Um backup completo de{' '}
                <strong>
                  {
                    arquivoCompleto.filter(
                      (n) => getNotificationYearMonth(n.criado_em).ano === modalEncerrarAno
                    ).length
                  }{' '}
                  notificação(ões)
                </strong>{' '}
                de <strong>{modalEncerrarAno}</strong> será salvo na pasta de backups e baixado em JSON.
              </p>
              <p>
                2. Os registros de <strong>{modalEncerrarAno}</strong> serão limpos da aba ativa para iniciar o novo ano do zero.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalEncerrarAno(null)}
                className="px-3.5 py-2 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmarEncerrarAno}
                className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Salvar Backup e Zerar {modalEncerrarAno}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de visualização de um Backup salvo */}
      {backupVisualizando && (
        <div
          className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBackupVisualizando(null);
          }}
        >
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 bg-neutral-50 dark:bg-neutral-950">
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Backup de Notificações · {backupVisualizando.ano}
                </h3>
                <p className="text-[11px] text-neutral-500 font-mono">
                  {backupVisualizando.total_notificacoes} registro(s) · {backupVisualizando.id_backup}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBackupVisualizando(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
              {backupVisualizando.notificacoes.length === 0 ? (
                <p className="text-center text-neutral-400 py-6">
                  Backup sem notificações registradas.
                </p>
              ) : (
                backupVisualizando.notificacoes.map((n) => (
                  <div key={n.id_notificacao} className="py-2.5 flex items-start gap-2.5">
                    <div className="mt-0.5 shrink-0">{renderTipoIcon(n.tipo)}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-neutral-900 dark:text-white truncate">
                          {n.titulo}
                        </span>
                        <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                          {formatarDataBR(getNotificationYearMonth(n.criado_em).dateIso)}{' '}
                          {formatHoraBR(n.criado_em)}
                        </span>
                      </div>
                      <p className="text-neutral-600 dark:text-neutral-300 mt-0.5 break-words">
                        {n.mensagem}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
