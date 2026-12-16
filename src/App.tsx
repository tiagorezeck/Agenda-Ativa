import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Sidebar, ActiveTab } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { DashboardView } from './components/dashboard/DashboardView';
import { AgendaView } from './components/agenda/AgendaView';
import { EventListView } from './components/events/EventListView';
import { EventModal } from './components/events/EventModal';
import { AvailabilityManagerView } from './components/availability/AvailabilityManagerView';
import { FormBuilderView } from './components/forms/FormBuilderView';
import { LeadsView } from './components/leads/LeadsView';
import { CrmKanbanView } from './components/crm/CrmKanbanView';
import { QRCodeModal } from './components/qrcode/QRCodeModal';
import { LinksQrCodesView } from './components/qrcode/LinksQrCodesView';
import { PublicBookingView } from './components/public/PublicBookingView';
import { SettingsView } from './components/settings/SettingsView';
import { UsersView } from './components/settings/UsersView';
import { EngsegTwoFactorGate } from './components/security/EngsegTwoFactorGate';
import { LoginLandingView } from './components/security/LoginLandingView';
import { GoalsView } from './components/goals/GoalsView';
import { InternalPublicPageView } from './components/protocols/InternalPublicPageView';
import { NotificationsArchiveView } from './components/notifications/NotificationsArchiveView';
import {
  AppUpdateBanner,
  PWAInstallStartupModal,
  PwaSettingsView,
  OfflineIndicator
} from './components/pwa/PWAInstallComponents';
import { WhatsAppView } from './components/whatsapp/WhatsAppView';
import { ENABLE_WHATSAPP_MODULE, OPEN_WHATSAPP_CHAT_EVENT } from './services/whatsappService';
import { storage } from './services/storageService';
import {
  applyDriveOverrideFromLocation,
  buildPublicEventRoutePath,
  getActiveDriveIdentifier,
  hasDirectDriveOverride,
  isCloudActive,
  parsePublicBookingPath
} from './services/driveSyncService';
import { getEngsegConfig, isEngsegSessionVerified, subscribeEngseg } from './services/engsegService';
import {
  getLoggedInDriveKey,
  getLoggedInUser,
  logoutUser,
  podeAcessarModulo,
  podeAcessarConfigEmpresa,
  podeAcessarConfigBanco,
  podeAcessarConfigUsuarios,
  podeAcessarConfigEngseg
} from './services/authService';
import { EventoEntity } from './types/database';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isPublicView, setIsPublicView] = useState(false);
  const [publicSlug, setPublicSlug] = useState<string>('');
  const [isThankYouClosedRoute, setIsThankYouClosedRoute] = useState(false);

  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    return Boolean(localStorage.getItem('agenda_ativa_current_user'));
  });

  useEffect(() => {
    const canViewTab = (tab: ActiveTab): boolean => {
      const usr = getLoggedInUser();
      if (tab === 'notificacoes' || tab === 'config_pwa') return true;
      if (tab === 'pagina_publica_interna') {
        return podeAcessarModulo(usr, 'eventos') || podeAcessarModulo(usr, 'leads');
      }
      if (tab === 'config_empresa') return podeAcessarConfigEmpresa(usr);
      if (tab === 'config_banco') return podeAcessarConfigBanco(usr);
      if (tab === 'config_usuarios') return podeAcessarConfigUsuarios(usr);
      if (tab === 'config_engseg') return podeAcessarConfigEngseg(usr);
      if (tab === 'whatsapp' && !ENABLE_WHATSAPP_MODULE) return false;
      return podeAcessarModulo(usr, tab);
    };

    const handleAuthChange = () => {
      const logged = Boolean(localStorage.getItem('agenda_ativa_current_user'));
      setIsLoggedIn(logged);
      if (logged) {
        setActiveTab(prev => (canViewTab(prev) ? prev : 'dashboard'));
      }
    };
    window.addEventListener('auth_user_changed', handleAuthChange);
    return () => window.removeEventListener('auth_user_changed', handleAuthChange);
  }, []);

  // Tema Claro e Escuro (com detecção do navegador no primeiro acesso)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('app_theme');
    let initial: 'light' | 'dark' = 'light';
    if (saved === 'light' || saved === 'dark') {
      initial = saved;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      initial = 'dark';
    }
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', initial === 'dark');
    }
    return initial;
  });

  // Menu Lateral Retrátil com Fixação por Botão
  const [isPinned, setIsPinned] = useState<boolean>(() => {
    const saved = localStorage.getItem('sidebar_pinned');
    return saved === null ? true : saved === 'true';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Módulo ENGSEG — Estado 2FA
  const [engsegEnabled, setEngsegEnabled] = useState<boolean>(() => getEngsegConfig().enabled);
  const [engsegVerified, setEngsegVerified] = useState<boolean>(() => isEngsegSessionVerified());

  useEffect(() => {
    return subscribeEngseg(() => {
      setEngsegEnabled(getEngsegConfig().enabled);
      setEngsegVerified(isEngsegSessionVerified());
    });
  }, []);

  // Proteção contra fechamento da aba enquanto há salvamento pendente no Google Sheets
  useEffect(() => {
    if (isPublicView) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (storage.hasPendingCloudSync()) {
        e.preventDefault();
        e.returnValue = 'Ainda existem alterações sendo salvas no Google Sheets. Aguarde alguns segundos antes de fechar.';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isPublicView]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('app_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleTogglePin = () => {
    setIsPinned(prev => {
      const next = !prev;
      localStorage.setItem('sidebar_pinned', String(next));
      return next;
    });
  };

  // Modais Globais
  const [modalNewEventOpen, setModalNewEventOpen] = useState(false);
  const [qrCodeModalEvento, setQrCodeModalEvento] = useState<EventoEntity | null>(null);
  const [targetEventoId, setTargetEventoId] = useState<string | undefined>(undefined);
  const [targetWhatsApp, setTargetWhatsApp] = useState<{ phone: string; leadName?: string } | null>(null);

  useEffect(() => {
    if (!ENABLE_WHATSAPP_MODULE) return;
    const onOpenChat = (evt: Event) => {
      const detail = (evt as CustomEvent<{ phone?: string; leadName?: string }>).detail;
      if (detail?.phone) {
        setTargetWhatsApp({ phone: detail.phone, leadName: detail.leadName });
        setActiveTab('whatsapp');
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener(OPEN_WHATSAPP_CHAT_EVENT, onOpenChat);
    return () => window.removeEventListener(OPEN_WHATSAPP_CHAT_EVENT, onOpenChat);
  }, []);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const isRefreshingRef = useRef(false);
  const [cloudBootstrapping, setCloudBootstrapping] = useState<boolean>(() => storage.getCloudState().bootstrapping);

  const syncRouteFromLocation = () => {
    applyDriveOverrideFromLocation(window.location.search);
    const parsed = parsePublicBookingPath(window.location.pathname);
    if (parsed.isPublic) {
      setPublicSlug(parsed.slug);
      setIsThankYouClosedRoute(parsed.isThankYou);
      setIsPublicView(true);
      return;
    }

    setIsThankYouClosedRoute(false);
    setIsPublicView(false);

    // Se abriu um link direto (?d= ou ?gas=) para outro Script/Drive, exige login/aprovação nessa instância
    if (hasDirectDriveOverride() && localStorage.getItem('agenda_ativa_current_user')) {
      const currentDriveId = getActiveDriveIdentifier();
      const sessionDriveId = getLoggedInDriveKey();
      if (!sessionDriveId || sessionDriveId !== currentDriveId) {
        logoutUser();
      }
    }
  };

  // Detectar rota na URL (ex: /agendar/slug-do-evento), assinar atualizações em tempo real do Sheets e escutar popstate
  useEffect(() => {
    syncRouteFromLocation();

    const validateCurrentSessionAgainstDb = () => {
      const hasStoredSession = Boolean(localStorage.getItem('agenda_ativa_current_user'));
      if (!hasStoredSession) return;
      const cloudState = storage.getCloudState();
      if (!cloudState.loadedFromCloud) return;

      const current = getLoggedInUser();
      const dbUsers = storage.getDatabase().usuarios || [];
      if (dbUsers.length === 0) return;

      const matched = dbUsers.find(
        (u) => u.id_usuario === current.id_usuario || u.email.toLowerCase() === current.email.toLowerCase()
      );
      if (!matched || matched.ativo === false) {
        logoutUser();
      }
    };

    const unsubStorage = storage.subscribe(() => {
      setCloudBootstrapping(storage.getCloudState().bootstrapping);
      validateCurrentSessionAgainstDb();
      setRefreshCounter((c) => c + 1);
    });

    const handlePopState = () => {
      const prevWasPublic = storage.isUsingPublicPayload();
      syncRouteFromLocation();
      const nowIsPublic = parsePublicBookingPath(window.location.pathname).isPublic;
      if (prevWasPublic && !nowIsPublic && isCloudActive()) {
        storage.pullFromCloud(true).catch(() => {});
      }
    };
    window.addEventListener('popstate', handlePopState);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && isCloudActive()) {
        storage.pullFromCloud(true).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    storage.bootstrapFromCloud();

    return () => {
      unsubStorage();
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    if (isRefreshingRef.current) return;
    isRefreshingRef.current = true;
    setIsRefreshing(true);
    try {
      if (isCloudActive()) {
        try {
          await storage.pullFromCloud(true);
        } catch (e) {
          console.warn('Falha ao atualizar do Sheets:', e);
        }
      }
      setRefreshCounter((c) => c + 1);
    } finally {
      isRefreshingRef.current = false;
      setIsRefreshing(false);
    }
  }, []);

  // Atualização automática de leads e agendamentos a cada 10 segundos
  useEffect(() => {
    if (!isLoggedIn || isPublicView || (engsegEnabled && !engsegVerified)) return;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        handleRefresh();
      }
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [isLoggedIn, isPublicView, engsegEnabled, engsegVerified, handleRefresh]);

  const handleOpenPublicForEvent = (slug: string) => {
    setPublicSlug(slug);
    setIsThankYouClosedRoute(false);
    setIsPublicView(true);
    const ev = storage.getDatabase().eventos.find((e) => e.slug === slug);
    const basePath = slug ? buildPublicEventRoutePath(slug, ev?.fase_atual) : '/agendar';
    const targetPath = `${basePath}${window.location.search}`;
    if (window.location.pathname + window.location.search !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleOpenPublicGeneral = () => {
    setPublicSlug('');
    setIsThankYouClosedRoute(false);
    setIsPublicView(true);
    const targetPath = `/agendar${window.location.search}`;
    if (window.location.pathname + window.location.search !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleOpenFormBuilder = (eventoId: string) => {
    setTargetEventoId(eventoId);
    setActiveTab('formularios');
  };

  const handleOpenAvailability = (eventoId: string) => {
    setTargetEventoId(eventoId);
    setActiveTab('disponibilidade');
  };

  // Se não estiver logado e não for visualização pública, exibe a Mini Landing Page de Login
  if (!isLoggedIn && !isPublicView) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppUpdateBanner />
        <div className="flex-1 flex flex-col">
          <LoginLandingView
            onLoginSuccess={() => setIsLoggedIn(true)}
            onOpenPublicBooking={handleOpenPublicGeneral}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
        </div>
        <PWAInstallStartupModal />
        <OfflineIndicator />
      </div>
    );
  }

  // Visualização pública 100% independente (sem acesso ao painel administrativo)
  if (isPublicView) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppUpdateBanner />
        <div className="flex-1 flex flex-col">
          <PublicBookingView
            initialSlug={publicSlug}
            initialThankYouClosed={isThankYouClosedRoute}
            theme={theme}
            onToggleTheme={toggleTheme}
            onSelectSlug={(newSlug) => {
              setPublicSlug(newSlug);
              const ev = storage.getDatabase().eventos.find((e) => e.slug === newSlug);
              const nextBase = newSlug ? buildPublicEventRoutePath(newSlug, ev?.fase_atual) : '/agendar';
              const nextUrl = `${nextBase}${window.location.search}`;
              if (window.location.pathname + window.location.search !== nextUrl) {
                window.history.pushState({}, '', nextUrl);
              }
            }}
          />
        </div>
      </div>
    );
  }

  // Se o Módulo ENGSEG 2FA estiver ativo e a sessão ainda não verificada
  if (engsegEnabled && !engsegVerified) {
    return (
      <div className="min-h-screen flex flex-col">
        <AppUpdateBanner />
        <div className="flex-1 flex flex-col">
          <EngsegTwoFactorGate
            onVerified={() => setEngsegVerified(true)}
            onOpenPublic={handleOpenPublicGeneral}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-neutral-100 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 transition-colors">
      {/* Sidebar Lateral Retrátil com Fixação (desktop) e Drawer completo (mobile) */}
      <Sidebar
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          setTargetEventoId(undefined);
          setMobileMenuOpen(false);
        }}
        onOpenPublicView={() => {
          setMobileMenuOpen(false);
          handleOpenPublicGeneral();
        }}
        onRefresh={handleRefresh}
        isPinned={isPinned}
        onTogglePin={handleTogglePin}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        theme={theme}
      />

      {/* Área de Conteúdo Principal */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <AppUpdateBanner />
        {/* Top Bar Contextual com Alternador de Tema e Controle de Fixação */}
        <Header
          activeTab={activeTab}
          theme={theme}
          onToggleTheme={toggleTheme}
          isPinned={isPinned}
          onTogglePin={handleTogglePin}
          onOpenMobileMenu={() => setMobileMenuOpen(prev => !prev)}
          onNewEvent={() => setModalNewEventOpen(true)}
          onOpenPublic={handleOpenPublicGeneral}
          onLogout={() => setIsLoggedIn(false)}
          onOpenProfile={() => setActiveTab('config_usuarios')}
          onOpenNotificationsArchive={() => setActiveTab('notificacoes')}
          onRefresh={handleRefresh}
          isRefreshing={isRefreshing}
        />

        {/* Viewport dos Módulos com Rolagem */}
        <main className="flex-1 overflow-y-auto p-3 sm:p-6 md:p-8 space-y-6">
          {cloudBootstrapping && (
            <div className="px-4 py-2.5 bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/60 rounded-xl text-xs text-orange-800 dark:text-orange-200 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-orange-500 animate-ping" />
              <span>Sincronizando dados em tempo real diretamente do Google Sheets...</span>
            </div>
          )}

          {activeTab === 'dashboard' && <DashboardView key="dashboard" />}

          {activeTab === 'agenda' && (
            <AgendaView
              key="agenda"
              onCreateEvent={() => setModalNewEventOpen(true)}
              onOpenAvailability={(eventoId) => {
                setTargetEventoId(eventoId);
                setActiveTab('disponibilidade');
              }}
              onOpenFormularios={(eventoId) => {
                setTargetEventoId(eventoId);
                setActiveTab('formularios');
              }}
              onOpenPublicPortal={handleOpenPublicGeneral}
              onOpenPublicEvent={handleOpenPublicForEvent}
              onOpenQrCode={(ev) => setQrCodeModalEvento(ev)}
            />
          )}

          {activeTab === 'eventos' && (
            <EventListView
              key="eventos"
              onOpenPublicEvent={handleOpenPublicForEvent}
              onOpenQrCode={(ev) => setQrCodeModalEvento(ev)}
              onOpenFormBuilder={handleOpenFormBuilder}
              onOpenAvailability={handleOpenAvailability}
            />
          )}

          {activeTab === 'disponibilidade' && (
            <AvailabilityManagerView
              key="disponibilidade"
              initialEventoId={targetEventoId}
            />
          )}

          {activeTab === 'formularios' && (
            <FormBuilderView
              key="formularios"
              initialEventoId={targetEventoId}
            />
          )}

          {activeTab === 'leads' && <LeadsView key="leads" />}

          {activeTab === 'crm' && <CrmKanbanView key="crm" />}

          {activeTab === 'metas' && <GoalsView key="metas" />}

          {activeTab === 'qrcode' && (
            <LinksQrCodesView
              key="qrcode"
              onOpenQrCode={(ev) => setQrCodeModalEvento(ev)}
              onOpenPublicEvent={handleOpenPublicForEvent}
              onOpenPublicPortal={handleOpenPublicGeneral}
              onUpdated={() => setRefreshCounter((c) => c + 1)}
            />
          )}

          {ENABLE_WHATSAPP_MODULE && activeTab === 'whatsapp' && (
            <WhatsAppView
              key="whatsapp"
              initialPhone={targetWhatsApp?.phone}
              initialLeadName={targetWhatsApp?.leadName}
              onClearInitialPhone={() => setTargetWhatsApp(null)}
            />
          )}

          {activeTab === 'pagina_publica_interna' && (
            <InternalPublicPageView key="pagina_publica_interna" />
          )}

          {activeTab === 'notificacoes' && (
            <NotificationsArchiveView
              key="notificacoes"
              onBack={() => setActiveTab('dashboard')}
            />
          )}

          {activeTab === 'config_empresa' && podeAcessarConfigEmpresa(getLoggedInUser()) && (
            <SettingsView key="empresa" section="empresa" onDataSynced={() => setRefreshCounter((c) => c + 1)} />
          )}

          {activeTab === 'config_banco' && podeAcessarConfigBanco(getLoggedInUser()) && (
            <SettingsView key="banco" section="banco" onDataSynced={() => setRefreshCounter((c) => c + 1)} />
          )}

          {activeTab === 'config_usuarios' && (
            <UsersView
              key="usuarios"
              onlySelf={!podeAcessarConfigUsuarios(getLoggedInUser())}
              onDataSynced={() => setRefreshCounter((c) => c + 1)}
            />
          )}

          {activeTab === 'config_engseg' && podeAcessarConfigEngseg(getLoggedInUser()) && (
            <SettingsView key="engseg" section="engseg" onDataSynced={() => setRefreshCounter((c) => c + 1)} />
          )}

          {activeTab === 'config_pwa' && <PwaSettingsView key="pwa" />}
        </main>
      </div>

      {/* Modal de Criação de Evento */}
      {modalNewEventOpen && (
        <EventModal
          onClose={() => setModalNewEventOpen(false)}
          onSaved={() => {
            setModalNewEventOpen(false);
            setRefreshCounter(c => c + 1);
            setActiveTab('eventos');
          }}
        />
      )}

      {/* Modal de QR Code */}
      {qrCodeModalEvento && (
        <QRCodeModal
          evento={qrCodeModalEvento}
          onClose={() => setQrCodeModalEvento(null)}
          onOpenPublic={(slug) => {
            setQrCodeModalEvento(null);
            handleOpenPublicForEvent(slug);
          }}
        />
      )}

      <PWAInstallStartupModal />
      <OfflineIndicator />
    </div>
  );
}
