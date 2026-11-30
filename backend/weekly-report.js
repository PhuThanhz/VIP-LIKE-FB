/**
 * weekly-report.js - Aggregates buff_logs into a Monday–Sunday (UTC+7) weekly summary:
 * how many distinct posts were buffed, how many likes/comments were delivered, daily breakdown,
 * and per-post rollups.
 */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_NAMES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/**
 * Given a reference date (YYYY-MM-DD or Date/ms) and a weekOffset (0 = current week, -1 = last week),
 * returns { startMs, endMs, weekStart, weekEnd, weekLabel, dayKeys }.
 * All calendar boundaries are evaluated in Asia/Ho_Chi_Minh (UTC+7), Monday 00:00 -> next Monday 00:00.
 */
function getWeekWindow({ dateStr = null, weekOffset = 0, nowMs = Date.now() } = {}) {
  let baseMs = nowMs;
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr).trim())) {
    baseMs = Date.parse(`${String(dateStr).trim()}T12:00:00+07:00`);
  }

  const shifted = new Date(baseMs + VN_OFFSET_MS);
  const dow = shifted.getUTCDay(); // 0=Sun, 1=Mon, ... 6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const offsetWeeks = parseInt(weekOffset, 10) || 0;

  const mondayUtcMidnightMs =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + diffToMon + offsetWeeks * 7) -
    VN_OFFSET_MS;
  const nextMondayMs = mondayUtcMidnightMs + 7 * DAY_MS;

  const fmtIso = (ms) => new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 10);
  const fmtShort = (ms) => {
    const d = new Date(ms + VN_OFFSET_MS);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const endDate = new Date(nextMondayMs - 1 + VN_OFFSET_MS);
  const weekStart = fmtIso(mondayUtcMidnightMs);
  const weekEnd = fmtIso(nextMondayMs - DAY_MS);
  const weekLabel = `${fmtShort(mondayUtcMidnightMs)} – ${fmtShort(nextMondayMs - DAY_MS)}/${endDate.getUTCFullYear()}`;

  const dayKeys = Array.from({ length: 7 }, (_, i) => {
    const ms = mondayUtcMidnightMs + i * DAY_MS;
    return {
      index: i,
      dateKey: fmtIso(ms),
      label: fmtShort(ms),
      dayName: DAY_NAMES[i],
    };
  });

  return {
    startMs: mondayUtcMidnightMs,
    endMs: nextMondayMs,
    weekStart,
    weekEnd,
    weekLabel,
    dayKeys,
  };
}

function buildWeeklyReport(logs = [], windowOpts = {}, normalizeUrlFn = (u) => String(u || '').trim()) {
  const win = getWeekWindow(windowOpts);
  const filterTagRaw = String(windowOpts?.customerTag || '').trim();
  const filterTagLower = filterTagRaw.toLowerCase();
  const tagSet = new Set();

  const dailyMap = new Map(
    win.dayKeys.map((d) => [
      d.dateKey,
      {
        ...d,
        postUrls: new Set(),
        runs: 0,
        successLikes: 0,
        alreadyLiked: 0,
        failed: 0,
        comments: 0,
      },
    ])
  );
  const postMap = new Map();

  let totalRuns = 0;
  let totalSuccessLikes = 0;
  let totalAlreadyLiked = 0;
  let totalFailed = 0;
  let totalComments = 0;

  for (const log of Array.isArray(logs) ? logs : []) {
    const createdMs = log?.createdAt ? new Date(log.createdAt).getTime() : NaN;
    if (!Number.isFinite(createdMs) || createdMs < win.startMs || createdMs >= win.endMs) continue;

    const logTag = String(log.customerTag || '').trim();
    if (logTag) tagSet.add(logTag);
    if (filterTagLower && logTag.toLowerCase() !== filterTagLower) continue;

    const success = Number(log.successCount) || 0;
    const alreadyLiked = Number(log.alreadyLikedCount) || 0;
    const failed = Number(log.failedCount) || 0;
    const comments = Number(log.commentCount) || 0;
    const rawUrl = String(log.targetUrl || '').trim();
    const normUrl = normalizeUrlFn(rawUrl) || rawUrl || log.id;

    totalRuns += 1;
    totalSuccessLikes += success;
    totalAlreadyLiked += alreadyLiked;
    totalFailed += failed;
    totalComments += comments;

    const dateKey = new Date(createdMs + VN_OFFSET_MS).toISOString().slice(0, 10);
    const dayBucket = dailyMap.get(dateKey);
    if (dayBucket) {
      dayBucket.postUrls.add(normUrl);
      dayBucket.runs += 1;
      dayBucket.successLikes += success;
      dayBucket.alreadyLiked += alreadyLiked;
      dayBucket.failed += failed;
      dayBucket.comments += comments;
    }

    let postEntry = postMap.get(normUrl);
    if (!postEntry) {
      postEntry = {
        url: rawUrl || normUrl,
        normalizedUrl: normUrl,
        runs: 0,
        successLikes: 0,
        alreadyLiked: 0,
        failed: 0,
        comments: 0,
        reactionType: log.reactionType || 'LIKE',
        customerTag: logTag,
        lastBuffedAt: new Date(createdMs).toISOString(),
        _lastMs: createdMs,
      };
      postMap.set(normUrl, postEntry);
    }
    postEntry.runs += 1;
    postEntry.successLikes += success;
    postEntry.alreadyLiked += alreadyLiked;
    postEntry.failed += failed;
    postEntry.comments += comments;
    if (logTag && !postEntry.customerTag) postEntry.customerTag = logTag;
    if (createdMs >= postEntry._lastMs) {
      postEntry._lastMs = createdMs;
      postEntry.lastBuffedAt = new Date(createdMs).toISOString();
      if (rawUrl) postEntry.url = rawUrl;
      if (log.reactionType) postEntry.reactionType = log.reactionType;
      if (logTag) postEntry.customerTag = logTag;
    }
  }

  const daily = win.dayKeys.map((d) => {
    const b = dailyMap.get(d.dateKey);
    return {
      dateKey: b.dateKey,
      label: b.label,
      dayName: b.dayName,
      postsCount: b.postUrls.size,
      runs: b.runs,
      successLikes: b.successLikes,
      alreadyLiked: b.alreadyLiked,
      failed: b.failed,
      comments: b.comments,
    };
  });

  const posts = Array.from(postMap.values())
    .map(({ _lastMs, ...rest }) => rest)
    .sort((a, b) => new Date(b.lastBuffedAt).getTime() - new Date(a.lastBuffedAt).getTime());

  const totalPosts = posts.length;
  const avgLikesPerPost = totalPosts > 0 ? Math.round(totalSuccessLikes / totalPosts) : 0;
  const totalAttempts = totalSuccessLikes + totalFailed;
  const successRate = totalAttempts > 0 ? Math.round((totalSuccessLikes / totalAttempts) * 100) : 100;

  return {
    weekStart: win.weekStart,
    weekEnd: win.weekEnd,
    weekLabel: win.weekLabel,
    activeCustomerTag: filterTagRaw || null,
    customerTags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'vi')),
    summary: {
      totalPosts,
      totalRuns,
      totalSuccessLikes,
      totalAlreadyLiked,
      totalFailed,
      totalComments,
      avgLikesPerPost,
      successRate,
    },
    daily,
    posts,
  };
}

module.exports = { getWeekWindow, buildWeeklyReport };
