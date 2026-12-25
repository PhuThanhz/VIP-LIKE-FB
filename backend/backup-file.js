/**
 * Password-protected backup files. A backup holds Via cookies and the Telegram token, so its content is
 * encrypted with a key made from the user's password (scrypt + AES-256-GCM). The password is never stored.
 */
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const FORMAT = 'viplike-backup';
const VERSION = 2;
const MIN_PASSWORD = 8;
// Fixed here instead of read from the file, so a crafted file cannot ask for an extreme amount of memory
const KDF = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const AAD = Buffer.from(`${FORMAT}:${VERSION}`);

// Vietnamese letters can be typed in two byte forms (macOS / Windows): both must open the same file
const deriveKey = (password, salt) => scrypt(password.normalize('NFC'), salt, 32, KDF);

const fail = (message, code) => Object.assign(new Error(message), { status: 400, code });
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isEncrypted = (file) => isObject(file) && file.format === FORMAT;

async function encryptBackup(data, password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw fail(`Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự`);
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', await deriveKey(password, salt), iv);
  cipher.setAAD(AAD);
  const content = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    content: content.toString('base64'),
  };
}

/** Backup content of an encrypted file, or of an old file made before passwords existed */
async function openBackup(file, password) {
  if (!isObject(file)) throw fail('File sao lưu không hợp lệ');
  if (!isEncrypted(file)) {
    const data = isObject(file.data) ? file.data : file;
    if (!Array.isArray(data.accounts) && !Array.isArray(data.monitors) && !isObject(data.settings)) {
      throw fail('Đây không phải file sao lưu của VIP LIKE');
    }
    return data;
  }
  if (file.version !== VERSION) throw fail('File này được tạo từ bản app mới hơn. Hãy cập nhật app rồi thử lại');
  if (typeof password !== 'string' || !password) throw fail('Hãy nhập mật khẩu của file', 'PASSWORD_REQUIRED');
  const [salt, iv, tag, content] = ['salt', 'iv', 'tag', 'content'].map((k) => Buffer.from(String(file[k] || ''), 'base64'));
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || !content.length) throw fail('File sao lưu bị hỏng');
  const decipher = crypto.createDecipheriv('aes-256-gcm', await deriveKey(password, salt), iv);
  decipher.setAAD(AAD);
  decipher.setAuthTag(tag);
  try {
    return JSON.parse(Buffer.concat([decipher.update(content), decipher.final()]).toString('utf8'));
  } catch {
    throw fail('Sai mật khẩu hoặc file bị hỏng', 'WRONG_PASSWORD');
  }
}

module.exports = { encryptBackup, openBackup, isEncrypted, MIN_PASSWORD };
