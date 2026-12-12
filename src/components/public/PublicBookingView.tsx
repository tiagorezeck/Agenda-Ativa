import React, { useState, useMemo, useEffect, useRef } from 'react';
import { storage } from '../../services/storageService';
import { buildPublicEventRoutePath, isCloudActive } from '../../services/driveSyncService';
import {
  BookingSubmissionPayload,
  BookingSuccessResult,
  WaitlistSuccessResult,
  ProtocolRespostaItem
} from '../../types/api';
import { EventoEntity, CampoFormularioEntity } from '../../types/database';
import { ProtocolVaultModal } from '../protocols/ProtocolVaultModal';
import {
  formatarDataBR,
  formatarMoedaBRL,
  formatarTelefoneBR,
  aplicarMascaraTelefoneBR,
  isTelefoneBRValido,
  sanitizarEmailInput,
  isEmailValido,
  gerarLinkWhatsApp
} from '../../utils/formatters';
import {
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Share2,
  ArrowRight,
  ArrowLeft,
  Sun,
  Moon,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Check,
  Copy,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  ShieldCheck,
  XCircle,
  CalendarClock,
  X,
  Tag,
  Loader2,
  BellRing,
  LayoutGrid,
  PauseCircle,
  Trash2,
  Layers
} from 'lucide-react';

interface PublicBookingViewProps {
  initialSlug?: string;
  initialThankYouClosed?: boolean;
  onSelectSlug?: (slug: string) => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

interface SavedPublicBooking {
  protocolo: string;
  contato: string;
  nome: string;
  email: string;
  whatsapp: string;
  local?: string;
  aluno_ganhador?: string;
  respostas?: ProtocolRespostaItem[];
  evento_nome: string;
  slug_evento: string;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  criado_em: string;
}

const SAVED_BOOKINGS_KEY = 'agenda_ativa_public_bookings_v1';
const SAVED_LEAD_PROFILE_KEY = 'agenda_ativa_public_lead_profile_v1';

const recentEventVisitTimestamps = new Map<string, number>();

function isCampoMarcadoObrigatorio(campo: Partial<CampoFormularioEntity>): boolean {
  const rawObrig: unknown = campo.obrigatorio;
  const byFlag =
    rawObrig === true ||
    /^(true|verdadeiro|sim|1)$/i.test(String(rawObrig ?? '').trim());
  const byAsterisk = /\*\s*$/.test(String(campo.label || '').trim());
  return byFlag || byAsterisk;
}

function limparAsteriscoLabel(label?: string): string {
  return String(label || '').replace(/\s*\*+\s*$/, '').trim();
}

function formatResumoDatasEventoPortal(ev: EventoEntity): string {
  if (ev.modo_datas === 'DATAS_ESPECIFICAS' && Array.isArray(ev.datas_especificas) && ev.datas_especificas.length > 0) {
    const sorted = [...ev.datas_especificas].sort();
    const preview = sorted.slice(0, 3).map((d) => formatarDataBR(d)).join(' · ');
    return sorted.length > 3 ? `${preview} (+${sorted.length - 3})` : preview;
  }
  if (ev.data_inicio && ev.data_fim) {
    return `${formatarDataBR(ev.data_inicio)} até ${formatarDataBR(ev.data_fim)}`;
  }
  if (ev.data_inicio) {
    return `A partir de ${formatarDataBR(ev.data_inicio)}`;
  }
  return 'Agenda recorrente';
}

function readSavedPublicBookings(): SavedPublicBooking[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SAVED_BOOKINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSavedPublicBookings(list: SavedPublicBooking[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SAVED_BOOKINGS_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore
  }
}

function readSavedLeadProfile(): { nome: string; whatsapp: string; email: string; local: string } {
  if (typeof window === 'undefined') return { nome: '', whatsapp: '', email: '', local: '' };
  try {
    const raw = localStorage.getItem(SAVED_LEAD_PROFILE_KEY);
    if (!raw) return { nome: '', whatsapp: '', email: '', local: '' };
    const p = JSON.parse(raw);
    return {
      nome: typeof p?.nome === 'string' ? p.nome : '',
      whatsapp: typeof p?.whatsapp === 'string' ? p.whatsapp : '',
      email: typeof p?.email === 'string' ? p.email : '',
      local: typeof p?.local === 'string' ? p.local : ''
    };
  } catch {
    return { nome: '', whatsapp: '', email: '', local: '' };
  }
}

function writeSavedLeadProfile(profile: { nome: string; whatsapp: string; email: string; local: string }) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SAVED_LEAD_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export const PublicBookingView: React.FC<PublicBookingViewProps> = ({
  initialSlug,
  initialThankYouClosed = false,
  onSelectSlug,
  theme = 'dark',
  onToggleTheme
}) => {
  const [, setSyncTick] = useState(0);
  const trackedVisitsInMountRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsub = storage.subscribe(() => setSyncTick((t) => t + 1));
    return unsub;
  }, []);

  const db = storage.getDatabase();
  const cloudState = storage.getCloudState();
  const cloudConnected = isCloudActive();
  const eventos = db.eventos;

  const [selectedSlug, setSelectedSlug] = useState<string>(initialSlug || '');
  const [viewMode, setViewMode] = useState<'landing' | 'booking'>(() => {
    if (initialThankYouClosed) return 'landing';
    return initialSlug ? 'booking' : 'landing';
  });

  useEffect(() => {
    if (initialThankYouClosed) {
      setViewMode('landing');
      setSelectedSlug('');
      return;
    }
    if (initialSlug) {
      setSelectedSlug(initialSlug);
      setViewMode('booking');
    } else if (initialSlug === '') {
      setSelectedSlug('');
      setViewMode('landing');
    }
  }, [initialSlug, initialThankYouClosed]);

  // Meus Agendamentos salvos localmente (para acompanhamento automático na Landing Page)
  const [savedBookings, setSavedBookings] = useState<SavedPublicBooking[]>(() => readSavedPublicBookings());
  const [dismissedNoShowBanners, setDismissedNoShowBanners] = useState<Record<string, boolean>>({});

  const initialLeadProfile = useMemo(() => readSavedLeadProfile(), []);

  // Etapas do Agendamento: 1 (Dia) -> 2 (Horário) -> 3 (Perguntas)
  const [etapaAtual, setEtapaAtual] = useState<1 | 2 | 3>(1);
  const [dataSelecionada, setDataSelecionada] = useState<string>('');
  const [slotSelecionado, setSlotSelecionado] = useState<{ horaInicio: string; horaFim: string } | null>(null);

  // Campos do Formulário de Agendamento
  const [nome, setNome] = useState(initialLeadProfile.nome);
  const [whatsapp, setWhatsapp] = useState(initialLeadProfile.whatsapp);
  const [email, setEmail] = useState(initialLeadProfile.email);
  const [localResposta, setLocalResposta] = useState('');
  const [respostasCustom, setRespostasCustom] = useState<Record<string, string>>({});
  const [lgpdAceito, setLgpdAceito] = useState(true);

  // Submissão & Página de Agradecimento (transição automática para a Landing Page)
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [erroMsg, setErroMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [resultadoSucesso, setResultadoSucesso] = useState<BookingSuccessResult | null>(null);
  const [thankYouSecondsLeft, setThankYouSecondsLeft] = useState<number>(8);
  const [showThankYouDetails, setShowThankYouDetails] = useState<boolean>(false);
  const [expandedSavedProtocols, setExpandedSavedProtocols] = useState<Record<string, boolean>>({});
  const [copiedSavedProtocol, setCopiedSavedProtocol] = useState<string | null>(null);
  const [adminVaultOpen, setAdminVaultOpen] = useState<boolean>(false);
  const bookingRequestIdRef = useRef<{ signature: string; id: string } | null>(null);

  // Filtro da Landing Page Pública
  const [landingFilter, setLandingFilter] = useState<'TODOS' | 'DISPONIVEIS' | 'INDISPONIVEIS'>('TODOS');
  const [catalogImgErrors, setCatalogImgErrors] = useState<Record<string, boolean>>({});

  // Modal de Evento Indisponível + Cadastro na Lista de Espera
  const [waitlistEvent, setWaitlistEvent] = useState<EventoEntity | null>(null);
  const [wlNome, setWlNome] = useState(initialLeadProfile.nome);
  const [wlWhatsapp, setWlWhatsapp] = useState(initialLeadProfile.whatsapp);
  const [wlEmail, setWlEmail] = useState(initialLeadProfile.email);
  const [wlLocal, setWlLocal] = useState(initialLeadProfile.local);
  const [wlObservacao, setWlObservacao] = useState('');
  const [wlSubmitting, setWlSubmitting] = useState(false);
  const [wlErro, setWlErro] = useState<string | null>(null);
  const [wlSucesso, setWlSucesso] = useState<WaitlistSuccessResult | null>(null);

  // Remarcação / Gerenciamento vinculado estritamente aos cartões deste navegador
  const [selfServiceOpen, setSelfServiceOpen] = useState(false);
  const [ssProtocolo, setSsProtocolo] = useState('');
  const [ssContato, setSsContato] = useState('');
  const [ssResultado, setSsResultado] = useState<ReturnType<typeof storage.findBookingByProtocol> | null>(null);
  const [ssErro, setSsErro] = useState<string | null>(null);
  const [ssSucesso, setSsSucesso] = useState<string | null>(null);
  const [ssBusy, setSsBusy] = useState(false);
  const [ssRemarcarData, setSsRemarcarData] = useState('');
  const [ssRemarcarSlot, setSsRemarcarSlot] = useState<{ horaInicio: string; horaFim: string } | null>(null);

  // Ações inline nos cartões de "Meus Agendamentos" (Cancelar e Lixeira/Apagar)
  const [cardActionConfirm, setCardActionConfirm] = useState<{
    protocolo: string;
    action: 'cancel' | 'delete';
  } | null>(null);
  const [cardBusyProtocol, setCardBusyProtocol] = useState<string | null>(null);
  const [cardFeedback, setCardFeedback] = useState<Record<string, { type: 'error' | 'info'; message: string }>>({});

  const eventoAtual = useMemo(() => {
    if (!selectedSlug) return null;
    const normalizedSlug = selectedSlug.trim().toLowerCase();
    return (
      eventos.find(
        (e) => e.slug.toLowerCase() === normalizedSlug || e.id_evento.toLowerCase() === normalizedSlug
      ) || null
    );
  }, [eventos, selectedSlug]);

  const resumoEventoAtual = useMemo(() => {
    if (!eventoAtual) return null;
    return storage.getEventoDisponibilidadeResumo(eventoAtual);
  }, [eventoAtual, db.agendamentos, db.horarios, db.bloqueios]);

  const edicoesDoEventoAtual = useMemo(() => {
    if (!eventoAtual) return [];
    return eventos
      .filter((e) => e.id_evento_pai === eventoAtual.id_evento && e.status !== 'RASCUNHO')
      .sort((a, b) => (Number(a.numero_edicao) || 0) - (Number(b.numero_edicao) || 0));
  }, [eventos, eventoAtual]);

  const eventoPaiDoAtual = useMemo(() => {
    if (!eventoAtual?.id_evento_pai) return null;
    return eventos.find((e) => e.id_evento === eventoAtual.id_evento_pai) || null;
  }, [eventos, eventoAtual?.id_evento_pai]);

  const isPortalDeEdicoes = Boolean(eventoAtual && edicoesDoEventoAtual.length > 0);

  // Contabiliza visita no link público quando abre diretamente um evento em modo booking
  useEffect(() => {
    if (cloudState.bootstrapping || viewMode !== 'booking' || !eventoAtual?.id_evento) return;
    const evId = eventoAtual.id_evento;
    if (trackedVisitsInMountRef.current.has(evId)) return;

    const now = Date.now();
    const lastTs = recentEventVisitTimestamps.get(evId) || 0;
    trackedVisitsInMountRef.current.add(evId);
    if (now - lastTs < 2500) return;

    recentEventVisitTimestamps.set(evId, now);
    storage.incrementEventoVisita(evId);
  }, [cloudState.bootstrapping, viewMode, eventoAtual?.id_evento]);

  // Informações da Empresa
  const empresaNome = db.config.find((c) => c.chave === 'EMPRESA_NOME')?.valor || 'Agenda Ativa';
  const empresaLogo = db.config.find((c) => c.chave === 'EMPRESA_LOGO')?.valor || '';
  const empresaWhatsapp = db.config.find((c) => c.chave === 'WHATSAPP_CONTATO')?.valor || '';
  const empresaEmail = db.config.find((c) => c.chave === 'EMPRESA_EMAIL')?.valor || '';
  const empresaEndereco = db.config.find((c) => c.chave === 'EMPRESA_ENDERECO')?.valor || '';
  const empresaCnpj = db.config.find((c) => c.chave === 'EMPRESA_CNPJ')?.valor || '';
  const termosLgpd = db.config.find((c) => c.chave === 'TERMOS_LGPD')?.valor || '';

  const [logoErro, setLogoErro] = useState(false);
  const [eventoImgErro, setEventoImgErro] = useState(false);

  useEffect(() => {
    setLogoErro(false);
  }, [empresaLogo]);

  useEffect(() => {
    setEventoImgErro(false);
  }, [eventoAtual?.imagem_url]);

  const prevEventoIdRef = useRef<string | null>(null);
  useEffect(() => {
    const currentId = eventoAtual?.id_evento || null;
    if (prevEventoIdRef.current && currentId && prevEventoIdRef.current !== currentId) {
      setRespostasCustom({});
      setLocalResposta('');
    }
    if (currentId) {
      prevEventoIdRef.current = currentId;
    }
  }, [eventoAtual?.id_evento]);

  const handleOpenEventBooking = (slug: string) => {
    const targetEv = eventos.find((e) => e.slug === slug || e.id_evento === slug);
    if (targetEv) {
      const targetHasEdicoes = eventos.some(
        (c) => c.id_evento_pai === targetEv.id_evento && c.status !== 'RASCUNHO'
      );
      const res = storage.getEventoDisponibilidadeResumo(targetEv);
      if (!res.disponivel && !targetHasEdicoes && viewMode === 'landing') {
        handleOpenUnavailableModal(targetEv);
        return;
      }
    }
    setSelectedSlug(slug);
    setViewMode('booking');
    setEtapaAtual(1);
    setDataSelecionada('');
    setSlotSelecionado(null);
    setLocalResposta('');
    setRespostasCustom({});
    setFieldErrors({});
    setErroMsg(null);
    onSelectSlug?.(slug);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleEnterLandingPage = () => {
    setResultadoSucesso(null);
    setDataSelecionada('');
    setSlotSelecionado(null);
    setEtapaAtual(1);
    setLocalResposta('');
    setRespostasCustom({});
    setFieldErrors({});
    setErroMsg(null);
    setSelectedSlug('');
    setViewMode('landing');
    onSelectSlug?.('');
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', `/agendar${window.location.search}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleOpenUnavailableModal = (ev: EventoEntity) => {
    const profile = readSavedLeadProfile();
    setWlNome((prev) => prev || nome || profile.nome);
    setWlWhatsapp((prev) => prev || whatsapp || profile.whatsapp);
    setWlEmail((prev) => prev || email || profile.email);
    setWlLocal((prev) => prev || profile.local);
    setWlObservacao('');
    setWlErro(null);
    setWlSucesso(null);
    setWaitlistEvent(ev);
  };

  // Campos Dinâmicos do Evento
  const camposDoEvento = useMemo(() => {
    if (!eventoAtual) return [];
    return db.campos_formulario
      .filter((c) => c.id_evento === eventoAtual.id_evento && c.ativo !== false)
      .sort((a, b) => a.ordem - b.ordem);
  }, [eventoAtual, db.campos_formulario]);

  const proximasDatas = useMemo(() => {
    if (!eventoAtual) return [];
    return storage.getEventoProximasDatas(eventoAtual);
  }, [eventoAtual]);

  const slotsDaData = useMemo(() => {
    if (!eventoAtual || !dataSelecionada) return [];
    return storage.getDisponibilidade(eventoAtual.id_evento, dataSelecionada);
  }, [eventoAtual, dataSelecionada, resultadoSucesso, ssSucesso, db.agendamentos, db.bloqueios]);

  const ssDatasRemarcacao = useMemo(() => {
    if (!ssResultado) return [];
    return storage.getEventoProximasDatas(ssResultado.evento);
  }, [ssResultado]);

  const ssSlotsRemarcacao = useMemo(() => {
    if (!ssResultado || !ssRemarcarData) return [];
    return storage.getDisponibilidade(ssResultado.evento.id_evento, ssRemarcarData);
  }, [ssResultado, ssRemarcarData, ssSucesso]);

  const duplicateBookingFound = useMemo(() => {
    if (!eventoAtual) return null;
    const phoneDigits = whatsapp.replace(/\D/g, '');
    const emailClean = email.trim();
    if (phoneDigits.length < 10 && !isEmailValido(emailClean)) return null;
    return storage.findDuplicateBookingForEvent(
      eventoAtual.id_evento,
      phoneDigits.length >= 10 ? whatsapp : '',
      isEmailValido(emailClean) ? emailClean : ''
    );
  }, [eventoAtual, whatsapp, email, db.agendamentos, db.leads]);

  const isBookingSavedInBrowser = (protocolo: string) =>
    savedBookings.some((b) => b.protocolo.toUpperCase() === protocolo.toUpperCase());

  const handleOpenExistingBookingSelfService = (dup: NonNullable<typeof duplicateBookingFound>) => {
    const savedItem = savedBookings.find(
      (b) => b.protocolo.toUpperCase() === dup.agendamento.protocolo.toUpperCase()
    );
    if (!savedItem) return;
    openTrackingForSavedBooking(savedItem);
  };

  const handleSelectData = (iso: string) => {
    setDataSelecionada(iso);
    setSlotSelecionado(null);
    setEtapaAtual(2);
    setFieldErrors({});
    setErroMsg(null);
  };

  const handleSelectSlot = (slot: { horaInicio: string; horaFim: string }) => {
    setSlotSelecionado(slot);
    setEtapaAtual(3);
    setFieldErrors({});
    setErroMsg(null);
  };

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleCustomChange = (campoId: string, val: string) => {
    setRespostasCustom((prev) => ({ ...prev, [campoId]: val }));
    clearFieldError(`campo_${campoId}`);
    if (erroMsg) setErroMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventoAtual || !dataSelecionada || !slotSelecionado) return;

    const dupCheck = storage.findDuplicateBookingForEvent(eventoAtual.id_evento, whatsapp, email);
    if (dupCheck) {
      const contatoDesc =
        dupCheck.matchedBy === 'ambos'
          ? 'WhatsApp e e-mail'
          : dupCheck.matchedBy === 'whatsapp'
          ? 'WhatsApp'
          : 'e-mail';
      setErroMsg(
        `Você já possui um agendamento ativo para este evento (${formatarDataBR(dupCheck.agendamento.data_agendamento)} às ${dupCheck.agendamento.hora_inicio} · Protocolo ${dupCheck.agendamento.protocolo}) com o mesmo ${contatoDesc}. Não é permitido fazer outro agendamento para o mesmo evento.`
      );
      return;
    }

    const nextErrors: Record<string, string> = {};
    const missingSummary: string[] = [];
    let firstInvalidElementId = '';

    const nomeTrim = nome.trim();
    if (!nomeTrim || nomeTrim.length < 2) {
      nextErrors.nome = 'Informe seu nome completo.';
      missingSummary.push('Nome Completo');
      if (!firstInvalidElementId) firstInvalidElementId = 'booking-nome';
    }

    if (!whatsapp.trim() || !isTelefoneBRValido(whatsapp)) {
      nextErrors.whatsapp = 'Informe um WhatsApp válido com DDD no padrão (XX) XXXXX-XXXX.';
      missingSummary.push('WhatsApp com DDD');
      if (!firstInvalidElementId) firstInvalidElementId = 'booking-whatsapp';
    }

    if (email.trim() && !isEmailValido(email)) {
      nextErrors.email = 'Informe um e-mail válido contendo @ (ex: seuemail@exemplo.com).';
      if (!firstInvalidElementId) firstInvalidElementId = 'booking-email';
    }

    const valorLocalFinal = localResposta.trim();
    const localLabelDisplay = limparAsteriscoLabel(eventoAtual.label_local?.trim() || 'Local (Escola, Bairro, etc.)');
    if (eventoAtual.solicitar_local !== false && !valorLocalFinal) {
      nextErrors.local = `Campo obrigatório: informe ${localLabelDisplay}.`;
      missingSummary.push(localLabelDisplay);
      if (!firstInvalidElementId) firstInvalidElementId = 'booking-local-input';
    }

    const respostasSanitizadas: Record<string, string> = {};
    for (const campo of camposDoEvento) {
      const val = (respostasCustom[campo.id_campo] || '').trim();
      const labelLimpa = limparAsteriscoLabel(campo.label) || 'Campo obrigatório';
      const obrigatorio = isCampoMarcadoObrigatorio(campo);
      const errKey = `campo_${campo.id_campo}`;
      const elId = `booking-campo-${campo.id_campo}`;

      if (obrigatorio && !val) {
        nextErrors[errKey] = `Campo obrigatório: preencha "${labelLimpa}".`;
        missingSummary.push(labelLimpa);
        if (!firstInvalidElementId) firstInvalidElementId = elId;
        continue;
      }

      if (val && campo.tipo === 'TELEFONE' && !isTelefoneBRValido(val)) {
        nextErrors[errKey] = `Informe um telefone válido (XX) XXXXX-XXXX para "${labelLimpa}".`;
        if (!firstInvalidElementId) firstInvalidElementId = elId;
        continue;
      }

      if (val && campo.tipo === 'EMAIL' && !isEmailValido(val)) {
        nextErrors[errKey] = `Informe um e-mail válido contendo @ para "${labelLimpa}".`;
        if (!firstInvalidElementId) firstInvalidElementId = elId;
        continue;
      }

      if (val && campo.tipo === 'NUMERO' && Number.isNaN(Number(val.replace(',', '.')))) {
        nextErrors[errKey] = `Informe apenas números válidos para "${labelLimpa}".`;
        if (!firstInvalidElementId) firstInvalidElementId = elId;
        continue;
      }

      if (val) {
        respostasSanitizadas[campo.id_campo] = val;
      }
    }

    if (!lgpdAceito) {
      nextErrors.lgpd = 'Marque a autorização de tratamento de dados para continuar.';
      missingSummary.push('Autorização LGPD');
      if (!firstInvalidElementId) firstInvalidElementId = 'chk-lgpd';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (missingSummary.length > 0) {
        setErroMsg(`Não foi possível confirmar: preencha todos os campos obrigatórios (*): ${missingSummary.join(', ')}.`);
      } else {
        setErroMsg(Object.values(nextErrors)[0]);
      }
      if (firstInvalidElementId && typeof document !== 'undefined') {
        const targetEl = document.getElementById(firstInvalidElementId);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (typeof (targetEl as HTMLElement).focus === 'function') {
            (targetEl as HTMLElement).focus();
          }
        }
      }
      return;
    }

    setFieldErrors({});
    setErroMsg(null);
    setIsSubmitting(true);

    try {
      let alunoGanhadorExtraido = '';
      let bestAlunoScore = 0;
      for (const campo of camposDoEvento) {
        const val = respostasSanitizadas[campo.id_campo];
        if (!val) continue;
        const refTxt = `${campo.nome_campo || ''} ${campo.label || ''}`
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
        if (hasAlunoKw && !isMetaNaoNome) {
          let score = 1;
          if (refTxt.includes('nome')) score += 3;
          if (refTxt.includes('ganhador') || refTxt.includes('premiado')) score += 1;
          if (score > bestAlunoScore) {
            bestAlunoScore = score;
            alunoGanhadorExtraido = val;
          }
        }
      }

      const attemptSig = [
        eventoAtual.slug,
        dataSelecionada,
        slotSelecionado.horaInicio,
        whatsapp.replace(/\D/g, ''),
        email.trim().toLowerCase()
      ].join('|');

      if (!bookingRequestIdRef.current || bookingRequestIdRef.current.signature !== attemptSig) {
        bookingRequestIdRef.current = {
          signature: attemptSig,
          id: `BK-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`
        };
      }

      const payload: BookingSubmissionPayload = {
        slug_evento: eventoAtual.slug,
        data: dataSelecionada,
        hora_inicio: slotSelecionado.horaInicio,
        hora_fim: slotSelecionado.horaFim,
        nome: nomeTrim,
        whatsapp: whatsapp.trim(),
        email: email.trim().toLowerCase(),
        local: valorLocalFinal,
        aluno_ganhador: alunoGanhadorExtraido || undefined,
        request_id: bookingRequestIdRef.current.id,
        respostas_customizadas: respostasSanitizadas
      };

      const result = await storage.createBookingWithCloud(payload);
      bookingRequestIdRef.current = null;

      const respostasComLabel: ProtocolRespostaItem[] =
        Array.isArray(result.respostas) && result.respostas.length > 0
          ? result.respostas
          : camposDoEvento
              .filter((c) => Boolean((respostasSanitizadas[c.id_campo] || '').trim()))
              .map((c) => ({
                id_campo: c.id_campo,
                label: limparAsteriscoLabel(c.label || c.nome_campo) || c.id_campo,
                valor: (respostasSanitizadas[c.id_campo] || '').trim()
              }));

      const newSavedItem: SavedPublicBooking = {
        protocolo: result.protocolo,
        contato: whatsapp.trim(),
        nome: nome.trim(),
        email: email.trim().toLowerCase(),
        whatsapp: whatsapp.trim(),
        local: valorLocalFinal || undefined,
        aluno_ganhador: alunoGanhadorExtraido || undefined,
        respostas: respostasComLabel,
        evento_nome: result.evento_nome,
        slug_evento: eventoAtual.slug,
        data: result.data,
        hora_inicio: result.hora_inicio,
        hora_fim: result.hora_fim,
        criado_em: new Date().toISOString()
      };
      const updatedBookings = [
        newSavedItem,
        ...savedBookings.filter((b) => b.protocolo !== newSavedItem.protocolo)
      ];
      setSavedBookings(updatedBookings);
      writeSavedPublicBookings(updatedBookings);

      const profileToSave = {
        nome: nome.trim(),
        whatsapp: whatsapp.trim(),
        email: email.trim().toLowerCase(),
        local: valorLocalFinal
      };
      writeSavedLeadProfile(profileToSave);
      setWlNome(profileToSave.nome);
      setWlWhatsapp(profileToSave.whatsapp);
      setWlEmail(profileToSave.email);
      setWlLocal(profileToSave.local);

      setThankYouSecondsLeft(8);
      setResultadoSucesso(result);
      window.history.replaceState(
        {},
        '',
        `${buildPublicEventRoutePath(eventoAtual.slug, eventoAtual.fase_atual)}/obrigado${window.location.search}`
      );
    } catch (err: any) {
      setErroMsg(err.message || 'Erro ao realizar agendamento.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Transição automática da tela de agradecimento para a Landing Page Pública
  useEffect(() => {
    if (!resultadoSucesso) return;
    if (thankYouSecondsLeft <= 0) {
      handleEnterLandingPage();
      return;
    }
    const timer = window.setTimeout(() => {
      setThankYouSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resultadoSucesso, thankYouSecondsLeft]);

  const handleSubmitWaitlist = async (e: React.FormEvent, targetEvento: EventoEntity) => {
    e.preventDefault();
    if (!wlNome.trim() || !wlWhatsapp.trim()) {
      setWlErro('Preencha seu Nome Completo e WhatsApp com DDD.');
      return;
    }
    if (!isTelefoneBRValido(wlWhatsapp)) {
      setWlErro('Informe um WhatsApp válido com DDD no padrão (XX) XXXXX-XXXX.');
      return;
    }
    if (wlEmail.trim() && !isEmailValido(wlEmail)) {
      setWlErro('Informe um e-mail válido contendo @.');
      return;
    }

    setWlErro(null);
    setWlSubmitting(true);
    try {
      const targetResumo = storage.getEventoDisponibilidadeResumo(targetEvento);
      const res = await storage.createWaitlistWithCloud({
        slug_evento: targetEvento.slug || targetEvento.id_evento,
        nome: wlNome.trim(),
        whatsapp: wlWhatsapp.trim(),
        email: wlEmail.trim().toLowerCase(),
        local: wlLocal.trim() || undefined,
        motivo: targetResumo.tituloStatus,
        observacoes: wlObservacao.trim() || undefined
      });
      writeSavedLeadProfile({
        nome: wlNome.trim(),
        whatsapp: wlWhatsapp.trim(),
        email: wlEmail.trim().toLowerCase(),
        local: wlLocal.trim()
      });
      setWlSucesso(res);
    } catch (err: any) {
      setWlErro(err.message || 'Não foi possível registrar seu interesse no momento.');
    } finally {
      setWlSubmitting(false);
    }
  };

  const openTrackingForSavedBooking = (item: SavedPublicBooking) => {
    if (!isBookingSavedInBrowser(item.protocolo)) return;
    setSsProtocolo(item.protocolo);
    setSsContato(item.contato || item.whatsapp || item.email);
    setSsErro(null);
    setSsSucesso(null);
    setSsRemarcarData('');
    setSsRemarcarSlot(null);
    setSelfServiceOpen(true);
    try {
      const found = storage.findBookingByProtocol(item.protocolo, item.contato || item.whatsapp || item.email);
      setSsResultado(found);
    } catch (err: any) {
      setSsResultado(null);
      setSsErro(err.message || 'Não foi possível localizar nos dados atuais.');
    }
  };

  const handleGoToMeusAgendamentos = () => {
    if (viewMode !== 'landing') {
      handleEnterLandingPage();
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const el = document.getElementById('meus-agendamentos');
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const handleCardCancelBooking = async (item: SavedPublicBooking) => {
    if (!isBookingSavedInBrowser(item.protocolo)) return;
    const liveAgd = db.agendamentos.find((a) => a.protocolo.toUpperCase() === item.protocolo.toUpperCase());
    const eventoCard = db.eventos.find(
      (ev) => ev.id_evento === liveAgd?.id_evento || ev.slug === item.slug_evento
    );
    const dataRef = liveAgd?.data_agendamento || item.data;
    const horaRef = liveAgd?.hora_inicio || item.hora_inicio;
    const check = storage.getCancellationEligibility(eventoCard, dataRef, horaRef, liveAgd?.status);

    if (!check.allowed) {
      setCardFeedback((prev) => ({
        ...prev,
        [item.protocolo]: {
          type: 'error',
          message: check.reason || 'Não pode mais cancelar este agendamento.'
        }
      }));
      setCardActionConfirm(null);
      return;
    }

    setCardBusyProtocol(item.protocolo);
    setCardFeedback((prev) => {
      const next = { ...prev };
      delete next[item.protocolo];
      return next;
    });
    try {
      await storage.cancelBookingByProtocol(
        item.protocolo,
        item.contato || item.whatsapp || item.email,
        'Cancelado pelo cliente no portal do navegador'
      );
      setCardActionConfirm(null);
    } catch (err: any) {
      setCardFeedback((prev) => ({
        ...prev,
        [item.protocolo]: {
          type: 'error',
          message: err?.message || 'Não foi possível cancelar este agendamento.'
        }
      }));
      setCardActionConfirm(null);
    } finally {
      setCardBusyProtocol(null);
    }
  };

  const handleCardDeleteBooking = async (item: SavedPublicBooking) => {
    if (!isBookingSavedInBrowser(item.protocolo)) return;
    const liveAgd = db.agendamentos.find((a) => a.protocolo.toUpperCase() === item.protocolo.toUpperCase());
    const liveStatus = liveAgd?.status || 'CONFIRMADO';
    const eventoCard = db.eventos.find(
      (ev) => ev.id_evento === liveAgd?.id_evento || ev.slug === item.slug_evento
    );

    setCardBusyProtocol(item.protocolo);
    setCardFeedback((prev) => {
      const next = { ...prev };
      delete next[item.protocolo];
      return next;
    });

    try {
      storage.processarExpiracoesNoShow();
      const statusAtualCard = liveAgd?.status || liveStatus;
      // Se ainda está confirmado no sistema (não expirado), cancela primeiro liberando a vaga (respeitando o prazo limite)
      if (liveAgd && statusAtualCard === 'CONFIRMADO') {
        const check = storage.getCancellationEligibility(
          eventoCard,
          liveAgd.data_agendamento,
          liveAgd.hora_inicio,
          liveStatus
        );
        if (!check.allowed) {
          setCardFeedback((prev) => ({
            ...prev,
            [item.protocolo]: {
              type: 'error',
              message:
                check.reason ||
                'O prazo limite para cancelar já encerrou; não é possível excluir este agendamento ativo online.'
            }
          }));
          setCardActionConfirm(null);
          return;
        }
        await storage.cancelBookingByProtocol(
          item.protocolo,
          item.contato || item.whatsapp || item.email,
          'Excluído e cancelado pelo cliente na lixeira pública'
        );
      }

      const nextSaved = savedBookings.filter(
        (b) => b.protocolo.toUpperCase() !== item.protocolo.toUpperCase()
      );
      setSavedBookings(nextSaved);
      writeSavedPublicBookings(nextSaved);
      setCardActionConfirm(null);
    } catch (err: any) {
      setCardFeedback((prev) => ({
        ...prev,
        [item.protocolo]: {
          type: 'error',
          message: err?.message || 'Não foi possível excluir este agendamento.'
        }
      }));
      setCardActionConfirm(null);
    } finally {
      setCardBusyProtocol(null);
    }
  };

  const handleCancelarProtocolo = async () => {
    if (!ssResultado) return;
    setSsErro(null);
    setSsSucesso(null);
    setSsBusy(true);
    try {
      await storage.cancelBookingByProtocol(ssProtocolo, ssContato);
      const updated = storage.findBookingByProtocol(ssProtocolo, ssContato);
      setSsResultado(updated);
      setSsSucesso('Agendamento cancelado com sucesso! A vaga foi liberada automaticamente.');
    } catch (err: any) {
      setSsErro(err.message || 'Não foi possível cancelar.');
    } finally {
      setSsBusy(false);
    }
  };

  const handleRemarcarProtocolo = async () => {
    if (!ssResultado || !ssRemarcarData || !ssRemarcarSlot) return;
    setSsErro(null);
    setSsSucesso(null);
    setSsBusy(true);
    try {
      await storage.rescheduleBookingByProtocol(
        ssProtocolo,
        ssContato,
        ssRemarcarData,
        ssRemarcarSlot.horaInicio,
        ssRemarcarSlot.horaFim
      );
      const updated = storage.findBookingByProtocol(ssProtocolo, ssContato);
      setSsResultado(updated);
      const nextSaved = savedBookings.map((b) =>
        b.protocolo === updated.agendamento.protocolo
          ? {
              ...b,
              data: updated.agendamento.data_agendamento,
              hora_inicio: updated.agendamento.hora_inicio,
              hora_fim: updated.agendamento.hora_fim
            }
          : b
      );
      setSavedBookings(nextSaved);
      writeSavedPublicBookings(nextSaved);
      setSsRemarcarData('');
      setSsRemarcarSlot(null);
      setSsSucesso(
        `Agendamento remarcado para ${formatarDataBR(updated.agendamento.data_agendamento)} às ${updated.agendamento.hora_inicio}!`
      );
    } catch (err: any) {
      setSsErro(err.message || 'Não foi possível remarcar.');
    } finally {
      setSsBusy(false);
    }
  };

  // --- CATÁLOGO DE EVENTOS PARA A LANDING PAGE ---
  const eventosCatalogo = useMemo(() => {
    const publishedParents = new Set(
      eventos.filter((e) => e.status !== 'RASCUNHO' && !e.id_evento_pai).map((e) => e.id_evento)
    );

    return eventos
      .filter((ev) => ev.status !== 'RASCUNHO' && (!ev.id_evento_pai || !publishedParents.has(ev.id_evento_pai)))
      .map((ev) => {
        const ownResumo = storage.getEventoDisponibilidadeResumo(ev);
        const edicoesFilhas = eventos
          .filter((c) => c.id_evento_pai === ev.id_evento && c.status !== 'RASCUNHO')
          .sort((a, b) => (Number(a.numero_edicao) || 0) - (Number(b.numero_edicao) || 0));

        if (edicoesFilhas.length === 0) {
          return {
            evento: ev,
            resumo: ownResumo,
            edicoesFilhas: [] as Array<{ evento: EventoEntity; resumo: ReturnType<typeof storage.getEventoDisponibilidadeResumo> }>
          };
        }

        const edicoesComResumo = edicoesFilhas.map((ed) => ({
          evento: ed,
          resumo: storage.getEventoDisponibilidadeResumo(ed)
        }));
        const abertas = edicoesComResumo.filter((i) => i.resumo.disponivel);
        const totalVagas = abertas.reduce((acc, i) => acc + i.resumo.vagasTotais, 0);
        const totalDatas = abertas.reduce((acc, i) => acc + i.resumo.datasComVaga, 0);

        return {
          evento: ev,
          edicoesFilhas: edicoesComResumo,
          resumo: {
            ...ownResumo,
            disponivel: abertas.length > 0 || ownResumo.disponivel,
            vagasTotais: totalVagas + (ownResumo.disponivel ? ownResumo.vagasTotais : 0),
            datasComVaga: totalDatas + (ownResumo.disponivel ? ownResumo.datasComVaga : 0),
            tituloStatus:
              abertas.length > 0
                ? `${abertas.length} de ${edicoesComResumo.length} edições abertas`
                : `${edicoesComResumo.length} edições · Agenda fechada`
          }
        };
      });
  }, [eventos, db.agendamentos, db.horarios, db.bloqueios]);

  const eventosFiltrados = useMemo(() => {
    if (landingFilter === 'DISPONIVEIS') {
      return eventosCatalogo.filter((item) => item.resumo.disponivel);
    }
    if (landingFilter === 'INDISPONIVEIS') {
      return eventosCatalogo.filter((item) => !item.resumo.disponivel);
    }
    return eventosCatalogo;
  }, [eventosCatalogo, landingFilter]);

  const countDisponiveis = eventosCatalogo.filter((i) => i.resumo.disponivel).length;
  const countIndisponiveis = eventosCatalogo.length - countDisponiveis;

  // --- PÁGINA DE AGRADECIMENTO & PROTOCOLO -> ENTRA NA LANDING PAGE ---
  if (resultadoSucesso) {
    const primeiroNome = nome.trim().split(/\s+/)[0] || 'Cliente';
    const progressPercent = Math.max(0, Math.min(100, (thankYouSecondsLeft / 8) * 100));
    const linkWhatsAppConfirmacao = gerarLinkWhatsApp(
      empresaWhatsapp || '5511999998888',
      `Olá! Meu nome é *${nome}* e acabei de confirmar meu agendamento para o evento *${resultadoSucesso.evento_nome}* no dia *${formatarDataBR(resultadoSucesso.data)}* às *${resultadoSucesso.hora_inicio}*.\n\nMeu Protocolo é: *${resultadoSucesso.protocolo}*.`
    );

    return (
      <div className="min-h-screen bg-neutral-100 dark:bg-neutral-950 py-6 sm:py-10 px-4 sm:px-6 flex items-center justify-center text-neutral-900 dark:text-neutral-100 transition-colors">
        <div className="max-w-lg w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5 text-center">
          <div className="w-14 h-14 rounded-full bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-neutral-900 dark:text-white">
              Obrigado pelo seu agendamento, {primeiroNome}!
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Sua vaga foi reservada com sucesso. Guarde o protocolo abaixo para acompanhar ou alterar seu atendimento na Landing Page.
            </p>
          </div>

          <div className="py-3 px-4 border-y border-neutral-200 dark:border-neutral-800 space-y-1">
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-medium block">
              Número do Protocolo
            </span>
            <p className="text-lg font-bold font-mono tabular-nums text-orange-600 dark:text-orange-400 tracking-wider">
              {resultadoSucesso.protocolo}
            </p>
          </div>

          <div className="text-left text-xs space-y-2 text-neutral-700 dark:text-neutral-300">
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400 shrink-0">Evento:</span>
              <strong className="text-neutral-900 dark:text-white text-right truncate">
                {resultadoSucesso.evento_nome}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400 shrink-0">Data e Horário:</span>
              <strong className="font-mono tabular-nums text-neutral-900 dark:text-white text-right">
                {formatarDataBR(resultadoSucesso.data)} às {resultadoSucesso.hora_inicio}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400 shrink-0">Participante:</span>
              <span className="text-neutral-900 dark:text-white text-right truncate">{nome}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-500 dark:text-neutral-400 shrink-0">WhatsApp:</span>
              <span className="font-mono tabular-nums text-neutral-900 dark:text-white">
                {formatarTelefoneBR(whatsapp)}
              </span>
            </div>
            {localResposta.trim() && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400 shrink-0">Local / Origem:</span>
                <span className="text-neutral-900 dark:text-white font-medium text-right truncate">
                  {localResposta.trim()}
                </span>
              </div>
            )}

            {/* Seta recolhida com todas as respostas do protocolo */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowThankYouDetails((v) => !v)}
                className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950/70 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
              >
                <span>{showThankYouDetails ? 'Ocultar dados completos' : 'Ver todas as respostas do protocolo'}</span>
                {showThankYouDetails ? (
                  <ChevronUp className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                )}
              </button>

              {showThankYouDetails && (
                <div className="mt-2 p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1.5 text-[11px]">
                  {email.trim() && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500 dark:text-neutral-400">E-mail:</span>
                      <span className="text-neutral-900 dark:text-white text-right break-all">{email.trim()}</span>
                    </div>
                  )}
                  {(resultRespostas =>
                    resultRespostas.map((r, idx) => (
                      <div key={`${r.id_campo}-${idx}`} className="flex items-start justify-between gap-2">
                        <span className="text-neutral-500 dark:text-neutral-400">{r.label}:</span>
                        <span className="text-neutral-900 dark:text-white font-medium text-right break-words">
                          {r.valor}
                        </span>
                      </div>
                    )))(
                    Array.isArray(resultadoSucesso.respostas) && resultadoSucesso.respostas.length > 0
                      ? resultadoSucesso.respostas
                      : camposDoEvento
                          .filter((c) => Boolean((respostasCustom[c.id_campo] || '').trim()))
                          .map((c) => ({
                            id_campo: c.id_campo,
                            label: limparAsteriscoLabel(c.label || c.nome_campo) || c.id_campo,
                            valor: (respostasCustom[c.id_campo] || '').trim()
                          }))
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="p-3.5 bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 rounded-xl text-left text-xs text-orange-900 dark:text-orange-200">
            <p className="font-semibold mb-1">Orientações do Atendimento</p>
            <p className="leading-relaxed">{resultadoSucesso.mensagem_confirmacao}</p>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-600 dark:text-neutral-400">
                Entrando no portal de eventos e acompanhamentos em:
              </span>
              <span className="font-mono tabular-nums font-bold text-orange-600 dark:text-orange-400">
                {thankYouSecondsLeft}s
              </span>
            </div>
            <div className="w-full h-1.5 bg-neutral-200 dark:bg-neutral-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-orange-500 transition-all duration-1000 ease-linear"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={handleEnterLandingPage}
              className="w-full py-3 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
            >
              <span>Acompanhar Meu Agendamento e Ver Eventos</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {empresaWhatsapp && (
              <a
                href={linkWhatsAppConfirmacao}
                target="_blank"
                rel="noreferrer"
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Share2 className="w-4 h-4" />
                <span>Enviar Comprovante pelo WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- TELA INICIAL DE CARREGAMENTO ---
  const isInitialLoading =
    cloudState.bootstrapping ||
    (cloudConnected && !cloudState.loadedFromCloud && !cloudState.lastError);

  if (isInitialLoading) {
    return (
      <div className="min-h-screen bg-neutral-100 dark:bg-neutral-950 px-4 flex items-center justify-center text-neutral-900 dark:text-neutral-100 transition-colors">
        <div className="max-w-sm w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 shadow-sm text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 text-orange-600 dark:text-orange-400 flex items-center justify-center mx-auto">
            <Loader2 className="w-7 h-7 animate-spin" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-neutral-900 dark:text-white">
              Carregando portal de eventos
            </h1>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Buscando agendas, vagas e eventos disponíveis em tempo real...
            </p>
          </div>
        </div>
      </div>
    );
  }

  // --- RENDERIZAÇÃO DO TOPO COMUM (3 ZONAS LIMPAS) ---
  const renderTopBar = () => (
    <header className="w-full bg-white/80 dark:bg-neutral-900/80 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 sticky top-0 z-30 shrink-0">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
        {/* Marca */}
        <button
          type="button"
          onClick={handleEnterLandingPage}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
        >
          {empresaLogo && !logoErro ? (
            <img
              src={empresaLogo}
              alt={empresaNome}
              referrerPolicy="no-referrer"
              onError={() => setLogoErro(true)}
              className="w-8 h-8 rounded-lg object-cover border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-orange-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
              {empresaNome.charAt(0).toUpperCase()}
            </div>
          )}

          <span className="text-sm font-bold tracking-tight text-neutral-900 dark:text-white whitespace-nowrap truncate">
            {empresaNome}
          </span>
        </button>

        {/* Navegação Central */}
        <nav className="hidden md:flex items-center gap-8 text-xs font-medium text-neutral-600 dark:text-neutral-300">
          <button
            type="button"
            onClick={handleEnterLandingPage}
            className={`whitespace-nowrap transition-colors cursor-pointer ${
              viewMode === 'landing'
                ? 'text-orange-600 dark:text-orange-400 font-semibold'
                : 'hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            Eventos Abertos
          </button>
          <button
            type="button"
            onClick={handleGoToMeusAgendamentos}
            className="whitespace-nowrap hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            Meus Agendamentos
          </button>
        </nav>

        {/* Ações */}
        <div className="flex items-center gap-2 shrink-0">
          {viewMode === 'booking' && (
            <button
              type="button"
              onClick={handleEnterLandingPage}
              className="px-3 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-orange-500 shrink-0" />
              <span className="hidden sm:inline">Todos os Eventos</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleGoToMeusAgendamentos}
            className="px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:border-orange-500 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CalendarClock className="w-3.5 h-3.5 text-orange-500 shrink-0" />
            <span>Meus Agendamentos</span>
            {savedBookings.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300 font-mono text-[10px] font-bold">
                {savedBookings.length}
              </span>
            )}
          </button>

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
              className="px-2.5 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white transition-colors flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Claro</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-500" />
                  <span className="hidden sm:inline">Escuro</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );

  const getExpiredNoShowBannerItem = (onlyEvento?: EventoEntity | null) => {
    for (const item of savedBookings) {
      if (!item || dismissedNoShowBanners[item.protocolo]) continue;
      const liveAgd = db.agendamentos.find(
        (a) => a.protocolo.toUpperCase() === item.protocolo.toUpperCase()
      );
      const eventoItem = db.eventos.find(
        (ev) => ev.id_evento === liveAgd?.id_evento || ev.slug === item.slug_evento
      );
      if (onlyEvento) {
        const sameEvent =
          (eventoItem && eventoItem.id_evento === onlyEvento.id_evento) ||
          (item.slug_evento && item.slug_evento === onlyEvento.slug);
        if (!sameEvent) continue;
      }
      if (eventoItem && eventoItem.agenda_publica_ativa === false) continue;

      const dataItem = liveAgd?.data_agendamento || item.data;
      const horaItem = liveAgd?.hora_inicio || item.hora_inicio;
      const horaFimItem = liveAgd?.hora_fim || horaItem;
      const rawStatus = liveAgd?.status || 'CONFIRMADO';
      if (rawStatus !== 'CONFIRMADO' && rawStatus !== 'NO_SHOW') continue;

      const expirado = storage.isAgendamentoDiaExpirado(
        dataItem,
        eventoItem?.id_evento,
        horaFimItem
      );
      if (!expirado) continue;

      // Se o lead já fez uma nova marcação ativa (ou já foi atendido) nesse mesmo evento, não exibe o banner
      const jaRemarcouOuAtendido = savedBookings.some((other) => {
        if (other.protocolo.toUpperCase() === item.protocolo.toUpperCase()) return false;
        const otherAgd = db.agendamentos.find(
          (a) => a.protocolo.toUpperCase() === other.protocolo.toUpperCase()
        );
        const sameEv =
          (eventoItem && otherAgd?.id_evento === eventoItem.id_evento) ||
          (item.slug_evento && other.slug_evento === item.slug_evento);
        if (!sameEv) return false;
        const otherStatus = otherAgd?.status || 'CONFIRMADO';
        if (otherStatus === 'REALIZADO') return true;
        if (otherStatus === 'CONFIRMADO') {
          const otherExp = storage.isAgendamentoDiaExpirado(
            otherAgd?.data_agendamento || other.data,
            eventoItem?.id_evento,
            otherAgd?.hora_fim || otherAgd?.hora_inicio || other.hora_inicio
          );
          return !otherExp;
        }
        return false;
      });
      if (jaRemarcouOuAtendido) continue;

      return {
        item,
        eventoItem,
        dataItem,
        horaItem
      };
    }
    return null;
  };

  const renderExpiredNoShowBanner = (onlyEvento?: EventoEntity | null) => {
    const expiredInfo = getExpiredNoShowBannerItem(onlyEvento);
    if (!expiredInfo) return null;
    const { item, eventoItem, dataItem, horaItem } = expiredInfo;
    const eventoNomeBanner = eventoItem?.nome || item.evento_nome || 'seu evento';
    const isDirectEventMode = Boolean(onlyEvento);

    return (
      <div
        role="status"
        className="w-full rounded-2xl border border-amber-300 dark:border-amber-700/80 bg-gradient-to-r from-amber-50 via-orange-50/90 to-amber-50 dark:from-amber-950/60 dark:via-orange-950/45 dark:to-amber-950/60 px-4 py-3 sm:px-5 sm:py-3.5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-400/25 dark:bg-amber-500/20 border border-amber-400/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100 leading-snug">
              Não conseguiu comparecer? Sua remarcação já está liberada!
            </p>
            <p className="text-[11px] sm:text-xs text-amber-900/85 dark:text-amber-200/85 leading-relaxed">
              Seu agendamento de <strong>{eventoNomeBanner}</strong> em{' '}
              <span className="font-mono font-semibold">{formatarDataBR(dataItem)}</span> às{' '}
              <span className="font-mono font-semibold">{horaItem}</span> já passou e foi encerrado como{' '}
              <strong>Não compareceu</strong>. Escolha abaixo uma nova data e horário para ser atendido.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          {(eventoItem?.slug || isDirectEventMode) && (
            <button
              type="button"
              onClick={() => {
                if (isDirectEventMode) {
                  setEtapaAtual(1);
                  setDataSelecionada('');
                  setSlotSelecionado(null);
                  setDismissedNoShowBanners((prev) => ({ ...prev, [item.protocolo]: true }));
                } else if (eventoItem?.slug) {
                  handleOpenEventBooking(eventoItem.slug);
                }
              }}
              className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>{isDirectEventMode ? 'Escolher Nova Data' : 'Remarcar Agora'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setDismissedNoShowBanners((prev) => ({ ...prev, [item.protocolo]: true }))
            }
            title="Fechar aviso"
            aria-label="Fechar aviso de remarcação"
            className="p-1.5 rounded-lg text-amber-800/70 dark:text-amber-300/70 hover:text-amber-950 dark:hover:text-white hover:bg-amber-200/60 dark:hover:bg-amber-900/50 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  // =========================================================================
  // MODO 1: LANDING PAGE PÚBLICA (VINCULADA AO NAVEGADOR + EVENTOS DISPONÍVEIS)
  // =========================================================================
  if (viewMode === 'landing') {
    return (
      <div className="min-h-screen bg-neutral-100 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 flex flex-col transition-colors">
        {renderTopBar()}

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {renderExpiredNoShowBanner()}

          {/* Hero Editorial Compacto */}
          <section className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                Portal Público de Atendimentos · {empresaNome}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900 dark:text-white text-balance">
                Acompanhe seu agendamento e escolha novos eventos
              </h1>
              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                Gerencie os agendamentos feitos neste navegador em tempo real e inscreva-se nos demais eventos abertos ou na lista de espera.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {savedBookings.length > 0 && (
                <button
                  type="button"
                  onClick={handleGoToMeusAgendamentos}
                  className="px-4 py-2.5 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <CalendarClock className="w-3.5 h-3.5 text-orange-400" />
                  <span>Meus Agendamentos ({savedBookings.length})</span>
                </button>
              )}

              {empresaWhatsapp && (
                <a
                  href={gerarLinkWhatsApp(empresaWhatsapp, `Olá! Preciso de atendimento sobre um evento (${empresaNome}).`)}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Falar no WhatsApp</span>
                </a>
              )}
            </div>
          </section>

          {/* Seção: Meus Agendamentos (Exclusivo deste Navegador) */}
          <section id="meus-agendamentos" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-neutral-900 dark:text-white">
                  Meus Agendamentos
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Suas reservas ficam vinculadas com segurança exclusivamente a este navegador.
                </p>
              </div>
            </div>

            {savedBookings.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {savedBookings.map((item) => {
                  const liveAgd = db.agendamentos.find(
                    (a) => a.protocolo.toUpperCase() === item.protocolo.toUpperCase()
                  );
                  const eventoCard = db.eventos.find(
                    (ev) => ev.id_evento === liveAgd?.id_evento || ev.slug === item.slug_evento
                  );
                  const dataExibida = liveAgd?.data_agendamento || item.data;
                  const horaExibida = liveAgd?.hora_inicio || item.hora_inicio;
                  const horaFimExibida = liveAgd?.hora_fim || horaExibida;
                  const rawStatus = liveAgd?.status || 'CONFIRMADO';
                  const isDiaExpirado = storage.isAgendamentoDiaExpirado(
                    dataExibida,
                    eventoCard?.id_evento,
                    horaFimExibida
                  );
                  const liveStatus =
                    rawStatus === 'CONFIRMADO' && isDiaExpirado ? 'NO_SHOW' : rawStatus;
                  const isCancelled = liveStatus === 'CANCELADO';
                  const isExpiredNoShow = liveStatus === 'NO_SHOW' && isDiaExpirado;
                  const isLiberadoRemarcacao = isCancelled || isExpiredNoShow;
                  const cancelEligibility = storage.getCancellationEligibility(
                    eventoCard,
                    dataExibida,
                    horaExibida,
                    liveStatus
                  );
                  const isConfirmingThis = cardActionConfirm?.protocolo === item.protocolo;
                  const isBusyThis = cardBusyProtocol === item.protocolo;
                  const feedback = cardFeedback[item.protocolo];

                  const statusLabel =
                    liveStatus === 'CANCELADO'
                      ? 'Cancelado'
                      : liveStatus === 'REALIZADO'
                      ? 'Realizado'
                      : liveStatus === 'NO_SHOW'
                      ? isExpiredNoShow
                        ? 'Não compareceu · Liberado'
                        : 'Não compareceu'
                      : 'Confirmado';

                  return (
                    <div
                      key={item.protocolo}
                      className={`p-5 border rounded-2xl shadow-sm flex flex-col justify-between gap-4 transition-colors ${
                        isLiberadoRemarcacao
                          ? 'bg-neutral-200/80 dark:bg-neutral-800/75 border-neutral-300 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400'
                          : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100'
                      }`}
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`font-mono text-xs font-bold truncate ${
                                isLiberadoRemarcacao
                                  ? 'text-neutral-500 dark:text-neutral-400 line-through'
                                  : 'text-orange-600 dark:text-orange-400'
                              }`}
                            >
                              {item.protocolo}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (navigator.clipboard) {
                                  navigator.clipboard.writeText(item.protocolo).catch(() => {});
                                }
                                setCopiedSavedProtocol(item.protocolo);
                                setTimeout(
                                  () => setCopiedSavedProtocol((cur) => (cur === item.protocolo ? null : cur)),
                                  1800
                                );
                              }}
                              title="Copiar número do protocolo"
                              className="p-1 rounded text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
                            >
                              {copiedSavedProtocol === item.protocolo ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>

                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide uppercase shrink-0 ${
                              isCancelled
                                ? 'bg-neutral-300 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-200'
                                : liveStatus === 'REALIZADO'
                                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                                : liveStatus === 'NO_SHOW'
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>

                        <h3
                          className={`text-sm sm:text-base font-bold truncate ${
                            isLiberadoRemarcacao
                              ? 'text-neutral-600 dark:text-neutral-300'
                              : 'text-neutral-900 dark:text-white'
                          }`}
                        >
                          {item.evento_nome}
                        </h3>

                        <p
                          className={`text-xs font-mono tabular-nums ${
                            isLiberadoRemarcacao
                              ? 'text-neutral-500 dark:text-neutral-400 line-through'
                              : 'text-neutral-600 dark:text-neutral-400'
                          }`}
                        >
                          {formatarDataBR(dataExibida)} às {horaExibida}
                        </p>

                        {/* Seta recolhida: exibe todas as respostas salvas no protocolo do cliente */}
                        {(() => {
                          const isDetailsOpen = Boolean(expandedSavedProtocols[item.protocolo]);
                          const cleanReason = String(cancelEligibility.reason || '').replace(
                            /^N[ãa]o pode mais cancelar:\s*/i,
                            ''
                          );
                          const liveLead = liveAgd
                            ? db.leads.find((l) => l.id_lead === liveAgd.id_lead)
                            : undefined;
                          const localExibido = item.local || liveAgd?.local || liveLead?.local || '';
                          const alunoExibido =
                            item.aluno_ganhador || liveAgd?.aluno_ganhador || liveLead?.aluno_ganhador || '';
                          const respostasExibidas: ProtocolRespostaItem[] =
                            Array.isArray(item.respostas) && item.respostas.length > 0
                              ? item.respostas
                              : liveAgd
                              ? db.respostas
                                  .filter((r) => r.id_agendamento === liveAgd.id_agendamento)
                                  .map((r) => {
                                    const cf = db.campos_formulario.find((c) => c.id_campo === r.id_campo);
                                    return {
                                      id_campo: r.id_campo,
                                      label: limparAsteriscoLabel(cf?.label || cf?.nome_campo) || r.id_campo,
                                      valor: r.valor
                                    };
                                  })
                              : [];

                          return (
                            <>
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSavedProtocols((prev) => ({
                                      ...prev,
                                      [item.protocolo]: !prev[item.protocolo]
                                    }))
                                  }
                                  className="w-full px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950/60 hover:bg-neutral-100 dark:hover:bg-neutral-800/80 border border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                                >
                                  <span>
                                    {isDetailsOpen ? 'Ocultar dados do protocolo' : 'Ver dados do protocolo'}
                                  </span>
                                  {isDetailsOpen ? (
                                    <ChevronUp className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                                  )}
                                </button>

                                {isDetailsOpen && (
                                  <div className="mt-2 p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1.5 text-[11px]">
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="text-neutral-500 dark:text-neutral-400 shrink-0">Nome:</span>
                                      <span className="font-semibold text-neutral-900 dark:text-white text-right break-words">
                                        {item.nome || liveLead?.nome || '-'}
                                      </span>
                                    </div>
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="text-neutral-500 dark:text-neutral-400 shrink-0">WhatsApp:</span>
                                      <span className="font-mono text-neutral-900 dark:text-white text-right">
                                        {item.whatsapp ? formatarTelefoneBR(item.whatsapp) : '-'}
                                      </span>
                                    </div>
                                    {(item.email || liveLead?.email) && (
                                      <div className="flex items-start justify-between gap-2">
                                        <span className="text-neutral-500 dark:text-neutral-400 shrink-0">E-mail:</span>
                                        <span className="text-neutral-900 dark:text-white text-right break-all">
                                          {item.email || liveLead?.email}
                                        </span>
                                      </div>
                                    )}
                                    {localExibido && (
                                      <div className="flex items-start justify-between gap-2">
                                        <span className="text-neutral-500 dark:text-neutral-400 shrink-0">
                                          {limparAsteriscoLabel(eventoCard?.label_local) || 'Local / Escola'}:
                                        </span>
                                        <span className="font-medium text-neutral-900 dark:text-white text-right break-words">
                                          {localExibido}
                                        </span>
                                      </div>
                                    )}
                                    {alunoExibido &&
                                      !respostasExibidas.some(
                                        (r) => r.valor.trim().toLowerCase() === alunoExibido.trim().toLowerCase()
                                      ) && (
                                        <div className="flex items-start justify-between gap-2">
                                          <span className="text-neutral-500 dark:text-neutral-400 shrink-0">
                                            Aluno:
                                          </span>
                                          <span className="font-medium text-neutral-900 dark:text-white text-right break-words">
                                            {alunoExibido}
                                          </span>
                                        </div>
                                      )}
                                    {respostasExibidas.map((r, idx) => (
                                      <div
                                        key={`${item.protocolo}-${r.id_campo}-${idx}`}
                                        className="flex items-start justify-between gap-2 pt-1 border-t border-neutral-200/60 dark:border-neutral-800/80"
                                      >
                                        <span className="text-neutral-500 dark:text-neutral-400">{r.label}:</span>
                                        <span className="font-medium text-neutral-900 dark:text-white text-right break-words">
                                          {r.valor}
                                        </span>
                                      </div>
                                    ))}
                                    {item.criado_em && (
                                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-neutral-200/60 dark:border-neutral-800/80 text-[10px] text-neutral-400">
                                        <span>Registrado em:</span>
                                        <span className="font-mono">
                                          {new Date(item.criado_em).toLocaleString('pt-BR', {
                                            day: '2-digit',
                                            month: '2-digit',
                                            year: 'numeric',
                                            hour: '2-digit',
                                            minute: '2-digit'
                                          })}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>

                              {isCancelled && (
                                <div className="p-2.5 rounded-xl bg-neutral-300/60 dark:bg-neutral-900/60 border border-neutral-300 dark:border-neutral-700 text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                                  Agendamento Cancelado · Vaga liberada na agenda.
                                </div>
                              )}

                              {isExpiredNoShow && (
                                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200">
                                  <strong>Não compareceu · Remarcação liberada:</strong> o último horário do evento já passou. Este agendamento foi encerrado na página pública e você já pode marcar outra data e horário.
                                </div>
                              )}

                              {liveStatus === 'NO_SHOW' && !isExpiredNoShow && (
                                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                  <span>
                                    Não pode mais cancelar. Você poderá remarcar após o encerramento do último horário do evento de hoje.
                                  </span>
                                </div>
                              )}

                              {liveStatus === 'CONFIRMADO' && !cancelEligibility.allowed && (
                                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                  <span>
                                    <strong>Não pode mais cancelar:</strong> {cleanReason}
                                  </span>
                                </div>
                              )}
                            </>
                          );
                        })()}

                        {feedback && (
                          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300 flex items-start gap-2">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{feedback.message}</span>
                          </div>
                        )}
                      </div>

                      {/* Ações do Cartão */}
                      <div className="pt-3 border-t border-current/10 flex flex-wrap items-center justify-between gap-2">
                        {isConfirmingThis ? (
                          <div className="w-full flex flex-wrap items-center justify-between gap-2 bg-neutral-100 dark:bg-neutral-950/70 p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700">
                            <span className="text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">
                                {cardActionConfirm.action === 'cancel'
                                ? 'Confirmar cancelamento?'
                                : isLiberadoRemarcacao
                                ? 'Remover este cartão?'
                                : 'Excluir e cancelar vaga?'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusyThis}
                                onClick={() => setCardActionConfirm(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer"
                              >
                                Voltar
                              </button>
                              <button
                                type="button"
                                disabled={isBusyThis}
                                onClick={() =>
                                  cardActionConfirm.action === 'cancel'
                                    ? handleCardCancelBooking(item)
                                    : handleCardDeleteBooking(item)
                                }
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                {isBusyThis ? 'Processando...' : 'Confirmar'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              {isLiberadoRemarcacao && eventoCard && (
                                <button
                                  type="button"
                                  disabled={isBusyThis}
                                  onClick={() => handleOpenEventBooking(eventoCard.slug)}
                                  className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer shadow-sm"
                                >
                                  <CalendarClock className="w-3.5 h-3.5" />
                                  <span>
                                    {isExpiredNoShow ? 'Remarcar Nova Data' : 'Fazer Novo Agendamento'}
                                  </span>
                                </button>
                              )}

                              {liveStatus === 'CONFIRMADO' && cancelEligibility.allowed && (
                                <button
                                  type="button"
                                  disabled={isBusyThis}
                                  onClick={() => openTrackingForSavedBooking(item)}
                                  className="px-3 py-1.5 bg-neutral-100 hover:bg-orange-600 text-neutral-800 hover:text-white dark:bg-neutral-800 dark:hover:bg-orange-600 dark:text-neutral-200 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  Remarcar
                                </button>
                              )}

                              {!isCancelled && liveStatus === 'CONFIRMADO' && (
                                <button
                                  type="button"
                                  disabled={isBusyThis || !cancelEligibility.allowed}
                                  onClick={() =>
                                    setCardActionConfirm({ protocolo: item.protocolo, action: 'cancel' })
                                  }
                                  title={
                                    cancelEligibility.allowed
                                      ? 'Cancelar este agendamento'
                                      : cancelEligibility.reason || 'Prazo de cancelamento encerrado'
                                  }
                                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                                    cancelEligibility.allowed
                                      ? 'bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white dark:bg-rose-950/50 dark:hover:bg-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 cursor-pointer'
                                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 border border-neutral-200 dark:border-neutral-700 cursor-not-allowed opacity-70'
                                  }`}
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Cancelar</span>
                                </button>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={isBusyThis}
                              onClick={() =>
                                setCardActionConfirm({ protocolo: item.protocolo, action: 'delete' })
                              }
                              title={
                                isCancelled
                                  ? 'Apagar agendamento da tela'
                                  : 'Apagar e cancelar agendamento'
                              }
                              aria-label="Apagar agendamento"
                              className={`ml-auto p-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                                isCancelled
                                  ? 'bg-neutral-300/70 hover:bg-rose-600 text-neutral-700 hover:text-white dark:bg-neutral-700 dark:hover:bg-rose-600 dark:text-neutral-200 border-neutral-300 dark:border-neutral-600'
                                  : 'bg-neutral-50 hover:bg-rose-600 text-neutral-600 hover:text-white dark:bg-neutral-800 dark:hover:bg-rose-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span className="text-[11px]">Apagar</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-white">
                    Você ainda não possui agendamentos registrados neste navegador
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Ao concluir um agendamento abaixo por este navegador, ele aparecerá automaticamente aqui para acompanhar, remarcar ou cancelar.
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Seção: Catálogo de Eventos Abertos e Indisponíveis */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-neutral-900 dark:text-white">
                  Eventos Disponíveis &amp; Próximas Turmas
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Inscreva-se nos eventos com agenda aberta ou deixe seu contato na lista de espera dos encerrados e pausados.
                </p>
              </div>

              <div className="flex items-center gap-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-1 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => setLandingFilter('TODOS')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    landingFilter === 'TODOS'
                      ? 'bg-orange-600 text-white font-semibold'
                      : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  Todos ({eventosCatalogo.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLandingFilter('DISPONIVEIS')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    landingFilter === 'DISPONIVEIS'
                      ? 'bg-orange-600 text-white font-semibold'
                      : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  Abertos ({countDisponiveis})
                </button>
                <button
                  type="button"
                  onClick={() => setLandingFilter('INDISPONIVEIS')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    landingFilter === 'INDISPONIVEIS'
                      ? 'bg-orange-600 text-white font-semibold'
                      : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  Lista de Espera ({countIndisponiveis})
                </button>
              </div>
            </div>

            {eventosFiltrados.length === 0 ? (
              <div className="p-10 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl text-center space-y-2">
                <Calendar className="w-8 h-8 text-neutral-400 mx-auto" />
                <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                  Nenhum evento encontrado neste filtro
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Alterne para &quot;Todos&quot; ou entre em contato pelos nossos canais de atendimento.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {eventosFiltrados.map(({ evento: ev, resumo, edicoesFilhas }) => {
                  const hasImg = Boolean(ev.imagem_url) && !catalogImgErrors[ev.id_evento];
                  const temEdicoes = edicoesFilhas.length > 0;

                  return (
                    <article
                      key={ev.id_evento}
                      className="p-5 sm:p-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm flex flex-col justify-between gap-5"
                    >
                      <div className="space-y-3.5">
                        {/* Identidade */}
                        <div className="flex items-start gap-3.5">
                          {hasImg ? (
                            <img
                              src={ev.imagem_url}
                              alt={ev.nome}
                              referrerPolicy="no-referrer"
                              onError={() => setCatalogImgErrors((p) => ({ ...p, [ev.id_evento]: true }))}
                              className="w-12 h-12 rounded-xl object-cover border border-neutral-200 dark:border-neutral-800 shrink-0 bg-neutral-50 dark:bg-neutral-950"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-xl bg-orange-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
                              {ev.nome.charAt(0).toUpperCase()}
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                              <span
                                className={
                                  resumo.disponivel
                                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                    : resumo.estado === 'ENCERRADO'
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : 'text-amber-600 dark:text-amber-400 font-semibold'
                                }
                              >
                                {resumo.tituloStatus}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono tabular-nums">{ev.duracao_minutos} min</span>
                            </p>
                            <h3 className="text-base font-bold tracking-tight text-neutral-900 dark:text-white leading-snug">
                              {ev.nome}
                            </h3>
                          </div>
                        </div>

                        <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed whitespace-pre-line break-words line-clamp-6">
                          {ev.descricao || 'Atendimento programado com agendamento online de data e horário.'}
                        </p>

                        {temEdicoes && (
                          <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-1.5">
                            <p className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                              <span>{edicoesFilhas.length} {edicoesFilhas.length === 1 ? 'edição disponível' : 'edições cadastradas'}</span>
                            </p>
                            <div className="space-y-1">
                              {edicoesFilhas.slice(0, 3).map(({ evento: ed, resumo: rEd }) => (
                                <div key={ed.id_evento} className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="text-neutral-600 dark:text-neutral-300 truncate">
                                    • {ed.nome_edicao || ed.nome}
                                  </span>
                                  <span
                                    className={`font-mono tabular-nums shrink-0 ${
                                      rEd.disponivel
                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : 'text-neutral-400 dark:text-neutral-500'
                                    }`}
                                  >
                                    {rEd.disponivel ? `${rEd.vagasTotais} vagas` : 'Fechada'}
                                  </span>
                                </div>
                              ))}
                              {edicoesFilhas.length > 3 && (
                                <p className="text-[10px] text-neutral-400 dark:text-neutral-500">
                                  + {edicoesFilhas.length - 3} outra(s) edição(ões) no portal
                                </p>
                              )}
                            </div>
                          </div>
                        )}

                        {ev.exibir_produto_publico && (ev.produto_nome || (ev.produto_valor && ev.produto_valor > 0)) && (
                          <div className="pt-2.5 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs">
                            <span className="text-neutral-600 dark:text-neutral-300 font-medium truncate">
                              {ev.produto_nome || ev.nome}
                            </span>
                            {ev.produto_valor && ev.produto_valor > 0 ? (
                              <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                                {ev.produto_parcelas && ev.produto_parcelas > 1 && ev.produto_valor_mensal && ev.produto_valor_mensal > 0
                                  ? `${ev.produto_parcelas}x ${formatarMoedaBRL(ev.produto_valor_mensal)}`
                                  : formatarMoedaBRL(ev.produto_valor)}
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>

                      <div className="space-y-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                        <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                          {resumo.disponivel ? (
                            <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                              {resumo.vagasTotais} vaga{resumo.vagasTotais !== 1 ? 's' : ''} em {resumo.datasComVaga} dia{resumo.datasComVaga !== 1 ? 's' : ''}
                            </span>
                          ) : (
                            <span className="text-neutral-500 dark:text-neutral-400">
                              {temEdicoes
                                ? 'Confira as edições no portal deste evento'
                                : resumo.permitirListaEspera
                                ? 'Cadastre-se para ser avisado na reabertura'
                                : 'Indisponível no momento'}
                            </span>
                          )}
                        </div>

                        {temEdicoes ? (
                          <button
                            type="button"
                            onClick={() => handleOpenEventBooking(ev.slug)}
                            className="w-full py-2.5 px-4 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
                          >
                            <span>Ver Edições e Agendar</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : resumo.disponivel ? (
                          <button
                            type="button"
                            onClick={() => handleOpenEventBooking(ev.slug)}
                            className="w-full py-2.5 px-4 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
                          >
                            <span>Agendar neste Evento</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenUnavailableModal(ev)}
                            className="w-full py-2.5 px-4 bg-neutral-100 hover:bg-amber-50 dark:bg-neutral-800 dark:hover:bg-amber-950/40 border border-neutral-200 dark:border-neutral-700 hover:border-amber-400 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            {resumo.estado === 'ENCERRADO' ? (
                              <PauseCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            ) : (
                              <BellRing className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                            <span>
                              {resumo.estado === 'ENCERRADO'
                                ? 'Encerrado · Ver Aviso / Lista de Espera'
                                : resumo.estado === 'ESGOTADO'
                                ? 'Vagas Esgotadas · Avise-me'
                                : 'Agenda Fechada · Lista de Espera'}
                            </span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>

        <footer className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
          <span>
            © {new Date().getFullYear()} {empresaNome}
            {empresaEndereco ? ` · ${empresaEndereco}` : ''}
            {empresaCnpj ? ` · CNPJ ${empresaCnpj}` : ''}
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-500 shrink-0" />
              <span>Agendamento oficial e acompanhamentos</span>
            </span>
            <button
              type="button"
              onClick={() => setAdminVaultOpen(true)}
              title="Acesso restrito ao administrador"
              className="inline-flex items-center gap-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors cursor-pointer"
            >
              <Lock className="w-3 h-3" />
              <span className="sr-only sm:not-sr-only">Admin</span>
            </button>
          </span>
        </footer>

        {adminVaultOpen && (
          <ProtocolVaultModal
            mode="public_admin"
            onClose={() => setAdminVaultOpen(false)}
          />
        )}

        {/* MODAL: EVENTO INDISPONÍVEL + LISTA DE ESPERA */}
        {renderWaitlistModal()}

        {/* Modal Autoatendimento */}
        {renderSelfServiceModal()}
      </div>
    );
  }

  function renderWaitlistModal() {
    if (!waitlistEvent) return null;
    const wResumo = storage.getEventoDisponibilidadeResumo(waitlistEvent);
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  {wResumo.tituloStatus}
                </p>
                <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white truncate">
                  {waitlistEvent.nome}
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWaitlistEvent(null)}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
            {wResumo.mensagem}
          </div>

          {wlSucesso ? (
            <div className="p-5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-center space-y-3">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  Interesse registrado com sucesso!
                </h4>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                  {wlSucesso.mensagem}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWaitlistEvent(null)}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                Voltar para os Eventos
              </button>
            </div>
          ) : wResumo.permitirListaEspera ? (
            <form onSubmit={(e) => handleSubmitWaitlist(e, waitlistEvent)} className="space-y-3 text-xs">
              <div className="flex items-center gap-1.5 text-neutral-800 dark:text-neutral-200 font-semibold">
                <BellRing className="w-3.5 h-3.5 text-orange-500" />
                <span>Cadastre-se para nossa equipe avisar quando a agenda abrir:</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    Nome Completo *
                  </label>
                  <input
                    type="text"
                    required
                    value={wlNome}
                    onChange={(e) => setWlNome(e.target.value)}
                    placeholder="Seu nome completo"
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    WhatsApp com DDD *
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    maxLength={15}
                    value={wlWhatsapp}
                    onChange={(e) => setWlWhatsapp(aplicarMascaraTelefoneBR(e.target.value))}
                    placeholder="(11) 99999-9999"
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={wlEmail}
                    onChange={(e) => setWlEmail(sanitizarEmailInput(e.target.value))}
                    placeholder="seuemail@exemplo.com"
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    {waitlistEvent.label_local?.trim() || 'Escola / Bairro / Local'}
                  </label>
                  <input
                    type="text"
                    value={wlLocal}
                    onChange={(e) => setWlLocal(e.target.value)}
                    placeholder="Onde você prefere ou estuda"
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  value={wlObservacao}
                  onChange={(e) => setWlObservacao(e.target.value)}
                  placeholder="Ex: Prefiro atendimento no período da manhã"
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              {wlErro && (
                <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 rounded-xl text-xs">
                  {wlErro}
                </div>
              )}

              <button
                type="submit"
                disabled={wlSubmitting}
                className="w-full py-2.5 px-4 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                {wlSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Registrando interesse...</span>
                  </>
                ) : (
                  <>
                    <BellRing className="w-4 h-4" />
                    <span>Avise-me Quando a Agenda Abrir</span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {empresaWhatsapp && (
                <a
                  href={gerarLinkWhatsApp(empresaWhatsapp, `Olá! Vi que o evento "${waitlistEvent.nome}" está indisponível. Gostaria de informações.`)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Falar com o Atendimento</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setWaitlistEvent(null)}
                className="px-4 py-2.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Fechar
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Helper de renderização do modal de Remarcação (restrito aos agendamentos deste navegador)
  function renderSelfServiceModal() {
    if (!selfServiceOpen || !ssResultado || !isBookingSavedInBrowser(ssResultado.agendamento.protocolo)) {
      return null;
    }
    const cancelCheckModal = storage.getCancellationEligibility(
      ssResultado.evento,
      ssResultado.agendamento.data_agendamento,
      ssResultado.agendamento.hora_inicio,
      ssResultado.agendamento.status
    );
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl">
          <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-orange-500" />
              <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white">
                Gerenciar Meu Agendamento
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelfServiceOpen(false)}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {ssErro && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{ssErro}</span>
            </div>
          )}

          {ssSucesso && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{ssSucesso}</span>
            </div>
          )}

          {(() => {
            const modalDiaExpirado = storage.isAgendamentoDiaExpirado(
              ssResultado.agendamento.data_agendamento,
              ssResultado.evento.id_evento,
              ssResultado.agendamento.hora_fim || ssResultado.agendamento.hora_inicio
            );
            const modalEffectiveStatus =
              ssResultado.agendamento.status === 'CONFIRMADO' && modalDiaExpirado
                ? 'NO_SHOW'
                : ssResultado.agendamento.status;
            const isModalExpiredNoShow = modalEffectiveStatus === 'NO_SHOW' && modalDiaExpirado;
            const modalStatusLabel =
              modalEffectiveStatus === 'CANCELADO'
                ? 'Cancelado'
                : modalEffectiveStatus === 'REALIZADO'
                ? 'Realizado'
                : modalEffectiveStatus === 'NO_SHOW'
                ? isModalExpiredNoShow
                  ? 'Não compareceu · Liberado'
                  : 'Não compareceu'
                : 'Confirmado';
            const podeRemarcarNoModal =
              modalEffectiveStatus !== 'CANCELADO' &&
              modalEffectiveStatus !== 'REALIZADO' &&
              (cancelCheckModal.allowed || isModalExpiredNoShow);

            return (
              <div className="p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-neutral-900 dark:text-white">{ssResultado.evento.nome}</strong>
                  <span className="font-mono text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                    {modalStatusLabel}
                  </span>
                </div>
                <p className="text-neutral-600 dark:text-neutral-400">
                  Participante: <strong>{ssResultado.lead.nome}</strong> · Data atual:{' '}
                  <strong className="font-mono tabular-nums">
                    {formatarDataBR(ssResultado.agendamento.data_agendamento)} às {ssResultado.agendamento.hora_inicio}
                  </strong>
                </p>

                {modalEffectiveStatus !== 'CANCELADO' && !cancelCheckModal.allowed && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                    {isModalExpiredNoShow
                      ? 'O último horário do evento já passou e este agendamento foi encerrado na página pública como Não compareceu. Escolha uma nova data e horário abaixo para remarcar.'
                      : cancelCheckModal.reason}
                  </div>
                )}

                {podeRemarcarNoModal && (
                  <div className="space-y-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                    <div className="space-y-2">
                      <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                        Remarcar para nova data e horário:
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={ssRemarcarData}
                          onChange={(e) => {
                            setSsRemarcarData(e.target.value);
                            setSsRemarcarSlot(null);
                          }}
                          className="px-2.5 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs"
                        >
                          <option value="">Nova data...</option>
                          {ssDatasRemarcacao.map((d) => (
                            <option key={d.dataIso} value={d.dataIso}>
                              {formatarDataBR(d.dataIso)} ({d.rotulo})
                            </option>
                          ))}
                        </select>

                        <select
                          disabled={!ssRemarcarData}
                          value={ssRemarcarSlot ? `${ssRemarcarSlot.horaInicio}|${ssRemarcarSlot.horaFim}` : ''}
                          onChange={(e) => {
                            const [hi, hf] = e.target.value.split('|');
                            setSsRemarcarSlot(hi ? { horaInicio: hi, horaFim: hf || hi } : null);
                          }}
                          className="px-2.5 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs"
                        >
                          <option value="">Novo horário...</option>
                          {ssSlotsRemarcacao
                            .filter((s) => s.disponivel)
                            .map((s) => (
                              <option key={s.hora_inicio} value={`${s.hora_inicio}|${s.hora_fim}`}>
                                {s.hora_inicio} ({s.vagas_restantes} vagas)
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={ssBusy || !ssRemarcarData || !ssRemarcarSlot}
                        onClick={handleRemarcarProtocolo}
                        className="flex-1 py-2 px-3 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white rounded-xl font-semibold cursor-pointer"
                      >
                        {ssBusy ? 'Processando...' : 'Confirmar Remarcação'}
                      </button>

                      {cancelCheckModal.allowed && (
                        <button
                          type="button"
                          disabled={ssBusy}
                          onClick={handleCancelarProtocolo}
                          className="py-2 px-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-xl font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancelar Vaga</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    );
  }

  // =========================================================================
  // MODO 2: AGENDAMENTO DIRETO NO EVENTO OU PORTAL DE EDIÇÕES
  // =========================================================================
  return (
    <div
      className={`${
        isPortalDeEdicoes ? 'min-h-screen' : 'min-h-screen md:h-screen md:overflow-hidden'
      } bg-neutral-100 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 flex flex-col transition-colors`}
    >
      {renderTopBar()}

      {/* Área Central Principal */}
      <main className="flex-1 min-h-0 w-full max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-3 md:py-4 flex flex-col gap-3">
        {eventoAtual && !isPortalDeEdicoes && renderExpiredNoShowBanner(eventoAtual)}
        {!eventoAtual ? (
          <div className="flex-1 flex items-center justify-center py-8">
            <div className="max-w-lg w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 sm:p-10 text-center space-y-4 shadow-sm">
              <div className="w-12 h-12 rounded-2xl bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-orange-600 dark:text-orange-400 mx-auto flex items-center justify-center">
                <Calendar className="w-6 h-6" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
                  {selectedSlug ? `Evento "${selectedSlug}" não encontrado` : 'Nenhum evento selecionado'}
                </h2>
                <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
                  {cloudState.lastError
                    ? `Falha ao consultar a agenda: ${cloudState.lastError}`
                    : 'Você pode visualizar todos os eventos disponíveis e acompanhar agendamentos na Landing Page.'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleEnterLandingPage}
                className="px-5 py-2.5 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <LayoutGrid className="w-4 h-4" />
                <span>Ver Todos os Eventos</span>
              </button>
            </div>
          </div>
        ) : isPortalDeEdicoes ? (
          <div className="flex-1 py-2 sm:py-4 space-y-6">
            {/* Cabeçalho do Portal do Evento */}
            <section className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 sm:p-7 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="flex items-start gap-4 min-w-0 flex-1">
                {eventoAtual.imagem_url && !eventoImgErro ? (
                  <img
                    src={eventoAtual.imagem_url}
                    alt={eventoAtual.nome}
                    referrerPolicy="no-referrer"
                    onError={() => setEventoImgErro(true)}
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border border-neutral-200 dark:border-neutral-800 shrink-0 bg-neutral-50 dark:bg-neutral-950"
                  />
                ) : (
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-orange-600 text-white font-bold text-2xl flex items-center justify-center shrink-0">
                    {eventoAtual.nome.charAt(0).toUpperCase()}
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span className="inline-flex items-center gap-1 font-semibold text-orange-600 dark:text-orange-400">
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span>Portal do Evento · {edicoesDoEventoAtual.length} edições</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{eventoAtual.duracao_minutos} min</span>
                  </div>

                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-white leading-tight text-balance">
                    {eventoAtual.nome}
                  </h1>

                  <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed whitespace-pre-line break-words max-w-3xl">
                    {eventoAtual.descricao || 'Selecione abaixo a edição ou local desejado para visualizar datas e horários disponíveis.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-start md:items-end gap-2.5 shrink-0">
                {eventoAtual.exibir_produto_publico && (eventoAtual.produto_nome || (eventoAtual.produto_valor && eventoAtual.produto_valor > 0)) && (
                  <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 flex items-center gap-2 text-xs">
                    <Tag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-emerald-900 dark:text-emerald-200 font-medium">
                      {eventoAtual.produto_nome || eventoAtual.nome}
                    </span>
                    {eventoAtual.produto_valor && eventoAtual.produto_valor > 0 ? (
                      <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {eventoAtual.produto_parcelas && eventoAtual.produto_parcelas > 1 && eventoAtual.produto_valor_mensal && eventoAtual.produto_valor_mensal > 0
                          ? `${eventoAtual.produto_parcelas}x ${formatarMoedaBRL(eventoAtual.produto_valor_mensal)}`
                          : formatarMoedaBRL(eventoAtual.produto_valor)}
                      </span>
                    ) : null}
                  </div>
                )}

                {empresaWhatsapp && (
                  <a
                    href={gerarLinkWhatsApp(empresaWhatsapp, `Olá! Gostaria de informações sobre as edições de ${eventoAtual.nome} (${empresaNome}).`)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/80 rounded-xl text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span>Dúvidas no WhatsApp</span>
                  </a>
                )}
              </div>
            </section>

            {/* Grid de Edições */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-neutral-900 dark:text-white">
                    Escolha a Edição / Local para Agendar
                  </h2>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Cada edição possui suas próprias datas e vagas exclusivas.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                {edicoesDoEventoAtual.map((ed, idx) => {
                  const resumoEd = storage.getEventoDisponibilidadeResumo(ed);
                  const numEd = ed.numero_edicao || idx + 1;
                  const faseAtualEd = Number(ed.fase_atual) || 1;
                  const localPrincipal = Array.isArray(ed.local_opcoes) && ed.local_opcoes.length > 0 ? ed.local_opcoes[0] : '';

                  return (
                    <article
                      key={ed.id_evento}
                      className="p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                            Edição #{numEd}
                            {faseAtualEd > 1 || ed.fase_rotulo
                              ? ` · Fase ${faseAtualEd}${ed.fase_rotulo ? ` (${ed.fase_rotulo})` : ''}`
                              : ''}
                          </span>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              resumoEd.disponivel
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : resumoEd.estado === 'ENCERRADO'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {resumoEd.tituloStatus}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <h3 className="text-base font-bold tracking-tight text-neutral-900 dark:text-white leading-snug">
                            {ed.nome_edicao || ed.nome}
                          </h3>
                          {ed.nome_edicao && ed.nome !== ed.nome_edicao && (
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                              {ed.nome}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-300">
                          <div className="flex items-start gap-2">
                            <Calendar className="w-3.5 h-3.5 text-orange-500 shrink-0 mt-0.5" />
                            <span className="font-mono tabular-nums leading-snug">
                              {formatResumoDatasEventoPortal(ed)}
                            </span>
                          </div>
                          {localPrincipal && (
                            <div className="flex items-start gap-2">
                              <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0 mt-0.5" />
                              <span className="truncate">{localPrincipal}</span>
                            </div>
                          )}
                          <div className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
                            <Clock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                            <span className="font-mono tabular-nums">
                              {ed.duracao_minutos} min
                              {resumoEd.disponivel
                                ? ` · ${resumoEd.vagasTotais} vaga${resumoEd.vagasTotais !== 1 ? 's' : ''} em ${resumoEd.datasComVaga} dia${resumoEd.datasComVaga !== 1 ? 's' : ''}`
                                : ''}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800">
                        {resumoEd.disponivel ? (
                          <button
                            type="button"
                            onClick={() => handleOpenEventBooking(ed.slug)}
                            className="w-full py-2.5 px-4 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
                          >
                            <span>Escolher Horário nesta Edição</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenUnavailableModal(ed)}
                            className="w-full py-2.5 px-4 bg-neutral-100 hover:bg-amber-50 dark:bg-neutral-800 dark:hover:bg-amber-950/40 border border-neutral-200 dark:border-neutral-700 hover:border-amber-400 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            {resumoEd.estado === 'ENCERRADO' ? (
                              <PauseCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            ) : (
                              <BellRing className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                            <span>
                              {resumoEd.estado === 'ENCERRADO'
                                ? 'Encerrado · Ver Aviso / Lista de Espera'
                                : resumoEd.estado === 'ESGOTADO'
                                ? 'Vagas Esgotadas · Avise-me'
                                : 'Agenda Fechada · Lista de Espera'}
                            </span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          <div className="flex-1 min-h-0 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm grid grid-cols-1 md:grid-cols-12 overflow-hidden">
            {/* COLUNA ESQUERDA: Identidade do Evento + Resumo + Contatos */}
            <aside className="md:col-span-5 border-b md:border-b-0 md:border-r border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 flex flex-col justify-between gap-4 md:overflow-y-auto bg-neutral-50/70 dark:bg-neutral-950/30">
              <div className="space-y-4">
                {eventoPaiDoAtual && (
                  <button
                    type="button"
                    onClick={() => handleOpenEventBooking(eventoPaiDoAtual.slug)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-orange-500 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-orange-600 dark:hover:text-orange-400 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Ver todas as edições de {eventoPaiDoAtual.nome}</span>
                  </button>
                )}

                <div className="flex items-center gap-3.5">
                  {eventoAtual.imagem_url && !eventoImgErro ? (
                    <img
                      src={eventoAtual.imagem_url}
                      alt={eventoAtual.nome}
                      referrerPolicy="no-referrer"
                      onError={() => setEventoImgErro(true)}
                      className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-neutral-200 dark:border-neutral-800 shrink-0 bg-white dark:bg-neutral-900"
                    />
                  ) : (
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-orange-600 text-white font-bold text-xl flex items-center justify-center shrink-0">
                      {eventoAtual.nome.charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                      <span>
                        {eventoAtual.nome_edicao
                          ? `Edição #${eventoAtual.numero_edicao || 1}`
                          : 'Agendamento Online'}
                      </span>
                      {(Number(eventoAtual.fase_atual) || 1) > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-orange-600 dark:text-orange-400 font-semibold font-mono">
                            Fase {eventoAtual.fase_atual}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{eventoAtual.duracao_minutos} min</span>
                    </div>
                    <h1 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight text-neutral-900 dark:text-white leading-snug text-balance">
                      {eventoAtual.nome}
                    </h1>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed whitespace-pre-line break-words">
                  {eventoAtual.descricao || 'Selecione a data e o horário desejado para confirmar seu atendimento.'}
                </p>

                {eventoAtual.exibir_produto_publico && (eventoAtual.produto_nome || (eventoAtual.produto_valor && eventoAtual.produto_valor > 0)) && (
                  <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200 font-medium min-w-0">
                      <Tag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">{eventoAtual.produto_nome || eventoAtual.nome}</span>
                    </div>
                    {eventoAtual.produto_valor && eventoAtual.produto_valor > 0 ? (
                      <div className="text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                        {eventoAtual.produto_parcelas && eventoAtual.produto_parcelas > 1 && eventoAtual.produto_valor_mensal && eventoAtual.produto_valor_mensal > 0
                          ? `${eventoAtual.produto_parcelas}x ${formatarMoedaBRL(eventoAtual.produto_valor_mensal)}`
                          : formatarMoedaBRL(eventoAtual.produto_valor)}
                      </div>
                    ) : null}
                  </div>
                )}

                {(dataSelecionada || slotSelecionado) && (
                  <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2 text-xs">
                    <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                      Resumo da seleção
                    </p>
                    {dataSelecionada && (
                      <div className="flex items-center justify-between gap-2 text-neutral-600 dark:text-neutral-300">
                        <span className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
                          <Calendar className="w-3.5 h-3.5 text-orange-500" />
                          <span>Data:</span>
                        </span>
                        <strong className="font-mono tabular-nums text-neutral-900 dark:text-white">
                          {formatarDataBR(dataSelecionada)}
                        </strong>
                      </div>
                    )}
                    {slotSelecionado && (
                      <div className="flex items-center justify-between gap-2 text-neutral-600 dark:text-neutral-300">
                        <span className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
                          <Clock className="w-3.5 h-3.5 text-orange-500" />
                          <span>Horário:</span>
                        </span>
                        <strong className="font-mono tabular-nums text-neutral-900 dark:text-white">
                          {slotSelecionado.horaInicio} às {slotSelecionado.horaFim}
                        </strong>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5 text-xs">
                <div className="flex flex-wrap gap-2">
                  {empresaWhatsapp && (
                    <a
                      href={gerarLinkWhatsApp(empresaWhatsapp, `Olá! Gostaria de informações sobre ${eventoAtual.nome} (${empresaNome}).`)}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/80 rounded-lg text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-mono tabular-nums">{formatarTelefoneBR(empresaWhatsapp)}</span>
                    </a>
                  )}

                  {empresaEmail && (
                    <a
                      href={`mailto:${empresaEmail}`}
                      className="px-3 py-1.5 bg-white hover:bg-neutral-100 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-700 dark:text-neutral-300 inline-flex items-center gap-1.5 transition-colors truncate max-w-full"
                    >
                      <Mail className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      <span className="truncate">{empresaEmail}</span>
                    </a>
                  )}
                </div>

                {(empresaEndereco || empresaCnpj) && (
                  <div className="space-y-1 text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug">
                    {empresaEndereco && (
                      <div className="flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0 mt-0.5" />
                        <span>{empresaEndereco}</span>
                      </div>
                    )}
                    {empresaCnpj && (
                      <p className="font-mono tabular-nums text-neutral-400 dark:text-neutral-500">
                        CNPJ: {empresaCnpj}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </aside>

            {/* COLUNA DIREITA: Fluxo Interativo ou Aviso de Indisponibilidade + Lista de Espera */}
            <section className="md:col-span-7 p-5 sm:p-6 lg:p-8 flex flex-col min-h-0">
              {resumoEventoAtual && !resumoEventoAtual.disponivel ? (
                <div className="flex-1 min-h-0 md:overflow-y-auto flex flex-col justify-center py-2">
                  <div className="max-w-lg mx-auto w-full space-y-5">
                    <div className="flex items-start gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <AlertCircle className="w-6 h-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                          {resumoEventoAtual.tituloStatus}
                        </p>
                        <h2 className="text-lg font-bold text-neutral-900 dark:text-white tracking-tight">
                          Novas reservas temporariamente indisponíveis
                        </h2>
                        <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
                          {resumoEventoAtual.mensagem}
                        </p>
                      </div>
                    </div>

                    {wlSucesso ? (
                      <div className="p-5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-center space-y-3">
                        <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
                        <p className="text-xs sm:text-sm font-medium text-emerald-900 dark:text-emerald-200">
                          {wlSucesso.mensagem}
                        </p>
                        <button
                          type="button"
                          onClick={handleEnterLandingPage}
                          className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          Explorar Outros Eventos Abertos
                        </button>
                      </div>
                    ) : resumoEventoAtual.permitirListaEspera ? (
                      <form
                        onSubmit={(e) => handleSubmitWaitlist(e, eventoAtual)}
                        className="p-5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3 text-xs"
                      >
                        <div className="flex items-center gap-2 font-semibold text-neutral-800 dark:text-neutral-200">
                          <BellRing className="w-4 h-4 text-orange-500" />
                          <span>Entrar na Lista de Espera</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                              Nome Completo *
                            </label>
                            <input
                              type="text"
                              required
                              value={wlNome}
                              onChange={(e) => setWlNome(e.target.value)}
                              placeholder="Seu nome completo"
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                              WhatsApp com DDD *
                            </label>
                            <input
                              type="tel"
                              required
                              maxLength={15}
                              value={wlWhatsapp}
                              onChange={(e) => setWlWhatsapp(aplicarMascaraTelefoneBR(e.target.value))}
                              placeholder="(11) 99999-9999"
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                              E-mail
                            </label>
                            <input
                              type="email"
                              value={wlEmail}
                              onChange={(e) => setWlEmail(sanitizarEmailInput(e.target.value))}
                              placeholder="seuemail@exemplo.com"
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                              {eventoAtual.label_local?.trim() || 'Escola / Bairro / Local'}
                            </label>
                            <input
                              type="text"
                              value={wlLocal}
                              onChange={(e) => setWlLocal(e.target.value)}
                              placeholder="Local de preferência"
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                            />
                          </div>
                        </div>

                        {wlErro && (
                          <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 rounded-xl">
                            {wlErro}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="submit"
                            disabled={wlSubmitting}
                            className="flex-1 py-2.5 px-4 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white rounded-xl font-bold flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {wlSubmitting ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Enviando...</span>
                              </>
                            ) : (
                              <>
                                <BellRing className="w-4 h-4" />
                                <span>Avise-me Quando Abrir</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={handleEnterLandingPage}
                            className="py-2.5 px-4 bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl font-semibold cursor-pointer"
                          >
                            Ver Outros Eventos
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={handleEnterLandingPage}
                        className="w-full py-2.5 px-4 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <LayoutGrid className="w-4 h-4" />
                        <span>Explorar Outros Eventos Disponíveis</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {/* Stepper Horizontal em Linha Única */}
                  <div className="pb-4 mb-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEtapaAtual(1)}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                        etapaAtual === 1
                          ? 'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 font-semibold border border-orange-200 dark:border-orange-800/70'
                          : dataSelecionada
                          ? 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-transparent'
                          : 'text-neutral-400 dark:text-neutral-500 border border-transparent'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                          dataSelecionada ? 'bg-emerald-600 text-white' : 'bg-orange-600 text-white'
                        }`}
                      >
                        {dataSelecionada ? <Check className="w-3 h-3" /> : '1'}
                      </span>
                      <span>1. Data</span>
                    </button>

                    <button
                      type="button"
                      disabled={!dataSelecionada}
                      onClick={() => setEtapaAtual(2)}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                        etapaAtual === 2
                          ? 'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 font-semibold border border-orange-200 dark:border-orange-800/70 cursor-pointer'
                          : slotSelecionado
                          ? 'bg-neutral-50 dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-transparent cursor-pointer'
                          : 'text-neutral-400 dark:text-neutral-600 opacity-60 cursor-not-allowed border border-transparent'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                          slotSelecionado
                            ? 'bg-emerald-600 text-white'
                            : etapaAtual === 2
                            ? 'bg-orange-600 text-white'
                            : 'bg-neutral-300 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-300'
                        }`}
                      >
                        {slotSelecionado ? <Check className="w-3 h-3" /> : '2'}
                      </span>
                      <span>2. Horário</span>
                    </button>

                    <button
                      type="button"
                      disabled={!slotSelecionado}
                      onClick={() => setEtapaAtual(3)}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                        etapaAtual === 3
                          ? 'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 font-semibold border border-orange-200 dark:border-orange-800/70 cursor-pointer'
                          : 'text-neutral-400 dark:text-neutral-600 opacity-60 cursor-not-allowed border border-transparent'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                          etapaAtual === 3
                            ? 'bg-orange-600 text-white'
                            : 'bg-neutral-300 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-300'
                        }`}
                      >
                        3
                      </span>
                      <span>3. Dados</span>
                    </button>
                  </div>

                  {/* Conteúdo da Etapa Ativa */}
                  <div className="flex-1 min-h-0 md:overflow-y-auto pr-0.5">
                    {/* ETAPA 1: DATA */}
                    {etapaAtual === 1 && (
                      <div className="space-y-4">
                        <div>
                          <h2 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white tracking-tight">
                            Selecione o Dia do Atendimento
                          </h2>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                            Clique na data desejada para ver os horários disponíveis.
                          </p>
                        </div>

                        {duplicateBookingFound && (
                          <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              <div>
                                <p className="font-bold">Você já está agendado neste evento</p>
                                <p className="text-[11px] opacity-90">
                                  {isBookingSavedInBrowser(duplicateBookingFound.agendamento.protocolo) ? (
                                    <>
                                      Agendamento encontrado para {formatarDataBR(duplicateBookingFound.agendamento.data_agendamento)} às{' '}
                                      {duplicateBookingFound.agendamento.hora_inicio} (Protocolo{' '}
                                      <strong className="font-mono">{duplicateBookingFound.agendamento.protocolo}</strong>).
                                    </>
                                  ) : (
                                    'Já existe um agendamento ativo registrado com este contato. Por segurança, os dados ficam restritos ao navegador de origem.'
                                  )}
                                </p>
                              </div>
                            </div>
                            {isBookingSavedInBrowser(duplicateBookingFound.agendamento.protocolo) && (
                              <button
                                type="button"
                                onClick={() => handleOpenExistingBookingSelfService(duplicateBookingFound)}
                                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Remarcar Meu Agendamento
                              </button>
                            )}
                          </div>
                        )}

                        {proximasDatas.length === 0 ? (
                          <div className="p-6 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-center space-y-1.5">
                            <Calendar className="w-8 h-8 text-neutral-400 mx-auto" />
                            <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                              Nenhuma data disponível dentro da programação deste evento.
                            </p>
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                              {eventoAtual.modo_datas === 'DATAS_ESPECIFICAS'
                                ? 'Aguardando novas datas específicas serem liberadas pela equipe.'
                                : eventoAtual.recorrencia_ativa || eventoAtual.modo_datas === 'RECORRENTE'
                                ? `Início programado a partir de ${formatarDataBR(eventoAtual.data_inicio)}.`
                                : `Período do evento: ${formatarDataBR(eventoAtual.data_inicio)} até ${formatarDataBR(eventoAtual.data_fim)}.`}
                            </p>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                            {proximasDatas.map((item) => {
                              const isSelected = dataSelecionada === item.dataIso;
                              const slotsDia = storage.getDisponibilidade(eventoAtual.id_evento, item.dataIso);
                              const vagasDia = slotsDia.reduce(
                                (acc, s) => acc + (s.disponivel ? s.vagas_restantes : 0),
                                0
                              );
                              const semVagas = vagasDia <= 0;
                              return (
                                <button
                                  type="button"
                                  key={item.dataIso}
                                  disabled={semVagas}
                                  onClick={() => handleSelectData(item.dataIso)}
                                  className={`p-3.5 rounded-xl border text-center transition-all flex flex-col items-center justify-center min-h-[88px] ${
                                    semVagas
                                      ? 'bg-neutral-100 dark:bg-neutral-950/40 border-neutral-200 dark:border-neutral-800/40 opacity-50 cursor-not-allowed'
                                      : isSelected
                                      ? 'bg-orange-600 border-orange-600 text-white shadow-sm cursor-pointer'
                                      : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 hover:border-orange-500 hover:bg-orange-50/60 dark:hover:bg-neutral-900 cursor-pointer'
                                  }`}
                                >
                                  <span className="text-[11px] font-medium opacity-80">
                                    {item.rotulo}
                                  </span>
                                  <span className="text-lg font-bold font-mono tabular-nums mt-0.5">
                                    {formatarDataBR(item.dataIso).slice(0, 5)}
                                  </span>
                                  <span
                                    className={`text-[10px] mt-0.5 font-mono ${
                                      isSelected
                                        ? 'text-white/90'
                                        : semVagas
                                        ? 'text-rose-500 font-semibold'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    {semVagas ? 'Esgotado' : `${vagasDia} vaga${vagasDia !== 1 ? 's' : ''}`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ETAPA 2: HORÁRIO */}
                    {etapaAtual === 2 && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white tracking-tight truncate">
                              Horários para {formatarDataBR(dataSelecionada)}
                            </h2>
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                              Escolha o melhor horário com vagas livres.
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setEtapaAtual(1)}
                            className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>Trocar Dia</span>
                          </button>
                        </div>

                        {slotsDaData.length === 0 ? (
                          <div className="p-6 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-center space-y-2">
                            <Calendar className="w-8 h-8 text-neutral-400 mx-auto" />
                            <p className="text-xs sm:text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                              Nenhum horário disponível para esta data.
                            </p>
                            <button
                              type="button"
                              onClick={() => setEtapaAtual(1)}
                              className="mt-1 px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              Escolher Outro Dia
                            </button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {slotsDaData.map((slot) => {
                              const isSelected = slotSelecionado?.horaInicio === slot.hora_inicio;
                              const esgotado = !slot.disponivel;

                              return (
                                <button
                                  type="button"
                                  key={slot.hora_inicio}
                                  disabled={esgotado}
                                  onClick={() =>
                                    handleSelectSlot({
                                      horaInicio: slot.hora_inicio,
                                      horaFim: slot.hora_fim
                                    })
                                  }
                                  className={`p-3.5 rounded-xl border text-left transition-all flex items-center justify-between min-h-[68px] ${
                                    esgotado
                                      ? 'bg-neutral-100 dark:bg-neutral-950/40 border-neutral-200 dark:border-neutral-800/40 opacity-45 cursor-not-allowed'
                                      : isSelected
                                      ? 'bg-orange-600 border-orange-600 text-white shadow-sm cursor-pointer'
                                      : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 hover:border-orange-500 hover:bg-orange-50/50 dark:hover:bg-neutral-900 cursor-pointer'
                                  }`}
                                >
                                  <div className="space-y-0.5">
                                    <span className="text-sm font-bold font-mono tabular-nums block">
                                      {slot.hora_inicio} – {slot.hora_fim}
                                    </span>
                                    <span className="text-[11px] block">
                                      {esgotado ? (
                                        <span className="text-rose-500 font-semibold">
                                          {slot.bloqueado ? 'Bloqueado' : 'Esgotado'}
                                        </span>
                                      ) : (
                                        <span className={isSelected ? 'text-white/90 font-mono tabular-nums' : 'text-emerald-600 dark:text-emerald-400 font-mono tabular-nums'}>
                                          {slot.vagas_restantes} vaga{slot.vagas_restantes !== 1 ? 's' : ''}
                                        </span>
                                      )}
                                    </span>
                                  </div>

                                  {!esgotado && (
                                    <ChevronRight className={`w-4 h-4 shrink-0 ${isSelected ? 'text-white' : 'text-orange-500'}`} />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* ETAPA 3: FORMULÁRIO */}
                    {etapaAtual === 3 && slotSelecionado && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white tracking-tight">
                              Complete seus Dados
                            </h2>
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono tabular-nums mt-0.5">
                              {formatarDataBR(dataSelecionada)} · {slotSelecionado.horaInicio} às {slotSelecionado.horaFim}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setEtapaAtual(2)}
                            className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>Trocar Horário</span>
                          </button>
                        </div>

                        <form onSubmit={handleSubmit} noValidate autoComplete="off" className="space-y-3.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label htmlFor="booking-nome" className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-1">
                                Nome Completo <span className="text-rose-500">*</span>
                              </label>
                              <input
                                id="booking-nome"
                                name="booking_nome"
                                type="text"
                                autoComplete="off"
                                required
                                aria-required="true"
                                aria-invalid={Boolean(fieldErrors.nome)}
                                value={nome}
                                onChange={(e) => {
                                  setNome(e.target.value);
                                  clearFieldError('nome');
                                  if (erroMsg) setErroMsg(null);
                                }}
                                placeholder="Seu nome completo"
                                className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${
                                  fieldErrors.nome
                                    ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500'
                                    : 'border-neutral-300 dark:border-neutral-700 focus:border-orange-500'
                                }`}
                              />
                              {fieldErrors.nome && (
                                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1">{fieldErrors.nome}</p>
                              )}
                            </div>

                            <div>
                              <label htmlFor="booking-whatsapp" className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-1">
                                WhatsApp com DDD <span className="text-rose-500">*</span>
                              </label>
                              <input
                                id="booking-whatsapp"
                                name="booking_whatsapp"
                                type="tel"
                                inputMode="tel"
                                autoComplete="off"
                                required
                                aria-required="true"
                                aria-invalid={Boolean(fieldErrors.whatsapp)}
                                maxLength={15}
                                pattern="\(\d{2}\)\s?\d{4,5}-\d{4}"
                                title="Informe o WhatsApp no padrão (XX) XXXXX-XXXX"
                                value={whatsapp}
                                onChange={(e) => {
                                  setWhatsapp(aplicarMascaraTelefoneBR(e.target.value));
                                  clearFieldError('whatsapp');
                                  if (erroMsg) setErroMsg(null);
                                }}
                                placeholder="(11) 99999-9999"
                                className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white font-mono focus:outline-none ${
                                  fieldErrors.whatsapp
                                    ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500'
                                    : 'border-neutral-300 dark:border-neutral-700 focus:border-orange-500'
                                }`}
                              />
                              {fieldErrors.whatsapp && (
                                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1">{fieldErrors.whatsapp}</p>
                              )}
                            </div>

                            <div>
                              <label htmlFor="booking-email" className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-1">
                                E-mail
                              </label>
                              <input
                                id="booking-email"
                                name="booking_email"
                                type="email"
                                inputMode="email"
                                autoComplete="off"
                                aria-invalid={Boolean(fieldErrors.email)}
                                pattern="[^@\s]+@[^@\s]+\.[^@\s]+"
                                title="Informe um e-mail válido contendo @ (ex: seuemail@exemplo.com)"
                                value={email}
                                onChange={(e) => {
                                  setEmail(sanitizarEmailInput(e.target.value));
                                  clearFieldError('email');
                                  if (erroMsg) setErroMsg(null);
                                }}
                                placeholder="seuemail@exemplo.com"
                                className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${
                                  fieldErrors.email
                                    ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500'
                                    : 'border-neutral-300 dark:border-neutral-700 focus:border-orange-500'
                                }`}
                              />
                              {fieldErrors.email && (
                                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1">{fieldErrors.email}</p>
                              )}
                            </div>

                            <div>
                              {(() => {
                                const labelLocalCampo = limparAsteriscoLabel(eventoAtual.label_local?.trim() || 'Local (Escola, Bairro, etc.)');
                                const temOpcoesLocal = Array.isArray(eventoAtual.local_opcoes) && eventoAtual.local_opcoes.length > 0;
                                const isLocalObrig = eventoAtual.solicitar_local !== false;
                                return (
                                  <>
                                    <label htmlFor="booking-local-input" className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-1">
                                      {labelLocalCampo} {isLocalObrig && <span className="text-rose-500">*</span>}
                                    </label>
                                    {temOpcoesLocal ? (
                                      <select
                                        id="booking-local-input"
                                        name="booking_local_atendimento"
                                        required={isLocalObrig}
                                        aria-required={isLocalObrig}
                                        aria-invalid={Boolean(fieldErrors.local)}
                                        value={localResposta}
                                        onChange={(e) => {
                                          setLocalResposta(e.target.value);
                                          clearFieldError('local');
                                          if (erroMsg) setErroMsg(null);
                                        }}
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${
                                          fieldErrors.local
                                            ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500'
                                            : 'border-neutral-300 dark:border-neutral-700 focus:border-orange-500'
                                        }`}
                                      >
                                        <option value="">Selecione...</option>
                                        {eventoAtual.local_opcoes!.map((op) => (
                                          <option key={op} value={op}>
                                            {op}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        id="booking-local-input"
                                        name="booking_local_atendimento"
                                        type="text"
                                        autoComplete="off"
                                        required={isLocalObrig}
                                        aria-required={isLocalObrig}
                                        aria-invalid={Boolean(fieldErrors.local)}
                                        value={localResposta}
                                        onChange={(e) => {
                                          setLocalResposta(e.target.value);
                                          clearFieldError('local');
                                          if (erroMsg) setErroMsg(null);
                                        }}
                                        placeholder={`Informe: ${labelLocalCampo}`}
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${
                                          fieldErrors.local
                                            ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500'
                                            : 'border-neutral-300 dark:border-neutral-700 focus:border-orange-500'
                                        }`}
                                      />
                                    )}
                                    {fieldErrors.local && (
                                      <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1">{fieldErrors.local}</p>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          </div>

                          {/* Perguntas Dinâmicas */}
                          {camposDoEvento.length > 0 && (
                            <div className="space-y-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                                Informações adicionais
                              </p>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {camposDoEvento.map((campo) => {
                                  const campoObrig = isCampoMarcadoObrigatorio(campo);
                                  const campoLabelLimpa = limparAsteriscoLabel(campo.label) || campo.label;
                                  const campoErr = fieldErrors[`campo_${campo.id_campo}`];
                                  const borderCls = campoErr
                                    ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500'
                                    : 'border-neutral-300 dark:border-neutral-700 focus:border-orange-500';
                                  return (
                                  <div
                                    key={campo.id_campo}
                                    className={`space-y-1 ${campo.tipo === 'TEXTO_LONGO' ? 'sm:col-span-2' : ''}`}
                                  >
                                    <label
                                      htmlFor={`booking-campo-${campo.id_campo}`}
                                      className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200"
                                    >
                                      {campoLabelLimpa} {campoObrig && <span className="text-rose-500">*</span>}
                                    </label>

                                    {campo.tipo === 'TEXTO_CURTO' && (
                                      <input
                                        id={`booking-campo-${campo.id_campo}`}
                                        name={`booking_campo_${campo.id_campo}`}
                                        type="text"
                                        autoComplete="off"
                                        required={campoObrig}
                                        aria-required={campoObrig}
                                        aria-invalid={Boolean(campoErr)}
                                        placeholder={campo.placeholder}
                                        value={respostasCustom[campo.id_campo] || ''}
                                        onChange={(e) => handleCustomChange(campo.id_campo, e.target.value)}
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${borderCls}`}
                                      />
                                    )}

                                    {campo.tipo === 'TEXTO_LONGO' && (
                                      <textarea
                                        id={`booking-campo-${campo.id_campo}`}
                                        name={`booking_campo_${campo.id_campo}`}
                                        rows={3}
                                        autoComplete="off"
                                        required={campoObrig}
                                        aria-required={campoObrig}
                                        aria-invalid={Boolean(campoErr)}
                                        placeholder={campo.placeholder}
                                        value={respostasCustom[campo.id_campo] || ''}
                                        onChange={(e) => handleCustomChange(campo.id_campo, e.target.value)}
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${borderCls}`}
                                      />
                                    )}

                                    {campo.tipo === 'TELEFONE' && (
                                      <input
                                        id={`booking-campo-${campo.id_campo}`}
                                        name={`booking_campo_${campo.id_campo}`}
                                        type="tel"
                                        inputMode="tel"
                                        autoComplete="off"
                                        required={campoObrig}
                                        aria-required={campoObrig}
                                        aria-invalid={Boolean(campoErr)}
                                        maxLength={15}
                                        pattern="\(\d{2}\)\s?\d{4,5}-\d{4}"
                                        title="Informe o telefone no padrão (XX) XXXXX-XXXX"
                                        placeholder={campo.placeholder || '(11) 99999-9999'}
                                        value={respostasCustom[campo.id_campo] || ''}
                                        onChange={(e) =>
                                          handleCustomChange(campo.id_campo, aplicarMascaraTelefoneBR(e.target.value))
                                        }
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white font-mono focus:outline-none ${borderCls}`}
                                      />
                                    )}

                                    {campo.tipo === 'EMAIL' && (
                                      <input
                                        id={`booking-campo-${campo.id_campo}`}
                                        name={`booking_campo_${campo.id_campo}`}
                                        type="email"
                                        inputMode="email"
                                        autoComplete="off"
                                        required={campoObrig}
                                        aria-required={campoObrig}
                                        aria-invalid={Boolean(campoErr)}
                                        pattern="[^@\s]+@[^@\s]+\.[^@\s]+"
                                        title="Informe um e-mail válido contendo @"
                                        placeholder={campo.placeholder || 'seuemail@exemplo.com'}
                                        value={respostasCustom[campo.id_campo] || ''}
                                        onChange={(e) =>
                                          handleCustomChange(campo.id_campo, sanitizarEmailInput(e.target.value))
                                        }
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${borderCls}`}
                                      />
                                    )}

                                    {campo.tipo === 'NUMERO' && (
                                      <input
                                        id={`booking-campo-${campo.id_campo}`}
                                        name={`booking_campo_${campo.id_campo}`}
                                        type="number"
                                        autoComplete="off"
                                        required={campoObrig}
                                        aria-required={campoObrig}
                                        aria-invalid={Boolean(campoErr)}
                                        placeholder={campo.placeholder}
                                        value={respostasCustom[campo.id_campo] || ''}
                                        onChange={(e) => handleCustomChange(campo.id_campo, e.target.value)}
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white font-mono focus:outline-none ${borderCls}`}
                                      />
                                    )}

                                    {campo.tipo === 'DATA' && (
                                      <input
                                        id={`booking-campo-${campo.id_campo}`}
                                        name={`booking_campo_${campo.id_campo}`}
                                        type="date"
                                        autoComplete="off"
                                        required={campoObrig}
                                        aria-required={campoObrig}
                                        aria-invalid={Boolean(campoErr)}
                                        value={respostasCustom[campo.id_campo] || ''}
                                        onChange={(e) => handleCustomChange(campo.id_campo, e.target.value)}
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white font-mono focus:outline-none ${borderCls}`}
                                      />
                                    )}

                                    {campo.tipo === 'SELECAO_UNICA' && (
                                      <select
                                        id={`booking-campo-${campo.id_campo}`}
                                        name={`booking_campo_${campo.id_campo}`}
                                        required={campoObrig}
                                        aria-required={campoObrig}
                                        aria-invalid={Boolean(campoErr)}
                                        value={respostasCustom[campo.id_campo] || ''}
                                        onChange={(e) => handleCustomChange(campo.id_campo, e.target.value)}
                                        className={`w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border rounded-xl text-sm sm:text-xs text-neutral-900 dark:text-white focus:outline-none ${borderCls}`}
                                      >
                                        <option value="">Selecione uma opção...</option>
                                        {campo.opcoes?.map((op) => (
                                          <option key={op} value={op}>
                                            {op}
                                          </option>
                                        ))}
                                      </select>
                                    )}

                                    {campo.tipo === 'SELECAO_MULTIPLA' && (
                                      <div
                                        id={`booking-campo-${campo.id_campo}`}
                                        tabIndex={-1}
                                        className={`space-y-1.5 pt-1 p-2 rounded-xl border ${
                                          campoErr ? 'border-rose-500 bg-rose-50/30 dark:bg-rose-950/20' : 'border-transparent'
                                        }`}
                                      >
                                        {(campo.opcoes || []).map((op) => {
                                          const selecionados = (respostasCustom[campo.id_campo] || '')
                                            .split(', ')
                                            .map((s) => s.trim())
                                            .filter(Boolean);
                                          const checked = selecionados.includes(op);
                                          return (
                                            <label
                                              key={op}
                                              className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer"
                                            >
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={(e) => {
                                                  const next = e.target.checked
                                                    ? [...selecionados, op]
                                                    : selecionados.filter((item) => item !== op);
                                                  handleCustomChange(campo.id_campo, next.join(', '));
                                                }}
                                                className="rounded bg-neutral-100 dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-0"
                                              />
                                              <span>{op}</span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}

                                    {campo.tipo === 'SIM_NAO' && (
                                      <div
                                        id={`booking-campo-${campo.id_campo}`}
                                        tabIndex={-1}
                                        className={`flex items-center gap-4 pt-1.5 px-2 pb-1 rounded-xl border ${
                                          campoErr ? 'border-rose-500 bg-rose-50/30 dark:bg-rose-950/20' : 'border-transparent'
                                        }`}
                                      >
                                        <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                                          <input
                                            type="radio"
                                            name={campo.id_campo}
                                            value="SIM"
                                            checked={respostasCustom[campo.id_campo] === 'SIM'}
                                            onChange={() => handleCustomChange(campo.id_campo, 'SIM')}
                                            className="text-orange-600 focus:ring-0"
                                          />
                                          <span>Sim</span>
                                        </label>
                                        <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                                          <input
                                            type="radio"
                                            name={campo.id_campo}
                                            value="NAO"
                                            checked={respostasCustom[campo.id_campo] === 'NAO'}
                                            onChange={() => handleCustomChange(campo.id_campo, 'NAO')}
                                            className="text-orange-600 focus:ring-0"
                                          />
                                          <span>Não</span>
                                        </label>
                                      </div>
                                    )}

                                    {campoErr && (
                                      <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1">
                                        {campoErr}
                                      </p>
                                    )}
                                  </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* LGPD */}
                          <div className="pt-1 space-y-1">
                            <div className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                id="chk-lgpd"
                                required
                                checked={lgpdAceito}
                                onChange={(e) => {
                                  setLgpdAceito(e.target.checked);
                                  clearFieldError('lgpd');
                                  if (erroMsg) setErroMsg(null);
                                }}
                                className="rounded bg-neutral-100 dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-0 mt-0.5"
                              />
                              <label htmlFor="chk-lgpd" className="text-[11px] text-neutral-500 dark:text-neutral-400 cursor-pointer leading-tight">
                                {termosLgpd ||
                                  'Autorizo a coleta e tratamento dos meus dados para fins de confirmação e realização deste atendimento.'}{' '}
                                <span className="text-rose-500 font-semibold">*</span>
                              </label>
                            </div>
                            {fieldErrors.lgpd && (
                              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 pl-6">
                                {fieldErrors.lgpd}
                              </p>
                            )}
                          </div>

                          {duplicateBookingFound && (
                            <div className="p-3.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-xl text-xs space-y-2">
                              <div className="flex items-start gap-2">
                                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                <div>
                                  <p className="font-bold">Agendamento já existente para este evento</p>
                                  <p className="text-[11px] opacity-95 mt-0.5">
                                    {isBookingSavedInBrowser(duplicateBookingFound.agendamento.protocolo) ? (
                                      <>
                                        Já existe uma reserva ativa para este {duplicateBookingFound.matchedBy === 'ambos' ? 'WhatsApp e e-mail' : duplicateBookingFound.matchedBy === 'whatsapp' ? 'WhatsApp' : 'e-mail'} em{' '}
                                        <strong>{formatarDataBR(duplicateBookingFound.agendamento.data_agendamento)}</strong> às{' '}
                                        <strong>{duplicateBookingFound.agendamento.hora_inicio}</strong> (Protocolo{' '}
                                        <strong className="font-mono">{duplicateBookingFound.agendamento.protocolo}</strong>). Não é permitido agendar duas vezes no mesmo evento.
                                      </>
                                    ) : (
                                      `Já existe uma reserva ativa com este ${duplicateBookingFound.matchedBy === 'ambos' ? 'WhatsApp e e-mail' : duplicateBookingFound.matchedBy === 'whatsapp' ? 'WhatsApp' : 'e-mail'} para este evento. Não é permitido realizar dois agendamentos.`
                                    )}
                                  </p>
                                </div>
                              </div>
                              {isBookingSavedInBrowser(duplicateBookingFound.agendamento.protocolo) && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenExistingBookingSelfService(duplicateBookingFound)}
                                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                                >
                                  Gerenciar ou Remarcar Meu Agendamento
                                </button>
                              )}
                            </div>
                          )}

                          {erroMsg && (
                            <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              <span>{erroMsg}</span>
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={isSubmitting || Boolean(duplicateBookingFound)}
                            className="w-full py-3 px-6 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {isSubmitting ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Verificando Vagas e Confirmando...</span>
                              </>
                            ) : duplicateBookingFound ? (
                              <span>Agendamento Já Registrado para Este Contato</span>
                            ) : (
                              <>
                                <span>Confirmar Agendamento</span>
                                <ArrowRight className="w-4 h-4" />
                              </>
                            )}
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </main>

      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-3 pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400 dark:text-neutral-500 shrink-0">
        <span>
          © {new Date().getFullYear()} {empresaNome}
        </span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-500 shrink-0" />
            <span>Agendamento seguro</span>
          </span>
          <button
            type="button"
            onClick={() => setAdminVaultOpen(true)}
            title="Acesso restrito ao administrador"
            className="inline-flex items-center gap-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors cursor-pointer"
          >
            <Lock className="w-3 h-3" />
            <span className="sr-only sm:not-sr-only">Admin</span>
          </button>
        </span>
      </footer>

      {renderWaitlistModal()}
      {renderSelfServiceModal()}
      {adminVaultOpen && (
        <ProtocolVaultModal
          mode="public_admin"
          evento={eventoAtual || undefined}
          onClose={() => setAdminVaultOpen(false)}
        />
      )}
    </div>
  );
};
