import { theme } from 'antd';
import type { ThemeConfig } from 'antd';

/** Glass look shared with Tool Zutter: white text, one blue. Finer details live in index.css. */
export const APP_THEME: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#0a7aff',
    colorSuccess: '#4ade80',
    colorWarning: '#ffb020',
    colorError: '#ff5a50',
    colorTextBase: '#f4f5fa',
    colorBgBase: '#2c3042',
    colorBgContainer: 'transparent',
    colorBgElevated: '#2f3450',
    colorTextSecondary: 'rgba(240, 240, 245, 0.82)',
    colorTextPlaceholder: 'rgba(240, 240, 245, 0.6)',
    colorBorder: 'rgba(255, 255, 255, 0.18)',
    colorBorderSecondary: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    controlHeight: 36,
    fontFamily: "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif",
  },
  components: {
    Layout: { siderBg: 'transparent', bodyBg: 'transparent', headerBg: 'transparent' },
    Table: { rowHoverBg: 'rgba(255, 255, 255, 0.04)', headerSplitColor: 'transparent' },
  },
};
