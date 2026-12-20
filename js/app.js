import { decryptToken } from './crypto.js';
import { GitHubClient } from './github.js';
import {
  STR, toFa, formatTime, formatDate, formatDateLong, formatDuration
} from './strings.js';

// ============================================================
// Constants
// ============================================================
const ACTIVITY_PALETTE = [
  '#4a9eff', '#ff6b9d', '#4caf50', '#ff9800', '#9c27b0', '#00bcd4',
  '#f44336', '#8bc34a', '#ffc107', '#795548', '#607d8b', '#e91e63'
];
const DEFAULT_ACTIVITY_NAMES = STR.defaultActivities;
const STUDYING_KEYS = STR.studyingKeys;
const DAY_MS = 24 * 60 * 60 * 1000;
const POLL_INTERVAL = 20000;
const HOUR_TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

// ============================================================
// State
// ============================================================
const state = {
  config: null,
  auth: null,
  me: null,      // { username, token, client, activities, tasks }
  partner: null, // { username, tasks }
  view: 'track',
  analyzeDate: null,   // YYYY-MM-DD local
  analyzeMode: 'day',  // 'day' | 'week' | 'month'
  pollTimer: null,
  writing: false,
  meLogsCache: {},      // { 'YYYY-MM-DD': [entries] }
  partnerLogsCache: {},
  editor: {
    open: false,
    mode: 'add',        // 'add' | 'edit'
    entry: null,        // original entry (for edit)
    date: null,         // YYYY-MM-DD
  }
};

// ============================================================
// Date / time helpers
// ============================================================
function localDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dateStrToLocalMidnight(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return localDateStr(dt);
}

function combineDateTime(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
}

function isoToTimeInput(iso) {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function dateRange(startDate, endDate) {
  const out = [];
  let cur = startDate;
  while (cur <= endDate) {
    out.push(cur);
    cur = addDays(cur, 1);
  }
  return out;
}

/**
 * Split an entry across midnight if needed.
 * Returns [{ dateStr, start(ts), end(ts) }, ...]
 */
function splitEntryByMidnight(dateStr, startTimeStr, endTimeStr) {
  if (startTimeStr === endTimeStr) return []; // zero length
  const startTs = combineDateTime(dateStr, startTimeStr);
  let endTs = combineDateTime(dateStr, endTimeStr);
  let endDateStr = dateStr;
  if (endTimeStr < startTimeStr) {
    endDateStr = addDays(dateStr, 1);
    endTs = combineDateTime(endDateStr, endTimeStr);
  }
  if (endDateStr === dateStr) {
    return [{ dateStr, start: startTs, end: endTs }];
  }
  const midnight = dateStrToLocalMidnight(endDateStr);
  return [
    { dateStr, start: startTs, end: midnight },
    { dateStr: endDateStr, start: midnight, end: endTs }
  ];
}

// ============================================================
// Activity helpers
// ============================================================
function normalizeActivities(raw) {
  const list = raw?.activities;
  if (!Array.isArray(list)) return [];
  if (list.length > 0 && typeof list[0] === 'string') {
    // Migrate old string-array format
    return list.map((name, i) => ({ name, color: ACTIVITY_PALETTE[i % ACTIVITY_PALETTE.length] }));
  }
  return list.filter(a => a && a.name).map((a, i) => ({
    name: a.name,
    color: a.color || ACTIVITY_PALETTE[i % ACTIVITY_PALETTE.length]
  }));
}

function getActivityColor(name) {
  const a = state.me.activities.find(act => act.name === name);
  return a?.color || '#cccccc';
}

function pickNewActivityColor() {
  const used = new Set(state.me.activities.map(a => a.color));
  for (const c of ACTIVITY_PALETTE) if (!used.has(c)) return c;
  return ACTIVITY_PALETTE[Math.floor(Math.random() * ACTIVITY_PALETTE.length)];
}

function isStudying(name) {
  const l = name.toLowerCase().trim();
  return STUDYING_KEYS.some(s => l === s.toLowerCase());
}

// ============================================================
// Daily log helpers
// ============================================================
async function fetchDayLog(username, dateStr) {
  try {
    const r = await state.me.client.getFile(`db/logs/${username}/${dateStr}.json`);
    return Array.isArray(r?.content) ? r.content : [];
  } catch (e) {
    console.warn(`fetchDayLog failed for ${username} ${dateStr}`, e);
    return [];
  }
}

async function saveDayLog(username, dateStr, entries) {
  await state.me.client.putFileWithRetry(
    `db/logs/${username}/${dateStr}.json`,
    entries,
    `Update log ${username} ${dateStr}`
  );
  // Update cache
  if (username === state.me.username) {
    state.meLogsCache[dateStr] = entries;
  } else {
    state.partnerLogsCache[dateStr] = entries;
  }
}

function getRunningEntry(entries) {
  return entries.find(e => !e.end) || null;
}

function effectiveEnd(entry) {
  return entry.end ? new Date(entry.end).getTime() : Date.now();
}

function hasOverlap(entries, candidate, excludeId = null) {
  const cStart = new Date(candidate.start).getTime();
  const cEnd = candidate.end ? new Date(candidate.end).getTime() : Infinity;
  return entries.some(e => {
    if (excludeId && e.id === excludeId) return false;
    const eStart = new Date(e.start).getTime();
    const eEnd = e.end ? new Date(e.end).getTime() : Infinity;
    return cStart < eEnd && eStart < cEnd;
  });
}

// ============================================================
// Login
// ============================================================
async function init() {
  try {
    const [configRes, authRes] = await Promise.all([fetch('config.json'), fetch('auth.json')]);
    if (!configRes.ok || !authRes.ok) throw new Error('missing');
    state.config = await configRes.json();
    state.auth = await authRes.json();

    const select = document.getElementById('login-user');
    for (const username of Object.keys(state.auth)) {
      const opt = document.createElement('option');
      opt.value = username;
      opt.textContent = username;
      select.appendChild(opt);
    }
  } catch (e) {
    console.error(e);
    document.getElementById('login-error').textContent = STR.loginLoadError;
  }
}

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = document.getElementById('login-error');
  const submitBtn = e.target.querySelector('button');
  errorEl.textContent = '';
  submitBtn.disabled = true;

  const username = document.getElementById('login-user').value;
  const password = document.getElementById('login-pass').value;

  try {
    const entry = state.auth[username];
    if (!entry) throw new Error('INVALID');

    const token = await decryptToken(entry, password);
    const client = new GitHubClient(state.config.owner, state.config.repo, token);

    try {
      await client.getFile('db/activities.json');
    } catch (err) {
      if (String(err.message).includes('401')) throw new Error('INVALID');
      throw err;
    }

    const partnerName = Object.keys(state.auth).find(u => u !== username);
    if (!partnerName) throw new Error('No partner configured');

    state.me = { username, token, client, activities: [], tasks: [] };
    state.partner = { username: partnerName, tasks: [] };
    state.analyzeDate = localDateStr();
    state.meLogsCache = {};
    state.partnerLogsCache = {};

    await loadInitial();
    if (state.me.activities.length === 0) {
      // Seed defaults
      state.me.activities = DEFAULT_ACTIVITY_NAMES.map((name, i) => ({
        name, color: ACTIVITY_PALETTE[i % ACTIVITY_PALETTE.length]
      }));
      await saveActivities();
    }

    document.getElementById('login-screen').hidden = true;
    document.getElementById('app-screen').hidden = false;

    startPolling();
    render();
  } catch (err) {
    console.error(err);
    errorEl.textContent = err.message === 'INVALID'
      ? STR.loginError
      : `${STR.loginFailedPrefix} ${err.message}`;
  } finally {
    submitBtn.disabled = false;
  }
});

document.getElementById('logout').addEventListener('click', () => {
  stopPolling();
  if (state.me) { state.me.token = null; state.me.client = null; }
  state.me = null;
  state.partner = null;
  state.meLogsCache = {};
  state.partnerLogsCache = {};
  document.getElementById('login-pass').value = '';
  document.getElementById('app-screen').hidden = true;
  document.getElementById('login-screen').hidden = false;
});

document.querySelectorAll('nav button[data-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.view = btn.dataset.view;
    if (state.view === 'analyze' && !state.analyzeDate) {
      state.analyzeDate = localDateStr();
    }
    if (state.view === 'analyze') ensureAnalyzeDateLoaded();
    render();
  });
});

// ============================================================
// Initial load + polling
// ============================================================
async function loadInitial() {
  const today = localDateStr();
  const [actR, myToday, partnerToday, myTskR, parTskR] = await Promise.all([
    state.me.client.getFile('db/activities.json'),
    fetchDayLog(state.me.username, today),
    fetchDayLog(state.partner.username, today),
    state.me.client.getFile(`db/tasks-${state.me.username}.json`),
    state.me.client.getFile(`db/tasks-${state.partner.username}.json`)
  ]);

  state.me.activities = normalizeActivities(actR?.content);
  state.me.tasks = myTskR?.content?.tasks || [];
  state.partner.tasks = parTskR?.content?.tasks || [];

  state.meLogsCache[today] = myToday;
  state.partnerLogsCache[today] = partnerToday;
}

async function ensureAnalyzeDateLoaded() {
  const d = state.analyzeDate || localDateStr();
  state.analyzeDate = d;
  if (!state.meLogsCache[d]) {
    const [myLog, parLog] = await Promise.all([
      fetchDayLog(state.me.username, d),
      fetchDayLog(state.partner.username, d)
    ]);
    state.meLogsCache[d] = myLog;
    state.partnerLogsCache[d] = parLog;
  }
}

function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(async () => {
    if (state.writing) return;
    try {
      const today = localDateStr();
      const [myToday, parToday] = await Promise.all([
        fetchDayLog(state.me.username, today),
        fetchDayLog(state.partner.username, today)
      ]);
      state.meLogsCache[today] = myToday;
      state.partnerLogsCache[today] = parToday;

      if (state.view === 'analyze' && state.analyzeDate && state.analyzeDate !== today) {
        const d = state.analyzeDate;
        const [myD, parD] = await Promise.all([
          fetchDayLog(state.me.username, d),
          fetchDayLog(state.partner.username, d)
        ]);
        state.meLogsCache[d] = myD;
        state.partnerLogsCache[d] = parD;
      }
      render();
    } catch (e) {
      console.warn('Poll failed', e);
    }
  }, POLL_INTERVAL);
}

function stopPolling() {
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
}

// ============================================================
// Activity mutations
// ============================================================
async function saveActivities() {
  state.writing = true;
  try {
    await state.me.client.putFileWithRetry(
      'db/activities.json',
      { activities: state.me.activities },
      'Update activities'
    );
  } finally { state.writing = false; }
}

async function switchActivity(activityName) {
  const username = state.me.username;
  const today = localDateStr();
  const now = new Date();
  const nowISO = now.toISOString();

  state.writing = true;
  try {
    const entries = [...(state.meLogsCache[today] || await fetchDayLog(username, today))];

    // Close any running entry
    const running = getRunningEntry(entries);
    if (running) running.end = nowISO;

    if (activityName !== null) {
      entries.push({
        id: crypto.randomUUID(),
        activity: activityName,
        start: nowISO,
        end: null
      });
    }

    entries.sort((a, b) => new Date(a.start) - new Date(b.start));
    await saveDayLog(username, today, entries);
  } finally { state.writing = false; }
  render();
}

async function fillGapToNow() {
  const username = state.me.username;
  const today = localDateStr();
  const entries = [...(state.meLogsCache[today] || await fetchDayLog(username, today))];

  if (getRunningEntry(entries)) {
    alert(STR.trackFillGapAlreadyTracking);
    return;
  }
  const now = Date.now();
  const todayStart = dateStrToLocalMidnight(today);
  let lastEnd = null;
  for (const e of entries) {
    if (e.end) {
      const eEnd = new Date(e.end).getTime();
      if (!lastEnd || eEnd > lastEnd) lastEnd = eEnd;
    }
  }
  const fromTs = lastEnd ? Math.max(lastEnd, todayStart) : todayStart;
  if (fromTs >= now - 60000) {
    alert(STR.trackFillGapNoGap);
    return;
  }

  const newEntry = {
    id: crypto.randomUUID(),
    activity: STR.trackDefaultStudyName,
    start: new Date(fromTs).toISOString(),
    end: null
  };

  // Validate overlap
  const candidate = { start: newEntry.start, end: new Date(now).toISOString() };
  if (hasOverlap(entries, candidate)) {
    alert(STR.editorErrorOverlap);
    return;
  }

  entries.push(newEntry);
  entries.sort((a, b) => new Date(a.start) - new Date(b.start));

  state.writing = true;
  try {
    await saveDayLog(username, today, entries);
  } finally { state.writing = false; }
  render();
}

// ============================================================
// Render dispatcher
// ============================================================
function render() {
  if (!state.me) return;

  document.querySelectorAll('nav button[data-view]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === state.view);
  });

  const viewEl = document.getElementById('view');
  switch (state.view) {
    case 'track':
      viewEl.innerHTML = renderTrack();
      attachTrackHandlers();
      break;
    case 'analyze':
      viewEl.innerHTML = renderAnalyze();
      attachAnalyzeHandlers();
      break;
    case 'tasks':
      viewEl.innerHTML = renderTasks();
      attachTasksHandlers();
      break;
    case 'scoreboard':
      viewEl.innerHTML = renderScoreboard();
      break;
  }
}

// ============================================================
// TRACK view
// ============================================================
function renderTrack() {
  const { me, partner } = state;
  const today = localDateStr();
  const myEntries = state.meLogsCache[today] || [];
  const parEntries = state.partnerLogsCache[today] || [];

  const myRunning = getRunningEntry(myEntries);
  const parRunning = getRunningEntry(parEntries);

  const myCur = myRunning
    ? `<strong>${esc(myRunning.activity)}</strong> ${STR.trackSince(formatTime(myRunning.start))}`
    : `<em>${STR.trackNotTracking}</em>`;
  const parCur = parRunning
    ? `<strong>${esc(parRunning.activity)}</strong> ${STR.trackSince(formatTime(parRunning.start))}`
    : `<em>${STR.trackNotTracking}</em>`;

  const picker = me.activities.length
    ? me.activities.map(a => `
      <button class="activity-btn ${myRunning?.activity === a.name ? 'active' : ''}"
              data-activity="${escAttr(a.name)}">
        <span class="activity-dot" style="background:${a.color}"></span>${esc(a.name)}
      </button>`).join('')
    : `<p>${STR.trackNoActivities}</p>`;

  // Fill-gap button visibility: no running entry AND there's a gap
  let showFillGap = false;
  if (!myRunning) {
    const now = Date.now();
    const todayStart = dateStrToLocalMidnight(today);
    let lastEnd = todayStart;
    for (const e of myEntries) {
      if (e.end) {
        const t = new Date(e.end).getTime();
        if (t > lastEnd) lastEnd = t;
      }
    }
    showFillGap = lastEnd < now - 60000;
  }

  const activityManager = me.activities.map((a, i) => `
    <div class="activity-row">
      <input type="color" class="activity-color" value="${a.color}" data-idx="${i}" title="رنگ">
      <input type="text" class="activity-input" value="${escAttr(a.name)}" data-idx="${i}">
      <button class="delete-activity" data-idx="${i}" title="${STR.delete}">✕</button>
    </div>`).join('');

  return `
    <div class="track-grid">
      <section class="card">
        <h2>${STR.trackMeHeading(esc(me.username))}</h2>
        <p class="current">${myCur}</p>
      </section>
      <section class="card">
        <h2>${STR.trackPartnerHeading(esc(partner.username))}</h2>
        <p class="current">${parCur}</p>
      </section>
    </div>

    <section class="card">
      <h2>${STR.trackSwitchActivity}</h2>
      <div class="activity-grid">
        ${picker}
        <button class="activity-btn stop" data-activity="__STOP__">${STR.trackStop}</button>
      </div>
      ${showFillGap ? `<button id="fill-gap-btn">${STR.trackFillGapButton(STR.trackDefaultStudyName)}</button>` : ''}
    </section>

    <section class="card">
      <h2>${STR.trackManageActivities} <span style="font-weight:400;color:#999">${STR.trackHonorNote}</span></h2>
      <div class="activity-manage">${activityManager}</div>
      <button id="add-activity">${STR.trackAddActivity}</button>
    </section>
  `;
}

function attachTrackHandlers() {
  document.querySelectorAll('.activity-btn[data-activity]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const a = btn.dataset.activity;
      try { await switchActivity(a === '__STOP__' ? null : a); }
      catch (e) { alert(STR.alertSwitchFailed(e.message)); }
    });
  });

  document.getElementById('fill-gap-btn')?.addEventListener('click', fillGapToNow);

  document.querySelectorAll('.activity-input').forEach(input => {
    input.addEventListener('blur', async () => {
      const idx = +input.dataset.idx;
      const name = input.value.trim();
      if (!name || state.me.activities[idx].name === name) return;
      if (state.me.activities.some(a => a.name === name)) {
        alert(STR.trackActivityExists);
        render(); return;
      }
      state.me.activities[idx].name = name;
      try { await saveActivities(); } catch (e) { alert(STR.alertSaveFailed(e.message)); }
      render();
    });
  });

  document.querySelectorAll('.activity-color').forEach(input => {
    input.addEventListener('change', async () => {
      const idx = +input.dataset.idx;
      state.me.activities[idx].color = input.value;
      try { await saveActivities(); } catch (e) { alert(STR.alertSaveFailed(e.message)); }
      render();
    });
  });

  document.querySelectorAll('.delete-activity').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = +btn.dataset.idx;
      if (!confirm(STR.confirmDeleteActivity(state.me.activities[idx].name))) return;
      state.me.activities.splice(idx, 1);
      try { await saveActivities(); } catch (e) { alert(STR.alertSaveFailed(e.message)); }
      render();
    });
  });

  document.getElementById('add-activity')?.addEventListener('click', async () => {
    const name = prompt(STR.trackNewActivityPrompt);
    if (!name?.trim()) return;
    if (state.me.activities.some(a => a.name === name.trim())) return alert(STR.trackActivityExists);
    state.me.activities.push({ name: name.trim(), color: pickNewActivityColor() });
    try { await saveActivities(); } catch (e) { alert(STR.alertSaveFailed(e.message)); }
    render();
  });
}

// ============================================================
// ANALYZE view
// ============================================================
function renderAnalyze() {
  const dateStr = state.analyzeDate || localDateStr();
  const mode = state.analyzeMode;

  let body = '';
  if (mode === 'day') {
    body = renderDayAnalyze(dateStr);
  } else {
    body = renderRollup(mode);
  }

  return `
    <div class="mode-selector">
      ${['day', 'week', 'month'].map(m => `
        <button data-mode="${m}" class="${mode === m ? 'active' : ''}">
          ${m === 'day' ? STR.analyzeModeDay : m === 'week' ? STR.analyzeModeWeek : STR.analyzeModeMonth}
        </button>`).join('')}
    </div>
    ${mode === 'day' ? renderDateNav(dateStr) : ''}
    ${body}
  `;
}

function renderDateNav(dateStr) {
  const iso = new Date(dateStrToLocalMidnight(dateStr)).toISOString();
  const today = localDateStr();
  return `
    <div class="date-selector">
      <button data-nav="prev" title="${STR.analyzePrevDay}">‹</button>
      <span class="date-display">${formatDateLong(iso)}</span>
      <button data-nav="next" title="${STR.analyzeNextDay}">›</button>
      <button data-nav="today">${STR.analyzeToday}</button>
    </div>
  `;
}

function renderDayAnalyze(dateStr) {
  const myEntries = state.meLogsCache[dateStr] || [];
  const parEntries = state.partnerLogsCache[dateStr] || [];

  const timeline = `
    <section class="card">
      <div class="timeline-row">
        <div class="timeline-row-label">${STR.analyzeSummaryMe(esc(state.me.username))}</div>
        ${renderTimeline(myEntries, dateStr, 'me')}
      </div>
      <div class="timeline-row" style="margin-top:1rem">
        <div class="timeline-row-label">${STR.analyzeSummaryPartner(esc(state.partner.username))}</div>
        ${renderTimeline(parEntries, dateStr, 'partner')}
      </div>
    </section>
  `;

  return timeline + renderDaySummary(myEntries, parEntries, dateStr);
}

function renderTimeline(entries, dateStr, user) {
  const dayStart = dateStrToLocalMidnight(dateStr);
  const dayEnd = dayStart + DAY_MS;
  const now = Date.now();
  const isToday = dateStr === localDateStr();
  const editable = user === 'me';

  const ticksHtml = HOUR_TICKS.map(h => {
    const pct = (h / 24) * 100;
    return `<div class="hour-tick" style="left:${pct}%"></div>`;
  }).join('');

  const labelsHtml = HOUR_TICKS.map(h => {
    const pct = (h / 24) * 100;
    let transform = 'translateX(-50%)';
    if (h === 0) transform = 'translateX(0)';
    if (h === 24) transform = 'translateX(-100%)';
    return `<span class="hour-label" style="left:${pct}%;transform:${transform}">${toFa(h)}</span>`;
  }).join('');

  const segmentsHtml = entries.map(e => {
    const s = Math.max(new Date(e.start).getTime(), dayStart);
    const end = e.end ? new Date(e.end).getTime() : now;
    const end2 = Math.min(end, dayEnd);
    if (end2 <= s) return '';

    const leftPct = ((s - dayStart) / DAY_MS) * 100;
    const widthPct = ((end2 - s) / DAY_MS) * 100;
    const color = getActivityColor(e.activity);
    const isRunning = !e.end;
    const startFmt = formatTime(e.start);
    const endFmt = e.end ? formatTime(e.end) : STR.timelineUntilNow;
    const durFmt = formatDuration(end2 - s);

    const tooltip = STR.timelineTooltip(e.activity, startFmt, endFmt, durFmt);

    return `<div class="timeline-segment ${isRunning ? 'running' : ''}"
                 data-entry-id="${e.id}"
                 style="left:${leftPct}%;width:${widthPct}%;background:${color}"
                 title="${escAttr(tooltip)}"></div>`;
  }).join('');

  let nowLine = '';
  if (isToday) {
    const nowPct = ((now - dayStart) / DAY_MS) * 100;
    if (nowPct >= 0 && nowPct <= 100) {
      nowLine = `<div class="timeline-now-line" style="left:${nowPct}%"></div>`;
    }
  }

  return `
    <div class="timeline-wrap" dir="ltr">
      <div class="timeline-labels">${labelsHtml}</div>
      <div class="timeline-bar" data-user="${user}">
        ${ticksHtml}${segmentsHtml}${nowLine}
      </div>
    </div>
  `;
}

function renderDaySummary(myEntries, parEntries, dateStr) {
  const myStats = computeDayStats(myEntries, dateStr);
  const parStats = computeDayStats(parEntries, dateStr);

  return `
    <div class="summary-grid">
      ${renderSummaryCard(STR.analyzeSummaryMe(esc(state.me.username)), myStats, dateStr)}
      ${renderSummaryCard(STR.analyzeSummaryPartner(esc(state.partner.username)), parStats, dateStr)}
    </div>
  `;
}

function renderSummaryCard(title, stats, dateStr) {
  const eff = stats.tracked > 0 ? toFa(stats.efficiency.toFixed(1)) : toFa('0.0');

  const rows = Object.entries(stats.perActivity)
    .sort((a, b) => b[1] - a[1])
    .map(([name, ms]) => {
      const pct = stats.tracked > 0 ? toFa(((ms / stats.tracked) * 100).toFixed(1)) : toFa('0.0');
      return `<tr>
        <td><span class="activity-dot" style="background:${getActivityColor(name)};margin-left:4px"></span>${esc(name)}</td>
        <td>${formatDuration(ms)}</td>
        <td>${pct}٪</td>
      </tr>`;
    }).join('');

  return `
    <div class="summary-card">
      <h3>${title}</h3>
      <div class="summary-stats">
        <div class="summary-stat">
          ${STR.analyzeTracked}
          <strong>${formatDuration(stats.tracked)}</strong>
        </div>
        <div class="summary-stat">
          ${STR.analyzeUntracked}
          <strong>${formatDuration(stats.untracked)}</strong>
        </div>
        <div class="summary-stat">
          ${STR.analyzeEfficiency}
          <strong>${eff}٪</strong>
        </div>
      </div>
      ${rows ? `
        <table class="summary-table">
          <thead>
            <tr>
              <th>${STR.analyzeActivityColumn}</th>
              <th>${STR.analyzeDurationColumn}</th>
              <th>${STR.analyzeShareColumn}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      ` : ''}
    </div>
  `;
}

function computeDayStats(entries, dateStr) {
  const dayStart = dateStrToLocalMidnight(dateStr);
  const dayEnd = dayStart + DAY_MS;
  const isToday = dateStr === localDateStr();
  let tracked = 0;
  const perActivity = {};

  for (const e of entries) {
    const s = Math.max(new Date(e.start).getTime(), dayStart);
    let end;
    if (e.end) end = new Date(e.end).getTime();
    else end = isToday ? Date.now() : dayEnd;
    const end2 = Math.min(end, dayEnd);
    const dur = end2 - s;
    if (dur <= 0) continue;
    tracked += dur;
    perActivity[e.activity] = (perActivity[e.activity] || 0) + dur;
  }

  const untracked = DAY_MS - tracked;
  const studying = Object.entries(perActivity)
    .filter(([name]) => isStudying(name))
    .reduce((s, [, ms]) => s + ms, 0);
  const efficiency = tracked > 0 ? (studying / tracked) * 100 : 0;

  return { tracked, untracked, perActivity, efficiency };
}

// ============================================================
// Rollup (week / month)
// ============================================================
function renderRollup(mode) {
  const today = localDateStr();
  let start;
  if (mode === 'week') {
    start = addDays(today, -6);
  } else {
    const d = new Date();
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    start = localDateStr(first);
  }
  const dates = dateRange(start, today);

  // Since polling only guarantees today's data, show what's cached + note
  // (a full rollup would fetch all days; we do a best-effort from cache)
  // To keep it fast, fetch all days on demand.
  return `
    <section class="card">
      <h2>${STR.analyzeRollupTitle(mode)}</h2>
      <p style="color:#666;font-size:0.9rem">در حال بارگذاری…</p>
    </section>
    <script>/* placeholder */</script>
  `;
}

// Rollup loader: after render, fetch days and re-render
async function loadAndRenderRollup(mode) {
  const today = localDateStr();
  let start;
  if (mode === 'week') start = addDays(today, -6);
  else { const d = new Date(); start = localDateStr(new Date(d.getFullYear(), d.getMonth(), 1)); }
  const dates = dateRange(start, today);

  const [myLogs, parLogs] = await Promise.all([
    Promise.all(dates.map(d => fetchDayLog(state.me.username, d))),
    Promise.all(dates.map(d => fetchDayLog(state.partner.username, d)))
  ]);

  const myStats = aggregateRange(myLogs, dates);
  const parStats = aggregateRange(parLogs, dates);

  const viewEl = document.getElementById('view');
  const modeSel = viewEl.querySelector('.mode-selector');
  const body = `
    <section class="card">
      <h2>${STR.analyzeRollupTitle(mode)}</h2>
      <div class="summary-grid">
        ${renderRollupCard(STR.analyzeSummaryMe(esc(state.me.username)), myStats, dates)}
        ${renderRollupCard(STR.analyzeSummaryPartner(esc(state.partner.username)), parStats, dates)}
      </div>
    </section>
  `;

  viewEl.innerHTML = `
    <div class="mode-selector">
      ${['day', 'week', 'month'].map(m => `
        <button data-mode="${m}" class="${mode === m ? 'active' : ''}">
          ${m === 'day' ? STR.analyzeModeDay : m === 'week' ? STR.analyzeModeWeek : STR.analyzeModeMonth}
        </button>`).join('')}
    </div>
    ${body}
  `;
  attachAnalyzeHandlers();
}

function renderRollupCard(title, stats, dates) {
  const eff = stats.totalTracked > 0 ? toFa(stats.efficiency.toFixed(1)) : toFa('0.0');
  const avg = stats.totalTracked / dates.length;
  const rows = Object.entries(stats.perActivity)
    .sort((a, b) => b[1] - a[1])
    .map(([name, ms]) => {
      const pct = stats.totalTracked > 0 ? toFa(((ms / stats.totalTracked) * 100).toFixed(1)) : toFa('0.0');
      return `<tr>
        <td><span class="activity-dot" style="background:${getActivityColor(name)};margin-left:4px"></span>${esc(name)}</td>
        <td>${formatDuration(ms)}</td>
        <td>${pct}٪</td>
      </tr>`;
    }).join('');

  return `
    <div class="summary-card">
      <h3>${title}</h3>
      <div class="summary-stats">
        <div class="summary-stat">
          ${STR.analyzeRollupTotal}
          <strong>${formatDuration(stats.totalTracked)}</strong>
        </div>
        <div class="summary-stat">
          ${STR.analyzeRollupAvgPerDay}
          <strong>${formatDuration(avg)}</strong>
        </div>
        <div class="summary-stat">
          ${STR.analyzeRollupEfficiency}
          <strong>${eff}٪</strong>
        </div>
      </div>
      ${rows ? `
        <table class="summary-table">
          <thead>
            <tr>
              <th>${STR.analyzeActivityColumn}</th>
              <th>${STR.analyzeDurationColumn}</th>
              <th>${STR.analyzeShareColumn}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      ` : ''}
    </div>
  `;
}

function aggregateRange(logsByDay, dates) {
  const perActivity = {};
  let totalTracked = 0;
  for (let i = 0; i < dates.length; i++) {
    const dateStr = dates[i];
    const entries = logsByDay[i];
    const dayStart = dateStrToLocalMidnight(dateStr);
    const dayEnd = dayStart + DAY_MS;
    const isToday = dateStr === localDateStr();
    for (const e of entries) {
      const s = Math.max(new Date(e.start).getTime(), dayStart);
      let end;
      if (e.end) end = new Date(e.end).getTime();
      else end = isToday ? Date.now() : dayEnd;
      const end2 = Math.min(end, dayEnd);
      const dur = end2 - s;
      if (dur <= 0) continue;
      totalTracked += dur;
      perActivity[e.activity] = (perActivity[e.activity] || 0) + dur;
    }
  }
  const studying = Object.entries(perActivity)
    .filter(([name]) => isStudying(name))
    .reduce((s, [, ms]) => s + ms, 0);
  const efficiency = totalTracked > 0 ? (studying / totalTracked) * 100 : 0;
  return { totalTracked, perActivity, efficiency };
}

// ============================================================
// Analyze handlers
// ============================================================
function attachAnalyzeHandlers() {
  document.querySelectorAll('.mode-selector button').forEach(btn => {
    btn.addEventListener('click', async () => {
      state.analyzeMode = btn.dataset.mode;
      if (state.analyzeMode === 'day') {
        await ensureAnalyzeDateLoaded();
        render();
      } else {
        render(); // show placeholder
        await loadAndRenderRollup(state.analyzeMode);
      }
    });
  });

  document.querySelectorAll('.date-selector button[data-nav]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const nav = btn.dataset.nav;
      if (nav === 'prev') state.analyzeDate = addDays(state.analyzeDate, -1);
      else if (nav === 'next') state.analyzeDate = addDays(state.analyzeDate, 1);
      else if (nav === 'today') state.analyzeDate = localDateStr();
      await ensureAnalyzeDateLoaded();
      render();
    });
  });

  // Attach timeline click handlers
  document.querySelectorAll('.timeline-bar').forEach(bar => {
    const user = bar.dataset.user;
    bar.addEventListener('click', async (e) => {
      if (user !== 'me') return; // only own timeline editable
      const seg = e.target.closest('.timeline-segment');
      const dateStr = state.analyzeDate;

      if (seg) {
        const entryId = seg.dataset.entryId;
        const entries = state.meLogsCache[dateStr] || [];
        const entry = entries.find(x => x.id === entryId);
        if (entry) openEntryEditor({ mode: 'edit', entry, date: dateStr });
      } else {
        // Click on empty area — add entry at that position
        const rect = bar.getBoundingClientRect();
        const pct = (e.clientX - rect.left) / rect.width;
        const minutes = Math.round((pct * 24 * 60) / 15) * 15;
        const hh = Math.floor(minutes / 60) % 24;
        const mm = minutes % 60;
        const startTime = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        openEntryEditor({ mode: 'add', date: dateStr, defaultStart: startTime });
      }
    });
  });
}

// ============================================================
// Entry editor modal
// ============================================================
function openEntryEditor({ mode, entry = null, date, defaultStart = null }) {
  state.editor = { open: true, mode, entry, date };

  const modal = document.getElementById('entry-modal');
  const title = document.getElementById('modal-title');
  const activitySel = document.getElementById('entry-activity');
  const startInput = document.getElementById('entry-start');
  const endInput = document.getElementById('entry-end');
  const splitBtn = document.getElementById('entry-split');
  const deleteBtn = document.getElementById('entry-delete');
  const errorEl = document.getElementById('entry-error');

  title.textContent = mode === 'edit' ? STR.editorTitleEdit : STR.editorTitleAdd;
  errorEl.textContent = '';

  // Populate activity picker
  activitySel.innerHTML = state.me.activities.map(a =>
    `<option value="${escAttr(a.name)}">${esc(a.name)}</option>`
  ).join('');

  if (mode === 'edit' && entry) {
    activitySel.value = entry.activity;
    startInput.value = isoToTimeInput(entry.start);
    endInput.value = entry.end ? isoToTimeInput(entry.end) : isoToTimeInput(new Date().toISOString());
    splitBtn.hidden = false;
    deleteBtn.hidden = false;
  } else {
    // add
    const now = new Date();
    const nowTime = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    startInput.value = defaultStart || nowTime;
    // default end = 30 min after start
    const [sh, sm] = (defaultStart || nowTime).split(':').map(Number);
    const totalMin = sh * 60 + sm + 30;
    const eh = Math.floor(totalMin / 60) % 24;
    const em = totalMin % 60;
    endInput.value = `${String(eh).padStart(2,'0')}:${String(em).padStart(2,'0')}`;
    splitBtn.hidden = true;
    deleteBtn.hidden = true;
  }

  modal.hidden = false;
}

function closeEntryEditor() {
  document.getElementById('entry-modal').hidden = true;
  state.editor = { open: false, mode: 'add', entry: null, date: null };
}

function showEditorError(msg) {
  document.getElementById('entry-error').textContent = msg;
}

async function saveEntryEditor() {
  const { mode, entry, date } = state.editor;
  const activity = document.getElementById('entry-activity').value;
  const startStr = document.getElementById('entry-start').value;
  const endStr = document.getElementById('entry-end').value;

  if (!activity || !startStr || !endStr) {
    showEditorError(STR.editorErrorMissing);
    return;
  }
  if (startStr === endStr) {
    showEditorError(STR.editorErrorZeroLength);
    return;
  }

  const segments = splitEntryByMidnight(date, startStr, endStr);
  if (segments.length === 0) {
    showEditorError(STR.editorErrorZeroLength);
    return;
  }

  // Fetch all affected days
  const affectedDays = new Set(segments.map(s => s.dateStr));
  const entriesByDay = {};
  for (const d of affectedDays) {
    entriesByDay[d] = [...(await fetchDayLog(state.me.username, d))];
  }

  // Remove original entry from its day (if edit mode)
  if (mode === 'edit' && entry) {
    const origDay = localDateStr(new Date(entry.start));
    if (entriesByDay[origDay]) {
      entriesByDay[origDay] = entriesByDay[origDay].filter(e => e.id !== entry.id);
    }
  }

  // Build new entries and validate overlap
  const newEntries = segments.map(seg => ({
    id: (mode === 'edit' && segments.length === 1 && entry) ? entry.id : crypto.randomUUID(),
    activity,
    start: new Date(seg.start).toISOString(),
    end: new Date(seg.end).toISOString()
  }));

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const cand = newEntries[i];
    const dayEntries = entriesByDay[seg.dateStr] || [];
    if (hasOverlap(dayEntries, cand)) {
      showEditorError(STR.editorErrorOverlap);
      return;
    }
  }

  // Apply: add new entries to their days
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    entriesByDay[seg.dateStr].push(newEntries[i]);
  }

  // Sort and save
  state.writing = true;
  try {
    for (const d of affectedDays) {
      entriesByDay[d].sort((a, b) => new Date(a.start) - new Date(b.start));
      await saveDayLog(state.me.username, d, entriesByDay[d]);
    }
  } catch (e) {
    showEditorError(STR.editorErrorSave + ': ' + e.message);
    return;
  } finally {
    state.writing = false;
  }

  closeEntryEditor();
  render();
}

async function deleteEditorEntry() {
  const { entry, date } = state.editor;
  if (!entry) return;
  if (!confirm(STR.editorConfirmDelete)) return;

  const origDay = localDateStr(new Date(entry.start));
  const entries = [...(await fetchDayLog(state.me.username, origDay))];
  const filtered = entries.filter(e => e.id !== entry.id);

  state.writing = true;
  try {
    await saveDayLog(state.me.username, origDay, filtered);
  } catch (e) {
    showEditorError(STR.editorErrorSave + ': ' + e.message);
    return;
  } finally {
    state.writing = false;
  }

  closeEntryEditor();
  render();
}

async function splitEditorEntry() {
  const { mode, entry, date } = state.editor;
  if (mode !== 'edit' || !entry) return;

  const startStr = document.getElementById('entry-start').value;
  const endStr = document.getElementById('entry-end').value;

  const input = prompt(STR.editorSplitPrompt);
  if (!input) return;
  const m = input.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) { showEditorError(STR.editorSplitInvalidFormat); return; }
  const splitTimeStr = `${m[1].padStart(2,'0')}:${m[2]}`;

  const startTs = combineDateTime(date, startStr);
  let endTs = combineDateTime(date, endStr);
  if (endStr < startStr) endTs = combineDateTime(addDays(date, 1), endStr);
  let splitTs = combineDateTime(date, splitTimeStr);
  if (splitTimeStr <= startStr) splitTs = combineDateTime(addDays(date, 1), splitTimeStr);

  if (splitTs <= startTs || splitTs >= endTs) {
    showEditorError(STR.editorSplitInvalid);
    return;
  }

  const activity = document.getElementById('entry-activity').value;

  // Fetch the day's entries
  const dayLog = [...(await fetchDayLog(state.me.username, date))];
  const filtered = dayLog.filter(e => e.id !== entry.id);

  const entry1 = {
    id: crypto.randomUUID(),
    activity,
    start: new Date(startTs).toISOString(),
    end: new Date(splitTs).toISOString()
  };
  const entry2 = {
    id: crypto.randomUUID(),
    activity,
    start: new Date(splitTs).toISOString(),
    end: new Date(endTs).toISOString()
  };
  filtered.push(entry1, entry2);
  filtered.sort((a, b) => new Date(a.start) - new Date(b.start));

  state.writing = true;
  try {
    await saveDayLog(state.me.username, date, filtered);
  } catch (e) {
    showEditorError(STR.editorErrorSave + ': ' + e.message);
    return;
  } finally {
    state.writing = false;
  }

  closeEntryEditor();
  render();
}

// Modal event bindings
document.getElementById('entry-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveEntryEditor();
});
document.getElementById('entry-cancel').addEventListener('click', closeEntryEditor);
document.getElementById('entry-delete').addEventListener('click', deleteEditorEntry);
document.getElementById('entry-split').addEventListener('click', splitEditorEntry);
document.querySelector('#entry-modal .modal-backdrop').addEventListener('click', closeEntryEditor);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.editor.open) closeEntryEditor();
});

// ============================================================
// TASKS view
// ============================================================
function renderTasks() {
  const mine = state.me.tasks;
  const theirs = state.partner.tasks;

  const myList = mine.length
    ? mine.map(t => `
      <li class="${t.done ? 'done' : ''}">
        <input type="checkbox" ${t.done ? 'checked' : ''} data-task-id="${t.id}">
        <span class="task-title">${esc(t.title)}</span>
        <span class="task-points">${toFa(t.points || 0)} ${STR.tasksPointsLabel}</span>
        <button class="delete-task" data-task-id="${t.id}" title="${STR.delete}">✕</button>
      </li>`).join('')
    : `<li style="color:#999">${STR.tasksNoTasks}</li>`;

  const theirList = theirs.length
    ? theirs.map(t => `
      <li class="${t.done ? 'done' : ''}">
        <input type="checkbox" ${t.done ? 'checked' : ''} disabled>
        <span class="task-title">${esc(t.title)}</span>
        <span class="task-points">${toFa(t.points || 0)} ${STR.tasksPointsLabel}</span>
      </li>`).join('')
    : `<li style="color:#999">${STR.tasksNoTasks}</li>`;

  return `
    <section class="card">
      <h2>${STR.tasksMyTasks(esc(state.me.username))}</h2>
      <form id="add-task-form">
        <input id="task-title" placeholder="${STR.tasksAddTitlePlaceholder}" required>
        <input id="task-points" type="number" placeholder="${STR.tasksAddPointsPlaceholder}" value="1" min="0" style="width:90px">
        <button type="submit">${STR.tasksAddButton}</button>
      </form>
      <ul class="task-list">${myList}</ul>
    </section>

    <section class="card">
      <h2>${STR.tasksPartnerTasks(esc(state.partner.username))}
        <span style="font-weight:400;color:#999">${STR.tasksReadOnly}</span></h2>
      <ul class="task-list">${theirList}</ul>
    </section>
  `;
}

async function saveTasks() {
  state.writing = true;
  try {
    await state.me.client.putFileWithRetry(
      `db/tasks-${state.me.username}.json`,
      { tasks: state.me.tasks },
      'Update tasks'
    );
  } finally { state.writing = false; }
}

function attachTasksHandlers() {
  document.getElementById('add-task-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('task-title').value.trim();
    const points = parseInt(document.getElementById('task-points').value, 10) || 0;
    if (!title) return;
    state.me.tasks.push({
      id: crypto.randomUUID(),
      title, points, done: false,
      createdAt: new Date().toISOString(),
      completedAt: null
    });
    try { await saveTasks(); } catch (err) { alert(STR.alertSaveFailed(err.message)); }
    render();
  });

  document.querySelectorAll('.task-list input[type="checkbox"]:not([disabled])')
    .forEach(cb => cb.addEventListener('change', async () => {
      const t = state.me.tasks.find(x => x.id === cb.dataset.taskId);
      if (!t) return;
      t.done = cb.checked;
      t.completedAt = cb.checked ? new Date().toISOString() : null;
      try { await saveTasks(); } catch (e) { alert(STR.alertSaveFailed(e.message)); }
      render();
    }));

  document.querySelectorAll('.delete-task').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(STR.tasksConfirmDelete)) return;
      state.me.tasks = state.me.tasks.filter(t => t.id !== btn.dataset.taskId);
      try { await saveTasks(); } catch (e) { alert(STR.alertSaveFailed(e.message)); }
      render();
    });
  });
}

// ============================================================
// SCOREBOARD view
// ============================================================
function renderScoreboard() {
  const labels = STR.scoreboardRanges;
  const rows = ['day', 'week', 'month', 'all'].map(r => {
    const [start, end] = rangeBounds(r);
    return `<tr>
      <td>${labels[r]}</td>
      <td>${toFa(pointsInRange(state.me.tasks, start, end))}</td>
      <td>${toFa(pointsInRange(state.partner.tasks, start, end))}</td>
    </tr>`;
  }).join('');

  return `
    <section class="card">
      <h2>${STR.scoreboardTitle}</h2>
      <table>
        <thead>
          <tr>
            <th>${STR.scoreboardRange}</th>
            <th><bdi>${esc(state.me.username)}</bdi></th>
            <th><bdi>${esc(state.partner.username)}</bdi></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p style="color:#999;font-size:0.85rem;margin-top:1rem">
        ${STR.scoreboardPointsNote}
      </p>
    </section>
  `;
}

function rangeBounds(range) {
  const now = Date.now();
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const todayStart = d.getTime();
  switch (range) {
    case 'day': return [todayStart, now];
    case 'week': {
      const ws = new Date(d);
      const day = ws.getDay();
      ws.setDate(ws.getDate() - (day === 0 ? 6 : day - 1));
      return [ws.getTime(), now];
    }
    case 'month': {
      const ms = new Date(d);
      ms.setDate(1);
      return [ms.getTime(), now];
    }
    case 'all': return [0, now];
  }
  return [0, now];
}

function pointsInRange(tasks, start, end) {
  return tasks
    .filter(t => t.done && t.completedAt)
    .filter(t => {
      const ts = new Date(t.completedAt).getTime();
      return ts >= start && ts <= end;
    })
    .reduce((s, t) => s + (t.points || 0), 0);
}

// ============================================================
// Helpers
// ============================================================
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escAttr(s) { return esc(s).replace(/`/g, '&#96;'); }

// ============================================================
init();
