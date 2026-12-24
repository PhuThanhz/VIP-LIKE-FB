import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';

export interface WallpaperPreset {
  id: string;
  name: string;
  description: string;
  url: string;
  thumbnail: string;
  category: 'apple' | 'nature' | 'space' | 'cyber' | 'minimal';
}

export const WALLPAPER_PRESETS: WallpaperPreset[] = [
  {
    id: 'dem-nhung',
    name: 'Đêm nhung',
    description: 'Mặc định',
    url: '/wallpapers/dem-nhung.svg',
    thumbnail: '/wallpapers/dem-nhung.svg',
    category: 'apple',
  },
  {
    id: 'tim-xanh-dam',
    name: 'Tím xanh đậm',
    description: 'Vệt sáng tím xanh',
    url: '/wallpapers/tim-xanh-dam.webp',
    thumbnail: '/wallpapers/tim-xanh-dam.webp',
    category: 'apple',
  },
  {
    id: 'apple-midnight',
    name: 'Midnight Blue',
    description: 'Xanh đêm kiểu macOS',
    url: '/wallpapers/apple-midnight.svg',
    thumbnail: '/wallpapers/apple-midnight.svg',
    category: 'apple',
  },
  {
    id: 'apple-sequoia',
    name: 'Sequoia',
    description: 'Xanh lam sương mù',
    url: '/wallpapers/apple-sequoia.svg',
    thumbnail: '/wallpapers/apple-sequoia.svg',
    category: 'apple',
  },
  {
    id: 'apple-sonoma',
    name: 'Sonoma',
    description: 'Tím hồng hoàng hôn',
    url: '/wallpapers/apple-sonoma.svg',
    thumbnail: '/wallpapers/apple-sonoma.svg',
    category: 'apple',
  },
  {
    id: 'apple-ventura',
    name: 'Ventura',
    description: 'Cam hoàng hôn ấm',
    url: '/wallpapers/apple-ventura.svg',
    thumbnail: '/wallpapers/apple-ventura.svg',
    category: 'apple',
  },
  {
    id: 'apple-monterey',
    name: 'Monterey',
    description: 'Tím magenta dịu',
    url: '/wallpapers/apple-monterey.svg',
    thumbnail: '/wallpapers/apple-monterey.svg',
    category: 'apple',
  },
  {
    id: 'apple-bigsur',
    name: 'Big Sur',
    description: 'Xanh dương ban ngày',
    url: '/wallpapers/apple-bigsur.svg',
    thumbnail: '/wallpapers/apple-bigsur.svg',
    category: 'apple',
  },
  {
    id: 'apple-catalina',
    name: 'Catalina',
    description: 'Xanh biển đại dương',
    url: '/wallpapers/apple-catalina.svg',
    thumbnail: '/wallpapers/apple-catalina.svg',
    category: 'apple',
  },
  {
    id: 'apple-mojave',
    name: 'Mojave Night',
    description: 'Cam tím sa mạc đêm',
    url: '/wallpapers/apple-mojave.svg',
    thumbnail: '/wallpapers/apple-mojave.svg',
    category: 'apple',
  },
  {
    id: 'apple-aurora',
    name: 'Aurora Glass',
    description: 'Lục lam huyền ảo',
    url: '/wallpapers/apple-aurora.svg',
    thumbnail: '/wallpapers/apple-aurora.svg',
    category: 'apple',
  },
  {
    id: 'apple-lavender',
    name: 'Lavender',
    description: 'Tím oải hương',
    url: '/wallpapers/apple-lavender.svg',
    thumbnail: '/wallpapers/apple-lavender.svg',
    category: 'apple',
  },
  {
    id: 'apple-rose',
    name: 'Rose Quartz',
    description: 'Hồng pastel đêm',
    url: '/wallpapers/apple-rose.svg',
    thumbnail: '/wallpapers/apple-rose.svg',
    category: 'apple',
  },
  {
    id: 'apple-ember',
    name: 'Ember',
    description: 'Đỏ cam than hồng',
    url: '/wallpapers/apple-ember.svg',
    thumbnail: '/wallpapers/apple-ember.svg',
    category: 'apple',
  },
  {
    id: 'apple-forest',
    name: 'Evergreen',
    description: 'Xanh lục sâu',
    url: '/wallpapers/apple-forest.svg',
    thumbnail: '/wallpapers/apple-forest.svg',
    category: 'apple',
  },
  {
    id: 'apple-graphite',
    name: 'Graphite',
    description: 'Xám than tối giản',
    url: '/wallpapers/apple-graphite.svg',
    thumbnail: '/wallpapers/apple-graphite.svg',
    category: 'apple',
  },
  {
    id: 'apple-ice',
    name: 'Ice',
    description: 'Xanh băng lạnh',
    url: '/wallpapers/apple-ice.svg',
    thumbnail: '/wallpapers/apple-ice.svg',
    category: 'apple',
  },
  {
    id: 'apple-dusk',
    name: 'Dusk',
    description: 'Xanh tím chạng vạng',
    url: '/wallpapers/apple-dusk.svg',
    thumbnail: '/wallpapers/apple-dusk.svg',
    category: 'apple',
  },
  {
    id: 'apple-neon',
    name: 'Neon Bloom',
    description: 'Xanh tím neon',
    url: '/wallpapers/apple-neon.svg',
    thumbnail: '/wallpapers/apple-neon.svg',
    category: 'apple',
  },
  {
    id: 'dark-midnight-ink',
    name: 'Midnight Ink',
    description: 'Xanh mực đêm sâu',
    url: '/wallpapers/dark-midnight-ink.svg',
    thumbnail: '/wallpapers/dark-midnight-ink.svg',
    category: 'apple',
  },
  {
    id: 'dark-deep-space',
    name: 'Deep Space',
    description: 'Tím than vũ trụ',
    url: '/wallpapers/dark-deep-space.svg',
    thumbnail: '/wallpapers/dark-deep-space.svg',
    category: 'apple',
  },
  {
    id: 'dark-obsidian',
    name: 'Obsidian',
    description: 'Đen xanh obsidian',
    url: '/wallpapers/dark-obsidian.svg',
    thumbnail: '/wallpapers/dark-obsidian.svg',
    category: 'apple',
  },
  {
    id: 'dark-carbon',
    name: 'Carbon',
    description: 'Xám than carbon',
    url: '/wallpapers/dark-carbon.svg',
    thumbnail: '/wallpapers/dark-carbon.svg',
    category: 'apple',
  },
  {
    id: 'dark-nightfall',
    name: 'Nightfall',
    description: 'Chàm đêm buông',
    url: '/wallpapers/dark-nightfall.svg',
    thumbnail: '/wallpapers/dark-nightfall.svg',
    category: 'apple',
  },
  {
    id: 'dark-abyss',
    name: 'Abyss',
    description: 'Xanh biển vực sâu',
    url: '/wallpapers/dark-abyss.svg',
    thumbnail: '/wallpapers/dark-abyss.svg',
    category: 'apple',
  },
  {
    id: 'dark-eclipse',
    name: 'Eclipse',
    description: 'Đen tím đỏ nhật thực',
    url: '/wallpapers/dark-eclipse.svg',
    thumbnail: '/wallpapers/dark-eclipse.svg',
    category: 'apple',
  },
  {
    id: 'dark-dark-aurora',
    name: 'Dark Aurora',
    description: 'Lục lam cực quang tối',
    url: '/wallpapers/dark-dark-aurora.svg',
    thumbnail: '/wallpapers/dark-dark-aurora.svg',
    category: 'apple',
  },
  {
    id: 'dark-plum-night',
    name: 'Plum Night',
    description: 'Mận tím đêm',
    url: '/wallpapers/dark-plum-night.svg',
    thumbnail: '/wallpapers/dark-plum-night.svg',
    category: 'apple',
  },
  {
    id: 'dark-ember-dark',
    name: 'Ember Dark',
    description: 'Nâu đỏ than hồng tối',
    url: '/wallpapers/dark-ember-dark.svg',
    thumbnail: '/wallpapers/dark-ember-dark.svg',
    category: 'apple',
  },
  {
    id: 'dark-slate-storm',
    name: 'Slate Storm',
    description: 'Xám xanh bão đêm',
    url: '/wallpapers/dark-slate-storm.svg',
    thumbnail: '/wallpapers/dark-slate-storm.svg',
    category: 'apple',
  },
  {
    id: 'dark-void',
    name: 'Void',
    description: 'Gần như đen tuyền',
    url: '/wallpapers/dark-void.svg',
    thumbnail: '/wallpapers/dark-void.svg',
    category: 'apple',
  },
  {
    id: 'alpine-mist',
    name: 'Rừng thông & Núi sương',
    description: 'Dãy núi sương mù & rừng thông yên bình (mặc định PhuSocial)',
    url: '/wallpapers/alpine-mist.jpg',
    thumbnail: '/wallpapers/alpine-mist.jpg',
    category: 'nature',
  },
  {
    id: 'misty-forest',
    name: 'Rừng đêm sương mù',
    description: 'Rừng thông cao vút trong làn sương',
    url: '/wallpapers/misty-forest.jpg',
    thumbnail: '/wallpapers/misty-forest.jpg',
    category: 'nature',
  },
  {
    id: 'yosemite-valley',
    name: 'Thung lũng đá hùng vĩ',
    description: 'Vách đá granite sừng sững trên thung lũng Yosemite',
    url: '/wallpapers/yosemite-valley.jpg',
    thumbnail: '/wallpapers/yosemite-valley.jpg',
    category: 'nature',
  },
  {
    id: 'starry-mountain',
    name: 'Đỉnh núi & Dải Ngân Hà',
    description: 'Đỉnh núi tuyết dưới hàng triệu vì sao',
    url: '/wallpapers/starry-mountain.jpg',
    thumbnail: '/wallpapers/starry-mountain.jpg',
    category: 'space',
  },
  {
    id: 'nordic-aurora',
    name: 'Cực quang phương Bắc',
    description: 'Dải cực quang xanh ngọc trên bầu trời đêm tuyết',
    url: '/wallpapers/nordic-aurora.jpg',
    thumbnail: '/wallpapers/nordic-aurora.jpg',
    category: 'nature',
  },
  {
    id: 'cyber-city',
    name: 'Thành phố Cyberpunk về đêm',
    description: 'Ánh đèn neon rực rỡ trên thành phố tương lai',
    url: '/wallpapers/cyber-city.jpg',
    thumbnail: '/wallpapers/cyber-city.jpg',
    category: 'cyber',
  },
  {
    id: 'solid-stealth',
    name: 'Đen huyền bí',
    description: 'Đen nhám tối giản, không ảnh nền',
    url: '',
    thumbnail: '',
    category: 'minimal',
  },
];

export interface WallpaperConfig {
  wallpaperId: string;
  customUrl?: string;
  overlayOpacity: number; // 0.3 - 0.9
  blurAmount: number; // 0 - 16px
}

const STORAGE_KEY = 'viplike_wallpaper_config_v12';
const OLD_STORAGE_KEY = 'viplike_wallpaper_config_v10';
const OLD_DEFAULT_ID = 'dark-midnight-ink';

const DEFAULT_CONFIG: WallpaperConfig = {
  wallpaperId: 'dem-nhung',
  overlayOpacity: 0,
  blurAmount: 0,
};

interface WallpaperContextType {
  config: WallpaperConfig;
  currentPreset?: WallpaperPreset;
  activeUrl: string;
  setPreset: (id: string) => void;
  setCustomUrl: (url: string) => void;
  setOverlayOpacity: (opacity: number) => void;
  setBlurAmount: (blur: number) => void;
  uploadCustomImage: (file: File) => Promise<void>;
  resetToDefault: () => void;
}

const WallpaperContext = createContext<WallpaperContextType | undefined>(undefined);

export const WallpaperProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<WallpaperConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return { ...DEFAULT_CONFIG, ...JSON.parse(saved) };
      // The old default was saved for everyone, so only carry over a wallpaper that was really picked
      const old = JSON.parse(localStorage.getItem(OLD_STORAGE_KEY) || 'null');
      if (old && old.wallpaperId !== OLD_DEFAULT_ID) return { ...DEFAULT_CONFIG, ...old };
    } catch (e) {
      console.warn('Failed to read wallpaper config from localStorage:', e);
    }
    return DEFAULT_CONFIG;
  });

  // Save to localStorage when the config changes
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (e) {
      console.warn('Failed to save wallpaper config to localStorage:', e);
    }
  }, [config]);

  const currentPreset = useMemo(() => {
    return WALLPAPER_PRESETS.find((p) => p.id === config.wallpaperId);
  }, [config.wallpaperId]);

  const activeUrl = useMemo(() => {
    if (config.wallpaperId === 'custom' && config.customUrl) {
      return config.customUrl;
    }
    if (config.wallpaperId === 'solid-stealth') {
      return '';
    }
    return currentPreset?.url || '/wallpapers/alpine-mist.jpg';
  }, [config.wallpaperId, config.customUrl, currentPreset]);

  // The default background is already smooth, so index.css skips the costly glass blur on it
  useEffect(() => {
    document.documentElement.dataset.wall = config.wallpaperId === DEFAULT_CONFIG.wallpaperId ? 'soft' : 'photo';
  }, [config.wallpaperId]);

  const setPreset = useCallback((id: string) => {
    setConfig((prev) => ({ ...prev, wallpaperId: id }));
  }, []);

  const setCustomUrl = useCallback((url: string) => {
    setConfig((prev) => ({
      ...prev,
      wallpaperId: 'custom',
      customUrl: url,
    }));
  }, []);

  const setOverlayOpacity = useCallback((overlayOpacity: number) => {
    setConfig((prev) => ({ ...prev, overlayOpacity }));
  }, []);

  const setBlurAmount = useCallback((blurAmount: number) => {
    setConfig((prev) => ({ ...prev, blurAmount }));
  }, []);

  const uploadCustomImage = useCallback(async (file: File): Promise<void> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = reader.result as string;
        setConfig((prev) => ({
          ...prev,
          wallpaperId: 'custom',
          customUrl: base64,
        }));
        resolve();
      };
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    });
  }, []);

  const resetToDefault = useCallback(() => {
    setConfig(DEFAULT_CONFIG);
  }, []);

  return (
    <WallpaperContext.Provider
      value={{
        config,
        currentPreset,
        activeUrl,
        setPreset,
        setCustomUrl,
        setOverlayOpacity,
        setBlurAmount,
        uploadCustomImage,
        resetToDefault,
      }}
    >
      {/* Background Wallpaper Container */}
      <div
        className="fixed inset-0 pointer-events-none z-0 transition-opacity duration-700 ease-in-out"
        style={{
          backgroundColor: '#14123a',
          backgroundImage: activeUrl ? `url("${activeUrl}")` : 'none',
          backgroundSize: 'cover',
          backgroundPosition: 'center center',
          backgroundAttachment: 'fixed',
          filter: config.blurAmount > 0 ? `blur(${config.blurAmount}px)` : 'none',
          transform: config.blurAmount > 0 ? 'scale(1.03)' : 'none', // avoid white edges when blurred
        }}
      />

      {/* Dark vignette & contrast overlay to keep text and tables crisp */}
      <div
        className="fixed inset-0 pointer-events-none z-0 transition-all duration-300"
        style={{
          backgroundColor: `rgba(8, 9, 12, ${config.overlayOpacity})`,
          backgroundImage: 'none',
        }}
      />

      {/* UI Content Layer */}
      <div className="relative z-10 min-h-screen">
        {children}
      </div>
    </WallpaperContext.Provider>
  );
};

export const useWallpaper = (): WallpaperContextType => {
  const context = useContext(WallpaperContext);
  if (!context) {
    throw new Error('useWallpaper must be used within a WallpaperProvider');
  }
  return context;
};
