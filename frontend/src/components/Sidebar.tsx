import React, { useMemo } from 'react';
import { Layout, Menu } from 'antd';
import type { MenuProps } from 'antd';
import { NAV_ITEMS, NavKey, getRootNavItem } from '../config/navigation';
import AppVersion from './common/AppVersion';
import SidebarAccount from './SidebarAccount';
import type { CurrentUser } from '../auth/session';

const { Sider } = Layout;

export interface SidebarStats {
  queueCount?: number;
  historyCount?: number;
  monitorsCount?: number;
  accountsCount?: number;
  deadViasCount?: number;
}

interface SidebarProps {
  activeTabKey: string;
  onSelectTab: (key: string) => void;
  collapsed: boolean;
  /** Called by antd when the window crosses the `lg` breakpoint (1024px) */
  onBreakpoint: (broken: boolean) => void;
  stats?: SidebarStats;
  currentUser: CurrentUser;
  onLogout: () => void;
  onOpenSettings: () => void;
}

/** Small number to the right of a menu item (plain grey text, no colored box) */
const Count: React.FC<{ value?: number }> = ({ value }) =>
  value ? <span className="ml-auto text-xs text-slate-500 tabular-nums">{value > 99 ? '99+' : value}</span> : null;

const renderBadge = (key: NavKey, stats: SidebarStats): React.ReactNode => {
  switch (key) {
    case 'buff-like':
      return <Count value={stats.queueCount} />;
    case 'buff-hunter':
      return <Count value={stats.monitorsCount} />;
    case 'via-management':
      if (stats.deadViasCount && stats.deadViasCount > 0) {
        return (
          <span className="ml-auto flex items-center gap-1 text-[11px] font-semibold text-rose-400 bg-rose-500/20 border border-rose-500/40 px-1.5 py-0.5 rounded-full animate-pulse">
            ⚠️ {stats.deadViasCount} Via bị lỗi
          </span>
        );
      }
      return <Count value={stats.accountsCount} />;
    default:
      return null;
  }
};

const SidebarComponent: React.FC<SidebarProps> = ({
  activeTabKey,
  onSelectTab,
  collapsed,
  onBreakpoint,
  stats = {},
  currentUser,
  onLogout,
  onOpenSettings,
}) => {
  const { monitorsCount, queueCount, historyCount, accountsCount, deadViasCount } = stats;

  const menuItems = useMemo<MenuProps['items']>(() => {
    const badgeStats = { monitorsCount, queueCount, historyCount, accountsCount, deadViasCount };

    if (collapsed) {
      return NAV_ITEMS.filter((item) => !item.parent).map((item) => {
        const badge = renderBadge(item.key, badgeStats);
        return {
          key: item.key,
          title: item.label,
          icon: <item.Icon className="text-base" />,
          label: badge ? (
            <div className="flex items-center justify-between w-full">
              <span>{item.label}</span>
              {badge}
            </div>
          ) : (
            item.label
          ),
        };
      });
    }

    const groups: { [key: string]: { items: any[] } } = {
      engagement: { items: [] },
      channels: { items: [] },
      system: { items: [] },
    };

    NAV_ITEMS.filter((item) => !item.parent).forEach((item) => {
      const badge = renderBadge(item.key, badgeStats);
      const menuItem = {
        key: item.key,
        title: item.label,
        icon: <item.Icon className="text-base" />,
        label: badge ? (
          <div className="flex items-center justify-between w-full">
            <span>{item.label}</span>
            {badge}
          </div>
        ) : (
          item.label
        ),
      };

      if (['buff-like', 'buff-queue', 'buff-history', 'post-scan'].includes(item.key)) {
        groups.engagement.items.push(menuItem);
      } else if (item.key === 'via-management') {
        groups.channels.items.push(menuItem);
      } else {
        groups.system.items.push(menuItem);
      }
    });

    const groupLabel = (text: string) => <span className="px-1">{text}</span>;
    return [
      { type: 'group', label: groupLabel('Chiến dịch'), children: groups.engagement.items },
      { type: 'group', label: groupLabel('Tài khoản'), children: groups.channels.items },
      { type: 'group', label: groupLabel('Hệ thống'), children: groups.system.items },
    ];
  }, [collapsed, monitorsCount, queueCount, historyCount, accountsCount, deadViasCount]);

  const handleMenuClick: MenuProps['onClick'] = ({ key, domEvent }) => {
    // Blur the clicked item so the highlight doesn't stick
    (domEvent?.currentTarget as HTMLElement | undefined)?.blur?.();
    onSelectTab(key);
  };

  return (
    <Sider
      collapsible
      collapsed={collapsed}
      breakpoint="lg"
      onBreakpoint={onBreakpoint}
      trigger={null}
      width={236}
      collapsedWidth={72}
      className="app-sider flex flex-col justify-between select-none z-30 transition-all duration-300 border border-white/[0.12] backdrop-blur-2xl overflow-hidden"
      style={{ position: 'sticky', top: 12, height: 'calc(100vh - 24px)', left: 0, margin: 12, borderRadius: 26 }}
    >
      <div className="flex flex-col h-full">
        {/* Brand */}
        <div
          className={`h-16 flex items-center shrink-0 ${
            collapsed ? 'justify-center px-2' : 'px-4 gap-3'
          }`}
        >
          <div className="relative shrink-0">
            <img
              src="/logo.png"
              alt="VIP LIKE RADIANT"
              className="w-9 h-9 rounded-[14px] shadow-lg shadow-blue-950/50 ring-1 ring-white/20 object-cover"
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#1a1c22]" />
          </div>
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[13.5px] font-extrabold text-white tracking-wide whitespace-nowrap">
                  VIP LIKE
                </span>
                <span className="text-[9.5px] font-mono font-bold tracking-wider px-1.5 py-[1px] rounded bg-blue-500/20 text-blue-300 border border-blue-400/30">
                  RADIANT
                </span>
              </div>
              <div className="text-[11px] text-slate-400/90 truncate mt-0.5">Hệ thống tương tác Meta</div>
            </div>
          )}
        </div>

        {/* Navigation Menu */}
        <div className="flex-1 py-2 overflow-y-auto overflow-x-hidden">
          <Menu
            theme="dark"
            mode="inline"
            selectedKeys={[getRootNavItem(activeTabKey).key]}
            items={menuItems}
            onClick={handleMenuClick}
            className="!bg-transparent !border-0 text-sm px-2"
          />
        </div>

        {/* Version number + build time + update status */}
        <div className="p-2.5 border-t border-white/[0.08] shrink-0 flex flex-col gap-2">
          <SidebarAccount
            currentUser={currentUser}
            collapsed={collapsed}
            onLogout={onLogout}
            onOpenSettings={onOpenSettings}
          />
          <AppVersion compact={collapsed} />
        </div>
      </div>
    </Sider>
  );
};

export const Sidebar = React.memo(SidebarComponent);

export default Sidebar;
