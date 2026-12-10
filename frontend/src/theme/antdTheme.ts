import { theme } from 'antd';
import type { ThemeConfig } from 'antd';

export const DARK_THEME: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#0a84ff',
    colorBgBase: '#0b0c10',
    colorBgContainer: '#12151f',
    colorBgElevated: '#1c2030',
    colorBorder: 'rgba(255, 255, 255, 0.08)',
    colorBorderSecondary: 'rgba(255, 255, 255, 0.05)',
    colorText: '#f8fafc',
    colorTextSecondary: '#94a3b8',
    borderRadius: 12,
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Inter', 'Plus Jakarta Sans', 'Segoe UI', sans-serif",
  },
  components: {
    Card: {
      colorBgContainer: 'rgba(24, 29, 44, 0.42)',
      colorBorderSecondary: 'rgba(255, 255, 255, 0.08)',
    },
    Modal: {
      contentBg: 'rgba(26, 30, 42, 0.92)',
      headerBg: 'transparent',
    },
    Menu: {
      itemBg: 'transparent',
      itemSelectedBg: 'rgba(255, 255, 255, 0.12)',
      itemSelectedColor: '#ffffff',
      itemHoverBg: 'rgba(255, 255, 255, 0.06)',
      itemHoverColor: '#f8fafc',
      itemActiveBg: 'rgba(255, 255, 255, 0.16)',
      itemMarginInline: 6,
      itemBorderRadius: 14,
      darkItemBg: 'transparent',
      darkItemSelectedBg: 'rgba(255, 255, 255, 0.12)',
      darkItemSelectedColor: '#ffffff',
      darkItemHoverBg: 'rgba(255, 255, 255, 0.06)',
    },
    Layout: {
      siderBg: 'transparent',
      bodyBg: 'transparent',
      headerBg: 'transparent',
    },
    Table: {
      headerBg: 'rgba(15, 23, 42, 0.75)',
      headerColor: '#94a3b8',
      headerSplitColor: 'transparent',
      headerSortActiveBg: 'rgba(15, 23, 42, 0.75)',
      headerSortHoverBg: 'rgba(30, 41, 59, 0.75)',
      bodySortBg: 'transparent',
      rowHoverBg: 'rgba(148, 163, 184, 0.06)',
      cellPaddingBlock: 14,
    },
    Input: {
      colorBgContainer: 'rgba(8, 13, 25, 0.75)',
      activeBorderColor: '#0a84ff',
    },
  },
};
