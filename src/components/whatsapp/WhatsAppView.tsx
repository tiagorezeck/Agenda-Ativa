import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  MessageSquare,
  QrCode,
  Sliders,
  Radar,
  Clock,
  Send,
  RefreshCw,
  Power,
  PowerOff,
  Bot,
  PauseCircle,
  PlayCircle,
  Search,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Copy,
  Check,
  Trash2,
  ArrowLeft,
  BookmarkPlus,
  UserPlus,
  Loader2,
  FileText
} from 'lucide-react';
import {
  whatsappApi,
  phonesMatchBR,
  normalizePhoneForCompare,
  DEFAULT_LOCAL_WHATSAPP_CONFIG,
  type WhatsAppConfig,
  type WhatsAppStatusResponse,
  type WhatsAppChatSummary,
  type WhatsAppChatDetail,
  type WhatsAppPendingMessage,
  type WhatsAppReminder,
  type RadarOpportunity,
  type RadarCategoria
} from '../../services/whatsappService';
import { storage } from '../../services/storageService';
import { getLoggedInUser } from '../../services/authService';
import { formatarTelefoneBR } from '../../utils/formatters';

type SubTab = 'chat' | 'conexao' | 'automacoes' | 'radar' | 'fila';
type ChatFilter = 'all' | 'ai' | 'paused' | 'crm';

interface WhatsAppViewProps {
  initialPhone?: string;
  initialLeadName?: string;
  onClearInitialPhone?: () => void;
}

const TEMPLATE_VARS = [
  '{{nome}}',
  '{{evento}}',
  '{{data}}',
  '{{hora}}',
  '{{protocolo}}',
  '{{link_remarcacao}}'
];

const RADAR_CATEGORY_LABEL: Record<RadarCategoria, string> = {
  REPICK: 'Repick',
  NOVA_OPORTUNIDADE: 'Nova Oportunidade',
  LEAD_QUENTE: 'Lead Quente',
  RISCO_CANCELAMENTO: 'Risco de Cancelamento'
};

const RADAR_PRIORITY_STYLE: Record<'ALTA' | 'MEDIA' | 'BAIXA', string> = {
  ALTA: 'text-red-600 dark:text-red-400',
  MEDIA: 'text-amber-600 dark:text-amber-400',
  BAIXA: 'text-emerald-600 dark:text-emerald-400'
};

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (isToday) {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function formatDateTimeBr(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const WhatsAppView: React.FC<WhatsAppViewProps> = ({
  initialPhone,
  initialLeadName,
  onClearInitialPhone
}) => {
  const [subTab, setSubTab] = useState<SubTab>('chat');
  const [status, setStatus] = useState<WhatsAppStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);

  // Config / automações
  const [config, setConfig] = useState<WhatsAppConfig>(DEFAULT_LOCAL_WHATSAPP_CONFIG);
  const [engineUrlLockedByEnv, setEngineUrlLockedByEnv] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Feedback toast inline
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const showNotice = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setNotice({ type, text });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Chat state
  const [chats, setChats] = useState<WhatsAppChatSummary[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all');
  const [selectedPhone, setSelectedPhone] = useState<string>('');
  const [selectedNameFallback, setSelectedNameFallback] = useState<string>('');
  const [chatDetail, setChatDetail] = useState<WhatsAppChatDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [draftMessage, setDraftMessage] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [togglingBot, setTogglingBot] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [newChatPickerOpen, setNewChatPickerOpen] = useState(false);
  const [newChatSearch, setNewChatSearch] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Fila offline & lembretes
  const [pendingQueue, setPendingQueue] = useState<WhatsAppPendingMessage[]>([]);
  const [reminders, setReminders] = useState<WhatsAppReminder[]>([]);
  const [flushingQueue, setFlushingQueue] = useState(false);

  // Radar de IA
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarSummary, setRadarSummary] = useState('');
  const [radarAnalyzedAt, setRadarAnalyzedAt] = useState<string | null>(null);
  const [radarItems, setRadarItems] = useState<RadarOpportunity[]>([]);
  const [radarFilter, setRadarFilter] = useState<'ALL' | RadarCategoria>('ALL');
  const [radarDrafts, setRadarDrafts] = useState<Record<string, string>>({});
  const [radarSendingKey, setRadarSendingKey] = useState<string | null>(null);
  const [radarSavedKeys, setRadarSavedKeys] = useState<Record<string, boolean>>({});

  const db = storage.getDatabase();
  const activeLeads = useMemo(() => (db.leads || []).filter((l) => !l.excluido && l.whatsapp), [db.leads]);

  const findLeadContextByPhone = useCallback(
    (phone: string) => {
      const lead = activeLeads.find((l) => phonesMatchBR(l.whatsapp, phone));
      if (!lead) return null;
      const crmList = (db.crm || []).filter((c) => c.id_lead === lead.id_lead);
      const latestCrm = crmList.sort(
        (a, b) => Date.parse(b.atualizado_em || b.criado_em || '0') - Date.parse(a.atualizado_em || a.criado_em || '0')
      )[0];
      const agdList = (db.agendamentos || []).filter((a) => a.id_lead === lead.id_lead);
      const latestAgd = agdList.sort(
        (a, b) => Date.parse(b.criado_em || '0') - Date.parse(a.criado_em || '0')
      )[0];
      const evento = (db.eventos || []).find(
        (e) => e.id_evento === (latestAgd?.id_evento || lead.origem_primeiro_evento)
      );
      return { lead, crm: latestCrm, agendamento: latestAgd, evento };
    },
    [activeLeads, db.crm, db.agendamentos, db.eventos]
  );

  // Abre conversa automaticamente quando acionado a partir do CRM ou Base de Leads
  useEffect(() => {
    if (initialPhone) {
      const norm = normalizePhoneForCompare(initialPhone);
      if (norm) {
        setSubTab('chat');
        setSelectedPhone(norm);
        setSelectedNameFallback(initialLeadName || '');
      }
      onClearInitialPhone?.();
    }
  }, [initialPhone, initialLeadName, onClearInitialPhone]);

  const refreshStatus = useCallback(async (silent = false) => {
    if (!silent) setLoadingStatus(true);
    try {
      const res = await whatsappApi.getStatus();
      setStatus(res);
    } catch {
      setStatus({
        ok: false,
        configured: false,
        engineOnline: false,
        connected: false,
        status: 'offline',
        error: 'Não foi possível consultar o status do servidor.'
      });
    } finally {
      if (!silent) setLoadingStatus(false);
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    const res = await whatsappApi.getConfig().catch(() => ({ ok: false } as any));
    if (res.ok && res.config) {
      setConfig(res.config);
      setEngineUrlLockedByEnv(Boolean(res.engineUrlLockedByEnv));
    }
  }, []);

  const refreshChats = useCallback(async (silent = false) => {
    if (!silent) setLoadingChats(true);
    try {
      const res = await whatsappApi.getChats();
      if (res.ok && Array.isArray(res.chats)) {
        setChats(res.chats);
      }
    } finally {
      if (!silent) setLoadingChats(false);
    }
  }, []);

  const refreshChatDetail = useCallback(async (phone: string, silent = false) => {
    if (!phone) return;
    if (!silent) setLoadingDetail(true);
    try {
      const res = await whatsappApi.getChatDetail(phone);
      if (res.ok && res.chat) {
        setChatDetail(res.chat);
      } else if (!silent) {
        setChatDetail({
          phone,
          name: selectedNameFallback || phone,
          lastMessage: '',
          lastMessageAt: '',
          unreadCount: 0,
          botPaused: false,
          botPausedManual: false,
          botPausedUntil: null,
          messageCount: 0,
          messages: []
        });
      }
    } finally {
      if (!silent) setLoadingDetail(false);
    }
  }, [selectedNameFallback]);

  const refreshQueueAndReminders = useCallback(async () => {
    const [pRes, rRes] = await Promise.all([
      whatsappApi.getPending().catch(() => ({ ok: false, pending: [] })),
      whatsappApi.getReminders().catch(() => ({ ok: false, reminders: [] }))
    ]);
    if (pRes.ok) setPendingQueue(pRes.pending || []);
    if (rRes.ok) setReminders(rRes.reminders || []);
  }, []);

  // Carga inicial
  useEffect(() => {
    refreshStatus();
    refreshConfig();
    refreshChats();
    refreshQueueAndReminders();
  }, [refreshStatus, refreshConfig, refreshChats, refreshQueueAndReminders]);

  // Se o motor não estiver configurado/conectado no primeiro acesso e não veio de um lead, foca em Conexão
  const initialTabChecked = useRef(false);
  useEffect(() => {
    if (initialTabChecked.current || loadingStatus || !status) return;
    initialTabChecked.current = true;
    if (!initialPhone && !status.connected && (!status.configured || status.status === 'qr' || status.status === 'disconnected')) {
      setSubTab('conexao');
    }
  }, [loadingStatus, status, initialPhone]);

  // Polling inteligente (3s aguardando QR, 8s quando conectado)
  useEffect(() => {
    const isWaitingQr = status?.status === 'qr' || status?.status === 'connecting';
    const intervalMs = isWaitingQr ? 3000 : 8000;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      refreshStatus(true);
      if (status?.engineOnline) {
        if (subTab === 'chat') {
          refreshChats(true);
          if (selectedPhone) refreshChatDetail(selectedPhone, true);
        } else if (subTab === 'fila') {
          refreshQueueAndReminders();
        }
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [status?.status, status?.engineOnline, subTab, selectedPhone, refreshStatus, refreshChats, refreshChatDetail, refreshQueueAndReminders]);

  // Carrega detalhes ao trocar de conversa
  useEffect(() => {
    if (!selectedPhone) {
      setChatDetail(null);
      return;
    }
    refreshChatDetail(selectedPhone);
  }, [selectedPhone, refreshChatDetail]);

  // Scroll automático para última mensagem
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatDetail?.messages?.length]);

  const handleConnect = async () => {
    setConnecting(true);
    try {
      const res = await whatsappApi.connect();
      if (!res.ok) {
        showNotice('error', res.error || 'Não foi possível iniciar a conexão.');
      } else {
        showNotice('info', 'Solicitação enviada! Aguardando QR Code ou reconexão automática...');
        await refreshStatus(true);
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleLogout = async () => {
    setConnecting(true);
    try {
      const res = await whatsappApi.logout();
      if (!res.ok) {
        showNotice('error', res.error || 'Falha ao desconectar WhatsApp.');
      } else {
        showNotice('success', 'Sessão desconectada. Clique em Conectar quando quiser ler um novo QR Code.');
        await refreshStatus(true);
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleSaveConfig = async (customPatch?: Partial<WhatsAppConfig>) => {
    setSavingConfig(true);
    try {
      const payload = customPatch || config;
      const res = await whatsappApi.saveConfig(payload);
      if (!res.ok) {
        showNotice('error', res.error || 'Erro ao salvar configurações.');
      } else {
        if (res.config) setConfig(res.config);
        showNotice(
          'success',
          res.syncedWithEngine
            ? 'Configurações salvas e sincronizadas com o Motor WhatsApp.'
            : 'Configurações salvas no servidor (serão aplicadas assim que o motor ficar online).'
        );
        await refreshStatus(true);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSendMessage = async () => {
    const text = draftMessage.trim();
    if (!text || !selectedPhone || sendingMsg) return;

    setSendingMsg(true);
    const ctx = findLeadContextByPhone(selectedPhone);
    try {
      const res = await whatsappApi.sendMessage({
        phone: selectedPhone,
        text,
        origin: 'human',
        leadName: ctx?.lead.nome || selectedNameFallback || chatDetail?.name,
        queueIfOffline: true,
        reason: 'Mensagem manual do chat'
      });

      if (res.ok && res.queuedOffline) {
        setDraftMessage('');
        showNotice('info', 'Motor offline: mensagem adicionada à fila de pendentes para reenvio.');
        refreshQueueAndReminders();
      } else if (res.ok) {
        setDraftMessage('');
        await Promise.all([refreshChatDetail(selectedPhone, true), refreshChats(true)]);
      } else {
        showNotice('error', res.error || 'Não foi possível enviar a mensagem.');
      }
    } finally {
      setSendingMsg(false);
    }
  };

  const handleToggleBot = async () => {
    if (!selectedPhone || togglingBot) return;
    setTogglingBot(true);
    try {
      const nextPaused = !chatDetail?.botPaused;
      const res = await whatsappApi.toggleBot(selectedPhone, nextPaused);
      if (res.ok) {
        showNotice(
          'success',
          nextPaused
            ? 'IA pausada para este contato. Apenas atendimento humano responderá.'
            : 'IA reativada para este contato.'
        );
        await Promise.all([refreshChatDetail(selectedPhone, true), refreshChats(true)]);
      } else {
        showNotice('error', res.error || 'Erro ao alternar status da IA.');
      }
    } finally {
      setTogglingBot(false);
    }
  };

  const handleSummarizeToCrm = async () => {
    if (!selectedPhone || !chatDetail || chatDetail.messages.length === 0) {
      showNotice('info', 'Não há mensagens suficientes nesta conversa para resumir.');
      return;
    }
    const ctx = findLeadContextByPhone(selectedPhone);
    if (!ctx?.crm) {
      showNotice('info', 'Este telefone ainda não possui um card no CRM para registrar o resumo.');
      return;
    }

    setSummarizing(true);
    try {
      const res = await whatsappApi.summarizeConversation({
        leadName: ctx.lead.nome,
        messages: chatDetail.messages.map((m) => ({
          fromMe: m.fromMe,
          text: m.text,
          timestamp: m.timestamp
        }))
      });
      if (!res.ok || !res.summary) {
        showNotice('error', res.error || 'Não foi possível resumir a conversa.');
        return;
      }
      const user = getLoggedInUser();
      storage.addCrmHistory(
        ctx.crm.id_oportunidade,
        'NOTA',
        `[Resumo WhatsApp · IA] ${res.summary}`,
        user.id_usuario
      );
      showNotice('success', `Resumo salvo no histórico do card de ${ctx.lead.nome} no CRM.`);
    } finally {
      setSummarizing(false);
    }
  };

  const handleRunRadar = async () => {
    if (chats.length === 0) {
      showNotice('info', 'Nenhuma conversa disponível no motor para analisar ainda.');
      return;
    }

    setRadarLoading(true);
    try {
      const topChats = chats.slice(0, 15);
      const details = await Promise.all(
        topChats.map(async (c) => {
          const d = await whatsappApi.getChatDetail(c.phone).catch(() => ({ ok: false } as any));
          const ctx = findLeadContextByPhone(c.phone);
          return {
            phone: c.phone,
            name: ctx?.lead.nome || c.name || c.phone,
            crmStage: ctx?.crm?.estagio || 'SEM_CARD',
            bookingStatus: ctx?.agendamento?.status || 'DESCONHECIDO',
            eventName: ctx?.evento?.nome || '',
            lossReason: ctx?.crm?.motivo_perda || '',
            notes: ctx?.lead.observacoes || '',
            messages: (d.ok && d.chat?.messages ? d.chat.messages : []).map((m: any) => ({
              fromMe: Boolean(m.fromMe),
              text: String(m.text || ''),
              timestamp: String(m.timestamp || '')
            }))
          };
        })
      );

      const nonEmpty = details.filter((d) => d.messages.length > 0);
      if (nonEmpty.length === 0) {
        showNotice('info', 'As conversas listadas ainda não têm mensagens para análise.');
        return;
      }

      const availableEvents = (db.eventos || [])
        .filter((e) => e.status === 'PUBLICADO')
        .map((e) => ({
          nome: e.nome,
          produto_nome: e.produto_nome,
          descricao: e.descricao
        }));

      const res = await whatsappApi.runOpportunityRadar({
        conversations: nonEmpty,
        availableEvents,
        businessContext: config.aiSystemContext
      });

      if (!res.ok) {
        showNotice('error', res.error || 'Falha ao executar o Radar de Oportunidades.');
        return;
      }

      const list = res.oportunidades || [];
      setRadarSummary(res.resumoGeral || '');
      setRadarAnalyzedAt(res.analyzedAt || new Date().toISOString());
      setRadarItems(list);
      const drafts: Record<string, string> = {};
      list.forEach((item, idx) => {
        drafts[`${item.phone}_${idx}`] = item.mensagemSugerida;
      });
      setRadarDrafts(drafts);
      setRadarSavedKeys({});
      showNotice(
        'success',
        list.length > 0
          ? `${list.length} oportunidade(s) encontrada(s) pelo agente de IA.`
          : 'Análise concluída sem novas oportunidades prioritárias no momento.'
      );
    } finally {
      setRadarLoading(false);
    }
  };

  const handleSendRadarMessage = async (item: RadarOpportunity, key: string) => {
    const text = (radarDrafts[key] || item.mensagemSugerida || '').trim();
    if (!text) return;
    setRadarSendingKey(key);
    try {
      const res = await whatsappApi.sendMessage({
        phone: item.phone,
        text,
        origin: 'human',
        leadName: item.leadName,
        queueIfOffline: true,
        reason: `Radar IA (${RADAR_CATEGORY_LABEL[item.categoria] || item.categoria})`
      });
      if (res.ok) {
        showNotice(
          res.queuedOffline ? 'info' : 'success',
          res.queuedOffline
            ? 'Motor offline: mensagem do radar enfileirada para envio.'
            : `Mensagem enviada para ${item.leadName}!`
        );
      } else {
        showNotice('error', res.error || 'Erro ao enviar mensagem.');
      }
    } finally {
      setRadarSendingKey(null);
    }
  };

  const handleSaveRadarToCrm = (item: RadarOpportunity, key: string) => {
    const ctx = findLeadContextByPhone(item.phone);
    if (!ctx?.crm) {
      showNotice('info', `${item.leadName} ainda não possui card vinculado no CRM.`);
      return;
    }
    const user = getLoggedInUser();
    storage.addCrmHistory(
      ctx.crm.id_oportunidade,
      'NOTA',
      `[Radar IA · ${RADAR_CATEGORY_LABEL[item.categoria] || item.categoria} · ${item.prioridade}] ${item.titulo}: ${item.resumoCrm}`,
      user.id_usuario
    );
    setRadarSavedKeys((prev) => ({ ...prev, [key]: true }));
    showNotice('success', `Oportunidade registrada no card de ${ctx.lead.nome} no CRM.`);
  };

  const handleFlushQueue = async () => {
    setFlushingQueue(true);
    try {
      const res = await whatsappApi.flushPending();
      if (res.ok) {
        setPendingQueue(res.pending || []);
        showNotice(
          'success',
          `Fila processada: ${res.sent} enviada(s), ${res.failed} falha(s), ${res.remaining} restante(s).`
        );
      }
    } finally {
      setFlushingQueue(false);
    }
  };

  const handleFillAiContextWithEvents = () => {
    const empresa = db.config.find((c) => c.chave === 'EMPRESA_NOME')?.valor || 'Agenda Ativa';
    const eventosAtivos = (db.eventos || []).filter((e) => e.status === 'PUBLICADO');
    const linhas = eventosAtivos.map((e) => {
      const prod = e.produto_nome ? ` — Produto/Curso: ${e.produto_nome}` : '';
      const val = e.exibir_produto_publico && e.produto_valor ? ` (R$ ${e.produto_valor.toFixed(2)})` : '';
      return `• ${e.nome}${prod}${val}: ${(e.descricao || '').slice(0, 140)}`;
    });
    const generated = `Somos a equipe da ${empresa}. Atendemos leads pelo WhatsApp com foco em tirar dúvidas, confirmar agendamentos e ajudar na remarcação quando necessário.\n\nEventos / cursos publicados:\n${linhas.join('\n') || '• Consulte um atendente para a programação atual.'}\n\nRegras: responda de forma curta e acolhedora. Nunca invente valores ou datas que não estejam acima; se precisar de atendimento personalizado, diga que um consultor continuará a conversa.`;
    setConfig((prev) => ({ ...prev, aiSystemContext: generated }));
    showNotice('info', 'Base de conhecimento preenchida com os eventos publicados. Clique em Salvar para aplicar.');
  };

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const filteredChats = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return chats.filter((c) => {
      const ctx = findLeadContextByPhone(c.phone);
      const displayName = (ctx?.lead.nome || c.name || '').toLowerCase();
      if (q && !displayName.includes(q) && !c.phone.includes(q.replace(/\D/g, '')) && !c.lastMessage.toLowerCase().includes(q)) {
        return false;
      }
      if (chatFilter === 'ai' && c.botPaused) return false;
      if (chatFilter === 'paused' && !c.botPaused) return false;
      if (chatFilter === 'crm' && !ctx?.crm) return false;
      return true;
    });
  }, [chats, chatSearch, chatFilter, findLeadContextByPhone]);

  const filteredRadarItems = useMemo(() => {
    if (radarFilter === 'ALL') return radarItems;
    return radarItems.filter((i) => i.categoria === radarFilter);
  }, [radarItems, radarFilter]);

  const suggestedWebhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/whatsapp/webhook` : '';

  const selectedCtx = selectedPhone ? findLeadContextByPhone(selectedPhone) : null;
  const selectedDisplayName =
    selectedCtx?.lead.nome || selectedNameFallback || chatDetail?.name || (selectedPhone ? formatarTelefoneBR(selectedPhone) : '');

  const connectionDotClass =
    status?.connected
      ? 'bg-emerald-500'
      : status?.status === 'qr' || status?.status === 'connecting'
        ? 'bg-amber-500 animate-pulse'
        : 'bg-red-500';

  const connectionLabel = loadingStatus
    ? 'Verificando...'
    : status?.connected
      ? `Conectado${status.phone ? ` · ${formatarTelefoneBR(status.phone)}` : ''}`
      : status?.status === 'qr'
        ? 'Aguardando leitura do QR Code'
        : status?.status === 'connecting'
          ? 'Conectando...'
          : status?.configured
            ? status.engineOnline
              ? 'Desconectado'
              : 'Motor offline'
            : 'Motor não configurado';

  const pendingRemindersCount = reminders.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-4">
      {/* Barra superior compacta: abas segmentadas + indicador de conexão */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-2.5">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 lg:pb-0">
          {(
            [
              { id: 'chat', label: 'Chat', icon: MessageSquare, count: chats.length },
              { id: 'conexao', label: 'Conexão & QR', icon: QrCode },
              { id: 'automacoes', label: 'Automações & IA', icon: Sliders },
              { id: 'radar', label: 'Radar IA', icon: Radar, count: radarItems.length },
              {
                id: 'fila',
                label: 'Lembretes & Fila',
                icon: Clock,
                count: pendingQueue.length + pendingRemindersCount
              }
            ] as Array<{ id: SubTab; label: string; icon: React.ElementType; count?: number }>
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-orange-600 text-white'
                    : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {typeof t.count === 'number' && t.count > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[10px] ml-0.5 ${
                      active ? 'text-orange-100' : 'text-neutral-400 dark:text-neutral-500'
                    }`}
                  >
                    ({t.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-3 px-2 text-xs text-neutral-600 dark:text-neutral-300">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${connectionDotClass}`} />
            <span className="truncate font-medium font-mono tabular-nums text-[11px]">
              {connectionLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              refreshStatus();
              if (subTab === 'chat') refreshChats();
              if (subTab === 'fila') refreshQueueAndReminders();
            }}
            title="Atualizar status"
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Feedback inline discreto */}
      {notice && (
        <div
          role="status"
          className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : notice.type === 'error'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ABA 1: CHAT AO VIVO                                                  */}
      {/* ==================================================================== */}
      {subTab === 'chat' && (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden flex h-[calc(100vh-14.5rem)] min-h-[480px]">
          {/* Coluna esquerda: lista de conversas */}
          <div
            className={`w-full md:w-80 lg:w-96 border-r border-neutral-200 dark:border-neutral-800 flex flex-col shrink-0 ${
              selectedPhone ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="p-3 border-b border-neutral-200 dark:border-neutral-800 space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    placeholder="Buscar nome, número ou texto..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setNewChatPickerOpen((v) => !v)}
                  title="Iniciar conversa com lead cadastrado"
                  className="p-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white transition-colors cursor-pointer shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              {newChatPickerOpen && (
                <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1.5">
                  <input
                    type="text"
                    value={newChatSearch}
                    onChange={(e) => setNewChatSearch(e.target.value)}
                    placeholder="Escolha um lead pelo nome ou telefone..."
                    className="w-full px-2.5 py-1.5 rounded-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none"
                  />
                  <div className="max-h-36 overflow-y-auto divide-y divide-neutral-200/70 dark:divide-neutral-800">
                    {activeLeads
                      .filter((l) => {
                        const q = newChatSearch.trim().toLowerCase();
                        if (!q) return true;
                        return l.nome.toLowerCase().includes(q) || l.whatsapp.includes(q.replace(/\D/g, ''));
                      })
                      .slice(0, 12)
                      .map((l) => (
                        <button
                          key={l.id_lead}
                          type="button"
                          onClick={() => {
                            setSelectedPhone(normalizePhoneForCompare(l.whatsapp));
                            setSelectedNameFallback(l.nome);
                            setNewChatPickerOpen(false);
                            setNewChatSearch('');
                          }}
                          className="w-full text-left px-2 py-1.5 hover:bg-orange-50 dark:hover:bg-orange-950/40 text-xs flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="font-medium truncate">{l.nome}</span>
                          <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                            {formatarTelefoneBR(l.whatsapp)}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-1 bg-neutral-100 dark:bg-neutral-950 p-0.5 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'ai', label: 'IA ativa' },
                    { id: 'paused', label: 'Pausadas' },
                    { id: 'crm', label: 'No CRM' }
                  ] as Array<{ id: ChatFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setChatFilter(f.id)}
                    className={`flex-1 py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      chatFilter === f.id
                        ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white shadow-2xs'
                        : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/80">
              {loadingChats && chats.length === 0 ? (
                <div className="p-6 text-center text-xs text-neutral-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Carregando conversas...</span>
                </div>
              ) : filteredChats.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {status?.engineOnline ? 'Nenhuma conversa encontrada' : 'Motor WhatsApp offline'}
                  </p>
                  <p className="text-[11px] text-neutral-500 leading-relaxed">
                    {status?.engineOnline
                      ? 'As mensagens recebidas e enviadas aparecem aqui. Você também pode iniciar uma conversa pelo botão + acima.'
                      : 'Ligue o /whatsapp-engine na aba Conexão & QR para visualizar e responder mensagens ao vivo.'}
                  </p>
                  {!status?.connected && (
                    <button
                      type="button"
                      onClick={() => setSubTab('conexao')}
                      className="mt-1 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Ir para Conexão & QR
                    </button>
                  )}
                </div>
              ) : (
                filteredChats.map((c) => {
                  const ctx = findLeadContextByPhone(c.phone);
                  const isActive = phonesMatchBR(c.phone, selectedPhone);
                  return (
                    <button
                      key={c.phone}
                      type="button"
                      onClick={() => {
                        setSelectedPhone(c.phone);
                        setSelectedNameFallback(ctx?.lead.nome || c.name);
                      }}
                      className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer flex items-start gap-2.5 ${
                        isActive
                          ? 'bg-orange-50 dark:bg-orange-950/40 border-l-2 border-l-orange-600'
                          : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-full bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 font-bold text-xs flex items-center justify-center shrink-0">
                        {(ctx?.lead.nome || c.name || '#').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                            {ctx?.lead.nome || c.name || formatarTelefoneBR(c.phone)}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-neutral-400 shrink-0">
                            {formatShortTime(c.lastMessageAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                          {c.lastMessage || 'Sem mensagens'}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-neutral-400">
                          <span className="truncate">
                            {ctx?.crm ? ctx.crm.estagio.replace(/_/g, ' ') : 'Fora do CRM'}
                            {' · '}
                            <span className={c.botPaused ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                              {c.botPaused ? 'IA pausada' : 'IA ativa'}
                            </span>
                          </span>
                          {c.unreadCount > 0 && (
                            <span className="font-mono tabular-nums font-bold text-orange-600 dark:text-orange-400">
                              {c.unreadCount} nova(s)
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Coluna direita: conversa ativa */}
          <div className={`flex-1 flex flex-col min-w-0 ${selectedPhone ? 'flex' : 'hidden md:flex'}`}>
            {!selectedPhone ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-neutral-500 space-y-2">
                <MessageSquare className="w-8 h-8 text-neutral-300 dark:text-neutral-700" />
                <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                  Selecione uma conversa
                </p>
                <p className="text-xs max-w-sm">
                  Escolha um contato à esquerda ou clique no botão de chat integrado dentro de qualquer card do CRM ou da Base de Leads.
                </p>
              </div>
            ) : (
              <>
                {/* Header da conversa */}
                <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 bg-neutral-50/70 dark:bg-neutral-950/60">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedPhone('')}
                      className="md:hidden p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                      aria-label="Voltar para lista"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                        {selectedDisplayName}
                      </h3>
                      <p className="text-[11px] text-neutral-500 font-mono tabular-nums truncate">
                        {formatarTelefoneBR(selectedPhone)}
                        {selectedCtx?.crm && (
                          <>
                            {' · '}
                            <span className="font-sans">{selectedCtx.crm.estagio.replace(/_/g, ' ')}</span>
                          </>
                        )}
                        {selectedCtx?.evento && (
                          <>
                            {' · '}
                            <span className="font-sans">{selectedCtx.evento.nome}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleToggleBot}
                      disabled={togglingBot || !status?.engineOnline}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-50 ${
                        chatDetail?.botPaused
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                          : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {chatDetail?.botPaused ? (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>Retomar IA</span>
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>Pausar IA</span>
                        </>
                      )}
                    </button>

                    {selectedCtx?.crm && (
                      <button
                        type="button"
                        onClick={handleSummarizeToCrm}
                        disabled={summarizing || !chatDetail?.messages?.length}
                        title="Gerar resumo com IA e salvar no histórico do CRM"
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {summarizing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <BookmarkPlus className="w-3.5 h-3.5 text-orange-500" />
                        )}
                        <span className="hidden sm:inline">Resumir no CRM</span>
                      </button>
                    )}

                    <a
                      href={`https://wa.me/${selectedPhone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Abrir no WhatsApp externo (wa.me)"
                      className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 hover:text-emerald-600 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>

                {/* Aviso de IA pausada */}
                {chatDetail?.botPaused && (
                  <div className="px-4 py-1.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-300 flex items-center justify-between">
                    <span>
                      Atendimento humano ativo — IA pausada
                      {chatDetail.botPausedUntil && !chatDetail.botPausedManual
                        ? ` até ${formatDateTimeBr(chatDetail.botPausedUntil)}`
                        : ' manualmente'}.
                    </span>
                  </div>
                )}

                {/* Mensagens */}
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-neutral-50/40 dark:bg-neutral-950/40">
                  {loadingDetail && !chatDetail ? (
                    <div className="py-10 text-center text-xs text-neutral-500 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Carregando histórico...</span>
                    </div>
                  ) : !chatDetail?.messages?.length ? (
                    <div className="py-10 text-center text-xs text-neutral-500">
                      Nenhuma mensagem registrada ainda com este contato. Envie a primeira abaixo!
                    </div>
                  ) : (
                    chatDetail.messages.map((m) => {
                      const isMine = m.fromMe;
                      return (
                        <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`max-w-[80%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed border ${
                              isMine
                                ? m.origin === 'ai'
                                  ? 'bg-orange-50 dark:bg-orange-950/50 border-orange-200 dark:border-orange-800 text-neutral-900 dark:text-neutral-100 rounded-br-sm'
                                  : m.origin === 'automation'
                                    ? 'bg-neutral-200/80 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 rounded-br-sm'
                                    : 'bg-orange-600 border-orange-600 text-white rounded-br-sm'
                                : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 rounded-bl-sm'
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{m.text}</p>
                            <div
                              className={`mt-1 text-[10px] font-mono tabular-nums flex items-center justify-end gap-1.5 ${
                                isMine && m.origin === 'human'
                                  ? 'text-orange-100'
                                  : 'text-neutral-400 dark:text-neutral-500'
                              }`}
                            >
                              {isMine && m.origin === 'ai' && <span className="font-sans">IA</span>}
                              {isMine && m.origin === 'automation' && <span className="font-sans">Auto</span>}
                              {isMine && m.origin === 'human' && <span className="font-sans">Equipe</span>}
                              <span>·</span>
                              <span>{formatShortTime(m.timestamp)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Campo de envio */}
                <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex items-end gap-2">
                  <textarea
                    rows={1}
                    value={draftMessage}
                    onChange={(e) => setDraftMessage(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    placeholder={
                      status?.connected
                        ? 'Digite sua mensagem (Enter envia, Shift+Enter quebra linha)...'
                        : 'Motor offline: a mensagem será salva na fila de pendentes...'
                    }
                    className="flex-1 resize-none rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500/40 max-h-28"
                  />
                  <button
                    type="button"
                    onClick={handleSendMessage}
                    disabled={!draftMessage.trim() || sendingMsg}
                    className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {sendingMsg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span className="hidden sm:inline">Enviar</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ABA 2: CONEXÃO & QR CODE                                             */}
      {/* ==================================================================== */}
      {subTab === 'conexao' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Cartão QR Code */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  Conexão WhatsApp (QR Code)
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Escaneie com o WhatsApp do celular em <strong>Aparelhos conectados</strong>.
                </p>
              </div>
              <span className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${connectionDotClass}`} />
            </div>

            <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 p-6 flex flex-col items-center justify-center min-h-[280px] text-center">
              {status?.connected ? (
                <div className="space-y-2">
                  <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                  <p className="text-sm font-bold text-neutral-900 dark:text-white">
                    WhatsApp Conectado
                  </p>
                  <p className="text-xs font-mono tabular-nums text-neutral-500">
                    {status.phone ? formatarTelefoneBR(status.phone) : 'Sessão ativa'}
                    {status.name ? ` · ${status.name}` : ''}
                  </p>
                  <p className="text-[11px] text-neutral-500 pt-1">
                    {status.totalChats ?? 0} conversas salvas · {status.pendingReminders ?? 0} lembretes agendados · {status.queueLength ?? 0} na fila
                  </p>
                </div>
              ) : status?.status === 'qr' && status.qrCode ? (
                <div className="space-y-3">
                  <img
                    src={status.qrCode}
                    alt="QR Code WhatsApp"
                    className="w-56 h-56 mx-auto rounded-lg bg-white p-2 border border-neutral-200 shadow-xs"
                  />
                  <p className="text-xs text-neutral-600 dark:text-neutral-300">
                    Abra o WhatsApp no celular → <strong>Aparelhos conectados</strong> → <strong>Conectar aparelho</strong>
                  </p>
                </div>
              ) : status?.status === 'connecting' ? (
                <div className="space-y-2 text-neutral-500">
                  <Loader2 className="w-8 h-8 animate-spin mx-auto text-orange-500" />
                  <p className="text-xs font-medium">Iniciando sessão e gerando QR Code...</p>
                </div>
              ) : (
                <div className="space-y-2 max-w-xs text-neutral-500">
                  <QrCode className="w-10 h-10 mx-auto text-neutral-400" />
                  <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    {status?.engineOnline
                      ? 'Pronto para conectar'
                      : status?.configured
                        ? 'Motor WhatsApp offline'
                        : 'Configure a URL do Motor ao lado'}
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    {status?.error ||
                      status?.lastError ||
                      'Ligue a pasta /whatsapp-engine no computador (com ngrok) ou no Railway e clique em Conectar.'}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!status?.connected ? (
                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={connecting || !status?.engineOnline}
                  className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Power className="w-3.5 h-3.5" />}
                  <span>Conectar / Gerar QR Code</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={connecting}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <PowerOff className="w-3.5 h-3.5" />
                  <span>Desconectar WhatsApp</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => refreshStatus()}
                className="px-3.5 py-2 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                Atualizar
              </button>
            </div>
          </div>

          {/* Cartão URL do motor & Webhook */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                Endereço do Microserviço
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5">
                Use seu domínio fixo gratuito do <strong>ngrok</strong> nos testes ou a URL do <strong>Railway</strong> em produção.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 block">
                URL do Motor WhatsApp (WHATSAPP_ENGINE_URL)
              </label>
              <input
                type="url"
                value={config.engineUrl}
                disabled={engineUrlLockedByEnv}
                onChange={(e) => setConfig((prev) => ({ ...prev, engineUrl: e.target.value }))}
                placeholder="https://seu-dominio.ngrok-free.app"
                className="w-full px-3 py-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-mono disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
              {engineUrlLockedByEnv && (
                <p className="text-[11px] text-neutral-500">
                  Definida via variável de ambiente no servidor. Para trocar, atualize na Vercel.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 block">
                URL do Webhook (colar no .env do /whatsapp-engine)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={suggestedWebhookUrl}
                  className="flex-1 px-3 py-2 rounded-lg bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-mono text-neutral-600 dark:text-neutral-300"
                />
                <button
                  type="button"
                  onClick={() => copyText('webhook', suggestedWebhookUrl)}
                  className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedKey === 'webhook' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Copiar</span>
                </button>
              </div>
            </div>

            <div className="pt-1 text-xs text-neutral-500 space-y-1">
              <p>
                Segredo compartilhado (<code className="font-mono text-[11px]">WHATSAPP_ENGINE_SECRET</code>):{' '}
                <strong className={status?.secretConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {status?.secretConfigured ? 'Configurado no servidor' : 'Não definido'}
                </strong>
              </p>
              <p>
                Agente de IA Gemini:{' '}
                <strong className={status?.geminiConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {status?.geminiConfigured ? 'Ativo no servidor' : 'Aguardando configuração nos Secrets'}
                </strong>
              </p>
            </div>

            {!engineUrlLockedByEnv && (
              <button
                type="button"
                onClick={() => handleSaveConfig({ engineUrl: config.engineUrl, webhookUrl: suggestedWebhookUrl })}
                disabled={savingConfig}
                className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingConfig ? 'Salvando...' : 'Salvar URL e Testar Conexão'}
              </button>
            )}

            <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-1.5 text-[11px] text-neutral-600 dark:text-neutral-400">
              <p className="font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-orange-500" />
                <span>Resumo rápido (guia completo em COMO-USAR-WHATSAPP.md)</span>
              </p>
              <ol className="list-decimal list-inside space-y-1">
                <li>Abra a pasta <code className="font-mono">/whatsapp-engine</code> no seu computador.</li>
                <li>Clique em <code className="font-mono">iniciar-windows.bat</code> (ou <code className="font-mono">iniciar-mac.sh</code>).</li>
                <li>Inicie o ngrok grátis apontando para a porta <code className="font-mono">3001</code>.</li>
                <li>Cole a URL fixa do ngrok acima, salve e leia o QR Code.</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ABA 3: AUTOMAÇÕES & IA TIRA-DÚVIDAS                                  */}
      {/* ==================================================================== */}
      {subTab === 'automacoes' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Disparos Automáticos do Agendamento
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Clique em uma variável para copiar e usar nos textos abaixo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {TEMPLATE_VARS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => copyText(v, v)}
                    className="px-2 py-1 rounded-md bg-neutral-100 dark:bg-neutral-800 hover:bg-orange-50 dark:hover:bg-orange-950/50 text-[11px] font-mono text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 cursor-pointer"
                  >
                    {copiedKey === v ? 'Copiado!' : v}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {(
                [
                  {
                    toggleKey: 'autoConfirmBooking',
                    textKey: 'templateConfirmBooking',
                    title: '1. Confirmação ao agendar na página pública',
                    desc: 'Enviada imediatamente quando o lead confirma ou remarca um horário.'
                  },
                  {
                    toggleKey: 'autoReminder24h',
                    textKey: 'templateReminder24h',
                    title: '2a. Lembrete 24 horas antes',
                    desc: 'Agendado automaticamente no motor com trava anti-duplicidade.'
                  },
                  {
                    toggleKey: 'autoReminder30min',
                    textKey: 'templateReminder30min',
                    title: '2b. Lembrete 30 minutos antes',
                    desc: 'Aviso rápido pouco antes do horário do evento.'
                  },
                  {
                    toggleKey: 'autoNoShowRebook',
                    textKey: 'templateNoShowRebook',
                    title: '3. Convite de remarcação (Não compareceu)',
                    desc: 'Disparado quando o agendamento vence como NO_SHOW (enviado 1 vez).'
                  },
                  {
                    toggleKey: 'autoCancelNotice',
                    textKey: 'templateCancelNotice',
                    title: '4. Aviso de cancelamento',
                    desc: 'Enviado ao cancelar pelo link público ou pelo painel administrativo.'
                  }
                ] as Array<{
                  toggleKey: keyof WhatsAppConfig;
                  textKey: keyof WhatsAppConfig;
                  title: string;
                  desc: string;
                }>
              ).map((item) => {
                const enabled = Boolean(config[item.toggleKey]);
                return (
                  <div
                    key={item.toggleKey}
                    className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-950/50 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-neutral-900 dark:text-white">{item.title}</p>
                        <p className="text-[11px] text-neutral-500">{item.desc}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() =>
                          setConfig((prev) => ({ ...prev, [item.toggleKey]: !enabled }))
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          enabled ? 'bg-orange-600' : 'bg-neutral-300 dark:bg-neutral-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            enabled ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={String(config[item.textKey] || '')}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, [item.textKey]: e.target.value }))
                      }
                      className="w-full rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                    />
                  </div>
                );
              })}

              {/* Fila anti-spam */}
              <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-950/50 space-y-3 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-bold text-neutral-900 dark:text-white">
                    Proteção Anti-Spam da Fila
                  </p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    Define o intervalo mínimo entre envios consecutivos para proteger o número.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-[11px] font-medium text-neutral-600 dark:text-neutral-300">
                    <span>Intervalo (segundos)</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      step={0.5}
                      value={Number((config.antiSpamDelayMs / 1000).toFixed(1))}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          antiSpamDelayMs: Math.max(500, Math.round(Number(e.target.value || 2.5) * 1000))
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-mono"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] font-medium text-neutral-600 dark:text-neutral-300">
                    <span>Pausa após humano (min)</span>
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={config.humanPauseMinutes}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          humanPauseMinutes: Math.max(0, Math.round(Number(e.target.value || 60)))
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-mono"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>

          {/* IA Tira-Dúvidas */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Bot className="w-5 h-5 text-orange-500 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    Agente de IA Tira-Dúvidas Automático
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Responde mensagens recebidas de forma curta e natural. Pausa automaticamente por{' '}
                    <span className="font-mono">{config.humanPauseMinutes} min</span> sempre que um humano responder pelo celular ou pelo chat.
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.aiQaEnabled}
                onClick={() => setConfig((prev) => ({ ...prev, aiQaEnabled: !prev.aiQaEnabled }))}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  config.aiQaEnabled ? 'bg-orange-600' : 'bg-neutral-300 dark:bg-neutral-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    config.aiQaEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-neutral-100 dark:bg-neutral-950 p-1 rounded-lg">
                {(
                  [
                    { id: 'amigavel', label: 'Amigável' },
                    { id: 'profissional', label: 'Profissional' },
                    { id: 'direto', label: 'Direto' }
                  ] as const
                ).map((tone) => (
                  <button
                    key={tone.id}
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, aiTone: tone.id }))}
                    className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      config.aiTone === tone.id
                        ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white shadow-2xs'
                        : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
                    }`}
                  >
                    {tone.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleFillAiContextWithEvents}
                className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-medium cursor-pointer"
              >
                Preencher com eventos publicados
              </button>
            </div>

            <textarea
              rows={5}
              value={config.aiSystemContext}
              onChange={(e) => setConfig((prev) => ({ ...prev, aiSystemContext: e.target.value }))}
              placeholder="Descreva sua empresa, cursos/eventos, endereço, horários, valores e regras de atendimento..."
              className="w-full rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => handleSaveConfig()}
                disabled={savingConfig}
                className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingConfig ? 'Salvando...' : 'Salvar Automações e IA'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ABA 4: RADAR DE OPORTUNIDADES (AGENTE DE IA)                         */}
      {/* ==================================================================== */}
      {subTab === 'radar' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                Radar de Oportunidades & Repick
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5">
                Lê as conversas recentes do WhatsApp, cruza com estágio do CRM, motivo de perda e eventos ativos, e sugere mensagens prontas para envio.
              </p>
              {radarAnalyzedAt && (
                <p className="text-[11px] text-neutral-400 font-mono tabular-nums mt-1">
                  Última análise: {formatDateTimeBr(radarAnalyzedAt)}
                  {radarSummary ? ` · ${radarSummary}` : ''}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleRunRadar}
              disabled={radarLoading}
              className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {radarLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radar className="w-4 h-4" />}
              <span>{radarLoading ? 'Analisando conversas...' : 'Escanear Oportunidades'}</span>
            </button>
          </div>

          {radarItems.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-1.5">
              {(
                [
                  { id: 'ALL', label: 'Todas' },
                  { id: 'REPICK', label: 'Repick' },
                  { id: 'NOVA_OPORTUNIDADE', label: 'Nova Oportunidade' },
                  { id: 'LEAD_QUENTE', label: 'Lead Quente' },
                  { id: 'RISCO_CANCELAMENTO', label: 'Risco de Cancelamento' }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRadarFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    radarFilter === f.id
                      ? 'bg-orange-600 text-white'
                      : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {filteredRadarItems.length === 0 ? (
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-10 text-center space-y-2">
              <Radar className="w-8 h-8 text-neutral-300 dark:text-neutral-700 mx-auto" />
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                {radarAnalyzedAt
                  ? 'Nenhuma oportunidade neste filtro'
                  : 'Nenhuma varredura realizada ainda'}
              </p>
              <p className="text-xs text-neutral-500 max-w-md mx-auto">
                Clique em <strong>Escanear Oportunidades</strong> acima para o agente identificar leads para repick, novos cursos compatíveis com o perfil e conversas quentes.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredRadarItems.map((item, idx) => {
                const key = `${item.phone}_${idx}`;
                const saved = Boolean(radarSavedKeys[key]);
                return (
                  <div
                    key={key}
                    className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3"
                  >
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-neutral-500 flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-orange-600 dark:text-orange-400">
                          {RADAR_CATEGORY_LABEL[item.categoria] || item.categoria}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${RADAR_PRIORITY_STYLE[item.prioridade] || ''}`}>
                          Prioridade {item.prioridade}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatarTelefoneBR(item.phone)}</span>
                      </div>
                      <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                        {item.leadName} — {item.titulo}
                      </h4>
                      <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                        {item.justificativa}
                      </p>
                      {item.ofertaSugerida && (
                        <p className="text-[11px] text-neutral-500">
                          <strong>Sugestão:</strong> {item.ofertaSugerida}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-neutral-500 block">
                        Mensagem sugerida (editável)
                      </label>
                      <textarea
                        rows={3}
                        value={radarDrafts[key] ?? item.mensagemSugerida}
                        onChange={(e) =>
                          setRadarDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        className="w-full rounded-lg bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSendRadarMessage(item, key)}
                        disabled={radarSendingKey === key}
                        className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {radarSendingKey === key ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>Enviar Mensagem</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPhone(normalizePhoneForCompare(item.phone));
                          setSelectedNameFallback(item.leadName);
                          setSubTab('chat');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-medium cursor-pointer"
                      >
                        Abrir Chat
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSaveRadarToCrm(item, key)}
                        disabled={saved}
                        className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        {saved ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                        <span>{saved ? 'Salvo no CRM' : 'Salvar no CRM'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* ABA 5: LEMBRETES AGENDADOS & FILA OFFLINE                            */}
      {/* ==================================================================== */}
      {subTab === 'fila' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Fila offline */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Fila de Pendentes (Offline)
                </h3>
                <p className="text-[11px] text-neutral-500">
                  Mensagens salvas quando o motor estava desligado.
                </p>
              </div>
              {pendingQueue.length > 0 && (
                <button
                  type="button"
                  onClick={handleFlushQueue}
                  disabled={flushingQueue || !status?.connected}
                  className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {flushingQueue ? 'Enviando...' : 'Reenviar Agora'}
                </button>
              )}
            </div>

            {pendingQueue.length === 0 ? (
              <p className="py-8 text-center text-xs text-neutral-500">
                Nenhuma mensagem pendente na fila offline.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-96 overflow-y-auto">
                {pendingQueue.map((p) => (
                  <div key={p.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                        {p.leadName || formatarTelefoneBR(p.phone)} ·{' '}
                        <span className="font-normal text-neutral-500">{p.reason}</span>
                      </p>
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-300 line-clamp-2">
                        {p.text}
                      </p>
                      <p className="text-[10px] font-mono tabular-nums text-neutral-400">
                        {formatDateTimeBr(p.createdAt)}
                        {p.lastError ? ` · ${p.lastError}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await whatsappApi.deletePending(p.id);
                        if (r.ok) setPendingQueue(r.pending || []);
                      }}
                      title="Remover da fila"
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Lembretes agendados */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Lembretes Programados (24h e 30min)
                </h3>
                <p className="text-[11px] text-neutral-500">
                  Controlados pelo agendador único com trava atômica.
                </p>
              </div>
              <button
                type="button"
                onClick={refreshQueueAndReminders}
                className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {reminders.length === 0 ? (
              <p className="py-8 text-center text-xs text-neutral-500">
                Nenhum lembrete agendado no motor.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-96 overflow-y-auto">
                {reminders.slice(0, 50).map((r) => (
                  <div key={r.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                        {r.leadName || formatarTelefoneBR(r.phone)} ·{' '}
                        <span className="font-mono text-[11px] text-orange-600 dark:text-orange-400">
                          {r.type}
                        </span>
                      </p>
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-300 line-clamp-2">
                        {r.message}
                      </p>
                      <p className="text-[10px] font-mono tabular-nums text-neutral-400">
                        Disparo: {formatDateTimeBr(r.scheduledFor)} ·{' '}
                        <span
                          className={
                            r.status === 'sent'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : r.status === 'pending'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-neutral-400'
                          }
                        >
                          {r.status === 'pending'
                            ? 'Pendente'
                            : r.status === 'sent'
                              ? 'Enviado'
                              : r.status === 'cancelled'
                                ? 'Cancelado'
                                : 'Falhou'}
                        </span>
                      </p>
                    </div>
                    {r.status === 'pending' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await whatsappApi.cancelReminders(r.agendamentoId);
                          refreshQueueAndReminders();
                        }}
                        title="Cancelar lembretes deste agendamento"
                        className="text-[11px] text-red-600 dark:text-red-400 hover:underline cursor-pointer shrink-0"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
