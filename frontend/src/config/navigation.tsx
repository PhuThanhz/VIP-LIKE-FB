import React from 'react';
import {
  ThunderboltOutlined,
  PlayCircleOutlined,
  SearchOutlined,
  ClockCircleOutlined,
  HistoryOutlined,
  IdcardOutlined,
  SettingOutlined,
  KeyOutlined,
  AimOutlined,
} from '@ant-design/icons';

export type NavKey =
  | 'buff-like'
  | 'buff-running'
  | 'buff-queue'
  | 'buff-history'
  | 'buff-hunter'
  | 'post-scan'
  | 'via-management'
  | 'system-settings'
  | 'license-management';

export interface NavItem {
  key: NavKey;
  /** Child item shown as a tab inside the parent page (hidden from the Sidebar) */
  parent?: NavKey;
  /** Short label on the Sidebar */
  label: string;
  /** Full title on the Header */
  title: string;
  subtitle: string;
  /** Tailwind color class for the icon, shared by Sidebar and Header */
  iconColor: string;
  Icon: React.ComponentType<{ className?: string }>;
  /** Group used by the Sidebar to insert a divider */
  group: 'engagement' | 'management';
}

export const DEFAULT_NAV_KEY: NavKey = 'buff-like';

export const NAV_ITEMS: NavItem[] = [
  {
    key: 'buff-like',
    label: 'Like & Bình luận',
    title: 'Like & Bình luận',
    subtitle: 'Chiến dịch & hàng đợi',
    iconColor: 'text-cyan-400',
    Icon: ThunderboltOutlined,
    group: 'engagement',
  },
  {
    key: 'buff-running',
    parent: 'buff-like',
    label: 'Tiến độ trực tiếp',
    title: 'Tiến độ trực tiếp',
    subtitle: 'Theo dõi lượt chạy hiện tại',
    iconColor: 'text-blue-400',
    Icon: PlayCircleOutlined,
    group: 'engagement',
  },
  {
    key: 'buff-queue',
    parent: 'buff-like',
    label: 'Hàng đợi tự động',
    title: 'Hàng đợi tự động',
    subtitle: 'Xếp lịch & giãn nhịp chạy nền',
    iconColor: 'text-amber-400',
    Icon: ClockCircleOutlined,
    group: 'engagement',
  },
  {
    key: 'buff-history',
    parent: 'buff-like',
    label: 'Nhật ký & Lịch sử',
    title: 'Nhật ký & Lịch sử',
    subtitle: 'Sổ chống trùng & thống kê',
    iconColor: 'text-blue-400',
    Icon: HistoryOutlined,
    group: 'engagement',
  },
  {
    key: 'buff-hunter',
    // Opened from the tab bar on the "Likes & Comments" page, not repeated on the Sidebar
    parent: 'buff-like',
    label: 'Săn bài & VIP Like',
    title: 'Săn bài & VIP Like',
    subtitle: 'Tự bắt bài mới trên Page & Group',
    iconColor: 'text-emerald-400',
    Icon: AimOutlined,
    group: 'engagement',
  },
  {
    key: 'post-scan',
    label: 'Quét bài Page/Group',
    title: 'Quét bài Fanpage & Group',
    subtitle: 'Cào bài từ Fanpage, Group hoặc từ khóa',
    iconColor: 'text-teal-400',
    Icon: SearchOutlined,
    group: 'engagement',
  },
  {
    key: 'via-management',
    label: 'Via & Fanpage',
    title: 'Via & Fanpage',
    subtitle: 'Cookie, Proxy & Fanpage',
    iconColor: 'text-sky-400',
    Icon: IdcardOutlined,
    group: 'management',
  },
  {
    key: 'system-settings',
    label: 'Cài đặt',
    title: 'Cài đặt',
    subtitle: 'Telegram, tốc độ & bảo trì',
    iconColor: 'text-slate-400',
    Icon: SettingOutlined,
    group: 'management',
  },
  {
    key: 'license-management',
    label: 'Bản quyền',
    title: 'Bản quyền',
    subtitle: 'Quản lý mã kích hoạt',
    iconColor: 'text-amber-400',
    Icon: KeyOutlined,
    group: 'management',
  },
];

const NAV_BY_KEY = new Map<string, NavItem>(NAV_ITEMS.map((item) => [item.key, item]));

export const getNavItem = (key: string): NavItem =>
  NAV_BY_KEY.get(key) || NAV_BY_KEY.get(DEFAULT_NAV_KEY)!;

/** Item shown on the Sidebar/Header: child tabs resolve to their parent page */
export const getRootNavItem = (key: string): NavItem => {
  const item = getNavItem(key);
  return item.parent ? getNavItem(item.parent) : item;
};
