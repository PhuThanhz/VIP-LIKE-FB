/**
 * quiet-hours.js - Active-window / night-pause calculator (Asia/Ho_Chi_Minh, UTC+7).
 * Used by Queue Worker and Post Hunter so jobs can rest during configured overnight hours
 * and resume automatically at wake time.
 */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function parseHhMm(str, fallbackMinutes) {
  const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMinutes;
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return hh * 60 + mm;
}

function getVnMinuteOfDay(nowMs = Date.now()) {
  const vn = new Date(nowMs + VN_OFFSET_MS);
  return vn.getUTCHours() * 60 + vn.getUTCMinutes();
}

/**
 * Returns true if nowMs falls inside [startStr, endStr) in Asia/Ho_Chi_Minh (UTC+7).
 * Supports overnight windows (e.g. 23:30 -> 06:30) and same-day windows (e.g. 12:00 -> 13:30).
 */
function isInQuietHours(startStr = '23:30', endStr = '06:30', nowMs = Date.now()) {
  const startMin = parseHhMm(startStr, 23 * 60 + 30);
  const endMin = parseHhMm(endStr, 6 * 60 + 30);
  if (startMin === endMin) return false;
  const curMin = getVnMinuteOfDay(nowMs);
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  return curMin >= startMin || curMin < endMin;
}

/**
 * If nowMs is inside quiet hours, returns the next UTC epoch ms when quiet hours end;
 * otherwise returns nowMs unchanged.
 */
function getNextActiveTimeMs(startStr = '23:30', endStr = '06:30', nowMs = Date.now()) {
  if (!isInQuietHours(startStr, endStr, nowMs)) return nowMs;
  const endMin = parseHhMm(endStr, 6 * 60 + 30);
  const endHh = Math.floor(endMin / 60);
  const endMm = endMin % 60;

  const vnNow = new Date(nowMs + VN_OFFSET_MS);
  let targetVnMidnight = Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate());
  let candidateMs = targetVnMidnight + (endHh * 60 + endMm) * 60_000 - VN_OFFSET_MS;
  if (candidateMs <= nowMs) {
    candidateMs += DAY_MS;
  }
  return candidateMs;
}

function getQuietHoursStatus(settings = {}, nowMs = Date.now()) {
  const enabled = Boolean(settings?.autoQuietHoursEnabled);
  const start = String(settings?.autoQuietStart || '23:30');
  const end = String(settings?.autoQuietEnd || '06:30');
  const active = enabled && isInQuietHours(start, end, nowMs);
  return {
    enabled,
    active,
    start,
    end,
    resumeAt: active ? new Date(getNextActiveTimeMs(start, end, nowMs)).toISOString() : null,
  };
}

module.exports = {
  parseHhMm,
  isInQuietHours,
  getNextActiveTimeMs,
  getQuietHoursStatus,
};
