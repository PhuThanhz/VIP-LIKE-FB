const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-recovery-'));
process.env.VIPLIKE_DATA_DIR = root;
const { createStateStore, KEYS } = require('./state-store');
const queue = (success, revision) => ({
  items: [{ id: 'a', targetUrl: 'https://example.test/a', status: 'NEEDS_REVIEW', progress: { success } }],
  _queueSavedMs: revision,
});

function fixture(sql, local) {
  const dataDir = fs.mkdtempSync(path.join(root, 'case-'));
  const file = path.join(dataDir, KEYS.buff_queue.file);
  if (local) fs.writeFileSync(file, typeof local === 'string' ? local : JSON.stringify(local));
  const state = { sql, offline: false };
  const db = {
    async ensureAppStateTable() { if (state.offline) throw Error('offline'); },
    async getAppState() { return state.sql ? { value: JSON.stringify(state.sql), updatedMs: 100 } : null; },
    async saveAppState(key, payload) {
      if (state.offline) throw Error('offline');
      state.sql = JSON.parse(payload);
    },
  };
  const create = () => createStateStore({ dataDir, keys: { buff_queue: KEYS.buff_queue },
    log: { warn() {}, log() {}, error() {} } });
  const boot = async () => {
    const store = create();
    await store.init(db);
    return store.read('buff_queue');
  };
  return { state, db, file, create, boot };
}

test('legacy upgrade keeps higher progress without reviving removed tasks or duplicating results', async () => {
  const sql = queue(40), local = queue(50);
  sql.items[0].pageDetails = [{ status: 'SUCCESS', pageId: '1', time: 'old' }];
  local.items[0].pageDetails = [{ status: 'SUCCESS', pageId: '1' }, { status: 'SUCCESS', pageId: '2' }];
  local.items.push({ ...local.items[0], id: 'deleted' });
  const { boot, state } = fixture(sql, local);
  const restored = await boot();
  assert.equal(restored.items.length, 1);
  assert.equal(restored.items[0].pageDetails.length, 2);
  assert.equal(restored.items[0].progress.success, 50);
  assert.equal(state.sql.items[0].progress.success, 50);
  assert.equal((await boot()).items[0].progress.success, 50);
});

test('copied older file and different URLs do not override confirmed SQL results', async () => {
  const other = queue(80);
  other.items[0].targetUrl += '/different';
  for (const backup of [queue(40), other]) {
    const { boot } = fixture(queue(60), backup);
    assert.equal((await boot()).items[0].progress.success, 60);
  }
});

test('offline restart reads refreshed SQL backup', async () => {
  const { boot, state } = fixture(queue(60, 2), queue(40, 1));
  assert.equal((await boot()).items[0].progress.success, 60);
  state.offline = true;
  assert.equal((await boot()).items[0].progress.success, 60);
});

test('newer offline progress survives stale SQL and syncs back', async () => {
  const { boot, state } = fixture(queue(40, 1), queue(50, 2));
  assert.equal((await boot()).items[0].progress.success, 50);
  assert.equal(state.sql.items[0].progress.success, 50);
});

test('invalid tasks and duplicate IDs cannot displace a good backup', async () => {
  const item = queue(20).items[0];
  for (const items of [[{}], [null], [item, item], [{ ...item, status: '' }], [{ ...item, targetUrl: '' }]]) {
    const { boot, state } = fixture({ items, _queueSavedMs: 9 }, queue(60, 2));
    assert.equal((await boot()).items[0].progress.success, 60);
    assert.equal(state.sql.items[0].progress.success, 60);
  }
});

test('quarantine persists across restarts until a valid queue returns', async () => {
  const { create, db, state, boot } = fixture(null, '{');
  for (let i = 0; i < 3; i++) {
    const store = create();
    await assert.rejects(store.init(db), /No valid queue/);
    assert.throws(() => store.write('buff_queue', { items: [] }), /recovery required/);
  }
  state.sql = queue(60, 2);
  await boot();
  state.offline = true;
  assert.equal((await boot()).items[0].progress.success, 60);
});

test('fresh installation still starts with an empty queue', async () => {
  assert.deepEqual((await fixture(null, null).boot()).items, []);
});
