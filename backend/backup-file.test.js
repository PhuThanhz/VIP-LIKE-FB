const test = require('node:test');
const assert = require('node:assert/strict');
const { encryptBackup, openBackup } = require('./backup-file');

const data = { accounts: [{ cookieString: 'c_user=1; xs=secret-cookie' }], settings: { telegramBotToken: 'secret-token' }, name: 'Tiếng Việt' };
const PASSWORD = 'mật khẩu dài';

test('content comes back with the right password and is unreadable in the file', async () => {
  const file = JSON.parse(JSON.stringify(await encryptBackup(data, PASSWORD)));
  assert.doesNotMatch(JSON.stringify(file), /secret|c_user|accounts/);
  assert.doesNotMatch(Buffer.from(file.content, 'base64').toString('latin1'), /secret|c_user/);
  assert.deepEqual(await openBackup(file, PASSWORD), data);
  assert.deepEqual(await openBackup(file, PASSWORD.normalize('NFD')), data);
});

test('two backups with the same password share nothing', async () => {
  const [a, b] = await Promise.all([encryptBackup(data, PASSWORD), encryptBackup(data, PASSWORD)]);
  for (const key of ['salt', 'iv', 'content']) assert.notEqual(a[key], b[key]);
});

test('wrong, missing or short passwords and changed files are refused', async () => {
  const file = await encryptBackup(data, PASSWORD);
  await assert.rejects(openBackup(file, 'sai mật khẩu'), { code: 'WRONG_PASSWORD' });
  await assert.rejects(openBackup(file, ''), { code: 'PASSWORD_REQUIRED' });
  await assert.rejects(encryptBackup(data, '1234567'), /ít nhất 8/);
  const bytes = Buffer.from(file.content, 'base64');
  bytes[0] ^= 1;
  await assert.rejects(openBackup({ ...file, content: bytes.toString('base64') }, PASSWORD), { code: 'WRONG_PASSWORD' });
  await assert.rejects(openBackup({ ...file, tag: file.tag.slice(0, 8) }, PASSWORD), /bị hỏng/);
  await assert.rejects(openBackup({ ...file, version: 99 }, PASSWORD), /bản app mới hơn/);
});

test('old files without a password still open, unrelated JSON does not', async () => {
  assert.deepEqual(await openBackup({ success: true, version: 1, data }), data);
  for (const bad of [null, [], 'x', {}, { data: { hello: 1 } }]) await assert.rejects(openBackup(bad), { status: 400 });
});
