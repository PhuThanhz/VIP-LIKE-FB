/**
 * Avatar image library ("Kho ảnh"): images uploaded once, stored on the server and handed out to pages,
 * unused images first, so pages do not end up sharing the same picture.
 *
 * Files:  DATA_DIR/avatar_library/<id>.<ext>
 * Index:  DATA_DIR/avatar_library/index.json  [{ id, name, ext, thumb, addedAt, usedCount, lastUsedAt, lastPageId }]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('./paths');

const LIBRARY_DIR = path.join(DATA_DIR, 'avatar_library');
const INDEX_FILE = path.join(LIBRARY_DIR, 'index.json');
const MAX_LIBRARY_IMAGES = 3000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_THUMB_CHARS = 60 * 1024;

function ensureDir() {
  if (!fs.existsSync(LIBRARY_DIR)) fs.mkdirSync(LIBRARY_DIR, { recursive: true });
}

function readIndex() {
  try {
    if (fs.existsSync(INDEX_FILE)) {
      const list = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
      if (Array.isArray(list)) return list;
    }
  } catch (e) {
    console.warn('[AvatarLibrary] ⚠️ Could not read index.json:', e.message);
  }
  return [];
}

function writeIndex(list) {
  ensureDir();
  const tmp = `${INDEX_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list), 'utf8');
  fs.renameSync(tmp, INDEX_FILE);
}

function filePathOf(item) {
  return path.join(LIBRARY_DIR, `${item.id}.${item.ext}`);
}

/** Items without the image bytes (thumbnail data URL only), newest first */
function listLibrary() {
  return readIndex()
    .filter((it) => fs.existsSync(filePathOf(it)))
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

/**
 * Adds images. `images`: [{ name, data: 'data:image/...;base64,...', thumb: 'data:image/jpeg;base64,...' }]
 * Returns { added, skipped, total }. Throws a Vietnamese message when the library is full.
 */
function addImages(images = []) {
  ensureDir();
  const list = readIndex();
  // Skip exact duplicates (same bytes) so re-uploading a folder does not double the library
  const known = new Set(list.map((it) => it.hash).filter(Boolean));
  let added = 0;
  let skipped = 0;
  for (const img of images) {
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(String(img?.data || ''));
    if (!m) {
      skipped++;
      continue;
    }
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
      skipped++;
      continue;
    }
    const hash = crypto.createHash('sha1').update(buf).digest('hex');
    if (known.has(hash)) {
      skipped++;
      continue;
    }
    if (list.length >= MAX_LIBRARY_IMAGES) {
      writeIndex(list);
      throw new Error(`Kho ảnh đã đầy (tối đa ${MAX_LIBRARY_IMAGES} ảnh), hãy xoá bớt ảnh đã dùng`);
    }
    const ext = m[1] === 'jpg' ? 'jpeg' : m[1];
    const id = `${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
    const thumb = typeof img.thumb === 'string' && img.thumb.startsWith('data:image/') && img.thumb.length <= MAX_THUMB_CHARS ? img.thumb : '';
    const item = {
      id,
      name: String(img.name || '').slice(0, 120),
      ext,
      hash,
      thumb,
      addedAt: Date.now(),
      usedCount: 0,
      lastUsedAt: 0,
      lastPageId: '',
    };
    fs.writeFileSync(filePathOf(item), buf);
    list.push(item);
    known.add(hash);
    added++;
  }
  writeIndex(list);
  return { added, skipped, total: list.length };
}

/** mode: 'ids' (with ids), 'used' (already used at least once) or 'all' */
function removeImages({ mode = 'ids', ids = [] } = {}) {
  const list = readIndex();
  const idSet = new Set((Array.isArray(ids) ? ids : []).map(String));
  const drop = (it) => mode === 'all' || (mode === 'used' && it.usedCount > 0) || (mode === 'ids' && idSet.has(it.id));
  const keep = [];
  let removed = 0;
  for (const it of list) {
    if (drop(it)) {
      fs.unlink(filePathOf(it), () => {});
      removed++;
    } else keep.push(it);
  }
  writeIndex(keep);
  return { removed, total: keep.length };
}

function resetUsage() {
  const list = readIndex().map((it) => ({ ...it, usedCount: 0, lastUsedAt: 0, lastPageId: '' }));
  writeIndex(list);
  return { total: list.length };
}

/** Absolute file path of a library image, or '' when it no longer exists */
function resolveImagePath(id) {
  const it = readIndex().find((x) => x.id === String(id));
  if (!it) return '';
  const p = filePathOf(it);
  return fs.existsSync(p) ? p : '';
}

function markUsed(id, pageId) {
  const list = readIndex();
  const it = list.find((x) => x.id === String(id));
  if (!it) return;
  it.usedCount = (it.usedCount || 0) + 1;
  it.lastUsedAt = Date.now();
  it.lastPageId = String(pageId || '');
  writeIndex(list);
}

module.exports = {
  LIBRARY_DIR,
  MAX_LIBRARY_IMAGES,
  listLibrary,
  addImages,
  removeImages,
  resetUsage,
  resolveImagePath,
  markUsed,
};
