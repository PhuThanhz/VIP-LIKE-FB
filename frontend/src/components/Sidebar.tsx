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
  value ? <span className="ml-auto text-xs text-white/70 tabular-nums">{value > 99 ? '99+' : value}</span> : null;

const renderBadge = (key: NavKey, stats: SidebarStats): React.ReactNode => {
  switch (key) {
    case 'buff-like':
      return <Count value={stats.queueCount} />;
    case 'buff-hunter':
      return <Count value={stats.monitorsCount} />;
    case 'via-management':
      if (stats.deadViasCount && stats.deadViasCount > 0) {
        return (
          <span className="ml-auto text-xs font-medium text-rose-300 tabular-nums">{stats.deadViasCount} lỗi</span>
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

    const top: any[] = [];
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

      if (item.key === 'overview') {
        top.push(menuItem);
      } else if (['buff-like', 'buff-queue', 'buff-history', 'post-scan'].includes(item.key)) {
        groups.engagement.items.push(menuItem);
      } else if (['via-management', 'via-health', 'fanpage-management', 'avatar-management'].includes(item.key)) {
        groups.channels.items.push(menuItem);
      } else {
        groups.system.items.push(menuItem);
      }
    });

    const groupLabel = (text: string) => <span className="px-1">{text}</span>;
    return [
      ...top,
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
      className="app-sider flex flex-col justify-between select-none z-30 transition-all duration-300  overflow-hidden"
      style={{ position: 'sticky', top: 12, height: 'calc(100vh - 24px)', margin: '12px 0 12px 12px', borderRadius: 22 }}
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
              <span className="text-[17px] font-bold text-white whitespace-nowrap">VIP LIKE</span>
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
        <div className="p-2.5 border-t border-white/[0.08] shrink-0 flex flex-col gap-1">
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
