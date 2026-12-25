/**
 * Shared state store: MySQL is the primary source, JSON files are the backup.
 *
 *  - Reads are always synchronous, served from memory (keeps the way the old code works).
 *  - Writes: update memory → write the JSON file → push to MySQL (batched over time).
 *  - Startup (init): load from MySQL; if MySQL doesn't have it yet, migrate the old JSON data up;
 *    recover a newer queue file after a failed DB write, then sync it back.
 *  - MySQL failing: keep running on JSON, retrying the sync every minute.
 */
const fs = require('fs');
const path = require('path');

/** key → { file, default, flushMs } */
const KEYS = {
  users: { file: 'users.json', default: () => [], flushMs: 300 },
  system_settings: { file: 'system_settings.json', default: () => ({}), flushMs: 300 },
  buff_queue: { file: 'buff_queue.json', default: () => ({ items: [] }), flushMs: 1500 },
  buff_history: { file: 'buff_history.json', default: () => ({}), flushMs: 1500 },
  buff_monitors: { file: 'buff_monitors.json', default: () => ({ monitors: [] }), flushMs: 800 },
  page_post_registry: { file: 'page_post_registry.json', default: () => ({}), flushMs: 5000 },
  post_url_aliases: { file: 'post_url_aliases.json', default: () => ({}), flushMs: 5000 },
  pages_cache: { file: 'pages_cache.json', default: () => ({}), flushMs: 1500 },
  page_usage: { file: 'page_usage.json', default: () => ({}), flushMs: 5000 },
};

const RETRY_INTERVAL_MS = 60 * 1000;

function createStateStore({ dataDir = require('./paths').DATA_DIR, keys = KEYS, log = console } = {}) {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const cache = new Map(); // key → object in use
  const dirty = new Set(); // keys not yet pushed to MySQL
  const timers = new Map();
  const versions = new Map(); // key → monotonic integer version for O(1) ETag generation
  const writeChains = new Map(); // key → Promise chain serializing async file writes
  let db = null;
  let ready = false;
  let retryTimer = null;
  let lastWarnAt = 0;
  let queueRevision = 0;
  let queueBlocked = false;
  let offlineBase = null;
  let sqlRevision = 0;
  let savedVersion = -1;
  const emergency = () => path.join(process.env.VIPLIKE_RECOVERY_DIR || path.join(dataDir, 'recovery'), keys.buff_queue.file);
  const queueSaved = () => !dirty.has('buff_queue') || savedVersion === getVersion('buff_queue');
  const queueStatuses = new Set(['QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED',
    'DEAD_LETTER', 'STOPPED', 'CANCELLED', 'NEEDS_REVIEW', 'PAUSED', 'WAITING']);
  const counters = ['success', 'failed', 'done', 'total', 'skipped', 'runDone', 'alreadyLiked',
    'unverified', 'kpiTarget', 'targetKpi', 'availablePages', 'autoRefilledCount'];
  const validCount = n => (typeof n === 'number' || (typeof n === 'string' && /^\d+$/.test(n))) &&
    Number.isSafeInteger(Number(n)) && Number(n) >= 0;
  const validStats = stats => stats == null || (typeof stats === 'object' && !Array.isArray(stats) &&
    counters.every(k => !(k in stats) || validCount(stats[k])));
  function validQueue(value) {
    if (!Array.isArray(value?.items)) return false;
    const ids = new Set();
    for (const task of value.items) {
      if (typeof task?.id !== 'string' || !task.id.trim() || ids.has(task.id) ||
          typeof task.targetUrl !== 'string' || !task.targetUrl.trim() || !queueStatuses.has(task.status)) return false;
      if (task.pageDetails != null && (!Array.isArray(task.pageDetails) ||
          task.pageDetails.some(d => !d || typeof d !== 'object'))) return false;
      if (!validStats(task.progress) || !validStats(task.result)) return false;
      if ([task.progressLikes, task.progress_likes].some(n => n != null && !validCount(n))) return false;
      ids.add(task.id);
    }
    return true;
  }

  // Isolate broken rows without rolling back healthy tasks in the same snapshot.
  function repairQueue(value, alternate, source) {
    if (validQueue(value) || !Array.isArray(value?.items)) return value;
    const rejected = [];
    const ids = new Map();
    const items = [];
    const replacements = new Map();
    for (const t of value.items) ids.set(t?.id, (ids.get(t?.id) || 0) + 1);
    for (const t of Array.isArray(alternate?.items) ? alternate.items : []) {
      if (validQueue({ items: [t] })) replacements.set(t.id, replacements.has(t.id) ? null : t);
    }
    for (const t of value.items) {
      if (ids.get(t?.id) === 1 && validQueue({ items: [t] })) {
        items.push(t);
        continue;
      }
      rejected.push(t);
      const replacement = replacements.get(t?.id);
      if (replacement && t.targetUrl === replacement.targetUrl) {
        items.push({ ...replacement, status: 'NEEDS_REVIEW', executionStage: 'NEEDS_REVIEW',
          reviewReason: 'DAMAGED_ROW', error: 'Đã khôi phục từ bản dự phòng. Kiểm tra tiến độ trước khi tiếp tục.' });
        replacements.delete(t.id);
      }
    }
    if (!items.length) return value;
    const quarantine = filePath('buff_queue') + '.corrupt-' + source + '-' + Date.now();
    fs.writeFileSync(quarantine, JSON.stringify({ items: rejected }), { flag: 'wx', mode: 0o600 });
    log.warn('[StateStore] Quarantined ' + rejected.length + ' invalid queue rows from ' + source);
    return { ...value, items };
  }

  // Legacy files have no trusted save timestamp. Keep SQL scheduling,
  // and recover only confirmed progress for the very same task and post.
  function mergeLegacyProgress(primary, backup, offline = false) {
    const byId = new Map(backup.items.map(t => [t.id, t]));
    const successes = t => Math.max(0, Number(t.progress?.success) || 0, Number(t.result?.success) || 0,
      (t.pageDetails || []).filter(d => d.status === 'SUCCESS').length);
    let changed = false;
    for (const task of primary.items) {
      const local = byId.get(task.id);
      if (!local || local.targetUrl !== task.targetUrl) continue;
      const success = successes(local);
      if (!Number.isSafeInteger(success) || success <= successes(task)) continue;
      task.progress = { ...task.progress, success,
        done: Math.max(success, Number(task.progress?.done) || 0, Number(local.progress?.done) || 0) };
      if (task.result) task.result.success = success;
      // Use one set of successes: the same Page may appear in both copies with different timestamps.
      const localSuccesses = (local.pageDetails || []).filter(d => d.status === 'SUCCESS');
      const primarySuccesses = (task.pageDetails || []).filter(d => d.status === 'SUCCESS');
      if (localSuccesses.length > primarySuccesses.length) {
        const retained = (task.pageDetails || []).filter(d => d.status !== 'SUCCESS');
        task.pageDetails = [...retained, ...localSuccesses];
      }
      changed = true;
    }
    // SQL has no tombstones: retain unmatched pending work for review, never auto-dispatch it.
    const ids = new Set(primary.items.map(t => t.id));
    for (const local of backup.items) {
      if (ids.has(local.id) || (!offline && !['WAITING', 'QUEUED', 'RUNNING'].includes(local.status))) continue;
      primary.items.push({
        ...local, status: 'NEEDS_REVIEW', executionStage: 'NEEDS_REVIEW',
        currentRunningPageName: null, reviewReason: 'LEGACY_LOCAL_ONLY',
        error: 'Đơn chỉ có trong bản lưu trên máy. Kiểm tra trước khi tiếp tục.',
      });
      changed = true;
    }
    return changed;
  }
  const revision = value => Number.isSafeInteger(value?._queueSavedMs) && value._queueSavedMs > 0
    ? value._queueSavedMs : 0;

  const bumpVersion = (key) => {
    const next = (versions.get(key) || 0) + 1;
    versions.set(key, next);
    return next;
  };
  const getVersion = (key) => versions.get(key) || 0;

  const filePath = (key) => path.join(dataDir, keys[key].file);

  function warnOnce(msg) {
    if (Date.now() - lastWarnAt > 60 * 1000) {
      lastWarnAt = Date.now();
      log.warn(msg);
    }
  }

  /** Reads the JSON file; a corrupt file is renamed to keep it, never overwritten. */
  function readFile(key, fp = filePath(key)) {
    if (!fs.existsSync(fp)) return null;
    try {
      return { value: JSON.parse(fs.readFileSync(fp, 'utf-8')), mtimeMs: fs.statSync(fp).mtimeMs };
    } catch (e) {
      const backup = `${fp}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(fp, backup);
      } catch (_) {}
      log.error(`[StateStore] ❌ ${keys[key].file} is malformed (${e.message}); kept a copy as ${path.basename(backup)}`);
      return null;
    }
  }

  const COMPACT_KEYS = new Set(['page_post_registry', 'pages_cache', 'buff_history', 'buff_queue', 'post_url_aliases']);

  function serializeValue(key, value) {
    return COMPACT_KEYS.has(key) ? JSON.stringify(value) : JSON.stringify(value, null, 2);
  }

  /** Non-blocking atomic file write serialized per key so Event Loop stays responsive. */
  const failedBackups = new Set();
  function writeFileAsync(key, value) {
    const version = getVersion(key);
    const prev = writeChains.get(key) || Promise.resolve();
    const fp = filePath(key);
    const tmp = `${fp}.tmp`;
    const payload = serializeValue(key, value);
    const next = prev
      .catch(() => {})
      .then(async () => {
        await fs.promises.writeFile(tmp, payload, 'utf-8');
        await fs.promises.rename(tmp, fp);
        failedBackups.delete(key);
        if (key === 'buff_queue') {
          savedVersion = version;
          for (const extra of [fp + '.recovery', emergency()]) await fs.promises.unlink(extra).catch(() => {});
        }

      })
      .catch(async (e) => {
        log.warn(`[StateStore] ⚠️ Error writing file ${keys[key].file}: ${e.message}`);
        failedBackups.add(key);
        if (key === 'buff_queue') {
          try {
            await fs.promises.writeFile(fp + '.recovery.tmp', payload, { mode: 0o600 });
            await fs.promises.rename(fp + '.recovery.tmp', fp + '.recovery');
            savedVersion = version;
          } catch (err) {
            log.error('[StateStore] Queue recovery copy failed: ' + err.message);
            try {
              const dest = emergency();
              await fs.promises.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
              await fs.promises.writeFile(dest + '.tmp', payload, { mode: 0o600 });
              await fs.promises.rename(dest + '.tmp', dest);
              savedVersion = version;
              return;
            } catch (failure) {
              log.error('[StateStore] Emergency save failed: ' + failure.message);
            }
            // Do not present an obsolete local file as current on an offline restart.
            for (const old of [fp, fp + '.recovery', emergency()]) {
              await fs.promises.rename(old, old + '.corrupt-stale-' + Date.now()).catch(() => {});
            }
          }
        }
      });
    writeChains.set(key, next);
    return next;
  }

  function writeFileSyncSafe(key, value) {
    try {
      const fp = filePath(key);
      const tmp = `${fp}.tmp`;
      const payload = serializeValue(key, value);
      fs.writeFileSync(tmp, payload, 'utf-8');
      fs.renameSync(tmp, fp);
    } catch (_) {}
  }

  const dbWrites = new Map();
  function pushToDb(key) {
    const next = (dbWrites.get(key) || Promise.resolve()).then(() => persistKey(key));
    dbWrites.set(key, next);
    return next;
  }

  async function persistKey(key) {
    if (!db) return false;
    try {
      let version = getVersion(key);
      const value = cache.get(key);
      if (key === 'buff_queue' && offlineBase !== null) {
        await db.ensureAppStateTable();
        const row = await db.getAppState(key);
        if (getVersion(key) !== version) return false;
        if (row) {
          const remote = JSON.parse(row.value);
          if (!validQueue(remote)) throw Error('Invalid SQL queue during reconnect');
          const rev = revision(remote) || Number(row.updatedMs) || 0;
          if (rev > offlineBase || !rev) {
            mergeLegacyProgress(remote, value, true);
            queueRevision = Math.max(Date.now(), queueRevision + 1, rev + 1);
            Object.assign(value, remote, { _queueSavedMs: queueRevision, _offlineBase: offlineBase });
            version = bumpVersion(key);
            await writeFileAsync(key, value);
            if (getVersion(key) !== version) return false;
          }
        }
      }
      const payload = key === 'buff_queue' ? { ...value } : value;
      if (key === 'buff_queue') delete payload._offlineBase;
      await db.saveAppState(key, JSON.stringify(payload));
      if (key === 'buff_queue') sqlRevision = revision(payload);
      if (key === 'buff_queue' && offlineBase !== null && getVersion(key) === version) {
        offlineBase = null;
        delete value._offlineBase;
        await writeFileAsync(key, value);
      }
      if (getVersion(key) === version) dirty.delete(key);
      return true;
    } catch (e) {
      dirty.add(key);
      if (key === 'buff_queue' && offlineBase === null) {
        offlineBase = sqlRevision;
        const local = cache.get(key);
        local._offlineBase = offlineBase;
        await writeFileAsync(key, local);
      }
      warnOnce(`[StateStore] ⚠️ Could not save "${key}" to MySQL yet: ${e.message}`);
      return false;
    }
  }

  function startRetryLoop() {
    if (retryTimer) return;
    retryTimer = setInterval(async () => {
      for (const key of failedBackups) {
        if (cache.has(key) && !timers.has(key)) writeFileAsync(key, cache.get(key));
      }
      if (dirty.size === 0) return;
      for (const key of [...dirty]) await pushToDb(key);
    }, RETRY_INTERVAL_MS);
    retryTimer.unref?.();
  }

  /** Call once at startup, before accepting requests / running background tasks. */
  async function init(database) {
    db = database;
    let dbOk = true;
    try {
      await db.ensureAppStateTable();
    } catch (e) {
      dbOk = false;
      log.warn(`[StateStore] ⚠️ Could not create/check the app_state table: ${e.message}`);
    }

    for (const key of Object.keys(keys)) {
      const queueFilePresent = key === 'buff_queue' && fs.existsSync(filePath(key));
      let file = readFile(key);
      let row = null;
      if (dbOk) {
        try {
          row = await db.getAppState(key);
        } catch (e) {
          dbOk = false;
          log.warn(`[StateStore] ⚠️ Could not read "${key}" from MySQL: ${e.message}`);
        }
      }

      let dbValue = null;
      if (row) {
        try {
          dbValue = JSON.parse(row.value);
        } catch (e) {
          log.error(`[StateStore] ❌ "${key}" data in MySQL is malformed: ${e.message}`);
        }
      }

      // File timestamps change on copy. Only a revision written by this app proves freshness.
      let newerQueue = false;
      if (key === 'buff_queue') {
        let recovery = readFile(key, filePath(key) + '.recovery');
        const extra = readFile(key, emergency());
        if (validQueue(extra?.value) && (!validQueue(recovery?.value) ||
            revision(extra.value) >= revision(recovery.value))) recovery = extra;
        let usingRecovery = false;
        if (recovery && validQueue(recovery.value) && (!validQueue(file?.value) ||
            revision(recovery.value) >= revision(file.value))) {
          file = recovery;
          usingRecovery = true;
        }
        const repairedDb = repairQueue(dbValue, file?.value, 'sql');
        if (repairedDb !== dbValue) dirty.add(key);
        dbValue = repairedDb;
        if (file) {
          const repaired = repairQueue(file.value, dbValue, 'local');
          if (repaired !== file.value) usingRecovery = true;
          file.value = repaired;
        }
        const invalidFile = file && !validQueue(file.value);
        if (invalidFile) file = null;
        if (!validQueue(dbValue)) dbValue = null;
        // A previous launch may already have quarantined the only file. Never
        // interpret a quarantine as a fresh installation on the next launch.
        const quarantined = !file && !dbValue && fs.readdirSync(dataDir)
          .some(name => name.startsWith(keys[key].file + '.corrupt-'));
        if (!dbOk && !file) {
          queueBlocked = true;
          throw Object.assign(new Error('Database offline without a usable queue backup'), { code: 'QUEUE_OFFLINE' });
        }
        queueBlocked = !file && !dbValue && Boolean(row || invalidFile || queueFilePresent || quarantined || recovery);
        if (queueBlocked) {
          throw new Error('No valid queue snapshot. Refusing to replace existing data with an empty queue.');
        }
        const dbRevision = dbValue ? revision(dbValue) || Number(row?.updatedMs) || 0 : 0;
        sqlRevision = dbRevision;
        queueRevision = Math.max(revision(file?.value), dbRevision);
        newerQueue = !!dbValue && revision(file?.value) > dbRevision;
        offlineBase = Number.isSafeInteger(file?.value?._offlineBase) ? file.value._offlineBase
          : !dbOk ? revision(file?.value) : null;
        if (!dbOk && file) dirty.add(key);
        if (offlineBase !== null && file && dbOk) {
          newerQueue = true;
        }
        if (offlineBase === null && dbValue && file && !revision(dbValue) && !revision(file.value) &&
            mergeLegacyProgress(dbValue, file.value)) {
          queueRevision = Math.max(Date.now(), queueRevision + 1);
          dbValue._queueSavedMs = queueRevision;
          dirty.add(key);
        }
        if (usingRecovery && file && (!dbValue || newerQueue || JSON.stringify(dbValue) === JSON.stringify(file.value))) {
          await writeFileAsync(key, file.value);
        }
        // Finish refreshing the offline copy before reporting the store ready.
        if (dbValue && !newerQueue && JSON.stringify(dbValue) !== JSON.stringify(file?.value)) {
          if (invalidFile) {
            try {
              fs.renameSync(filePath(key), filePath(key) + '.corrupt-' + Date.now());
            } catch (err) {
              log.warn('[StateStore] Cannot quarantine the local queue: ' + err.message);
            }
          }
          await writeFileAsync(key, dbValue);
        }
      }
      if (newerQueue) {
        cache.set(key, file.value);
        dirty.add(key);
        log.log('[StateStore] Restored newer local queue. Synchronizing the database.');
      } else if (dbValue !== null) {
        cache.set(key, dbValue);
      } else if (file) {
        cache.set(key, file.value);
        if (dbOk) {
          log.log(`[StateStore] 📦 Migrating "${key}" from JSON to MySQL (first time).`);
          dirty.add(key);
        }
      } else {
        cache.set(key, keys[key].default());
      }
      bumpVersion(key);
    }

    for (const key of [...dirty]) await pushToDb(key);
    startRetryLoop();
    ready = true;
    return { dbOk, pendingSync: [...dirty] };
  }

  /** Synchronous read. Before init finishes, only read the file (not cached in memory) so data doesn't drift. */
  function read(key) {
    if (key === 'buff_queue' && queueBlocked) throw new Error('Queue recovery required');
    if (!keys[key]) throw new Error(`Key does not exist: ${key}`);
    if (cache.has(key)) return cache.get(key);
    const file = readFile(key);
    return file ? file.value : keys[key].default();
  }

  /** Write: memory + async file (batched over time) + MySQL. */
  function write(key, value) {
    if (!keys[key]) throw new Error(`Key does not exist: ${key}`);
    if (key === 'buff_queue') {
      if (queueBlocked) throw new Error('Queue recovery required');
      if (!validQueue(value)) throw new Error('Invalid queue snapshot');
      queueRevision = Math.max(Date.now(), queueRevision + 1);
      value._queueSavedMs = queueRevision;
      if (offlineBase !== null) value._offlineBase = offlineBase;
    }
    cache.set(key, value);
    bumpVersion(key);
    dirty.add(key);
    // Keep the running timer: restarting it on every write postponed saving for as long as Pages kept finishing
    if (timers.has(key)) return value;
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        writeFileAsync(key, cache.get(key));
        if (ready) pushToDb(key);
      }, keys[key].flushMs)
    );
    return value;
  }

  /** Flush every pending change right away (used on server shutdown). */
  async function flush() {
    const writes = [];
    for (const key of failedBackups) {
      if (cache.has(key) && !timers.has(key)) writes.push(writeFileAsync(key, cache.get(key)));
    }
    for (const [key, t] of timers) {
      clearTimeout(t);
      timers.delete(key);
      writes.push(writeFileAsync(key, cache.get(key)));
    }
    await Promise.all([...writeChains.values(), ...writes]).catch(() => {});
    await Promise.all([...dbWrites.values(), ...[...dirty].map(pushToDb)]);
  }

  return {
    init,
    read,
    write,
    flush,
    getVersion,
    writeFileSyncSafe,
    isReady: () => ready,
    queueSaved,
    queueReconciliationPending: () => offlineBase !== null,
    pendingKeys: () => [...dirty],
    _cache: cache,
  };
}

const defaultStore = createStateStore();
module.exports = defaultStore;
module.exports.createStateStore = createStateStore;
module.exports.KEYS = KEYS;
