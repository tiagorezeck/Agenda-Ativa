import React, { useState } from 'react';
import {
  LayoutDashboard,
  CalendarDays,
  CalendarPlus,
  Users,
  Kanban,
  Target,
  QrCode,
  Building,
  Database,
  UserCog,
  ShieldCheck,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
  Pin,
  PinOff,
  FileText,
  X,
  Download,
  MessageCircle
} from 'lucide-react';
import { storage } from '../../services/storageService';
import { ENABLE_WHATSAPP_MODULE } from '../../services/whatsappService';
import { buildPublicEventPath, isCloudActive } from '../../services/driveSyncService';
import {
  getLoggedInUser,
  podeAcessarModulo,
  podeAcessarConfigEmpresa,
  podeAcessarConfigBanco,
  podeAcessarConfigUsuarios,
  podeAcessarConfigEngseg,
  podeCriarOuAprovarUsuarios
} from '../../services/authService';
import { LogoAgendaAtiva } from '../common/LogoAgendaAtiva';

export type ActiveTab =
  | 'dashboard'
  | 'agenda'
  | 'eventos'
  | 'disponibilidade'
  | 'formularios'
  | 'leads'
  | 'crm'
  | 'metas'
  | 'qrcode'
  | 'whatsapp'
  | 'pagina_publica_interna'
  | 'notificacoes'
  | 'config_empresa'
  | 'config_banco'
  | 'config_usuarios'
  | 'config_engseg'
  | 'config_pwa';

interface SidebarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onOpenPublicView: () => void;
  onRefresh: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  theme?: 'light' | 'dark';
}

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: React.ElementType;
  count?: number;
  badge?: number;
  allowed: boolean;
  matchTabs?: ActiveTab[];
}

interface NavSection {
  id: string;
  title: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabChange,
  onRefresh,
  isPinned,
  onTogglePin,
  mobileOpen = false,
  onCloseMobile,
  theme
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => getLoggedInUser());
  const db = storage.getDatabase();
  const gasConfigured = isCloudActive();

  React.useEffect(() => {
    const handleAuthChange = () => setCurrentUser(getLoggedInUser());
    window.addEventListener('auth_user_changed', handleAuthChange);
    return () => window.removeEventListener('auth_user_changed', handleAuthChange);
  }, []);

  // A barra fica expandida se estiver fixada (pinned), com mouse por cima no desktop OU aberta no drawer mobile
  const isExpanded = isPinned || isHovered || mobileOpen;

  const canManageUsers = podeCriarOuAprovarUsuarios(currentUser);
  const pendingUsersCount = canManageUsers
    ? (db.usuarios || []).filter((u) => u.ativo === false).length
    : 0;
  const leadsAtivosCount = (db.leads || []).filter((l) => !l.excluido).length;
  const crmAbertosCount = (db.crm || []).filter(
    (c) => c.estagio !== 'GANHO' && c.estagio !== 'PERDIDO' && c.estagio !== 'CANCELADO'
  ).length;
  const protocolosCount = Math.max(
    (db.agendamentos || []).length,
    storage.getArchivedProtocolCards().length
  );
  const showProtocolosInternos =
    podeAcessarModulo(currentUser, 'eventos') || podeAcessarModulo(currentUser, 'leads');

  const sections: NavSection[] = [
    {
      id: 'principal',
      title: 'Principal',
      items: [
        {
          id: 'dashboard',
          label: 'Dashboard',
          icon: LayoutDashboard,
          allowed: podeAcessarModulo(currentUser, 'dashboard')
        },
        {
          id: 'agenda',
          label: 'Agenda',
          icon: CalendarDays,
          allowed: podeAcessarModulo(currentUser, 'agenda')
        }
      ]
    },
    {
      id: 'eventos',
      title: 'Eventos',
      items: [
        {
          id: 'eventos',
          label: 'Criar Evento',
          icon: CalendarPlus,
          count: db.eventos.length,
          allowed: podeAcessarModulo(currentUser, 'eventos'),
          matchTabs: ['eventos', 'disponibilidade', 'formularios']
        },
        {
          id: 'qrcode',
          label: 'Links e QR Codes',
          icon: QrCode,
          allowed: podeAcessarModulo(currentUser, 'qrcode')
        }
      ]
    },
    {
      id: 'cadastros',
      title: 'Cadastros',
      items: [
        {
          id: 'leads',
          label: 'Base de Leads',
          icon: Users,
          count: leadsAtivosCount,
          allowed: podeAcessarModulo(currentUser, 'leads')
        },
        {
          id: 'pagina_publica_interna',
          label: 'Protocolos',
          icon: FileText,
          count: protocolosCount,
          allowed: showProtocolosInternos
        },
        {
          id: 'crm',
          label: 'CRM',
          icon: Kanban,
          count: crmAbertosCount,
          allowed: podeAcessarModulo(currentUser, 'crm')
        },
        {
          id: 'whatsapp',
          label: 'WhatsApp',
          icon: MessageCircle,
          allowed: ENABLE_WHATSAPP_MODULE && podeAcessarModulo(currentUser, 'whatsapp')
        }
      ]
    },
    {
      id: 'desempenho',
      title: 'Gestão',
      items: [
        {
          id: 'metas',
          label: 'Metas & Desempenho',
          icon: Target,
          count: (db.metas || []).length,
          allowed: podeAcessarModulo(currentUser, 'metas')
        }
      ]
    },
    {
      id: 'config',
      title: 'Configurações',
      items: [
        {
          id: 'config_empresa',
          label: 'Dados da Empresa',
          icon: Building,
          allowed: podeAcessarConfigEmpresa(currentUser)
        },
        {
          id: 'config_banco',
          label: 'Banco de Dados',
          icon: Database,
          allowed: podeAcessarConfigBanco(currentUser)
        },
        {
          id: 'config_usuarios',
          label: canManageUsers ? 'Usuários' : 'Meu Perfil',
          icon: UserCog,
          badge: pendingUsersCount > 0 ? pendingUsersCount : undefined,
          allowed: podeAcessarConfigUsuarios(currentUser)
        },
        {
          id: 'config_engseg',
          label: 'Engseg',
          icon: ShieldCheck,
          allowed: podeAcessarConfigEngseg(currentUser)
        },
        {
          id: 'config_pwa',
          label: 'Instalar App (PWA)',
          icon: Download,
          allowed: true
        }
      ]
    }
  ];

  const visibleSections = sections
    .map((sec) => ({
      ...sec,
      items: sec.items.filter((item) => item.allowed)
    }))
    .filter((sec) => sec.items.length > 0);

  return (
    <>
      {/* Backdrop escuro para fechar o menu lateral no mobile */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        onMouseEnter={() => !isPinned && setIsHovered(true)}
        onMouseLeave={() => {
          if (!isPinned) setIsHovered(false);
        }}
        className={`bg-white dark:bg-neutral-950 border-r border-neutral-200 dark:border-neutral-800 flex flex-col shrink-0 select-none transition-all duration-200 ease-in-out h-screen fixed inset-y-0 left-0 z-50 w-64 shadow-2xl lg:shadow-none lg:sticky lg:top-0 lg:z-30 ${
          mobileOpen
            ? 'translate-x-0 pointer-events-auto'
            : '-translate-x-full pointer-events-none lg:translate-x-0 lg:pointer-events-auto'
        } ${isExpanded ? 'lg:w-56' : 'lg:w-14'}`}
      >
      {/* Brand & Botão de Fixar / Desafixar */}
      <div
        className={`border-b border-neutral-200 dark:border-neutral-800 flex items-center h-13 shrink-0 ${
          isExpanded ? 'px-3 justify-between gap-2' : 'px-1.5 justify-center'
        }`}
      >
        <div
          className={`flex items-center ${
            isExpanded ? 'min-w-0 flex-1 justify-start' : 'justify-center'
          }`}
        >
          {isExpanded ? (
            <LogoAgendaAtiva key="sidebar-full" size="sm" theme={theme} showBadge={false} />
          ) : (
            <LogoAgendaAtiva
              key="sidebar-collapsed"
              size="collapsed"
              theme={theme}
              showBadge={false}
            />
          )}
        </div>

        {isExpanded && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onTogglePin}
              title={
                isPinned
                  ? 'Desafixar menu (tornar retrátil ao sair com o mouse)'
                  : 'Fixar menu lateral aberto'
              }
              className={`hidden lg:flex p-1 rounded-md text-xs transition-colors shrink-0 cursor-pointer ${
                isPinned
                  ? 'bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800'
                  : 'text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              {isPinned ? (
                <PinOff className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Pin className="w-3.5 h-3.5" />
              )}
            </button>
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                title="Fechar menu lateral"
                aria-label="Fechar menu lateral"
                className="lg:hidden p-1.5 rounded-md text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Todos os itens sempre visíveis e redimensionados */}
      <nav className="flex-1 px-2.5 py-3 space-y-3 overflow-y-auto overflow-x-hidden">
        {visibleSections.map((sec, secIdx) => (
          <div
            key={sec.id}
            className={
              secIdx > 0
                ? 'pt-3 border-t border-neutral-100 dark:border-neutral-800/80'
                : undefined
            }
          >
            {isExpanded && (
              <div className="px-2.5 pb-1.5 text-[10px] font-bold tracking-wider text-neutral-400 dark:text-neutral-500 uppercase truncate">
                {sec.title}
              </div>
            )}

            <div className="space-y-1">
              {sec.items.map((item) => {
                const Icon = item.icon;
                const isActive = item.matchTabs
                  ? item.matchTabs.includes(activeTab)
                  : activeTab === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onTabChange(item.id)}
                    title={!isExpanded ? `${sec.title}: ${item.label}` : undefined}
                    className={`w-full flex items-center rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer relative ${
                      isExpanded ? 'justify-between px-2.5 py-2' : 'justify-center p-2'
                    } ${
                      isActive
                        ? 'bg-orange-600 text-white shadow-2xs'
                        : 'text-neutral-700 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? 'text-white'
                            : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      />
                      {isExpanded && <span className="truncate leading-snug">{item.label}</span>}
                    </div>

                    {isExpanded && item.badge !== undefined && (
                      <span
                        className={`text-[9.5px] font-bold px-1.5 py-px rounded-full shrink-0 ${
                          isActive
                            ? 'bg-orange-700 text-white'
                            : 'bg-amber-500 text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}

                    {isExpanded && item.count !== undefined && item.count > 0 && (
                      <span
                        className={`text-[10px] font-mono tabular-nums px-1.5 py-px rounded-full shrink-0 ${
                          isActive
                            ? 'bg-orange-700 text-white'
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}

                    {!isExpanded && item.badge !== undefined && item.badge > 0 && (
                      <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer compacto: Página Externa + Status */}
      <div className="p-2 border-t border-neutral-200 dark:border-neutral-800 space-y-1.5 shrink-0">
        <a
          href={buildPublicEventPath(db.eventos[0]?.slug, undefined, db.eventos[0]?.fase_atual)}
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir página pública externa (para clientes) em nova aba"
          className={`w-full flex items-center rounded-lg text-[11px] font-medium bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700/80 transition-colors ${
            isExpanded ? 'justify-between px-2.5 py-1.5' : 'justify-center p-1.5'
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            <ExternalLink className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
            {isExpanded && <span className="truncate">Página Externa</span>}
          </span>
          {isExpanded && (
            <span className="text-[9.5px] text-neutral-400 font-mono">Clientes</span>
          )}
        </a>

        <div
          className={`flex items-center text-[10px] text-neutral-500 dark:text-neutral-400 ${
            isExpanded ? 'justify-between px-1' : 'justify-center gap-1'
          }`}
        >
          {isExpanded ? (
            <div className="flex items-center gap-1.5 truncate">
              <CheckCircle2
                className={`w-3 h-3 shrink-0 ${
                  gasConfigured
                    ? 'text-emerald-500 dark:text-emerald-400'
                    : 'text-neutral-400 dark:text-neutral-500'
                }`}
              />
              <span className="truncate">
                {gasConfigured ? 'Drive v2.0 Ativo' : 'Drive + Sheets'}
              </span>
            </div>
          ) : (
            <div
              title={
                gasConfigured
                  ? 'Motor Drive v2.0 Ativo'
                  : 'Agenda Ativa · Drive + Sheets'
              }
              className={`w-2 h-2 rounded-full ${
                gasConfigured ? 'bg-emerald-500' : 'bg-orange-500'
              }`}
            />
          )}

          <button
            type="button"
            onClick={onRefresh}
            title="Atualizar dados"
            className="p-1 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>
      </div>
      </aside>
    </>
  );
};
