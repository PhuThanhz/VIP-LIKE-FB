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

test('legacy local-only pending tasks survive migration exactly once and require review', async () => {
  const local = queue(50);
  for (const status of ['QUEUED', 'RUNNING', 'WAITING']) {
    local.items.push({ id: status, status, targetUrl: 'https://example.test/' + status, progress: { success: 7 } });
  }
  const { boot, state } = fixture(queue(40), local);
  for (let round = 0; round < 2; round++) {
    const restored = await boot();
    assert.equal(restored.items.length, 4);
    assert.equal(restored.items[0].progress.success, 50);
    for (const task of restored.items.slice(1)) {
      assert.equal(task.status, 'NEEDS_REVIEW');
      assert.equal(task.progress.success, 7);
      assert.equal(task.reviewReason, 'LEGACY_LOCAL_ONLY');
    }
  }
  assert.equal(state.sql.items.length, 4);
});

test('blocked local write does not prevent SQL startup and retries on flush', async () => {
  const { create, db, file, state } = fixture(queue(60, 2), queue(40, 1));
  fs.mkdirSync(file + '.tmp');
  const store = create();
  await store.init(db);
  assert.equal(store.isReady(), true);
  assert.equal(store.read('buff_queue').items[0].progress.success, 60);
  assert.equal(state.sql.items[0].progress.success, 60);
  fs.renameSync(file + '.tmp', file + '.test-blocker');
  await store.flush();
  assert.equal(JSON.parse(fs.readFileSync(file)).items[0].progress.success, 60);
});

test('invalid SQL counters do not overwrite a valid local queue', async () => {
  for (const value of ['oops', -1, 3.2, '', null, false, {}, [], 1e20]) {
    const { boot, state, file } = fixture(queue(value, 3), queue(50, 2));
    assert.equal((await boot()).items[0].progress.success, 50);
    assert.equal(state.sql.items[0].progress.success, 50);
    assert.equal(JSON.parse(fs.readFileSync(file)).items[0].progress.success, 50);
  }
});

test('malformed local stats cannot overwrite SQL and invalid runtime writes are rejected', async () => {
  const local = queue(50, 3);
  local.items[0].result = { failed: 'unknown' };
  const { create, db, state } = fixture(queue(40, 2), local);
  const store = create();
  await store.init(db);
  assert.equal(store.read('buff_queue').items[0].progress.success, 40);
  assert.throws(() => store.write('buff_queue', queue(-2)), /Invalid queue snapshot/);
  assert.equal(state.sql.items[0].progress.success, 40);
});

test('one corrupt SQL row does not roll back healthy progress or drop other tasks', async () => {
  const sql = queue(60, 3), local = queue(40, 1);
  const b = { ...sql.items[0], id: 'b', targetUrl: 'https://example.test/b' };
  sql.items.push({ ...b, progress: { success: 'bad' } }, { ...b, id: 'c', progress: {success: 5} });
  local.items.push({ ...b, status: 'QUEUED', progress: { success: 7 } });
  const { boot, state, file } = fixture(sql, local);
  for (let i = 0; i < 2; i++) {
    const restored = await boot();
    assert.deepEqual(restored.items.map(t => t.progress.success), [60, 7, 5]);
    assert.equal(restored.items[1].status, 'NEEDS_REVIEW');
    assert.equal(state.sql.items[0].progress.success, 60);
  }
  assert(fs.readdirSync(path.dirname(file)).some(name => name.includes('.corrupt-sql-')));
});

test('unrecoverable row is isolated without losing the other SQL rows', async () => {
  const sql = queue(60, 3);
  sql.items.push({ id: 'bad', progress: { success: -1 } });
  const { boot, state } = fixture(sql, queue(40, 1));
  assert.equal((await boot()).items[0].progress.success, 60);
  assert.equal(state.sql.items.length, 1);
});

test('offline startup without backup cannot overwrite SQL and recovers on reconnect', async () => {
  const { state, create, db } = fixture(queue(60, 2), null);
  state.offline = true;
  const store = create();
  await assert.rejects(store.init(db), { code: 'QUEUE_OFFLINE' });
  assert.equal(store.isReady(), false);
  assert.throws(() => store.write('buff_queue', { items: [] }), /recovery required/);
  state.offline = false;
  await store.flush();
  await store.init(db);
  assert.equal(store.isReady(), true);
  assert.equal(store.read('buff_queue').items[0].progress.success, 60);
  assert.equal(state.sql.items[0].progress.success, 60);
});

test('offline restart uses recovery copy when main backup is blocked', async () => {
  const { boot, file, state } = fixture(queue(60, 2), queue(40, 1));
  fs.mkdirSync(file + '.tmp');
  await boot();
  assert(fs.existsSync(file + '.recovery'));
  state.offline = true;
  assert.equal((await boot()).items[0].progress.success, 60);
  fs.renameSync(file + '.tmp', file + '.test-blocker');
  assert.equal((await boot()).items[0].progress.success, 60);
  assert.equal(JSON.parse(fs.readFileSync(file)).items[0].progress.success, 60);
  assert(!fs.existsSync(file + '.recovery'));
});

test('both writes blocked prevents silent offline rollback', async () => {
  const { boot, file, state } = fixture(queue(60, 2), queue(40, 1));
  fs.mkdirSync(file + '.tmp');
  fs.mkdirSync(file + '.recovery.tmp');
  assert.equal((await boot()).items[0].progress.success, 60);
  state.offline = true;
  assert.equal((await boot()).items[0].progress.success, 60);
});

for (const restart of [false, true]) {
  test('offline edits reconcile with newer SQL, restart=' + restart, async () => {
    const { state, create, db, file } = fixture(queue(60, 2), queue(40, 1));
    state.offline = true;
    let store = create();
    await store.init(db);
    const local = queue(41);
    local.items.push({ ...local.items[0], id: 'b' });
    store.write('buff_queue', local);
    await store.flush();
    state.offline = false;
    if (restart) {
      store = create();
      await store.init(db);
    } else await store.flush();
    assert.equal(state.sql.items[0].progress.success, 60);
    assert.equal(store.read('buff_queue').items.length, 2);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), state.sql);
    assert.equal(state.sql._offlineBase, undefined);
  });
}

test('shutdown waits for at least one durable copy of the current revision', async () => {
  const { state, create, db, file, boot } = fixture(null, queue(40, 1));
  state.offline = true;
  const store = create();
  await store.init(db);
  fs.mkdirSync(file + '.tmp');
  fs.mkdirSync(file + '.recovery.tmp');
  const blocked = path.join(path.dirname(file), 'recovery');
  fs.writeFileSync(blocked, '');
  store.write('buff_queue', queue(41));
  await store.flush();
  assert.equal(store.queueSaved(), false);
  fs.renameSync(blocked, blocked + '.blocked');
  await store.flush();
  assert.equal(store.queueSaved(), true);
  assert.equal((await boot()).items[0].progress.success, 41);
});

test('connection lost during a session preserves the SQL baseline across restart', async () => {
  const { state, create, db, boot } = fixture(queue(40, 1));
  const store = create();
  await store.init(db);
  state.offline = true;
  store.write('buff_queue', queue(41));
  await store.flush();
  state.sql = queue(60, 2);
  state.offline = false;
  assert.equal((await boot()).items[0].progress.success, 60);
});

test('constant progress updates do not postpone saving', async () => {
  const { state, create, db } = fixture(queue(40, 1));
  const store = create();
  await store.init(db);
  // Pages finishing every 200 ms: faster than the 1.5 s save interval, so a restarted timer would never fire
  for (let success = 41; success <= 52; success++) {
    store.write('buff_queue', queue(success));
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(state.sql.items[0].progress.success > 40);
  await store.flush();
  assert.equal(state.sql.items[0].progress.success, 52);
});
