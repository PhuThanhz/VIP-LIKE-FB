/**
 * via-health.js - Lightweight per-Via health scoring & exponential cooldown tracker.
 * Prevents repeatedly hitting Facebook with a Via that just failed (checkpoint, expired cookie,
 * rate-limit, or slow/broken proxy) while automatically preferring fast, healthy Vias.
 */

const HARD_FAILURE_RE = /checkpoint|expired|login_required|hết hạn|đăng nhập|xác minh/i;
const RATE_LIMIT_RE = /rate_limit|action_block|too many|429|tạm khóa|bị chặn/i;

class ViaHealthTracker {
  constructor() {
    /** @type {Map<string, { successCount: number, failCount: number, consecutiveFails: number, avgLatencyMs: number | null, cooldownUntil: number, lastReason: string | null, lastUpdatedAt: number }>} */
    this.stats = new Map();
  }

  _key(viaOrKey) {
    if (!viaOrKey) return '';
    if (typeof viaOrKey === 'object') {
      return String(viaOrKey.uid || viaOrKey.id || '');
    }
    return String(viaOrKey);
  }

  _ensure(key) {
    let entry = this.stats.get(key);
    if (!entry) {
      entry = {
        successCount: 0,
        failCount: 0,
        consecutiveFails: 0,
        avgLatencyMs: null,
        cooldownUntil: 0,
        lastReason: null,
        lastUpdatedAt: 0,
      };
      this.stats.set(key, entry);
    }
    return entry;
  }

  recordSuccess(viaOrKey, latencyMs = null, now = Date.now()) {
    const key = this._key(viaOrKey);
    if (!key) return;
    const entry = this._ensure(key);
    entry.successCount += 1;
    entry.consecutiveFails = 0;
    entry.cooldownUntil = 0;
    entry.lastReason = null;
    entry.lastUpdatedAt = now;
    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
      entry.avgLatencyMs = entry.avgLatencyMs === null
        ? Math.round(latencyMs)
        : Math.round(entry.avgLatencyMs * 0.7 + latencyMs * 0.3);
    }
  }

  recordFailure(viaOrKey, reason = '', now = Date.now()) {
    const key = this._key(viaOrKey);
    if (!key) return;
    const entry = this._ensure(key);
    entry.failCount += 1;
    entry.consecutiveFails += 1;
    entry.lastReason = String(reason || 'FAILURE').slice(0, 120);
    entry.lastUpdatedAt = now;

    const msg = String(reason || '');
    let cooldownMs;
    if (HARD_FAILURE_RE.test(msg)) {
      // Expired or checkpointed Vias should sit out up to 30 minutes until re-checked/updated
      cooldownMs = Math.min(30 * 60_000, 10 * 60_000 * Math.pow(2, Math.min(entry.consecutiveFails - 1, 2)));
    } else if (RATE_LIMIT_RE.test(msg)) {
      cooldownMs = Math.min(20 * 60_000, 3 * 60_000 * Math.pow(2, Math.min(entry.consecutiveFails - 1, 3)));
    } else {
      // Transient timeout / network hiccup: 60s -> 120s -> ... capped at 5 min
      cooldownMs = Math.min(5 * 60_000, 60_000 * entry.consecutiveFails);
    }
    entry.cooldownUntil = now + cooldownMs;
  }

  getCooldownStatus(viaOrKey, now = Date.now()) {
    const key = this._key(viaOrKey);
    if (!key) return { coolingDown: false, remainingMs: 0, reason: null };
    const entry = this.stats.get(key);
    if (!entry || entry.cooldownUntil <= now) {
      return { coolingDown: false, remainingMs: 0, reason: entry?.lastReason || null };
    }
    return {
      coolingDown: true,
      remainingMs: entry.cooldownUntil - now,
      reason: entry.lastReason,
    };
  }

  /**
   * Returns a new sorted array of Vias ordered from healthiest/fastest/idle to cooling/busy.
   * Never drops all Vias if every Via is cooling down (falls back to earliest cooldown expiry).
   */
  pickBestVias(vias = [], { busyUids = new Set(), now = Date.now() } = {}) {
    if (!Array.isArray(vias) || vias.length <= 1) return Array.isArray(vias) ? [...vias] : [];
    const scoreOf = (v) => {
      const key = this._key(v);
      const entry = key ? this.stats.get(key) : null;
      const cooling = Boolean(entry && entry.cooldownUntil > now);
      const busy = Boolean(v?.uid && busyUids.has(v.uid));
      const consec = entry ? entry.consecutiveFails : 0;
      const total = entry ? entry.successCount + entry.failCount : 0;
      const failRate = total > 0 ? entry.failCount / total : 0;
      const latency = entry?.avgLatencyMs ?? 1500;
      return {
        cooling,
        cooldownUntil: entry?.cooldownUntil || 0,
        busy,
        consec,
        failRate,
        latency,
      };
    };

    return [...vias].sort((a, b) => {
      const sa = scoreOf(a);
      const sb = scoreOf(b);
      if (sa.cooling !== sb.cooling) return sa.cooling ? 1 : -1;
      if (sa.cooling && sb.cooling && sa.cooldownUntil !== sb.cooldownUntil) {
        return sa.cooldownUntil - sb.cooldownUntil;
      }
      if (sa.busy !== sb.busy) return sa.busy ? 1 : -1;
      if (sa.consec !== sb.consec) return sa.consec - sb.consec;
      if (Math.abs(sa.failRate - sb.failRate) > 0.05) return sa.failRate - sb.failRate;
      return sa.latency - sb.latency;
    });
  }

  getSnapshot(now = Date.now()) {
    let coolingCount = 0;
    const entries = [];
    for (const [key, s] of this.stats.entries()) {
      const remainingMs = s.cooldownUntil > now ? s.cooldownUntil - now : 0;
      if (remainingMs > 0) coolingCount++;
      entries.push({
        key,
        successCount: s.successCount,
        failCount: s.failCount,
        consecutiveFails: s.consecutiveFails,
        avgLatencyMs: s.avgLatencyMs,
        coolingDown: remainingMs > 0,
        cooldownRemainingSec: Math.ceil(remainingMs / 1000),
        lastReason: s.lastReason,
      });
    }
    return {
      trackedVias: entries.length,
      coolingVias: coolingCount,
      vias: entries,
    };
  }
}

const defaultTracker = new ViaHealthTracker();
defaultTracker.ViaHealthTracker = ViaHealthTracker;
module.exports = defaultTracker;
