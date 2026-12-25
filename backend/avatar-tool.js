/**
 * AVATAR TOOL - BULK MANAGE & UPDATE PROFILE PICTURES FOR YOUR FANPAGES
 * Supports:
 * 1. Scanning Avatar status (detects Pages without an Avatar / Silhouette via the Facebook Graph API).
 * 2. A diverse HD AI portrait Avatar library (Female, Male, Scenery, Pets, Custom).
 * 3. Automatically switching identity and uploading the profile picture to Facebook with Playwright Automation.
 */

const { chromium } = require('playwright');
const axios = require('axios');
const path = require('path');
const fs = require('fs');
const { pipeline } = require('stream/promises');
const { getDeviceForUid, applyFingerprintToContext } = require('./device-fingerprints');
const { parseCookieString, parseProxy } = require('./fb-buff-tool');
const browserPool = require('./browser-pool');

const { DATA_DIR, PROFILES_DIR } = require('./paths');
const TEMP_AVATARS_DIR = path.join(DATA_DIR, 'temp_avatars');
const CUSTOM_AVATARS_DIR = path.join(DATA_DIR, 'custom_avatars');

if (!fs.existsSync(TEMP_AVATARS_DIR)) fs.mkdirSync(TEMP_AVATARS_DIR, { recursive: true });
if (!fs.existsSync(CUSTOM_AVATARS_DIR)) fs.mkdirSync(CUSTOM_AVATARS_DIR, { recursive: true });

// Speed optimization flags for Chromium
const BROWSER_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-notifications',
  '--mute-audio',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--disable-webrtc',
  '--disable-features=WebRtcHideLocalIpsWithMdns',
  '--enforce-webrtc-ip-permission-check',
  '--no-first-run',
  '--no-default-browser-check',
];

// =============================================================================
const AVATAR_STATUS_CACHE_FILE = path.join(DATA_DIR, 'avatar_status_cache.json');
const COVER_STATUS_CACHE_FILE = path.join(DATA_DIR, 'cover_status_cache.json');

let memoryAvatarCache = null;
let lastAvatarCacheReadTime = 0;
const AVATAR_CACHE_TTL_MS = 15000;

function loadAvatarCache() {
  const now = Date.now();
  if (memoryAvatarCache && now - lastAvatarCacheReadTime < AVATAR_CACHE_TTL_MS) {
    return memoryAvatarCache;
  }
  try {
    if (fs.existsSync(AVATAR_STATUS_CACHE_FILE)) {
      memoryAvatarCache = JSON.parse(fs.readFileSync(AVATAR_STATUS_CACHE_FILE, 'utf8'));
      lastAvatarCacheReadTime = now;
      return memoryAvatarCache;
    }
  } catch (e) {
    console.warn('[AvatarTool] ⚠️ Error reading avatar_status_cache.json:', e.message);
  }
  return memoryAvatarCache || {};
}

function saveAvatarCache(cacheObj) {
  memoryAvatarCache = cacheObj;
  lastAvatarCacheReadTime = Date.now();
  try {
    const tmp = `${AVATAR_STATUS_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cacheObj, null, 2), 'utf8');
    fs.renameSync(tmp, AVATAR_STATUS_CACHE_FILE);
  } catch (e) {
    console.warn('[AvatarTool] ⚠️ Error saving avatar_status_cache.json:', e.message);
  }
}

function loadCoverCache() {
  try {
    if (fs.existsSync(COVER_STATUS_CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(COVER_STATUS_CACHE_FILE, 'utf8'));
    }
  } catch (e) {
    console.warn('[CoverTool] ⚠️ Error reading cover_status_cache.json:', e.message);
  }
  return {};
}

function saveCoverCache(cacheObj) {
  try {
    const tmp = `${COVER_STATUS_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cacheObj, null, 2), 'utf8');
    fs.renameSync(tmp, COVER_STATUS_CACHE_FILE);
  } catch (e) {
    console.warn('[CoverTool] ⚠️ Error saving cover_status_cache.json:', e.message);
  }
}

// =============================================================================
// 1. BULK AVATAR STATUS CHECK (ACCURATE CACHE + GRAPH API)
// =============================================================================

/**
 * Scans the Avatar status of a Fanpage list:
 * Looks up the Avatar Cache first (extracted 100% accurately from the Facebook UI & GraphQL).
 * @param {Array<string|{id: string, name?: string}>} pages
 */
async function checkPagesAvatarStatus(pages = []) {
  const pageList = pages.map((p) => (typeof p === 'object' ? p : { id: String(p) }));
  if (pageList.length === 0) return { results: {}, stats: { total: 0, missingAvatar: 0, hasAvatar: 0 } };

  const cache = loadAvatarCache();
  const results = {};
  let missingAvatar = 0;
  let hasAvatar = 0;

  const uncached = [];
  for (const p of pageList) {
    const pid = String(p.id);
    if (cache[pid]) {
      results[pid] = cache[pid];
      if (cache[pid].hasAvatar) hasAvatar++;
      else missingAvatar++;
    } else {
      uncached.push(p);
    }
  }

  // For pages not in the cache yet, try querying
  if (uncached.length > 0) {
    const CHUNK_SIZE = 30;
    for (let i = 0; i < uncached.length; i += CHUNK_SIZE) {
      const chunk = uncached.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(
        chunk.map(async (p) => {
          const pageId = String(p.id);
          try {
            const res = await axios.get(`https://graph.facebook.com/${pageId}/picture?type=large&redirect=false`, {
              timeout: 5000,
            });
            const isSilhouette = Boolean(res.data?.data?.is_silhouette);
            const avatarUrl = res.data?.data?.url || '';
            return {
              pageId,
              isSilhouette,
              hasAvatar: !isSilhouette,
              avatarUrl,
              error: null,
            };
          } catch (err) {
            return {
              pageId,
              isSilhouette: true,
              hasAvatar: false,
              avatarUrl: `https://graph.facebook.com/${pageId}/picture?type=large`,
              error: err.message,
            };
          }
        })
      );

      for (const item of chunkResults) {
        results[item.pageId] = item;
        cache[item.pageId] = item;
        if (item.hasAvatar) hasAvatar++;
        else missingAvatar++;
      }
    }
    saveAvatarCache(cache);
  }

  return {
    results,
    stats: {
      total: pageList.length,
      missingAvatar,
      hasAvatar,
    },
  };
}

/**
 * Deep-scans directly from the Facebook Switcher & your_pages with Playwright
 * Extracts the real profile pictures of every Fanpage with 100% accuracy
 */
async function scanLiveFanpageAvatars(cookieStr, options = {}) {
  const { maxRounds = 40, proxyUrl = '' } = options;
  const cookies = parseCookieString(cookieStr);
  if (!cookies.length) throw new Error('Cookie is empty or in the wrong format');

  const proxy = parseProxy(proxyUrl);
  const { context, release } = await browserPool.acquireScrapeContext(
    {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
    },
    {
      proxy: proxy ? { server: proxy.server, username: proxy.username, password: proxy.password } : null,
      launchArgs: BROWSER_ARGS,
    }
  );

  const avatarMap = loadAvatarCache();

  try {
    await context.addCookies(cookies);
    const page = await context.newPage();

    const scanObj = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) return o.forEach(scanObj);
      if (typeof o.id === 'string' && /^\d{9,}$/.test(o.id)) {
        const picUri = o.profile_picture?.uri || o.profile_photo?.uri || o.profilePicture?.uri || o.profile_image?.uri || o.picture?.uri || (typeof o.profile_picture === 'string' ? o.profile_picture : null);
        if (picUri) {
          const isDefault = picUri.includes('453178253_') || picUri.includes('84628273_') || picUri.includes('176159830') || picUri.includes('rsrc.php') || picUri.includes('102047530');
          avatarMap[o.id] = {
            pageId: o.id,
            name: o.name || avatarMap[o.id]?.name || '',
            avatarUrl: picUri,
            hasAvatar: !isDefault,
            isSilhouette: isDefault,
          };
        }
      }
      for (const k of Object.keys(o)) scanObj(o[k]);
    };

    page.on('response', async (r) => {
      if (!r.url().includes('/api/graphql')) return;
      try {
        const text = await r.text();
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          try { scanObj(JSON.parse(line)); } catch (e) {}
        }
      } catch (e) {}
    });

    console.log('[AvatarTool] 🔄 Opening Facebook Home to scan switcher profiles...');
    await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await page.waitForTimeout(3000);

    const profileBtn = page.locator('[aria-label="Trang cá nhân của bạn"], [aria-label="Your profile"]').first();
    if (await profileBtn.isVisible().catch(() => false)) {
      await profileBtn.click();
      await page.waitForTimeout(2000);
      const seeAll = page.getByText(/^(Xem tất cả trang cá nhân|See all profiles)$/).first();
      if (await seeAll.isVisible().catch(() => false)) {
        await seeAll.click();
        await page.waitForTimeout(3000);

        const dialog = page.locator('div[role="dialog"]').filter({ hasText: /Trang & trang cá nhân của bạn|Your profiles and Pages/ }).first();
        for (let i = 0; i < maxRounds; i++) {
          const more = dialog.getByText(/^(Xem thêm trang|See more Pages|See more pages)$/).first();
          if (!(await more.isVisible().catch(() => false))) {
            await dialog.evaluate((dlg) => {
              const scroller = dlg.querySelector('div[style*="overflow"], div.x78zum5') || dlg;
              scroller.scrollTop += 2000;
            }).catch(() => {});
            await page.waitForTimeout(1000);
            if (!(await more.isVisible().catch(() => false))) break;
          }
          await more.click().catch(() => {});
          await page.waitForTimeout(1100);
        }
      }
    }

    saveAvatarCache(avatarMap);
    console.log(`[AvatarTool] 💾 Saved the Avatar status cache for ${Object.keys(avatarMap).length} Fanpages.`);

    const items = Object.values(avatarMap);
    return {
      success: true,
      results: avatarMap,
      stats: {
        total: items.length,
        hasAvatar: items.filter((i) => i.hasAvatar).length,
        missingAvatar: items.filter((i) => !i.hasAvatar).length,
      },
    };
  } finally {
    await release().catch(() => {});
  }
}

// =============================================================================
// 2. SAMPLE AVATAR LIBRARY (PRESET CURATED COLLECTIONS)
// =============================================================================

function getAvatarPresets() {
  const women = [];
  for (let i = 1; i <= 95; i++) {
    women.push(`https://randomuser.me/api/portraits/women/${i}.jpg`);
  }

  const men = [];
  for (let i = 1; i <= 95; i++) {
    men.push(`https://randomuser.me/api/portraits/men/${i}.jpg`);
  }

  const nature = [];
  for (let i = 10; i <= 60; i++) {
    nature.push(`https://picsum.photos/id/${i * 10}/400/400.jpg`);
  }

  const cutePets = [
    'https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1573865526739-10659fec78a5?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1537151608828-ea2b11777ee8?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1583511655857-d19b40a7a54e?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1561037404-61cd46aa615b?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1548767797-d8c844163c4c?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1587300003388-59208cc962cb?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1548199973-03cce0bbc87b?w=400&h=400&fit=crop',
    'https://images.unsplash.com/photo-1592194996308-7b43878e84a6?w=400&h=400&fit=crop',
  ];

  return {
    categories: [
      {
        id: 'WOMEN_PORTRAIT',
        name: 'Female portraits (Hot Girl & Businesswoman)',
        desc: 'Sharp, natural female portraits in a 1:1 ratio',
        icon: '👩',
        items: women,
      },
      {
        id: 'MEN_PORTRAIT',
        name: 'Male portraits (Handsome & Elegant)',
        desc: 'Male portraits in diverse styles, Facebook-ready',
        icon: '👨',
        items: men,
      },
      {
        id: 'NATURE_AESTHETIC',
        name: 'Scenery & Lifestyle HD',
        desc: 'High-quality nature and artistic scenery photos',
        icon: '🌿',
        items: nature,
      },
      {
        id: 'CUTE_PETS',
        name: 'Pets & Cute Cats/Dogs',
        desc: 'Adorable puppy and kitten photos that attract engagement',
        icon: '🐱',
        items: cutePets,
      },
      {
        id: 'RANDOM_MIX',
        name: 'Random All (Recommended)',
        desc: 'Automatically rotates randomly so every page gets a different photo',
        icon: '🎲',
        items: [...women, ...men, ...cutePets],
      },
    ],
  };
}

const DOWNLOAD_TIMEOUT_MS = 30000;

/**
 * Downloads an image from a URL to a temp folder on disk for Playwright to upload
 */
async function downloadImageToTemp(url, prefix = 'avatar') {
  const filename = `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.jpg`;
  const filePath = path.join(TEMP_AVATARS_DIR, filename);

  // One deadline for the whole download: axios' own timeout only catches a silent connection, not a very slow one
  const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await axios({ url, method: 'GET', responseType: 'stream', timeout: 15000, signal });
    await pipeline(response.data, fs.createWriteStream(filePath), { signal });
    return filePath;
  } catch (err) {
    await fs.promises.unlink(filePath).catch(() => {});
    throw new Error(`Không tải được ảnh mẫu: ${signal.aborted ? 'mạng quá chậm' : err.message === 'aborted' ? 'mạng bị ngắt giữa chừng' : err.message}`);
  }
}

// =============================================================================
// 3. AUTOMATIC AVATAR UPDATE WITH PLAYWRIGHT
// =============================================================================

/**
 * On a profile/Page that is already open in `tab` (and acting as that identity), opens the
 * "update profile picture" flow, uploads `localTempFile` and clicks Save.
 * Shared by the Fanpage bulk update and the Via (personal profile) update.
 */
// Debug captures for failed avatar runs, so we can see what Facebook actually showed
const AVATAR_DEBUG_DIR = path.join(DATA_DIR, 'avatar_debug');

// Selectors for the "update profile picture" control, most specific first (VI + EN UI)
const PROFILE_PICTURE_BUTTON_SELECTORS = [
  '[aria-label="Cập nhật ảnh đại diện"]',
  '[aria-label="Update profile picture"]',
  '[aria-label*="Hành động với ảnh đại diện"]',
  '[aria-label*="Profile picture actions" i]',
  '[role="button"][aria-label*="ảnh đại diện"]',
  '[role="button"][aria-label*="profile picture" i]',
  'div[aria-label*="ảnh đại diện"]',
  'div[aria-label*="profile picture" i]',
];

// Returns the first VISIBLE element matching any selector, polling until timeoutMs
async function findFirstVisible(tab, selectors, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const sel of selectors) {
      const all = tab.locator(sel);
      const n = Math.min(await all.count().catch(() => 0), 10);
      for (let k = 0; k < n; k++) {
        const el = all.nth(k);
        if (await el.isVisible().catch(() => false)) return el;
      }
    }
    await tab.waitForTimeout(1000);
  }
  return null;
}

// Saves a screenshot + the page's relevant aria-labels; returns the screenshot path (or '')
async function captureAvatarDebug(tab, label) {
  try {
    fs.mkdirSync(AVATAR_DEBUG_DIR, { recursive: true });
    const safe = String(label).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);
    const file = path.join(AVATAR_DEBUG_DIR, `${Date.now()}_${safe}.png`);
    await tab.screenshot({ path: file, fullPage: false });
    const labels = await tab
      .$$eval('[aria-label]', (els) =>
        els
          .map((e) => e.getAttribute('aria-label'))
          .filter((t) => t && /ảnh|anh dai dien|picture|photo|camera|chuyển|switch/i.test(t))
          .slice(0, 40)
      )
      .catch(() => []);
    console.warn(`[AvatarStudio] 🧪 Debug for ${label}: url=${tab.url()} screenshot=${file}`);
    console.warn(`[AvatarStudio] 🧪 aria-labels: ${JSON.stringify([...new Set(labels)])}`);
    return file;
  } catch (e) {
    console.warn('[AvatarStudio] ⚠️ Could not capture debug screenshot:', e.message);
    return '';
  }
}

// Facebook rejects profile pictures narrower than 180px; upscale anything below this
const MIN_AVATAR_SIDE = 400;

// =============================================================================
// AI AVATARS (OpenAI Images API). Key in backend/.env: OPENAI_API_KEY
// Optional: OPENAI_IMAGE_MODEL (default gpt-image-1), OPENAI_IMAGE_QUALITY (low | medium | high, default medium)
// OPENAI_BASE_URL (default https://api.openai.com/v1) for an OpenAI-compatible proxy
// =============================================================================

const AI_AVATAR_THEMES = {
  WOMEN_PORTRAIT:
    'A natural, candid profile photo of a young Vietnamese woman, soft daylight, shallow depth of field, friendly expression, head and shoulders, centered, square crop',
  MEN_PORTRAIT:
    'A natural, candid profile photo of a young Vietnamese man, soft daylight, shallow depth of field, friendly expression, head and shoulders, centered, square crop',
  NATURE: 'A beautiful scenic landscape photograph, vivid but natural colors, centered composition, square crop',
  PETS: 'A cute pet (cat or dog) portrait photograph, soft light, centered, square crop',
  LOGO: 'A clean, modern, flat logo icon for a Facebook page, centered on a solid soft-colored background, no text, square',
};

function getAiAvatarConfig() {
  return {
    configured: Boolean(String(process.env.OPENAI_API_KEY || '').trim()),
    model: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1',
    quality: process.env.OPENAI_IMAGE_QUALITY || 'medium',
    themes: Object.keys(AI_AVATAR_THEMES),
  };
}

function buildAiAvatarPrompt({ theme = 'WOMEN_PORTRAIT', customPrompt = '', pageName = '' } = {}) {
  const custom = String(customPrompt || '').trim().slice(0, 800);
  let base = custom || AI_AVATAR_THEMES[theme] || AI_AVATAR_THEMES.WOMEN_PORTRAIT;
  if (theme === 'LOGO' && !custom && pageName) base += `. Theme inspired by the page name "${String(pageName).slice(0, 80)}"`;
  // Each request gets a different variation so pages do not end up with near-identical pictures
  const seed = Math.random().toString(36).slice(2, 8);
  return `${base}. Unique variation ${seed}. No text, no watermark, no borders.`;
}

/**
 * Generates one square avatar with the OpenAI Images API.
 * Returns a data URL (data:image/png;base64,...). Throws a Vietnamese error message on failure.
 */
async function generateAiAvatar(options = {}) {
  const cfg = getAiAvatarConfig();
  if (!cfg.configured) {
    throw new Error('Chưa có OPENAI_API_KEY trong backend/.env, hãy thêm key rồi khởi động lại backend');
  }
  const body = { model: cfg.model, prompt: buildAiAvatarPrompt(options), n: 1, size: '1024x1024' };
  if (/^dall-e/i.test(cfg.model)) body.response_format = 'b64_json';
  else body.quality = cfg.quality;
  try {
    const baseUrl = String(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await axios.post(`${baseUrl}/images/generations`, body, {
      headers: { Authorization: `Bearer ${String(process.env.OPENAI_API_KEY).trim()}`, 'Content-Type': 'application/json' },
      timeout: 180000,
    });
    const item = res.data?.data?.[0] || {};
    if (item.b64_json) return `data:image/png;base64,${item.b64_json}`;
    if (item.url) {
      const img = await axios.get(item.url, { responseType: 'arraybuffer', timeout: 60000 });
      return `data:image/png;base64,${Buffer.from(img.data).toString('base64')}`;
    }
    throw new Error('OpenAI không trả về ảnh');
  } catch (err) {
    const status = err.response?.status;
    const apiMsg = err.response?.data?.error?.message;
    if (status === 401) throw new Error('OPENAI_API_KEY không hợp lệ (OpenAI từ chối key)');
    if (status === 429) throw new Error(`OpenAI báo vượt giới hạn hoặc hết credit${apiMsg ? `: ${apiMsg}` : ''}`);
    if (status === 400 && apiMsg) throw new Error(`OpenAI từ chối yêu cầu: ${apiMsg}`);
    throw new Error(apiMsg ? `Lỗi OpenAI: ${apiMsg}` : `Lỗi gọi OpenAI: ${err.message}`);
  }
}

// Facebook's generic silhouette pictures (= no real avatar)
const DEFAULT_AVATAR_MARKERS = ['84628273_', '176159830', '453178253_', '102047530', 'rsrc.php'];
function isDefaultAvatarUrl(url) {
  return !url || DEFAULT_AVATAR_MARKERS.some((m) => url.includes(m));
}

// CDN file name, which changes whenever the profile picture changes (query params do not matter)
function avatarFileKey(url) {
  try {
    return new URL(url).pathname.split('/').pop() || '';
  } catch (e) {
    return '';
  }
}

// src of the big round profile picture in the header of the profile/Page open in `tab` ('' if not found).
// Read through the logged-in session: the public graph.facebook.com picture now always returns the silhouette.
async function readProfilePictureSrc(tab) {
  return tab
    .evaluate(() => {
      window.scrollTo(0, 0);
      const cands = [];
      for (const el of document.querySelectorAll('svg image, img')) {
        const src = el.getAttribute('xlink:href') || el.getAttribute('href') || el.getAttribute('src') || '';
        if (!/fbcdn\.net|facebook\.com/.test(src)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 100 || r.top > 520) continue; // header area only, skips feed / friend suggestions
        if (Math.abs(r.width - r.height) / r.width > 0.15) continue; // square/round, skips the cover photo
        cands.push({ src, area: r.width * r.height });
      }
      cands.sort((a, b) => b.area - a.area);
      return cands.length ? cands[0].src : '';
    })
    .catch(() => '');
}

// Returns a file whose shorter side is at least MIN_AVATAR_SIDE px (upscaled in the browser when needed)
async function ensureMinImageSize(tab, file) {
  const buf = fs.readFileSync(file);
  const hex = buf.subarray(0, 4).toString('hex');
  const mime =
    hex === '89504e47' ? 'image/png' : buf.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : 'image/jpeg';
  const page = await tab.context().newPage();
  try {
    const out = await page.evaluate(
      async ({ src, min }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (Math.min(w, h) >= min) return { w, h, data: null };
        const scale = min / Math.min(w, h);
        const c = document.createElement('canvas');
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, c.width, c.height);
        return { w, h, nw: c.width, nh: c.height, data: c.toDataURL('image/jpeg', 0.92) };
      },
      { src: `data:${mime};base64,${buf.toString('base64')}`, min: MIN_AVATAR_SIDE }
    );
    if (!out.data) return file;
    const upscaled = path.join(TEMP_AVATARS_DIR, `upscaled_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`);
    fs.writeFileSync(upscaled, Buffer.from(out.data.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
    console.log(`[AvatarStudio] 🔍 Image ${out.w}x${out.h} is too small for Facebook, upscaled to ${out.nw}x${out.nh}`);
    return upscaled;
  } finally {
    await page.close().catch(() => {});
  }
}

// Reloads the profile/Page until its header picture differs from `beforeSrc`; returns the new src.
// Returns '' when the picture cannot be read at all (nothing to compare), throws when it stays the same.
async function verifyProfilePictureChanged(tab, profileUrl, beforeSrc, label, timeoutMs = 45000) {
  const beforeKey = avatarFileKey(beforeSrc);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await tab.goto(profileUrl, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    await tab.waitForTimeout(4000);
    const src = await readProfilePictureSrc(tab);
    const key = avatarFileKey(src);
    if (key && key !== beforeKey && !isDefaultAvatarUrl(src)) {
      console.log(`[AvatarStudio] ✔️ ${label} now shows the new profile picture`);
      return src;
    }
    if (!beforeKey && !key) {
      console.warn(`[AvatarStudio] ⚠️ Could not read the profile picture of ${label}, skipping the check`);
      return '';
    }
  }
  throw new Error(
    `Đã bấm Lưu nhưng sau ${Math.round(timeoutMs / 1000)} giây ${label} vẫn hiện ảnh đại diện cũ, nên Facebook chưa nhận ảnh mới`
  );
}

/**
 * Checks, through the Via's logged-in session, which Pages really have a profile picture.
 * Opens each Page (a few tabs in parallel) and reads the picture at the top of the Page.
 * onResult({ pageId, state: 'has' | 'missing' | 'unknown', avatarUrl }) is called for every page.
 * Results are stored in the avatar status cache.
 */
async function checkPageAvatars(cookieString, pageIds = [], options = {}, onResult = null) {
  const { proxyUrl = '', shouldStop = () => false, concurrency = 3 } = options;
  const cookies = parseCookieString(cookieString).filter((c) => c.name !== 'i_user');
  if (!cookies.length) throw new Error('Cookie của Via trống hoặc sai định dạng');
  const proxy = parseProxy(proxyUrl);
  const { context, release } = await browserPool.acquireScrapeContext(
    {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
    },
    {
      proxy: proxy ? { server: proxy.server, username: proxy.username, password: proxy.password } : null,
      launchArgs: BROWSER_ARGS,
    }
  );

  const cache = loadAvatarCache();
  const stats = { checked: 0, has: 0, missing: 0, unknown: 0 };
  const queue = pageIds.map(String).filter((id) => /^[0-9]+$/.test(id));
  let fatal = null;
  let sinceSave = 0;

  const checkOne = async (tab, pageId) => {
    await tab.goto(`https://www.facebook.com/profile.php?id=${pageId}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    if (/\/checkpoint\//.test(tab.url())) throw Object.assign(new Error('Via đang bị checkpoint, cần xác minh trên Facebook'), { fatal: true });
    if (await isLoggedOut(tab)) {
      throw Object.assign(new Error('Cookie của Via đã hết hạn (Facebook đang hiện trang đăng nhập), hãy bấm "Đổi Cookie"'), { fatal: true });
    }
    let src = '';
    for (let attempt = 0; attempt < 3 && !src; attempt++) {
      await tab.waitForTimeout(attempt === 0 ? 3000 : 2500);
      src = await readProfilePictureSrc(tab);
    }
    const state = !src ? 'unknown' : isDefaultAvatarUrl(src) ? 'missing' : 'has';
    return { pageId, state, avatarUrl: state === 'has' ? src : '' };
  };

  try {
    await context.addCookies(cookies);
    const worker = async () => {
      const tab = await context.newPage();
      try {
        while (queue.length && !fatal && !shouldStop()) {
          const pageId = queue.shift();
          let result;
          try {
            result = await checkOne(tab, pageId);
          } catch (err) {
            if (err.fatal) {
              fatal = err;
              break;
            }
            result = { pageId, state: 'unknown', avatarUrl: '', error: err.message };
          }
          stats.checked++;
          stats[result.state]++;
          if (result.state !== 'unknown') {
            cache[pageId] = {
              ...(cache[pageId] || {}),
              pageId,
              hasAvatar: result.state === 'has',
              isSilhouette: result.state === 'missing',
              avatarUrl: result.avatarUrl,
              checkedAt: new Date().toISOString(),
            };
            if (++sinceSave >= 10) {
              saveAvatarCache(cache);
              sinceSave = 0;
            }
          }
          if (onResult) onResult(result);
        }
      } finally {
        await tab.close().catch(() => {});
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
  } finally {
    saveAvatarCache(cache);
    await release().catch(() => {});
  }
  if (fatal) throw fatal;
  return { ...stats, stopped: queue.length > 0 };
}

/**
 * Changes the profile picture on the profile/Page open in `tab`.
 * With `profileUrl`, reloads it afterwards to check Facebook really shows a new picture,
 * and returns that picture's URL ('' when it could not be read).
 */
async function uploadProfilePictureOnCurrentPage(tab, localTempFile, label, profileUrl = '') {
  let preparedFile = localTempFile;
  try {
    preparedFile = await ensureMinImageSize(tab, localTempFile);
    const beforeSrc = profileUrl ? await readProfilePictureSrc(tab) : '';
    await uploadProfilePictureSteps(tab, preparedFile, label);
    return profileUrl ? await verifyProfilePictureChanged(tab, profileUrl, beforeSrc, label) : '';
  } catch (err) {
    const shot = await captureAvatarDebug(tab, label);
    if (shot) err.message = `${err.message} (ảnh chụp: ${path.basename(shot)})`;
    throw err;
  } finally {
    if (preparedFile !== localTempFile) fs.unlink(preparedFile, () => {});
  }
}

// Text of a visible Facebook error popup (e.g. "Ảnh Quá nhỏ"), or '' when there is none
async function readFacebookErrorDialog(tab) {
  const texts = await tab
    .$$eval('[role="dialog"], [role="alertdialog"]', (els) =>
      els
        .filter((e) => e.offsetParent !== null || e.getClientRects().length > 0)
        .map((e) => (e.innerText || '').trim())
        .filter((t) => t && t.length < 400)
    )
    .catch(() => []);
  const hit = texts.find((t) =>
    /quá nhỏ|too small|không thể|đã xảy ra lỗi|something went wrong|thử lại sau|try again|không hợp lệ|isn't supported|không được hỗ trợ/i.test(t)
  );
  return hit ? hit.replace(/\s+/g, ' ').replace(/\s*(Đóng|Close|OK)\s*$/i, '').trim() : '';
}

// True when Facebook shows the logged-out view (login form / "Đăng nhập" bar): the cookie no longer works
async function isLoggedOut(tab) {
  if (/\/login|login\.php/.test(tab.url())) return true;
  const loginForm = tab.locator('form[action*="login"] input[name="email"], input[name="email"][type="text"], input[name="pass"]');
  return (await loginForm.count().catch(() => 0)) > 0;
}

async function uploadProfilePictureSteps(tab, localTempFile, label) {
  if (/\/checkpoint\//.test(tab.url())) {
    throw new Error('Via đang bị checkpoint, cần xác minh trên Facebook');
  }
  if (await isLoggedOut(tab)) {
    throw new Error('Cookie của Via đã hết hạn (Facebook đang hiện trang đăng nhập), hãy bấm "Đổi Cookie" để cập nhật cookie mới');
  }

  // 4. Find and trigger the change-profile-picture button (Camera button / Profile picture actions)
  const cameraLoc = await findFirstVisible(tab, PROFILE_PICTURE_BUTTON_SELECTORS, 15000);
  if (!cameraLoc) {
    throw new Error(`Không tìm thấy nút đổi ảnh đại diện trên ${label}`);
  }

  console.log(`[AvatarStudio] 📸 Found the profile picture button, opening the menu for ${label}...`);
  await cameraLoc.click({ force: true });
  await tab.waitForTimeout(2000);

  // 5. In the popup menu, pick "Choose profile picture"
  const chooseAvatarMenuItem = tab.locator('div[role="menuitem"]:has-text("Chọn ảnh đại diện"), div[role="menuitem"]:has-text("Choose profile picture"), div[role="menuitem"]:has-text("Tải ảnh lên"), div[role="menuitem"]').first();
  if ((await chooseAvatarMenuItem.count().catch(() => 0)) > 0 && (await chooseAvatarMenuItem.isVisible().catch(() => false))) {
    await chooseAvatarMenuItem.click({ force: true }).catch(() => {});
    await tab.waitForTimeout(2500);
  }

  // 6. In the "Choose profile picture" dialog, click "+ Upload photo" and load the file via filechooser
  let uploadSuccess = false;
  const uploadBtn = tab.locator('div[role="dialog"] div[role="button"]:has-text("Tải ảnh lên"), div[role="dialog"] div[role="button"]:has-text("Upload photo"), div[role="dialog"] button:has-text("Tải ảnh lên")').first();

  if ((await uploadBtn.count().catch(() => 0)) > 0 && (await uploadBtn.isVisible().catch(() => false))) {
    const [fileChooser] = await Promise.all([
      tab.waitForEvent('filechooser', { timeout: 12000 }).catch(() => null),
      uploadBtn.click({ force: true }).catch(() => {}),
    ]);

    if (fileChooser) {
      await fileChooser.setFiles(localTempFile);
      uploadSuccess = true;
      console.log(`[AvatarStudio] 📤 Loaded the image file for ${label}`);
    }
  }

  if (!uploadSuccess) {
    // Try the file input directly in the dialog
    const dialogFileInput = tab.locator('div[role="dialog"] input[type="file"]').first();
    if ((await dialogFileInput.count().catch(() => 0)) > 0) {
      await dialogFileInput.setInputFiles(localTempFile);
      uploadSuccess = true;
    }
  }

  if (!uploadSuccess) {
    throw new Error('Could not open Facebook\'s file picker dialog');
  }

  // 7. Wait for Facebook to upload the image and click the required "Save" button
  let saveClicked = false;
  const saveSelectors = [
    'div[role="dialog"] div[role="button"]:has-text("Lưu")',
    'div[role="dialog"] button:has-text("Lưu")',
    'div[role="dialog"] [aria-label="Lưu"]',
    'div[role="dialog"] div[role="button"]:has-text("Save")',
    'div[role="dialog"] button:has-text("Save")',
  ];

  let saveBtn = null;
  for (let waitSec = 0; waitSec < 20 && !saveClicked; waitSec++) {
    await tab.waitForTimeout(1000);
    const fbError = await readFacebookErrorDialog(tab);
    if (fbError) throw new Error(`Facebook báo lỗi khi tải ảnh: ${fbError}`);
    for (const sel of saveSelectors) {
      const btn = tab.locator(sel).first();
      if ((await btn.count().catch(() => 0)) === 0 || !(await btn.isVisible().catch(() => false))) continue;
      // Facebook keeps Save disabled while the photo is still uploading
      if ((await btn.getAttribute('aria-disabled').catch(() => null)) === 'true') continue;
      await btn.click({ force: true }).catch(() => {});
      saveBtn = btn;
      saveClicked = true;
      console.log(`[AvatarStudio] 💾 Clicked "Save" on the profile picture for ${label}...`);
      break;
    }
  }

  if (!saveClicked) {
    throw new Error('Nút "Lưu" ảnh đại diện không xuất hiện trên Facebook (ảnh chưa tải xong hoặc mạng chậm)');
  }

  // Wait until the Save dialog is really gone (Facebook finished saving) before the browser is closed
  let closed = false;
  for (let waitSec = 0; waitSec < 40; waitSec++) {
    await tab.waitForTimeout(1000);
    const fbError = await readFacebookErrorDialog(tab);
    if (fbError) throw new Error(`Facebook báo lỗi khi lưu ảnh: ${fbError}`);
    if (!(await saveBtn.isVisible().catch(() => false))) {
      closed = true;
      break;
    }
  }
  if (!closed) {
    throw new Error('Đã bấm "Lưu" nhưng hộp thoại của Facebook không đóng sau 40 giây, ảnh có thể chưa được lưu');
  }
  await tab.waitForTimeout(4000);
}

/**
 * Changes the Avatar for the selected Fanpages
 * @param {string} cookieString Parent account Cookie
 * @param {Array<{id: string, name: string, imageUrl?: string}>} pagesToUpdate
 * @param {object} options
 * @param {function} onProgress
 */
async function bulkUpdateFanpageAvatars(cookieString, pagesToUpdate = [], options = {}, onProgress = null) {
  const {
    presetCategory = 'RANDOM_MIX',
    customImages = [], // List of local image paths or base64
    delaySeconds = 4,
    proxyUrl = '',
  } = options;

  if (!cookieString) {
    throw new Error('Missing the Cookie of the parent account that owns the Fanpages');
  }

  if (pagesToUpdate.length === 0) {
    return { success: true, total: 0, updatedCount: 0, details: [] };
  }

  const presets = getAvatarPresets();
  const selectedCat = presets.categories.find((c) => c.id === presetCategory) || presets.categories[4];
  const presetPool = selectedCat.items;

  const cookies = parseCookieString(cookieString);
  const cUserMatch = cookieString.match(/(?:^|;\s*)c_user=([^;]+)/);
  const uid = cUserMatch ? cUserMatch[1] : '';
  const device = getDeviceForUid(uid);
  const proxy = parseProxy(proxyUrl);

  const profileDir = path.join(PROFILES_DIR, `via_${uid || 'avatar_worker'}`);
  fs.mkdirSync(profileDir, { recursive: true });

  console.log(`[AvatarStudio] 🎨 Starting Avatar update for ${pagesToUpdate.length} Fanpages (Via UID: ${uid || 'N/A'})...`);

  let context = null;
  const details = [];
  let updatedCount = 0;
  let accountBlocked = false;
  const avatarCacheMap = loadAvatarCache();

  try {
    context = await chromium.launchPersistentContext(profileDir, {
      headless: true,
      args: BROWSER_ARGS,
      proxy: proxy ? { server: proxy.server, username: proxy.username, password: proxy.password } : undefined,
      userAgent: device.userAgent,
      viewport: device.viewport,
      deviceScaleFactor: device.deviceScaleFactor,
      isMobile: device.isMobile,
      hasTouch: device.hasTouch,
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    });

    await applyFingerprintToContext(context, device);
    if (cookies.length > 0) {
      await context.addCookies(cookies);
    }

    const tab = context.pages().length ? context.pages()[0] : await context.newPage();

    for (let i = 0; i < pagesToUpdate.length; i++) {
      const pageItem = pagesToUpdate[i];
      const pageId = String(pageItem.id);
      const pageName = pageItem.name || `Page ${pageId}`;
      let localTempFile = null;

      if (typeof options.shouldStop === 'function' && options.shouldStop()) {
        console.log('[AvatarStudio] 🛑 Received a stop signal from the user.');
        break;
      }

      if (typeof onProgress === 'function') {
        onProgress({
          type: 'PAGE_START',
          index: i + 1,
          total: pagesToUpdate.length,
          pageId,
          pageName,
          status: 'RUNNING',
          message: `[${i + 1}/${pagesToUpdate.length}] Downloading the image & changing the Avatar...`,
        });
      }

      // Public URL of the image used (kept in the avatar cache); empty for uploaded/base64 images
      let chosenImageUrl = '';

      try {
        // 1. Prepare the image file for this Page
        // A page may carry its own image (AI-generated per page); otherwise rotate through customImages
        const ownImage = typeof pagesToUpdate[i]?.image === 'string' ? pagesToUpdate[i].image : '';
        if (ownImage || customImages.length > 0) {
          const chosenCustom = ownImage || customImages[i % customImages.length];
          if (typeof chosenCustom === 'string' && chosenCustom.startsWith('data:image')) {
            // Base64 image
            const base64Data = chosenCustom.replace(/^data:image\/\w+;base64,/, '');
            const tmpFile = path.join(TEMP_AVATARS_DIR, `custom_b64_${Date.now()}_${i}.jpg`);
            fs.writeFileSync(tmpFile, Buffer.from(base64Data, 'base64'));
            localTempFile = tmpFile;
          } else if (typeof chosenCustom === 'string' && chosenCustom.startsWith('http')) {
            chosenImageUrl = chosenCustom;
            localTempFile = await downloadImageToTemp(chosenCustom, `custom_url_${pageId}`);
          } else if (typeof chosenCustom === 'string' && fs.existsSync(chosenCustom)) {
            localTempFile = chosenCustom;
          }
        }

        if (!localTempFile) {
          // Take it from the sample library or the given URL
          const chosenUrl = pageItem.imageUrl || presetPool[i % presetPool.length];
          chosenImageUrl = chosenUrl;
          localTempFile = await downloadImageToTemp(chosenUrl, `p_${pageId}`);
        }

        // 2. Switch to the Page identity (Switch Profile)
        console.log(`[AvatarStudio] 🔄 [${i + 1}/${pagesToUpdate.length}] Switching to Page identity: "${pageName}" (${pageId})...`);
        await tab.goto(`https://www.facebook.com/profile.php?id=${pageId}`, {
          waitUntil: 'domcontentloaded',
          timeout: 25000,
        }).catch(() => {});
        await tab.waitForTimeout(2500);

        // Click the "Switch now" button if present
        const switchBtn = tab.locator('div[role="button"]:has-text("Chuyển ngay"), div[role="button"]:has-text("Chuyển"), [aria-label="Chuyển ngay"], [aria-label="Chuyển"], div[role="button"]:has-text("Switch now"), div[role="button"]:has-text("Switch")').first();
        if (await switchBtn.isVisible().catch(() => false)) {
          await switchBtn.click({ force: true }).catch(() => {});
          await tab.waitForTimeout(2500);

          const confirmBtn = tab.locator('div[role="dialog"] div[role="button"]:has-text("Chuyển"), div[role="dialog"] div[role="button"]:has-text("Switch")').first();
          if (await confirmBtn.isVisible().catch(() => false)) {
            await confirmBtn.click({ force: true }).catch(() => {});
            await tab.waitForTimeout(3000);
          }
        } else {
          // Fallback direct switch link
          const switchUrl = `https://www.facebook.com/profile/switch/?target_id=${pageId}`;
          await tab.goto(switchUrl, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
          await tab.waitForTimeout(2000);
          const switchConfirm = tab.locator('div[role="button"]:has-text("Chuyển"), div[role="button"]:has-text("Switch")').first();
          if (await switchConfirm.isVisible().catch(() => false)) {
            await switchConfirm.click({ force: true }).catch(() => {});
            await tab.waitForTimeout(3000);
          }
        }

        // Update the i_user cookie to the Page's ID
        await context.addCookies([
          {
            name: 'i_user',
            value: pageId,
            domain: '.facebook.com',
            path: '/',
            secure: true,
            sameSite: 'Lax',
          },
        ]);

        // Re-open the Page profile now that we act as the Page: the switch step may have left us on
        // another URL (the /profile/switch fallback) or on a page rendered before i_user was set
        await tab
          .goto(`https://www.facebook.com/profile.php?id=${pageId}`, { waitUntil: 'domcontentloaded', timeout: 25000 })
          .catch(() => {});
        await tab.waitForTimeout(3000);

        // 3. Close any welcome popups ("Welcome to the new Pages experience!", "Use Page", etc.)
        const dungTrangBtn = tab.locator('div[role="button"]:has-text("Dùng Trang"), div[role="button"]:has-text("Use Page"), div[role="button"]:has-text("Bắt đầu khám phá"), div[aria-label="Đóng"], div[aria-label="Close"]').first();
        if ((await dungTrangBtn.count().catch(() => 0)) > 0 && (await dungTrangBtn.isVisible().catch(() => false))) {
          await dungTrangBtn.click({ force: true }).catch(() => {});
          await tab.waitForTimeout(1500);
        }
        await tab.keyboard.press('Escape').catch(() => {});
        await tab.waitForTimeout(1000);

        const newAvatarUrl = await uploadProfilePictureOnCurrentPage(
          tab,
          localTempFile,
          `Page "${pageName}"`,
          `https://www.facebook.com/profile.php?id=${pageId}`
        );

        console.log(`[AvatarStudio] ✅ Avatar update SUCCEEDED for Page: "${pageName}" (ID: ${pageId})`);
        updatedCount++;

        // Refresh the avatar status cache right away
        avatarCacheMap[pageId] = {
          ...(avatarCacheMap[pageId] || {}),
          pageId,
          pageName,
          hasAvatar: true,
          isSilhouette: false,
          avatarUrl: newAvatarUrl || avatarCacheMap[pageId]?.avatarUrl || '',
          sourceImageUrl: chosenImageUrl,
          scannedAt: new Date().toISOString(),
        };
        saveAvatarCache(avatarCacheMap);

        const detail = {
          pageId,
          pageName,
          status: 'SUCCESS',
          message: 'Profile picture updated successfully',
          updatedAt: new Date().toISOString(),
        };
        details.push(detail);

        if (typeof onProgress === 'function') {
          onProgress({
            type: 'PAGE_FINISH',
            index: i + 1,
            total: pagesToUpdate.length,
            ...detail,
          });
        }
      } catch (pageErr) {
        console.warn(`[AvatarStudio] ⚠️ Error updating Page "${pageName}":`, pageErr.message);
        // Expired cookie / checkpoint affects every Page of this Via: stop instead of retrying each one
        if (/Cookie của Via đã hết hạn|checkpoint/i.test(pageErr.message)) accountBlocked = true;
        const detail = {
          pageId,
          pageName,
          status: 'ERROR',
          error: pageErr.message,
          message: `Error: ${pageErr.message}`,
        };
        details.push(detail);

        if (typeof onProgress === 'function') {
          onProgress({
            type: 'PAGE_FINISH',
            index: i + 1,
            total: pagesToUpdate.length,
            ...detail,
          });
        }
      } finally {
        // Clean up the temp image file if it came from a URL
        if (localTempFile && localTempFile.includes(TEMP_AVATARS_DIR)) {
          fs.unlink(localTempFile, () => {});
        }
      }

      if (accountBlocked) {
        console.warn('[AvatarStudio] 🛑 Stopping: the Via cannot act on Facebook (expired cookie / checkpoint).');
        break;
      }

      // Safe rest between Pages to avoid checkpoints
      if (i < pagesToUpdate.length - 1) {
        const sleepMs = Math.max(1000, Number(delaySeconds) * 1000);
        await new Promise((r) => setTimeout(r, sleepMs));
      }
    }
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
  }

  console.log(`[AvatarStudio] 🏁 Avatar update finished: ${updatedCount}/${pagesToUpdate.length} Pages successful.`);
  return {
    success: true,
    total: pagesToUpdate.length,
    updatedCount,
    details,
  };
}

/**
 * Changes the profile picture of the Via itself (the personal profile that owns the cookie).
 * @param {string} cookieString Via cookie (must contain c_user)
 * @param {object} options { image?: dataURL | http URL, presetCategory?, proxyUrl?, shouldStop? }
 * @returns {Promise<{ success: true, uid: string, imageUrl: string }>}
 */
async function updateViaProfileAvatar(cookieString, options = {}) {
  const { image = '', presetCategory = 'RANDOM_MIX', proxyUrl = '' } = options;

  const uid = (String(cookieString || '').match(/(?:^|;\s*)c_user=([^;]+)/) || [])[1] || '';
  if (!uid) throw new Error('Cookie của Via không có c_user');

  // 1. Prepare the image file
  let localTempFile = null;
  let imageUrl = '';
  if (typeof image === 'string' && image.startsWith('data:image')) {
    localTempFile = path.join(TEMP_AVATARS_DIR, `via_b64_${uid}_${Date.now()}.jpg`);
    fs.writeFileSync(localTempFile, Buffer.from(image.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
  } else {
    const presets = getAvatarPresets();
    const cat = presets.categories.find((c) => c.id === presetCategory) || presets.categories[4];
    imageUrl = typeof image === 'string' && image.startsWith('http') ? image : cat.items[0];
    localTempFile = await downloadImageToTemp(imageUrl, `via_${uid}`);
  }

  const device = getDeviceForUid(uid);
  const proxy = parseProxy(proxyUrl);
  const profileDir = path.join(PROFILES_DIR, `via_${uid}`);
  fs.mkdirSync(profileDir, { recursive: true });

  console.log(`[AvatarStudio] 🙋 Starting the profile picture update for Via ${uid}...`);
  let context = null;
  try {
    context = await chromium.launchPersistentContext(profileDir, {
      headless: true,
      args: BROWSER_ARGS,
      proxy: proxy ? { server: proxy.server, username: proxy.username, password: proxy.password } : undefined,
      userAgent: device.userAgent,
      viewport: device.viewport,
      deviceScaleFactor: device.deviceScaleFactor,
      isMobile: device.isMobile,
      hasTouch: device.hasTouch,
      locale: 'vi-VN',
      timezoneId: 'Asia/Ho_Chi_Minh',
    });
    await applyFingerprintToContext(context, device);

    // Act as the personal profile: drop any Page identity (i_user) left by an earlier Fanpage run
    await context.clearCookies({ name: 'i_user' }).catch(() => {});
    const cookies = parseCookieString(cookieString).filter((c) => c.name !== 'i_user');
    if (cookies.length > 0) await context.addCookies(cookies);

    if (typeof options.shouldStop === 'function' && options.shouldStop()) {
      throw new Error('Đã dừng trước khi bắt đầu');
    }

    const tab = context.pages().length ? context.pages()[0] : await context.newPage();
    await tab
      .goto(`https://www.facebook.com/profile.php?id=${uid}`, { waitUntil: 'domcontentloaded', timeout: 25000 })
      .catch(() => {});
    await tab.waitForTimeout(3000);

    const url = tab.url();
    if (/\/checkpoint\//.test(url)) throw new Error('Via đang bị checkpoint, cần xác minh trên Facebook');
    if (/\/login|login\.php/.test(url)) throw new Error('Cookie Via đã hết hạn, Facebook yêu cầu đăng nhập lại');

    await tab.keyboard.press('Escape').catch(() => {});
    await tab.waitForTimeout(1000);

    const newAvatarUrl = await uploadProfilePictureOnCurrentPage(
      tab,
      localTempFile,
      `Via ${uid}`,
      `https://www.facebook.com/profile.php?id=${uid}`
    );
    console.log(`[AvatarStudio] ✅ Profile picture update SUCCEEDED for Via ${uid}`);
    if (newAvatarUrl) {
      const cache = loadAvatarCache();
      cache[uid] = { ...(cache[uid] || {}), pageId: uid, hasAvatar: true, isSilhouette: false, avatarUrl: newAvatarUrl, scannedAt: new Date().toISOString() };
      saveAvatarCache(cache);
    }
    return { success: true, uid, imageUrl, avatarUrl: newAvatarUrl };
  } finally {
    if (context) await context.close().catch(() => {});
    if (localTempFile && localTempFile.includes(TEMP_AVATARS_DIR)) fs.unlink(localTempFile, () => {});
  }
}

/**
 * High-resolution 16:9 sample Cover Photo library
 */
function getCoverPresets() {
  const nature = [
    'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1511884642898-4c92249e20b6?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1426604966848-d7adac402bff?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1472214103451-9374bd1c798e?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1447752875215-b2761acb3c5d?w=1200&h=675&fit=crop',
  ];
  const architecture = [
    'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1513694203232-719a280e022f?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1497366216548-37526070297c?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1497215728101-856f4ea42174?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1497366811353-6870744d04b2?w=1200&h=675&fit=crop',
  ];
  const tech = [
    'https://images.unsplash.com/photo-1518770660439-4636190af475?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1200&h=675&fit=crop',
  ];
  const business = [
    'https://images.unsplash.com/photo-1497366754035-f200968a6e72?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1507679799987-c73779587ccf?w=1200&h=675&fit=crop',
    'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=1200&h=675&fit=crop',
  ];
  return {
    categories: [
      { id: 'NATURE_COVER', name: 'Nature & Scenery HD (16:9)', desc: 'Artistic nature, mountain, forest and sea photos', icon: '🌿', items: nature },
      { id: 'MINIMAL_ARCH', name: 'Architecture & Minimal', desc: 'Modern, luxurious architectural spaces', icon: '🏛️', items: architecture },
      { id: 'TECH_CYBER', name: 'Tech & Cyber', desc: 'Digital tech graphics with modern lighting', icon: '💻', items: tech },
      { id: 'BUSINESS_OFFICE', name: 'Office & Business', desc: 'Professional, business-grade workspaces', icon: '🏢', items: business },
      { id: 'RANDOM_COVER', name: 'Random All (Recommended)', desc: 'Automatically rotates randomly so every page gets a unique cover photo', icon: '🎲', items: [...nature, ...architecture, ...tech, ...business] },
    ],
  };
}

/**
 * Bulk-updates the Cover Photo for your Fanpages
 */
async function bulkUpdateFanpageCovers(cookieString, pagesToUpdate, options = {}, onProgress) {
  const {
    presetCategory = 'RANDOM_COVER',
    customImages = [],
    delaySeconds = 3,
    proxyUrl = '',
    shouldStop,
  } = options;

  const cookies = parseCookieString(cookieString);
  if (!cookies.length) throw new Error('Cookie is empty or in the wrong format');

  const proxy = parseProxy(proxyUrl);
  const presets = getCoverPresets();
  const selectedCat = presets.categories.find((c) => c.id === presetCategory) || presets.categories[presets.categories.length - 1];
  const presetPool = selectedCat.items;

  const uid = getUserIdFromCookie(cookieString);
  const profileDir = uid ? path.join(PROFILES_DIR, `via_${uid}`) : null;
  if (profileDir) fs.mkdirSync(profileDir, { recursive: true });

  const browserOptions = {
    headless: true,
    args: BROWSER_ARGS,
    proxy: proxy ? { server: proxy.server, username: proxy.username, password: proxy.password } : undefined,
    viewport: { width: 1280, height: 800 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
  };

  let context;
  if (profileDir) {
    context = await chromium.launchPersistentContext(profileDir, browserOptions);
  } else {
    const b = await chromium.launch(browserOptions);
    context = await b.newContext(browserOptions);
  }

  await applyResourceOptimization(context, false);
  await context.addCookies(cookies);

  const tab = context.pages().length ? context.pages()[0] : await context.newPage();
  const coverCache = loadCoverCache();
  const details = [];
  let updatedCount = 0;

  try {
    for (let i = 0; i < pagesToUpdate.length; i++) {
      if (typeof shouldStop === 'function' && shouldStop()) {
        console.warn(`[CoverStudio] 🛑 Stopped at the user's request at page ${i + 1}/${pagesToUpdate.length}`);
        break;
      }

      const pageItem = pagesToUpdate[i];
      const pageId = pageItem.id || pageItem.platformAccountId;
      const pageName = pageItem.name || pageItem.pageName || `Fanpage ${pageId}`;

      let localTempFile = null;
      const startTime = Date.now();

      if (typeof onProgress === 'function') {
        onProgress({
          type: 'PAGE_START',
          index: i + 1,
          total: pagesToUpdate.length,
          pageId,
          pageName,
          status: 'RUNNING',
          message: `[${i + 1}/${pagesToUpdate.length}] Uploading the cover photo for "${pageName}"...`,
        });
      }

      try {
        if (customImages.length > 0) {
          const chosenCustom = customImages[i % customImages.length];
          if (typeof chosenCustom === 'string' && chosenCustom.startsWith('data:image')) {
            const base64Data = chosenCustom.replace(/^data:image\/\w+;base64,/, '');
            const tmpFile = path.join(TEMP_AVATARS_DIR, `cover_b64_${Date.now()}_${i}.jpg`);
            fs.writeFileSync(tmpFile, Buffer.from(base64Data, 'base64'));
            localTempFile = tmpFile;
          } else if (typeof chosenCustom === 'string' && chosenCustom.startsWith('http')) {
            localTempFile = await downloadImageToTemp(chosenCustom, `cover_url_${pageId}`);
          } else if (typeof chosenCustom === 'string' && fs.existsSync(chosenCustom)) {
            localTempFile = chosenCustom;
          }
        }

        if (!localTempFile) {
          const chosenUrl = pageItem.imageUrl || presetPool[i % presetPool.length];
          localTempFile = await downloadImageToTemp(chosenUrl, `cov_${pageId}`);
        }

        console.log(`[CoverStudio] 🔄 [${i + 1}/${pagesToUpdate.length}] Changing the Cover Photo for Page "${pageName}" (${pageId})...`);
        await tab.goto(`https://www.facebook.com/profile.php?id=${pageId}`, {
          waitUntil: 'domcontentloaded',
          timeout: 25000,
        }).catch(() => {});
        await tab.waitForTimeout(2000);

        // Switch to the Page identity if needed
        const switchBtn = tab.locator('div[role="button"]:has-text("Chuyển ngay"), div[role="button"]:has-text("Chuyển"), [aria-label="Chuyển ngay"], [aria-label="Chuyển"]').first();
        if (await switchBtn.isVisible().catch(() => false)) {
          await switchBtn.click({ force: true }).catch(() => {});
          await tab.waitForTimeout(2000);
          const confirmBtn = tab.locator('div[role="dialog"] div[role="button"]:has-text("Chuyển")').first();
          if (await confirmBtn.isVisible().catch(() => false)) {
            await confirmBtn.click({ force: true }).catch(() => {});
            await tab.waitForTimeout(2500);
          }
        }

        await context.addCookies([{ name: 'i_user', value: pageId, domain: '.facebook.com', path: '/', secure: true, sameSite: 'Lax' }]);
        await tab.waitForTimeout(1000);
        await tab.keyboard.press('Escape').catch(() => {});

        // Find the change-cover button (Cover Button)
        const coverBtn = tab.locator(
          'div[aria-label*="ảnh bìa" i], div[aria-label*="cover photo" i], div[role="button"]:has-text("Chỉnh sửa ảnh bìa"), div[role="button"]:has-text("Edit cover photo"), div[role="button"]:has-text("Thêm ảnh bìa"), div[role="button"]:has-text("Add cover photo")'
        ).first();

        if ((await coverBtn.count().catch(() => 0)) === 0 || !(await coverBtn.isVisible().catch(() => false))) {
          throw new Error('Cover Photo edit button not found on the Fanpage');
        }

        await coverBtn.click({ force: true });
        await tab.waitForTimeout(1500);

        // In the popup menu, pick "Upload photo"
        let uploadSuccess = false;
        const uploadMenuItem = tab.locator('div[role="menuitem"]:has-text("Tải ảnh lên"), div[role="menuitem"]:has-text("Upload photo"), div[role="button"]:has-text("Tải ảnh lên")').first();
        if ((await uploadMenuItem.count().catch(() => 0)) > 0 && (await uploadMenuItem.isVisible().catch(() => false))) {
          const [fileChooser] = await Promise.all([
            tab.waitForEvent('filechooser', { timeout: 12000 }).catch(() => null),
            uploadMenuItem.click({ force: true }).catch(() => {}),
          ]);
          if (fileChooser) {
            await fileChooser.setFiles(localTempFile);
            uploadSuccess = true;
          }
        }

        if (!uploadSuccess) {
          const fileInput = tab.locator('input[type="file"]').first();
          if ((await fileInput.count().catch(() => 0)) > 0) {
            await fileInput.setInputFiles(localTempFile);
            uploadSuccess = true;
          }
        }

        if (!uploadSuccess) {
          throw new Error('Could not open the Cover Photo file picker dialog');
        }

        // Click the required "Save changes" button
        let coverSaved = false;
        const coverSaveSelectors = [
          'div[role="button"]:has-text("Lưu thay đổi")',
          'button:has-text("Lưu thay đổi")',
          'div[role="button"]:has-text("Save changes")',
          'button:has-text("Save changes")',
        ];

        for (let waitSec = 0; waitSec < 12; waitSec++) {
          await tab.waitForTimeout(1000);
          for (const sel of coverSaveSelectors) {
            const btn = tab.locator(sel).first();
            if ((await btn.count().catch(() => 0)) > 0 && (await btn.isVisible().catch(() => false))) {
              await btn.click({ force: true }).catch(() => {});
              coverSaved = true;
              console.log(`[CoverStudio] 💾 Clicked "Save changes" on the Cover Photo for Page "${pageName}"`);
              break;
            }
          }
          if (coverSaved) break;
        }

        if (!coverSaved) {
          throw new Error('The cover photo "Save changes" button did not appear on Facebook');
        }

        await tab.waitForTimeout(3000);

        const duration = `${((Date.now() - startTime) / 1000).toFixed(1)}s`;
        updatedCount++;
        coverCache[pageId] = {
          pageId,
          pageName,
          hasCover: true,
          updatedAt: new Date().toISOString(),
        };
        saveCoverCache(coverCache);

        const detail = {
          pageId,
          pageName,
          status: 'SUCCESS',
          duration,
          message: `Cover photo changed successfully (${duration})`,
        };
        details.push(detail);

        if (typeof onProgress === 'function') {
          onProgress({
            type: 'PAGE_FINISH',
            index: i + 1,
            total: pagesToUpdate.length,
            percent: Math.round(((i + 1) / pagesToUpdate.length) * 100),
            ...detail,
          });
        }
      } catch (err) {
        console.warn(`[CoverStudio] ⚠️ Error changing the cover photo for "${pageName}": ${err.message}`);
        const duration = `${((Date.now() - startTime) / 1000).toFixed(1)}s`;
        const detail = {
          pageId,
          pageName,
          status: 'FAILED',
          duration,
          error: err.message,
        };
        details.push(detail);
        if (typeof onProgress === 'function') {
          onProgress({
            type: 'PAGE_FINISH',
            index: i + 1,
            total: pagesToUpdate.length,
            percent: Math.round(((i + 1) / pagesToUpdate.length) * 100),
            ...detail,
          });
        }
      } finally {
        if (localTempFile && localTempFile.includes(TEMP_AVATARS_DIR)) {
          fs.unlink(localTempFile, () => {});
        }
      }

      if (i < pagesToUpdate.length - 1) {
        const sleepMs = Math.max(1000, Number(delaySeconds) * 1000);
        await new Promise((r) => setTimeout(r, sleepMs));
      }
    }
  } finally {
    if (context) await context.close().catch(() => {});
  }

  return { success: true, total: pagesToUpdate.length, updatedCount, details };
}

module.exports = {
  checkPagesAvatarStatus,
  getAvatarPresets,
  getCoverPresets,
  downloadImageToTemp,
  bulkUpdateFanpageAvatars,
  updateViaProfileAvatar,
  uploadProfilePictureOnCurrentPage,
  checkPageAvatars,
  getAiAvatarConfig,
  generateAiAvatar,
  isDefaultAvatarUrl,
  bulkUpdateFanpageCovers,
  loadAvatarCache,
  saveAvatarCache,
  loadCoverCache,
  saveCoverCache,
  scanLiveFanpageAvatars,
};
