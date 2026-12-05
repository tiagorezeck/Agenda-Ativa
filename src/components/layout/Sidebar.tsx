import React, { useState } from 'react';
import {
  LayoutDashboard,
  CalendarDays,
  CalendarCheck,
  CalendarPlus,
  Users,
  Kanban,
  Target,
  QrCode,
  Building,
  Database,
  UserCog,
  ShieldCheck,
  Settings,
  ChevronDown,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
  Pin,
  PinOff,
  FolderKanban,
  FileText
} from 'lucide-react';
import { storage } from '../../services/storageService';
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
  | 'pagina_publica_interna'
  | 'config_empresa'
  | 'config_banco'
  | 'config_usuarios'
  | 'config_engseg';

interface SidebarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onOpenPublicView: () => void;
  onRefresh: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
  theme?: 'light' | 'dark';
}

type NavGroupId = 'eventos' | 'cadastros' | 'config';

interface SubNavItem {
  id: ActiveTab;
  label: string;
  icon: React.ElementType;
  count?: number;
  badge?: number;
  allowed: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabChange,
  onRefresh,
  isPinned,
  onTogglePin,
  theme
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [hoveredGroup, setHoveredGroup] = useState<NavGroupId | null>(null);
  const [currentUser, setCurrentUser] = useState(() => getLoggedInUser());
  const db = storage.getDatabase();
  const gasConfigured = isCloudActive();

  React.useEffect(() => {
    const handleAuthChange = () => setCurrentUser(getLoggedInUser());
    window.addEventListener('auth_user_changed', handleAuthChange);
    return () => window.removeEventListener('auth_user_changed', handleAuthChange);
  }, []);

  // A barra fica expandida se estiver fixada (pinned) OU quando o usuário passa o mouse por cima
  const isExpanded = isPinned || isHovered;

  const canManageUsers = podeCriarOuAprovarUsuarios(currentUser);
  const pendingUsersCount = canManageUsers ? (db.usuarios || []).filter(u => u.ativo === false).length : 0;
  const leadsAtivosCount = (db.leads || []).filter(l => !l.excluido).length;
  const crmAbertosCount = (db.crm || []).filter(
    c => c.estagio !== 'GANHO' && c.estagio !== 'PERDIDO' && c.estagio !== 'CANCELADO'
  ).length;
  const protocolosCount = Math.max(
    (db.agendamentos || []).length,
    storage.getArchivedProtocolCards().length
  );

  const eventosSubItems: SubNavItem[] = [
    {
      id: 'eventos',
      label: 'Criar Evento',
      icon: CalendarPlus,
      count: db.eventos.length,
      allowed: podeAcessarModulo(currentUser, 'eventos')
    },
    {
      id: 'qrcode',
      label: 'Links e QR Codes',
      icon: QrCode,
      allowed: podeAcessarModulo(currentUser, 'qrcode')
    }
  ];

  const cadastrosSubItems: SubNavItem[] = [
    {
      id: 'crm',
      label: 'CRM',
      icon: Kanban,
      count: crmAbertosCount,
      allowed: podeAcessarModulo(currentUser, 'crm')
    },
    {
      id: 'leads',
      label: 'Leads Cadastrados',
      icon: Users,
      count: leadsAtivosCount,
      allowed: podeAcessarModulo(currentUser, 'leads')
    }
  ];

  const configSubItems: SubNavItem[] = [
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
    }
  ];

  const visibleEventosItems = eventosSubItems.filter(item => item.allowed);
  const visibleCadastrosItems = cadastrosSubItems.filter(item => item.allowed);
  const visibleConfigItems = configSubItems.filter(item => item.allowed);

  const showDashboard = podeAcessarModulo(currentUser, 'dashboard');
  const showAgenda = podeAcessarModulo(currentUser, 'agenda');
  const showMetas = podeAcessarModulo(currentUser, 'metas');
  const showProtocolosInternos =
    podeAcessarModulo(currentUser, 'eventos') || podeAcessarModulo(currentUser, 'leads');

  const isEventosTabActive =
    activeTab === 'eventos' ||
    activeTab === 'disponibilidade' ||
    activeTab === 'formularios' ||
    activeTab === 'qrcode';
  const isCadastrosTabActive = activeTab === 'crm' || activeTab === 'leads';
  const isConfigTabActive =
    activeTab === 'config_empresa' ||
    activeTab === 'config_banco' ||
    activeTab === 'config_usuarios' ||
    activeTab === 'config_engseg';

  const renderCollapsibleGroup = (
    groupId: NavGroupId,
    label: string,
    GroupIcon: React.ElementType,
    items: SubNavItem[],
    isGroupActive: boolean,
    opts?: {
      withTopDivider?: boolean;
      groupCount?: number;
      groupBadge?: number;
    }
  ) => {
    if (items.length === 0) return null;
    const isGroupExpanded = isExpanded && hoveredGroup === groupId;

    return (
      <div
        key={groupId}
        onMouseEnter={() => setHoveredGroup(groupId)}
        onMouseLeave={() => setHoveredGroup(prev => (prev === groupId ? null : prev))}
        className={opts?.withTopDivider ? 'pt-2 mt-2 border-t border-neutral-200 dark:border-neutral-800' : undefined}
      >
        <button
          type="button"
          onClick={() => {
            if (hoveredGroup !== groupId) {
              setHoveredGroup(groupId);
            } else if (items[0]) {
              onTabChange(items[0].id);
            }
          }}
          title={!isExpanded ? label : undefined}
          className={`w-full flex items-center rounded-lg text-sm font-medium transition-all cursor-pointer relative ${
            isExpanded ? 'justify-between px-3 py-2.5' : 'justify-center p-2.5'
          } ${
            isGroupActive
              ? 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/25'
              : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 border border-transparent'
          }`}
        >
          <div className="flex items-center gap-3 truncate">
            <GroupIcon
              className={`w-4 h-4 shrink-0 ${
                isGroupActive ? 'text-orange-500' : 'text-neutral-400 dark:text-neutral-500'
              }`}
            />
            {isExpanded && <span className="truncate">{label}</span>}
          </div>

          {isExpanded && (
            <div className="flex items-center gap-1.5 shrink-0">
              {opts?.groupBadge !== undefined && opts.groupBadge > 0 && !isGroupExpanded && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500 text-white">
                  {opts.groupBadge}
                </span>
              )}
              {opts?.groupCount !== undefined && opts.groupCount > 0 && !isGroupExpanded && (
                <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                  {opts.groupCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-neutral-400 transition-transform duration-200 ${
                  isGroupExpanded ? 'rotate-180 text-orange-500' : ''
                }`}
              />
            </div>
          )}

          {!isExpanded && opts?.groupBadge !== undefined && opts.groupBadge > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500" />
          )}
        </button>

        <div
          className={`grid transition-all duration-200 ease-in-out ${
            isGroupExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div className="pt-1 pl-3 space-y-1">
              {items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onTabChange(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      isActive
                        ? 'bg-orange-600 text-white shadow-sm'
                        : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-white' : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>

                    {item.badge !== undefined && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          isActive ? 'bg-orange-700 text-white' : 'bg-amber-500 text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}

                    {item.count !== undefined && item.count > 0 && (
                      <span
                        className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${
                          isActive
                            ? 'bg-orange-700 text-white'
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <aside
      onMouseEnter={() => !isPinned && setIsHovered(true)}
      onMouseLeave={() => {
        if (!isPinned) setIsHovered(false);
        setHoveredGroup(null);
      }}
      className={`bg-white dark:bg-neutral-950 border-r border-neutral-200 dark:border-neutral-800 flex flex-col shrink-0 select-none transition-all duration-300 ease-in-out relative z-30 ${
        isExpanded ? 'w-64' : 'w-18'
      }`}
    >
      {/* Brand & Botão de Fixar / Desafixar */}
      <div
        className={`border-b border-neutral-200 dark:border-neutral-800 flex items-center min-h-16 ${
          isExpanded ? 'px-4 py-3 justify-between gap-2' : 'px-2 py-3 justify-center'
        }`}
      >
        <div className={`flex items-center ${isExpanded ? 'min-w-0 flex-1 justify-start' : 'justify-center'}`}>
          {isExpanded ? (
            <LogoAgendaAtiva key="sidebar-full" size="sm" theme={theme} showBadge={false} />
          ) : (
            <LogoAgendaAtiva key="sidebar-collapsed" size="collapsed" theme={theme} showBadge={false} />
          )}
        </div>

        {isExpanded && (
          <button
            onClick={onTogglePin}
            title={isPinned ? 'Desafixar menu (tornar retrátil ao sair com o mouse)' : 'Fixar menu lateral aberto'}
            className={`p-1.5 rounded-lg text-xs transition-colors shrink-0 cursor-pointer ${
              isPinned
                ? 'bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800'
                : 'text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-900'
            }`}
          >
            {isPinned ? <PinOff className="w-4 h-4 fill-current" /> : <Pin className="w-4 h-4" />}
          </button>
        )}
      </div>

      {!isExpanded && (
        <div className="pt-2 flex justify-center">
          <button
            onClick={onTogglePin}
            title="Fixar menu lateral"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-orange-500 hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors cursor-pointer"
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation Items */}
      <nav className="flex-1 p-2 space-y-1 overflow-y-auto overflow-x-hidden">
        {isExpanded && (
          <div className="px-3 py-1.5 text-[10px] font-semibold tracking-wider text-neutral-400 dark:text-neutral-500 uppercase truncate">
            Módulos do Sistema
          </div>
        )}

        {/* 1. Dashboard */}
        {showDashboard && (
          <button
            onClick={() => onTabChange('dashboard')}
            title={!isExpanded ? 'Dashboard' : undefined}
            className={`w-full flex items-center rounded-lg text-sm font-medium transition-all cursor-pointer ${
              isExpanded ? 'justify-between px-3 py-2.5' : 'justify-center p-2.5'
            } ${
              activeTab === 'dashboard'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900'
            }`}
          >
            <div className="flex items-center gap-3 truncate">
              <LayoutDashboard
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'dashboard' ? 'text-white' : 'text-neutral-400 dark:text-neutral-500'
                }`}
              />
              {isExpanded && <span className="truncate">Dashboard</span>}
            </div>
          </button>
        )}

        {/* 1B. Agenda */}
        {showAgenda && (
          <button
            onClick={() => onTabChange('agenda')}
            title={!isExpanded ? 'Agenda' : undefined}
            className={`w-full flex items-center rounded-lg text-sm font-medium transition-all cursor-pointer ${
              isExpanded ? 'justify-between px-3 py-2.5' : 'justify-center p-2.5'
            } ${
              activeTab === 'agenda'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900'
            }`}
          >
            <div className="flex items-center gap-3 truncate">
              <CalendarDays
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'agenda' ? 'text-white' : 'text-neutral-400 dark:text-neutral-500'
                }`}
              />
              {isExpanded && <span className="truncate">Agenda</span>}
            </div>
          </button>
        )}

        {/* 2. Eventos (Criar Evento, Disponibilidade, Formulários, Links e QR Codes) */}
        {renderCollapsibleGroup(
          'eventos',
          'Eventos',
          CalendarCheck,
          visibleEventosItems,
          isEventosTabActive,
          { groupCount: db.eventos.length }
        )}

        {/* 3. Cadastros (CRM, Leads Cadastrados) */}
        {renderCollapsibleGroup(
          'cadastros',
          'Cadastros',
          FolderKanban,
          visibleCadastrosItems,
          isCadastrosTabActive,
          { groupCount: leadsAtivosCount }
        )}

        {/* 3B. Página Pública Interna (Protocolos) */}
        {showProtocolosInternos && (
          <button
            type="button"
            onClick={() => onTabChange('pagina_publica_interna')}
            title={!isExpanded ? 'Página Interna (Protocolos)' : undefined}
            className={`w-full flex items-center rounded-lg text-sm font-medium transition-all cursor-pointer ${
              isExpanded ? 'justify-between px-3 py-2.5' : 'justify-center p-2.5'
            } ${
              activeTab === 'pagina_publica_interna'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900'
            }`}
          >
            <div className="flex items-center gap-3 truncate">
              <FileText
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'pagina_publica_interna'
                    ? 'text-white'
                    : 'text-neutral-400 dark:text-neutral-500'
                }`}
              />
              {isExpanded && <span className="truncate">Protocolos (Interna)</span>}
            </div>

            {isExpanded && protocolosCount > 0 && (
              <span
                className={`text-xs font-mono tabular-nums px-2 py-0.5 rounded-full ${
                  activeTab === 'pagina_publica_interna'
                    ? 'bg-orange-700 text-white'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {protocolosCount}
              </span>
            )}
          </button>
        )}

        {/* 4. Metas & Desempenho */}
        {showMetas && (
          <button
            onClick={() => onTabChange('metas')}
            title={!isExpanded ? 'Metas & Desempenho' : undefined}
            className={`w-full flex items-center rounded-lg text-sm font-medium transition-all cursor-pointer ${
              isExpanded ? 'justify-between px-3 py-2.5' : 'justify-center p-2.5'
            } ${
              activeTab === 'metas'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900'
            }`}
          >
            <div className="flex items-center gap-3 truncate">
              <Target
                className={`w-4 h-4 shrink-0 ${
                  activeTab === 'metas' ? 'text-white' : 'text-neutral-400 dark:text-neutral-500'
                }`}
              />
              {isExpanded && <span className="truncate">Metas &amp; Desempenho</span>}
            </div>

            {isExpanded && (db.metas || []).length > 0 && (
              <span
                className={`text-xs font-mono tabular-nums px-2 py-0.5 rounded-full ${
                  activeTab === 'metas'
                    ? 'bg-orange-700 text-white'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {(db.metas || []).length}
              </span>
            )}
          </button>
        )}

        {/* 5. Configurações (Dados da Empresa, Banco de Dados, Usuários, Engseg) */}
        {renderCollapsibleGroup(
          'config',
          'Configurações',
          Settings,
          visibleConfigItems,
          isConfigTabActive,
          { withTopDivider: true, groupBadge: pendingUsersCount }
        )}
      </nav>

      {/* Footer / Página Pública / Status */}
      <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
        <a
          href={buildPublicEventPath(db.eventos[0]?.slug)}
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir página pública externa (para clientes) em nova aba"
          className={`w-full flex items-center rounded-lg text-xs font-medium bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700/80 transition-colors ${
            isExpanded ? 'justify-between px-3 py-2.5' : 'justify-center p-2.5'
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            <ExternalLink className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
            {isExpanded && <span className="truncate">Página Externa</span>}
          </span>
          {isExpanded && <span className="text-[10px] text-neutral-400 font-mono">Clientes</span>}
        </a>

        {/* Database Status & Refresh */}
        <div
          className={`pt-1 flex items-center text-[11px] text-neutral-500 dark:text-neutral-400 ${
            isExpanded ? 'justify-between px-1' : 'justify-center'
          }`}
        >
          {isExpanded ? (
            <div className="flex items-center gap-1.5 truncate">
              <CheckCircle2
                className={`w-3.5 h-3.5 ${
                  gasConfigured ? 'text-emerald-500 dark:text-emerald-400' : 'text-neutral-400 dark:text-neutral-500'
                }`}
              />
              <span className="truncate">{gasConfigured ? 'Drive v2.0 Ativo' : 'Drive + Sheets (13 abas)'}</span>
            </div>
          ) : (
            <div
              title={gasConfigured ? 'Motor Drive v2.0 Ativo' : 'Agenda Ativa · Drive + Sheets'}
              className={`w-2 h-2 rounded-full ${gasConfigured ? 'bg-emerald-500' : 'bg-orange-500'}`}
            />
          )}

          <button
            onClick={onRefresh}
            title="Atualizar dados"
            className="p-1 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
