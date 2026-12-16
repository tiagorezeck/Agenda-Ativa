import React, { useState, useEffect } from 'react';
import {
  Download,
  X,
  Laptop,
  Smartphone,
  Tablet,
  Share,
  PlusSquare,
  MoreVertical,
  CheckCircle2,
  WifiOff,
  Wifi,
  Bell,
  Maximize2,
  Zap,
  Info,
  ExternalLink,
  RefreshCw
} from 'lucide-react';
import {
  usePWAInstall,
  DevicePlatform,
  isStartupDismissedThisSession,
  dismissStartupForSession
} from '../../hooks/usePWAInstall';
import { useAppVersion } from '../../services/appVersionService';

const PLATFORM_TABS: { id: DevicePlatform; label: string; icon: React.ElementType }[] = [
  { id: 'desktop', label: 'Notebook / PC', icon: Laptop },
  { id: 'android', label: 'Android', icon: Smartphone },
  { id: 'ios', label: 'iPhone / iPad', icon: Tablet },
];

const PlatformSteps: React.FC<{ platform: DevicePlatform }> = ({ platform }) => {
  if (platform === 'ios') {
    return (
      <ol className="space-y-2.5 text-xs text-neutral-700 dark:text-neutral-300">
        <li className="flex items-start gap-2.5">
          <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
            1
          </span>
          <span>
            Abra este sistema no navegador <strong>Safari</strong> do seu iPhone ou iPad.
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
            2
          </span>
          <span className="flex flex-wrap items-center gap-1">
            Toque no ícone <strong>Compartilhar</strong>
            <Share className="w-3.5 h-3.5 text-orange-500 inline" /> na barra do Safari.
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
            3
          </span>
          <span className="flex flex-wrap items-center gap-1">
            Role e toque em <strong>Adicionar à Tela de Início</strong>
            <PlusSquare className="w-3.5 h-3.5 text-orange-500 inline" /> e confirme em{' '}
            <strong>Adicionar</strong>.
          </span>
        </li>
      </ol>
    );
  }

  if (platform === 'android') {
    return (
      <ol className="space-y-2.5 text-xs text-neutral-700 dark:text-neutral-300">
        <li className="flex items-start gap-2.5">
          <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
            1
          </span>
          <span>
            Abra o sistema no <strong>Google Chrome</strong> (ou Edge / Samsung Internet).
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
            2
          </span>
          <span className="flex flex-wrap items-center gap-1">
            Toque no botão <strong>Instalar Agora</strong> acima ou no menu{' '}
            <MoreVertical className="w-3.5 h-3.5 text-orange-500 inline" /> no canto superior direito.
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
            3
          </span>
          <span>
            Selecione <strong>Instalar aplicativo</strong> ou{' '}
            <strong>Adicionar à tela inicial</strong> e confirme.
          </span>
        </li>
      </ol>
    );
  }

  return (
    <ol className="space-y-2.5 text-xs text-neutral-700 dark:text-neutral-300">
      <li className="flex items-start gap-2.5">
        <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
          1
        </span>
        <span>
          Abra o sistema no <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong> ou{' '}
          <strong>Brave</strong>.
        </span>
      </li>
      <li className="flex items-start gap-2.5">
        <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
          2
        </span>
        <span>
          Clique no botão <strong>Instalar Agora</strong> acima ou no ícone de instalação{' '}
          <Download className="w-3.5 h-3.5 text-orange-500 inline" /> no lado direito da barra de
          endereço.
        </span>
      </li>
      <li className="flex items-start gap-2.5">
        <span className="w-5 h-5 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
          3
        </span>
        <span>
          Confirme em <strong>Instalar</strong>. Um atalho será criado na área de trabalho e no menu
          Iniciar / Dock.
        </span>
      </li>
    </ol>
  );
};

interface PWAInstallStartupModalProps {
  forceOpen?: boolean;
  onClose?: () => void;
}

export const PWAInstallStartupModal: React.FC<PWAInstallStartupModalProps> = ({
  forceOpen = false,
  onClose,
}) => {
  const {
    isInstalled,
    isInstallable,
    isInstalling,
    isEmbeddedIframe,
    platform,
    deviceLabel,
    startupPopupEnabled,
    setStartupPopupEnabled,
    install,
  } = usePWAInstall();

  const [autoOpen, setAutoOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<DevicePlatform>(platform);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSelectedPlatform(platform);
  }, [platform]);

  useEffect(() => {
    if (forceOpen) return;
    if (isInstalled || !startupPopupEnabled || isStartupDismissedThisSession()) {
      setAutoOpen(false);
      return;
    }

    const timer = window.setTimeout(() => {
      if (!isStartupDismissedThisSession()) {
        setAutoOpen(true);
      }
    }, 650);

    return () => window.clearTimeout(timer);
  }, [forceOpen, isInstalled, startupPopupEnabled]);

  const isOpen = forceOpen ? true : autoOpen && !isInstalled;

  const handleClose = () => {
    if (!forceOpen) {
      dismissStartupForSession();
      if (dontShowAgain) {
        setStartupPopupEnabled(false);
      }
      setAutoOpen(false);
    }
    setFeedback(null);
    onClose?.();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    const result = await install();
    if (result === 'accepted') {
      setFeedback('Agenda Ativa instalado com sucesso!');
      window.setTimeout(() => {
        handleClose();
      }, 1200);
    } else if (result === 'dismissed') {
      setFeedback('Instalação cancelada. Você pode instalar depois em Configurações.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-title"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-orange-600 to-amber-600 text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Agenda Ativa"
              className="w-12 h-12 rounded-xl bg-white p-1 shadow-md shrink-0 object-contain"
            />
            <div className="min-w-0">
              <h2 id="pwa-install-title" className="text-base font-bold leading-tight truncate">
                Instale o Agenda Ativa
              </h2>
              <p className="text-xs text-orange-100 mt-0.5">
                Use como aplicativo no {deviceLabel.toLowerCase()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar janela de instalação"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {isInstalled ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3 text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="text-xs">
                <p className="font-bold">Aplicativo já instalado!</p>
                <p className="mt-0.5 opacity-90">
                  Você já está executando o Agenda Ativa em modo aplicativo.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                  <Zap className="w-4 h-4 text-orange-500 mx-auto mb-1" />
                  <p className="text-[11px] font-semibold leading-tight">Acesso rápido</p>
                </div>
                <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                  <Maximize2 className="w-4 h-4 text-orange-500 mx-auto mb-1" />
                  <p className="text-[11px] font-semibold leading-tight">Tela cheia</p>
                </div>
                <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                  <Smartphone className="w-4 h-4 text-orange-500 mx-auto mb-1" />
                  <p className="text-[11px] font-semibold leading-tight">PC, celular e tablet</p>
                </div>
              </div>

              {isInstallable && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  disabled={isInstalling}
                  className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-orange-600/25 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  <span>{isInstalling ? 'Instalando...' : 'Instalar Aplicativo Agora'}</span>
                </button>
              )}

              {feedback && (
                <div className="px-3 py-2 rounded-lg bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 text-xs text-orange-800 dark:text-orange-200 text-center font-medium">
                  {feedback}
                </div>
              )}

              {isEmbeddedIframe && !isInstallable && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-start gap-2.5 text-[11px] text-amber-800 dark:text-amber-200">
                  <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-1">
                    <p>
                      A instalação direta em 1 clique só é liberada quando o sistema está aberto em
                      sua própria aba do navegador.
                    </p>
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
                    >
                      <span>Abrir em nova aba para instalar</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}

              {/* Instruções por dispositivo */}
              <div className="rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 p-3.5 space-y-3">
                <div className="flex items-center gap-1 bg-neutral-200/70 dark:bg-neutral-900 p-1 rounded-lg">
                  {PLATFORM_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = selectedPlatform === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSelectedPlatform(tab.id)}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-neutral-800 text-orange-600 dark:text-orange-400 shadow-2xs'
                            : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
                <PlatformSteps platform={selectedPlatform} />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex flex-wrap items-center justify-between gap-3">
          {!forceOpen && !isInstalled ? (
            <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => setDontShowAgain(e.target.checked)}
                className="rounded border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-orange-500 cursor-pointer"
              />
              <span>Não mostrar ao abrir</span>
            </label>
          ) : (
            <span className="text-[11px] text-neutral-500">
              Sempre disponível em Configurações → Instalar App
            </span>
          )}

          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 transition-colors cursor-pointer"
          >
            {isInstalled || forceOpen ? 'Fechar' : 'Agora não'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const PwaSettingsView: React.FC = () => {
  const {
    isInstalled,
    isInstallable,
    isInstalling,
    isOnline,
    isEmbeddedIframe,
    platform,
    deviceLabel,
    startupPopupEnabled,
    setStartupPopupEnabled,
    install,
  } = usePWAInstall();

  const {
    hasUpdate,
    isChecking,
    isUpdating,
    feedback: versionFeedback,
    checkNow,
    applyUpdateNow,
  } = useAppVersion();

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleInstall = async () => {
    const result = await install();
    if (result === 'accepted') {
      setStatusMessage('Aplicativo instalado! Você já pode abri-lo pelo ícone no seu dispositivo.');
    } else if (result === 'dismissed') {
      setStatusMessage('Instalação cancelada. Tente novamente quando quiser.');
    } else {
      setPreviewModalOpen(true);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Hero card de status e instalação */}
      <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Ícone Agenda Ativa"
              className="w-16 h-16 rounded-2xl bg-white border border-neutral-200 dark:border-neutral-700 p-1.5 shadow-sm shrink-0 object-contain"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                  Agenda Ativa (PWA)
                </h3>
                {isInstalled ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Instalado
                  </span>
                ) : isInstallable ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800">
                    <Download className="w-3.5 h-3.5" />
                    Pronto para instalar
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
                    Não instalado
                  </span>
                )}
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Dispositivo detectado: <strong className="text-neutral-800 dark:text-neutral-200">{deviceLabel}</strong>
                {' · '}
                Conexão:{' '}
                <span className={isOnline ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400 font-medium'}>
                  {isOnline ? (
                    <span className="inline-flex items-center gap-1">
                      <Wifi className="w-3 h-3 inline" /> Online
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <WifiOff className="w-3 h-3 inline" /> Offline
                    </span>
                  )}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isInstalled && (
              <button
                type="button"
                onClick={handleInstall}
                disabled={isInstalling}
                className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold flex items-center gap-2 shadow-md shadow-orange-600/20 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>
                  {isInstalling
                    ? 'Instalando...'
                    : isInstallable
                    ? 'Instalar Aplicativo'
                    : 'Como Instalar'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void checkNow();
              }}
              disabled={isChecking || isUpdating}
              className="px-3.5 py-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-semibold border border-neutral-200 dark:border-neutral-700 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin text-orange-500' : ''}`} />
              <span>{isChecking ? 'Verificando...' : 'Verificar Atualização do App'}</span>
            </button>
            {hasUpdate && (
              <button
                type="button"
                onClick={() => {
                  void applyUpdateNow();
                }}
                disabled={isUpdating}
                className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
                <span>{isUpdating ? 'Atualizando...' : 'Atualizar App Agora'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreviewModalOpen(true)}
              className="px-3.5 py-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs font-semibold border border-neutral-200 dark:border-neutral-700 transition-colors cursor-pointer"
            >
              Abrir Popup
            </button>
          </div>
        </div>

        {(statusMessage || versionFeedback) && (
          <div className="mt-4 px-3.5 py-2.5 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 text-xs text-orange-800 dark:text-orange-200 font-medium">
            {versionFeedback?.message || statusMessage}
          </div>
        )}

        {isEmbeddedIframe && !isInstalled && (
          <div className="mt-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Para ativar o botão de instalação direta do navegador, abra o sistema em uma aba
                própria.
              </span>
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
              >
                <span>Abrir em nova aba</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Preferência do popup na abertura */}
      <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-900/60 shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
              Popup automático ao abrir o sistema
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Exibe uma janela convidando a instalar o app sempre que o sistema for aberto no
              navegador e ainda não estiver instalado.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={startupPopupEnabled}
          onClick={() => setStartupPopupEnabled(!startupPopupEnabled)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            startupPopupEnabled ? 'bg-orange-600' : 'bg-neutral-300 dark:bg-neutral-700'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
              startupPopupEnabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Guias por dispositivo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {PLATFORM_TABS.map((item) => {
          const Icon = item.icon;
          const isCurrent = platform === item.id;
          return (
            <div
              key={item.id}
              className={`rounded-2xl bg-white dark:bg-neutral-900 p-5 border space-y-3.5 ${
                isCurrent
                  ? 'border-orange-400 dark:border-orange-600 ring-1 ring-orange-500/20'
                  : 'border-neutral-200 dark:border-neutral-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`p-2 rounded-xl ${
                      isCurrent
                        ? 'bg-orange-600 text-white'
                        : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                    {item.label}
                  </h4>
                </div>
                {isCurrent && (
                  <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/70 text-orange-700 dark:text-orange-300">
                    Seu dispositivo
                  </span>
                )}
              </div>

              <PlatformSteps platform={item.id} />
            </div>
          );
        })}
      </div>

      {previewModalOpen && (
        <PWAInstallStartupModal forceOpen onClose={() => setPreviewModalOpen(false)} />
      )}
    </div>
  );
};

export const AppUpdateBanner: React.FC = () => {
  const { hasUpdate, dismissedBanner, isUpdating, applyUpdateNow, dismissBanner } = useAppVersion();

  if (!hasUpdate || dismissedBanner) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full shrink-0 z-40 bg-gradient-to-r from-orange-600 via-amber-600 to-orange-600 dark:from-orange-700 dark:via-amber-700 dark:to-orange-700 text-white border-b border-orange-500/40 px-3 sm:px-6 py-2 shadow-md"
    >
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <RefreshCw className={`w-4 h-4 shrink-0 ${isUpdating ? 'animate-spin' : ''}`} />
          <span className="font-semibold">
            Nova versão do aplicativo disponível com melhorias e atualizações.
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <button
            type="button"
            onClick={() => {
              void applyUpdateNow();
            }}
            disabled={isUpdating}
            className="px-3.5 py-1.5 rounded-lg bg-white text-orange-700 hover:bg-orange-50 active:bg-orange-100 font-bold text-xs flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? 'animate-spin' : ''}`} />
            <span>{isUpdating ? 'Atualizando...' : 'Atualizar App Agora'}</span>
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            disabled={isUpdating}
            title="Lembrar depois"
            aria-label="Fechar aviso de atualização"
            className="p-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/15 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const { isOnline } = usePWAInstall();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[90] flex items-center gap-2 rounded-full bg-amber-500 px-3.5 py-2 text-xs font-semibold text-neutral-950 shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Sem conexão — exibindo dados em cache</span>
    </div>
  );
};
