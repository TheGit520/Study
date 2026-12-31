import { decryptToken } from './crypto.js';
import { GitHubClient } from './github.js';
import {
  STR, toFa, formatTime, formatDuration, formatDateStr, formatRelativeTime
} from './strings.js';
import { renderDayBar, localMinutes, nowMinutes } from './timeline.js';
import { setupInstallButton } from './install.js';

const DAY_MINUTES = 1440;
const STUDYING_KEYS = ['درس', 'کلاس', 'آزمون'];
const PRESENCE_FRESH_MS = 75 * 1000;      // online if lastSeen within this window
const HEARTBEAT_INTERVAL_MS = 25 * 1000;  // heartbeat write throttle
const LIVE_UI_TICK_MS = 1000;             // update running timers

function isStudyingActivity(activityName) {
  return STUDYING_KEYS.includes(activityName);
}

const COLOR_PALETTE = [
  '#6366f1', // indigo
  '#10b981', // emerald
  '#f97316', // orange
  '#4a9eff', // blue
  '#92400e', // brown
  '#ec4899', // pink
  '#ef4444', // red
  '#1e40af', // navy
  '#06b6d4', // cyan
  '#84cc16', // lime
  '#14b8a6', // teal
  '#e879f9', // fuchsia
  '#f59e0b', // amber
  '#065f46', // forest
  '#7c3aed', // violet
];

const DEFAULT_ACTIVITIES = [
  { name: 'مطالعه', color: '#4a9eff' },
  { name: 'غذا', color: '#f59e0b' },
  { name: 'حمام', color: '#06b6d4' },
  { name: 'خرید', color: '#7c3aed' },
  { name: 'خواب', color: '#8b5cf6' },
  { name: 'گوشی', color: '#ec4899' },
  { name: 'رفت‌وآمد', color: '#14b8a6' },
  { name: 'کلاس', color: '#f97316' }
];

function initialLiveState() {
  return {
    myLastSeen: null,
    partnerLastSeen: null,
    partnerLive: false,
    heartbeatTimer: null,
    uiTimer: null,
    heartbeatBusy: false,
    lastHeartbeatWrite: 0,
    bothStudyingSince: null,
    writeChain: Promise.resolve()
  };
}

const state = {
  config: null,
  auth: null,
  me: null,
  partner: null,
  view: 'track',
  analyzeRange: 'day',
  viewDate: localDateStr(new Date()),
  pollTimer: null,
  writing: false,
  editor: null,
  live: initialLiveState(),
  dayCache: new Map() // `${username}/${dateStr}` → { entries, sha }
};

// ============================================================
// Session persistence (auto-login)
// ============================================================
const SESSION_KEY = 'study.session';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function saveSession(username, token) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      username, token, savedAt: Date.now()
    }));
  } catch { /* private mode / storage full — ignore */ }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s?.username || !s?.token) return null;
    if (s.savedAt && Date.now() - s.savedAt > SESSION_MAX_AGE_MS) return null;
    return s;
  } catch { return null; }
}

function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
}

// ============================================================
// Small helpers
// ============================================================
function localDateStr(dateOrIso) {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return localDateStr(new Date(y, m - 1, d + deltaDays));
}

function toLocalDatetime(iso) {
  const d = new Date(iso);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function floorToMinuteIso(iso) {
  const d = new Date(iso);
  d.setSeconds(0, 0);
  return d.toISOString();
}

function normalizeEntry(e) {
  return {
    ...e,
    start: floorToMinuteIso(e.start),
    end: e.end ? floorToMinuteIso(e.end) : null
  };
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escAttr(s) { return esc(s).replace(/`/g, '&#96;'); }

function migrateActivities(raw) {
  if (!raw?.activities || !Array.isArray(raw.activities)) return [];
  return raw.activities.map((a, i) => {
    if (typeof a === 'string') {
      return { name: a, color: COLOR_PALETTE[i % COLOR_PALETTE.length] };
    }
    return { name: a.name, color: a.color || COLOR_PALETTE[i % COLOR_PALETTE.length] };
  });
}

function nextColor() {
  const used = new Set(state.me.activities.map(a => a.color));
  return COLOR_PALETTE.find(c => !used.has(c)) || COLOR_PALETTE[0];
}

function getColor(name) {
  return state.me.activities.find(a => a.name === name)?.color || '#9ca3af';
}

function activityNames() {
  return state.me.activities.map(a => a.name);
}

function colorsMap() {
  const m = {};
  for (const a of state.me.activities) m[a.name] = a.color;
  return m;
}

// ============================================================
// Day cache (per-user, per-day entries)
// ============================================================
async function fetchDay(username, dateStr, { fresh = false } = {}) {
  const key = `${username}/${dateStr}`;
  if (!fresh && state.dayCache.has(key)) return state.dayCache.get(key).entries;

  const path = `db/logs/${username}/${dateStr}.json`;
  const r = await state.me.client.getFile(path);
  const raw = Array.isArray(r?.content) ? r.content : [];
  const entries = raw.map(normalizeEntry);
  state.dayCache.set(key, { entries, sha: r?.sha });
  return entries;
}

function cacheGet(username, dateStr) {
  return state.dayCache.get(`${username}/${dateStr}`)?.entries || null;
}

async function saveDay(username, dateStr, entries) {
  const path = `db/logs/${username}/${dateStr}.json`;
  await state.me.client.putFileWithRetry(path, entries, `Update ${username} ${dateStr}`);
  state.dayCache.set(`${username}/${dateStr}`, { entries });
  return entries;
}

async function ensureDayLoaded(dateStr, { fresh = false } = {}) {
  await Promise.all([
    fetchDay(state.me.username, dateStr, { fresh }),
    fetchDay(state.partner.username, dateStr, { fresh })
  ]);
}

function getCurrentEntry(username, dateStr = localDateStr(new Date())) {
  const entries = cacheGet(username, dateStr) || [];
  return entries.find(e => e.end === null) || null;
}

// ============================================================
// Midnight rollover — continue open entries into the new day
// ============================================================
async function rolloverOpenEntries() {
  const today = localDateStr(new Date());
  const yesterday = shiftDate(today, -1);

  for (const user of [state.me, state.partner]) {
    const username = user.username;

    // If today already has an open entry, the user is actively tracking — skip
    const todayEntries = cacheGet(username, today) || [];
    if (todayEntries.some(e => e.end === null)) continue;

    // Check yesterday for open entries
    const yesterdayEntries = await fetchDay(username, yesterday, { fresh: true });
    const openYesterday = yesterdayEntries.filter(e => e.end === null);
    if (openYesterday.length === 0) continue;

    // Close yesterday's open entries at 23:59
    const [y, m, d] = yesterday.split('-').map(Number);
    const endOfYesterday = new Date(y, m - 1, d, 23, 59, 0, 0).toISOString();
    const closedYesterday = yesterdayEntries.map(e =>
      e.end === null ? { ...e, end: endOfYesterday } : e
    );

    // Continue them in today from 00:00
    const [ty, tm, td] = today.split('-').map(Number);
    const startOfToday = new Date(ty, tm - 1, td, 0, 0, 0, 0).toISOString();
    const continued = openYesterday.map(e => ({
      id: crypto.randomUUID(),
      activity: e.activity,
      start: startOfToday,
      end: null
    }));

    await saveDay(username, yesterday, closedYesterday);
    await saveDay(username, today, [...todayEntries, ...continued]);
  }
}

// ============================================================
// Live presence (heartbeat + partner read)
// ============================================================
function presencePath(username) {
  return `db/presence/${username}.json`;
}

function isLiveActive() {
  return !!state.me?.client && state.view === 'live' && !document.hidden;
}

function isPresenceOnline(lastSeen, liveFlag, now = Date.now()) {
  if (!lastSeen) return false;
  if (liveFlag === false) return false;
  const t = new Date(lastSeen).getTime();
  if (!Number.isFinite(t)) return false;
  return now - t <= PRESENCE_FRESH_MS;
}

function writePresenceQueued(live) {
  if (!state.me?.client || !state.me.username) return Promise.resolve();

  const username = state.me.username;
  const iso = new Date().toISOString();

  const run = async () => {
    if (!state.me?.client) return;
    await state.me.client.putFileWithRetry(
      presencePath(username),
      { lastSeen: iso, live: !!live },
      `Presence ${username}`
    );
    if (state.me?.username === username) {
      state.live.myLastSeen = iso;
    }
  };

  state.live.writeChain = (state.live.writeChain || Promise.resolve())
    .catch(() => {})
    .then(run);

  return state.live.writeChain;
}

async function heartbeat({ force = false } = {}) {
  if (!isLiveActive()) return;
  if (state.live.heartbeatBusy) return;

  const now = Date.now();
  if (!force && now - state.live.lastHeartbeatWrite < HEARTBEAT_INTERVAL_MS - 2000) {
    return;
  }

  state.live.heartbeatBusy = true;
  try {
    await writePresenceQueued(true);
    state.live.lastHeartbeatWrite = Date.now();
  } catch (e) {
    console.warn('Presence heartbeat failed', e);
  } finally {
    state.live.heartbeatBusy = false;
  }
}

function stopLiveTimers() {
  if (state.live.heartbeatTimer) {
    clearInterval(state.live.heartbeatTimer);
    state.live.heartbeatTimer = null;
  }
  if (state.live.uiTimer) {
    clearInterval(state.live.uiTimer);
    state.live.uiTimer = null;
  }
}

async function startLivePresence() {
  if (!state.me?.client) return;

  stopLiveTimers();
  await heartbeat({ force: true });

  if (!isLiveActive()) return;

  state.live.heartbeatTimer = setInterval(() => {
    if (!isLiveActive()) {
      stopLiveTimers();
      return;
    }
    heartbeat();
  }, HEARTBEAT_INTERVAL_MS);

  state.live.uiTimer = setInterval(updateLiveTimers, LIVE_UI_TICK_MS);
}

async function stopLivePresence({ writeOffline = false } = {}) {
  stopLiveTimers();
  state.live.bothStudyingSince = null;

  if (writeOffline && state.me?.client && state.me?.token) {
    try {
      await writePresenceQueued(false);
    } catch (e) {
      console.warn('Presence offline write failed', e);
    }
  }
}

async function refreshPartnerPresence() {
  if (!state.me?.client || !state.partner) return;

  try {
    const r = await state.me.client.getFile(presencePath(state.partner.username));
    const c = r?.content;
    state.live.partnerLastSeen = c?.lastSeen || null;
    state.live.partnerLive = !!c?.live;
  } catch (e) {
    console.warn('Presence read failed', e);
  }
}

function updateLiveTimers() {
  if (!state.me || state.view !== 'live') return;

  const now = Date.now();

  document.querySelectorAll('[data-live-elapsed]').forEach(el => {
    const start = el.dataset.liveElapsed;
    if (!start) return;
    const ms = now - new Date(start).getTime();
    el.textContent = formatDuration(Math.max(0, ms));
  });

  document.querySelectorAll('[data-live-shared-since]').forEach(el => {
    const since = Number(el.dataset.liveSharedSince);
    if (!since) return;
    el.textContent = formatDuration(Math.max(0, now - since));
  });
}

// ============================================================
// Validation
// ============================================================
function effectiveEndMs(e) {
  return e.end ? new Date(e.end).getTime() : Date.now();
}

function validateEntry(candidate, othersInDay) {
  if (!candidate.activity) throw new Error(STR.editorErrorNoActivity);
  if (!candidate.start) throw new Error(STR.editorErrorNoStart);

  const sMs = new Date(candidate.start).getTime();
  const eMs = candidate.end ? new Date(candidate.end).getTime() : null;

  if (eMs !== null) {
    if (eMs <= sMs) throw new Error(STR.editorErrorEndBeforeStart);
    if (localDateStr(candidate.start) !== localDateStr(candidate.end)) {
      throw new Error(STR.editorErrorCrossDay);
    }
  }

  for (const o of othersInDay) {
    if (o.id === candidate.id) continue;
    const os = new Date(o.start).getTime();
    const oe = effectiveEndMs(o);
    const cs = sMs;
    const ce = eMs !== null ? eMs : Date.now();
    if (cs < oe && ce > os) {
      throw new Error(
        STR.editorErrorOverlap(o.activity, formatTime(o.start), o.end ? formatTime(o.end) : 'الان')
      );
    }
  }
}

// ============================================================
// Init
// ============================================================
async function init() {
  try {
    const [configRes, authRes] = await Promise.all([
      fetch('config.json'), fetch('auth.json')
    ]);
    if (!configRes.ok || !authRes.ok) throw new Error('missing');
    state.config = await configRes.json();
    state.auth = await authRes.json();

    const select = document.getElementById('login-user');
    for (const username of Object.keys(state.auth)) {
      const opt = document.createElement('option');
      opt.value = username;
      opt.textContent = username;
      opt.selected = true;
      select.appendChild(opt);
    }
  } catch (e) {
    console.error(e);
    document.getElementById('login-error').textContent = STR.loginLoadError;
    return;
  }

  // Auto-login: reuse the saved token if it's still valid
  const session = loadSession();
  if (!session) return;

  if (!state.auth[session.username]) {
    clearSession();
    return;
  }

  const submitBtn = document.querySelector('#login-form button');
  if (submitBtn) submitBtn.disabled = true;
  try {
    await enterApp(session.username, session.token);
  } catch (err) {
    console.warn('Auto-login failed', err);
    clearSession();                        // fall back to the login screen
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ============================================================
// Enter the app (shared by password login + auto-login)
// ============================================================
async function enterApp(username, token) {
  const client = new GitHubClient(state.config.owner, state.config.repo, token);

  // Token sanity check: try reading activities.json (creates if missing)
  const actRaw = await client.getFile('db/activities.json').catch(err => {
    if (String(err.message).includes('401')) throw new Error('INVALID');
    throw err;
  });

  const partnerName = Object.keys(state.auth).find(u => u !== username);
  if (!partnerName) throw new Error('No partner configured');

  state.me = {
    username, token, client,
    activities: migrateActivities(actRaw?.content),
    tasks: []
  };
  state.partner = { username: partnerName, tasks: [] };
  state.dayCache = new Map();

    state.live = initialLiveState();
    state.view = 'track';

  if (state.me.activities.length === 0) {
    state.me.activities = [...DEFAULT_ACTIVITIES];
    await saveActivities();
  }

  const today = localDateStr(new Date());
  state.viewDate = today;
  await Promise.all([
    ensureDayLoaded(today, { fresh: true }),
    loadTasks()
  ]);
  
  await rolloverOpenEntries();          // <-- add this
  
  document.getElementById('login-screen').hidden = true;
  document.getElementById('app-screen').hidden = false;
  
  startPolling();
  render();
}

// ============================================================
// Login / logout
// ============================================================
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
    await enterApp(username, token);
    saveSession(username, token);          // remember for next visit
  } catch (err) {
    console.error(err);
    errorEl.textContent = err.message === 'INVALID'
      ? STR.loginError
      : `${STR.loginFailedPrefix} ${err.message}`;
  } finally {
    submitBtn.disabled = false;
  }
});

document.getElementById('logout').addEventListener('click', async () => {
  stopPolling();
  await stopLivePresence({ writeOffline: true });

  clearSession();

  if (state.me) {
    state.me.token = null;
    state.me.client = null;
  }

  state.me = null;
  state.partner = null;
  state.dayCache = new Map();
  state.live = initialLiveState();
  state.view = 'track';

  document.getElementById('login-pass').value = '';
  document.getElementById('app-screen').hidden = true;
  document.getElementById('login-screen').hidden = false;

  closeEditor();
});

document.querySelectorAll('nav button[data-view]').forEach(btn => {
  btn.addEventListener('click', async () => {
    const newView = btn.dataset.view;
    const wasLive = state.view === 'live';
    const willLive = newView === 'live';

    state.view = newView;

    if (wasLive && !willLive) {
      await stopLivePresence({ writeOffline: true });
    }

    if (willLive) {
      await ensureDayLoaded(localDateStr(new Date()));
      await refreshPartnerPresence();
      await startLivePresence();
    }

    render();
  });
});

// ============================================================
// Tasks load (kept as before)
// ============================================================
async function loadTasks() {
  const { client, username } = state.me;
  const partnerName = state.partner.username;

  const [myT, parT] = await Promise.all([
    client.getFile(`db/tasks-${username}.json`),
    client.getFile(`db/tasks-${partnerName}.json`)
  ]);
  state.me.tasks = myT?.content?.tasks || [];
  state.partner.tasks = parT?.content?.tasks || [];
}

async function saveTasks() {
  state.writing = true;
  try {
    await state.me.client.putFileWithRetry(
      `db/tasks-${state.me.username}.json`,
      { tasks: state.me.tasks }, 'Update tasks'
    );
  } finally { state.writing = false; }
}

// ============================================================
// Activities CRUD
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

// ============================================================
// Live tracking
// ============================================================
async function switchActivity(activityName) {
  const today = localDateStr(new Date());
  const yesterday = shiftDate(today, -1);
  const now = floorToMinuteIso(new Date().toISOString());
  state.writing = true;

  try {
    const entries = await fetchDay(state.me.username, today, { fresh: true });
    const updated = entries.map(e => e.end === null ? { ...e, end: now } : e);

    if (activityName) {
      updated.push({
        id: crypto.randomUUID(),
        activity: activityName,
        start: now,
        end: null
      });
    }

    await saveDay(state.me.username, today, updated);

    // Safety net: close any open entries left in yesterday's file
    const yesterdayEntries = await fetchDay(state.me.username, yesterday, { fresh: true });
    if (yesterdayEntries.some(e => e.end === null)) {
      const [y, m, d] = yesterday.split('-').map(Number);
      const endOfYesterday = new Date(y, m - 1, d, 23, 59, 0, 0).toISOString();
      await saveDay(
        state.me.username,
        yesterday,
        yesterdayEntries.map(e => e.end === null ? { ...e, end: endOfYesterday } : e)
      );
    }
  } finally {
    state.writing = false;
  }

  render();
}

// ============================================================
// Polling
// ============================================================
function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(async () => {
    if (state.editor || state.writing) return;
    try {
      const today = localDateStr(new Date());
      await ensureDayLoaded(today, { fresh: true });
      await rolloverOpenEntries();
      await loadTasks();
      if (state.view === 'live') {
        await refreshPartnerPresence();
      }
      render();
    } catch (e) {
      console.warn('Poll failed', e);
    }
  }, 20000);
}

function stopPolling() {
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
}

// ============================================================
// Rendering dispatcher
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
      attachTooltips();
      break;
    case 'live':
      viewEl.innerHTML = renderLive();
      updateLiveTimers();
      break;
    case 'tasks':
      viewEl.innerHTML = renderTasks();
      attachTasksHandlers();
      break;
  }
}

// ============================================================
// Track view
// ============================================================
function renderTrack() {
  const { me, partner } = state;
  const today = localDateStr(new Date());
  const myCurrent = getCurrentEntry(me.username, today);
  const partnerCurrent = getCurrentEntry(partner.username, today);

  const myLine = myCurrent
    ? `<strong>${esc(myCurrent.activity)}</strong> — ${STR.trackSince(formatTime(myCurrent.start))}`
    : `<em>${STR.trackNotTracking}</em>`;
  const partnerLine = partnerCurrent
    ? `<strong>${esc(partnerCurrent.activity)}</strong> — ${STR.trackSince(formatTime(partnerCurrent.start))}`
    : `<em>${STR.trackNotTracking}</em>`;

  const picker = me.activities.length
    ? me.activities.map(a => `
        <button class="activity-btn ${myCurrent?.activity === a.name ? 'active' : ''}"
                data-activity="${escAttr(a.name)}">${esc(a.name)}</button>`).join('')
    : `<p>${STR.trackNoActivities}</p>`;

  return `
    <div class="track-grid">
      <section class="card">
        <h2>${STR.trackMeHeading(esc(me.username))}</h2>
        <p class="current">${myLine}</p>
      </section>
      <section class="card">
        <h2>${STR.trackPartnerHeading(esc(partner.username))}</h2>
        <p class="current">${partnerLine}</p>
      </section>
    </div>

    <section class="card">
      <h2>${STR.trackSwitchActivity}</h2>
      <div class="activity-grid">
        ${picker}
        <button class="activity-btn stop" data-activity="__STOP__">${STR.trackStop}</button>
      </div>
    </section>

    <section class="card">
      <h2>${STR.trackManageActivities} <span style="font-weight:400;color:#999">${STR.trackHonorNote}</span></h2>
      <div class="activity-manage">
        ${me.activities.map((a, i) => `
          <div class="activity-row">
            <span class="color-swatch" style="background:${a.color}"></span>
            <input type="text" class="activity-input" value="${escAttr(a.name)}" data-idx="${i}">
            <button class="delete-activity" data-idx="${i}" title="${STR.delete}">✕</button>
          </div>`).join('')}
        <button id="add-activity">${STR.trackAddActivity}</button>
      </div>
    </section>
  `;
}

function attachTrackHandlers() {
  document.querySelectorAll('.activity-btn[data-activity]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const a = btn.dataset.activity;
      try {
        await switchActivity(a === '__STOP__' ? null : a);
      } catch (e) { alert(STR.alertSwitchFailed(e.message)); }
    });
  });

  document.getElementById('add-entry-btn')?.addEventListener('click', () => {
    const today = localDateStr(new Date());
    const entries = cacheGet(state.me.username, today) || [];
    const lastEndMs = entries.reduce((max, e) => {
      const t = e.end ? new Date(e.end).getTime() : new Date(e.start).getTime();
      return Math.max(max, t);
    }, 0);
    const now = Date.now();
    const startDefault = lastEndMs > 0
      ? Math.min(lastEndMs, now - 60000)
      : now - 30 * 60000;

    openEditor({
      mode: 'new',
      dateStr: today,
      defaults: {
        start: new Date(startDefault).toISOString(),
        end: new Date(now).toISOString()
      }
    });
  });

  document.getElementById('open-timeline-btn')?.addEventListener('click', async () => {
    state.view = 'analyze';
    state.analyzeRange = 'day';
    state.viewDate = localDateStr(new Date());
    await ensureDayLoaded(state.viewDate);
    render();
  });

  document.querySelectorAll('.activity-input').forEach(input => {
    input.addEventListener('blur', async () => {
      const idx = +input.dataset.idx;
      const newName = input.value.trim();
      const oldName = state.me.activities[idx].name;
      if (!newName || newName === oldName) return;
      if (activityNames().includes(newName)) {
        alert(STR.trackActivityExists);
        input.value = oldName;
        return;
      }
      // Rename also in any cached logs would require touching every day file (skip for simplicity).
      state.me.activities[idx] = { ...state.me.activities[idx], name: newName };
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
    if (activityNames().includes(name.trim())) return alert(STR.trackActivityExists);
    state.me.activities.push({ name: name.trim(), color: nextColor() });
    try { await saveActivities(); } catch (e) { alert(STR.alertSaveFailed(e.message)); }
    render();
  });
}

// ============================================================
// Live view
// ============================================================
function renderLive() {
  const today = localDateStr(new Date());
  const now = Date.now();

  const myCurrent = getCurrentEntry(state.me.username, today);
  const partnerCurrent = getCurrentEntry(state.partner.username, today);

  const myOnline = isLiveActive() && isPresenceOnline(state.live.myLastSeen, true, now);
  const partnerOnline = isPresenceOnline(
    state.live.partnerLastSeen,
    state.live.partnerLive,
    now
  );

  const bothOnline = myOnline && partnerOnline;
  const myStudying = myOnline && !!myCurrent && isStudyingActivity(myCurrent.activity);
  const partnerStudying = partnerOnline && !!partnerCurrent && isStudyingActivity(partnerCurrent.activity);
  const bothStudying = bothOnline && myStudying && partnerStudying;

  if (bothStudying) {
    if (!state.live.bothStudyingSince) state.live.bothStudyingSince = now;
  } else {
    state.live.bothStudyingSince = null;
  }

  let bannerClass, bannerTitle, bannerDesc;

  if (bothOnline) {
    if (bothStudying) {
      bannerClass = 'both-working';
      bannerTitle = STR.liveBannerBothWorkingTitle;
      bannerDesc = STR.liveBannerBothWorkingDesc;
    } else {
      bannerClass = 'both-online';
      bannerTitle = STR.liveBannerChooseStudyTitle;
      bannerDesc = STR.liveBannerChooseStudyDesc;
    }
  } else if (myOnline) {
    bannerClass = 'only-me';
    bannerTitle = STR.liveBannerOnlyMeTitle;
    bannerDesc = STR.liveBannerOnlyMeDesc;
  } else if (partnerOnline) {
    bannerClass = 'only-partner';
    bannerTitle = STR.liveBannerOnlyPartnerTitle;
    bannerDesc = STR.liveBannerOnlyPartnerDesc;
  } else {
    bannerClass = 'nobody';
    bannerTitle = STR.liveBannerNobodyTitle;
    bannerDesc = STR.liveBannerNobodyDesc;
  }

  const sharedTimer = bothStudying && state.live.bothStudyingSince
    ? `<div class="live-shared-timer">
         ${STR.liveSharedTimerLabel}:
         <span data-live-shared-since="${state.live.bothStudyingSince}">
           ${formatDuration(now - state.live.bothStudyingSince)}
         </span>
       </div>`
    : '';

  return `
    <div class="live-banner ${bannerClass}">
      <div class="live-banner-title">${bannerTitle}</div>
      <div class="live-banner-desc">${bannerDesc}</div>
      ${sharedTimer}
    </div>

    <div class="live-grid">
      ${renderLiveUserCard({
        title: STR.liveYouHeading(esc(state.me.username)),
        online: myOnline,
        current: myCurrent,
        lastSeen: state.live.myLastSeen,
        isMe: true,
        now
      })}
      ${renderLiveUserCard({
        title: STR.livePartnerHeading(esc(state.partner.username)),
        online: partnerOnline,
        current: partnerCurrent,
        lastSeen: state.live.partnerLastSeen,
        isMe: false,
        now
      })}
    </div>
  `;
}

function renderLiveUserCard({ title, online, current, lastSeen, isMe, now }) {
  const status = online ? STR.liveStatusOnline : STR.liveStatusOffline;
  const dotClass = online ? 'online' : 'offline';

  let detail;

  if (online) {
    if (current) {
      detail = `
        <div class="live-activity-line">
          <span class="color-swatch" style="background:${getColor(current.activity)}"></span>
          <span>${esc(current.activity)}</span>
        </div>
        <div class="live-timer-line">
          ${STR.liveElapsedLabel}:
          <span class="live-timer" data-live-elapsed="${escAttr(current.start)}">
            ${formatDuration(now - new Date(current.start).getTime())}
          </span>
        </div>`;
    } else {
      detail = `<div class="live-muted">${STR.liveNotTracking}</div>`;
    }
  } else {
    if (lastSeen) {
      detail = `<div class="live-muted">${STR.liveLastSeen(formatRelativeTime(lastSeen))}</div>`;
    } else {
      detail = `<div class="live-muted">${STR.liveNeverSeen}</div>`;
    }

    if (isMe) {
      detail += `<div class="live-hint">${STR.liveRefreshHint}</div>`;
    }
  }

  return `
    <section class="card live-user-card">
      <div class="live-user-head">
        <h2>${title}</h2>
        <span class="live-status">
          <span class="online-dot ${dotClass}"></span>
          ${status}
        </span>
      </div>
      ${detail}
    </section>
  `;
}

// ============================================================
// Analyze view
// ============================================================
function renderAnalyze() {
  if (state.analyzeRange === 'day') return renderAnalyzeDay();
  return renderAnalyzeRange();
}

function renderAnalyzeDay() {
  const dateStr = state.viewDate;
  const isToday = dateStr === localDateStr(new Date());

  const meEntries = cacheGet(state.me.username, dateStr) || [];
  const partnerEntries = cacheGet(state.partner.username, dateStr) || [];
  const colors = colorsMap();

  const myBar = renderDayBar({ entries: meEntries, dateStr, isToday, colors, owner: 'me' });
  const partnerBar = renderDayBar({ entries: partnerEntries, dateStr, isToday, colors, owner: 'partner' });

  const mySum = computeSummary(meEntries, isToday);
  const parSum = computeSummary(partnerEntries, isToday);

  const allActs = [...new Set([...Object.keys(mySum.perActivity), ...Object.keys(parSum.perActivity)])]
    .sort((a, b) => (mySum.perActivity[b] || 0) - (mySum.perActivity[a] || 0));

  const rows = allActs.length
    ? allActs.map(act => {
        const myDur = mySum.perActivity[act] || 0;
        const parDur = parSum.perActivity[act] || 0;
        const myPct = mySum.tracked > 0 ? (myDur / mySum.tracked) * 100 : 0;
        const parPct = parSum.tracked > 0 ? (parDur / parSum.tracked) * 100 : 0;
        return `<tr>
          <td><span class="color-swatch" style="background:${getColor(act)}"></span>${esc(act)}</td>
          <td>${myDur > 0 ? `${formatDuration(myDur * 60000)} <span style="color:#999">(${toFa(myPct.toFixed(0))}٪)</span>` : '—'}</td>
          <td>${parDur > 0 ? `${formatDuration(parDur * 60000)} <span style="color:#999">(${toFa(parPct.toFixed(0))}٪)</span>` : '—'}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="3" style="color:#999">${STR.analyzeNoData}</td></tr>`;

  const myListHtml = renderEntryList(meEntries, isToday, { editable: true });
  const parListHtml = renderEntryList(partnerEntries, isToday, { editable: false });

  return `
    <div class="analyze-header">
      <div class="date-selector">
        <button data-date-shift="1" title="روز بعد">▶</button>
        <span class="date-label">${formatDateStr(dateStr)}</span>
        <button data-date-shift="-1" title="روز قبل">◀</button>
        ${!isToday ? `<button data-date-today>${STR.analyzeDateToday}</button>` : ''}
      </div>
      <div class="range-selector">
        <button data-range="day" class="active">${STR.analyzeRange.day}</button>
        <button data-range="week">${STR.analyzeRange.week}</button>
        <button data-range="month">${STR.analyzeRange.month}</button>
      </div>
    </div>

    <section class="card">
      <h2>${STR.trackMeHeading(esc(state.me.username))}</h2>
      ${myBar}
    </section>

    <section class="card">
      <h2>${STR.trackPartnerHeading(esc(state.partner.username))}</h2>
      ${partnerBar}
    </section>

    <section class="card">
      <h2>${STR.analyzeSummary}</h2>
      <div class="summary-grid">
        <div>
          <strong><bdi>${esc(state.me.username)}</bdi></strong>
          <div>${STR.analyzeTracked}: ${formatDuration(mySum.tracked * 60000)}</div>
          <div>${STR.analyzeUntracked}: ${formatDuration(mySum.untracked * 60000)}</div>
          <div>${STR.analyzeEfficiencyTracked}: ${toFa(mySum.efficiency.toFixed(1))}٪</div>
        </div>
        <div>
          <strong><bdi>${esc(state.partner.username)}</bdi></strong>
          <div>${STR.analyzeTracked}: ${formatDuration(parSum.tracked * 60000)}</div>
          <div>${STR.analyzeUntracked}: ${formatDuration(parSum.untracked * 60000)}</div>
          <div>${STR.analyzeEfficiencyTracked}: ${toFa(parSum.efficiency.toFixed(1))}٪</div>
        </div>
      </div>
      <table style="margin-top:1rem">
        <thead><tr>
          <th>${STR.analyzeActivity}</th>
          <th><bdi>${esc(state.me.username)}</bdi></th>
          <th><bdi>${esc(state.partner.username)}</bdi></th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>

    <section class="card">
      <h2>${STR.trackMeHeading(esc(state.me.username))}</h2>
      ${myListHtml}
    </section>

    <section class="card">
      <h2>${STR.trackPartnerHeading(esc(state.partner.username))}</h2>
      ${parListHtml}
    </section>
  `;
}

function renderEntryList(entries, isToday, { editable }) {
  if (!entries.length) return `<p style="color:#999">${STR.analyzeNoEntries}</p>`;
  const sorted = [...entries].sort((a, b) => new Date(a.start) - new Date(b.start));

  return `<ul class="entry-list">${sorted.map(e => {
    const endStr = e.end ? formatTime(e.end) : (isToday ? 'الان' : '۲۳:۵۹');
    const endMs = e.end
      ? new Date(e.end).getTime()
      : (isToday
          ? Date.now()
          : new Date(
              new Date(e.start).getFullYear(),
              new Date(e.start).getMonth(),
              new Date(e.start).getDate(),
              23, 59, 0, 0
            ).getTime());
    const durMs = endMs - new Date(e.start).getTime();
    return `<li>
      <span class="entry-time">
        <span class="entry-time-start">${formatTime(e.start)}</span>
        <span class="entry-time-end">${endStr}</span>
      </span>
      <span class="entry-activity">
        <span class="color-swatch" style="background:${getColor(e.activity)}"></span>${esc(e.activity)}
      </span>
      <span class="entry-duration">${formatDuration(durMs)}</span>
      ${editable ? `
        <button class="entry-edit" data-entry-id="${e.id}" title="${STR.editorEdit}">✎</button>
        <button class="entry-delete" data-entry-id="${e.id}" title="${STR.delete}">✕</button>
      ` : ''}
    </li>`;
  }).join('')}</ul>`;
}

function computeSummary(entries, isToday) {
  const perActivity = {};
  let tracked = 0;

  for (const e of entries) {
    const s = localMinutes(e.start);
    const en = e.end ? localMinutes(e.end) : (isToday ? nowMinutes() : DAY_MINUTES);
    if (en <= s) continue;
    const dur = en - s;
    tracked += dur;
    perActivity[e.activity] = (perActivity[e.activity] || 0) + dur;
  }

  const untracked = Math.max(0, DAY_MINUTES - tracked);
  const studying = STUDYING_KEYS.reduce((sum, k) => sum + (perActivity[k] || 0), 0);
  const efficiency = tracked > 0 ? (studying / tracked) * 100 : 0;

  return { tracked, untracked, perActivity, efficiency };
}

// ============================================================
// Range (week/month) analyze
// ============================================================
function getRangeDates(range) {
  const today = localDateStr(new Date());
  const days = [];
  const n = range === 'month' ? 30 : 7;
  for (let i = n - 1; i >= 0; i--) days.push(shiftDate(today, -i));
  return days;
}

function renderAnalyzeRange() {
  const range = state.analyzeRange;
  const days = getRangeDates(range);
  const today = localDateStr(new Date());

  const myTotals = {}, parTotals = {};
  let myEffSum = 0, parEffSum = 0, daysWithData = 0;

  for (const d of days) {
    const meE = cacheGet(state.me.username, d) || [];
    const parE = cacheGet(state.partner.username, d) || [];
    const ms = computeSummary(meE, d === today);
    const ps = computeSummary(parE, d === today);

    for (const [a, v] of Object.entries(ms.perActivity)) myTotals[a] = (myTotals[a] || 0) + v;
    for (const [a, v] of Object.entries(ps.perActivity)) parTotals[a] = (parTotals[a] || 0) + v;
    if (ms.tracked > 0) myEffSum += ms.efficiency;
    if (ps.tracked > 0) parEffSum += ps.efficiency;
    if (ms.tracked > 0 || ps.tracked > 0) daysWithData++;
  }

  const allActs = [...new Set([...Object.keys(myTotals), ...Object.keys(parTotals)])]
    .sort((a, b) => (myTotals[b] || 0) - (myTotals[a] || 0));

  const rows = allActs.length
    ? allActs.map(act => {
        const myDur = myTotals[act] || 0;
        const parDur = parTotals[act] || 0;
        return `<tr>
          <td><span class="color-swatch" style="background:${getColor(act)}"></span>${esc(act)}</td>
          <td>${myDur > 0 ? formatDuration(myDur * 60000) : '—'}</td>
          <td>${parDur > 0 ? formatDuration(parDur * 60000) : '—'}</td>
          <td>${myDur > 0 ? formatDuration((myDur / days.length) * 60000) : '—'}</td>
          <td>${parDur > 0 ? formatDuration((parDur / days.length) * 60000) : '—'}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="5" style="color:#999">${STR.analyzeNoData}</td></tr>`;

  const avgMy = daysWithData ? myEffSum / daysWithData : 0;
  const avgPar = daysWithData ? parEffSum / daysWithData : 0;

  return `
    <div class="analyze-header">
      <div class="date-selector">
        <span class="date-label">${formatDateStr(days[0])} – ${formatDateStr(days[days.length - 1])}</span>
      </div>
      <div class="range-selector">
        <button data-range="day">${STR.analyzeRange.day}</button>
        <button data-range="week" class="${range === 'week' ? 'active' : ''}">${STR.analyzeRange.week}</button>
        <button data-range="month" class="${range === 'month' ? 'active' : ''}">${STR.analyzeRange.month}</button>
      </div>
    </div>

    <section class="card">
      <h2>${STR.analyzeRangeTitle[range]} (${toFa(days.length)} روز)</h2>
      <table>
        <thead><tr>
          <th>${STR.analyzeActivity}</th>
          <th><bdi>${esc(state.me.username)}</bdi></th>
          <th><bdi>${esc(state.partner.username)}</bdi></th>
          <th>میانگین روزانه (${toFa('من')})</th>
          <th>میانگین روزانه (${toFa('پارتنر')})</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>

    <section class="card">
      <h2>${STR.analyzeEfficiencyAvg}</h2>
      <p><bdi>${esc(state.me.username)}</bdi>: ${toFa(avgMy.toFixed(1))}٪</p>
      <p><bdi>${esc(state.partner.username)}</bdi>: ${toFa(avgPar.toFixed(1))}٪</p>
    </section>
  `;
}

// ============================================================
// Analyze handlers
// ============================================================
function attachAnalyzeHandlers() {
  document.querySelectorAll('[data-date-shift]').forEach(btn => {
    btn.addEventListener('click', async () => {
      state.viewDate = shiftDate(state.viewDate, +btn.dataset.dateShift);
      await ensureDayLoaded(state.viewDate);
      render();
    });
  });

  document.querySelector('[data-date-today]')?.addEventListener('click', async () => {
    state.viewDate = localDateStr(new Date());
    await ensureDayLoaded(state.viewDate);
    render();
  });

  document.querySelectorAll('.range-selector button').forEach(btn => {
    btn.addEventListener('click', async () => {
      const r = btn.dataset.range;
      state.analyzeRange = r;
      if (r === 'week' || r === 'month') {
        const days = getRangeDates(r);
        await Promise.all(days.flatMap(d => [
          fetchDay(state.me.username, d),
          fetchDay(state.partner.username, d)
        ]));
      } else {
        await ensureDayLoaded(state.viewDate);
      }
      render();
    });
  });

  // Timeline segment click (only my own)
  document.querySelectorAll('.tl-seg').forEach(seg => {
    seg.addEventListener('click', () => {
      if (seg.dataset.owner !== 'me') return;
      const id = seg.dataset.entryId;
      const entries = cacheGet(state.me.username, state.viewDate) || [];
      const entry = entries.find(e => e.id === id);
      if (!entry) { alert(STR.alertEntryNotFound); return; }
      openEditor({ mode: 'edit', entry, dateStr: state.viewDate });
    });
  });

  // Timeline gap click (only my own) — opens new entry with prefilled range
  document.querySelectorAll('.tl-gap').forEach(gap => {
    gap.addEventListener('click', () => {
      if (gap.dataset.owner !== 'me') return;
      const gStart = +gap.dataset.gapStart;
      const gEnd = +gap.dataset.gapEnd;
      const dateStr = state.viewDate;
      const isToday = dateStr === localDateStr(new Date());
      const [y, m, d] = dateStr.split('-').map(Number);

      const endMinutes = isToday ? Math.min(gEnd, nowMinutes()) : gEnd;
      const startDate = new Date(y, m - 1, d, 0, gStart, 0, 0);
      const endDate = new Date(y, m - 1, d, 0, Math.max(gStart + 1, endMinutes), 0, 0);

      openEditor({
        mode: 'new',
        dateStr,
        defaults: {
          start: startDate.toISOString(),
          end: endDate.toISOString()
        }
      });
    });
  });

  // Entry list buttons (my entries)
  document.querySelectorAll('.entry-edit').forEach(btn => {
    btn.addEventListener('click', () => {
      const entries = cacheGet(state.me.username, state.viewDate) || [];
      const entry = entries.find(e => e.id === btn.dataset.entryId);
      if (entry) openEditor({ mode: 'edit', entry, dateStr: state.viewDate });
    });
  });
  document.querySelectorAll('.entry-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(STR.editorDeleteConfirm)) return;
      state.writing = true;
      try {
        const entries = await fetchDay(state.me.username, state.viewDate, { fresh: true });
        await saveDay(state.me.username, state.viewDate,
          entries.filter(e => e.id !== btn.dataset.entryId));
      } catch (err) {
        alert(STR.alertSaveFailed(err.message));
      } finally { state.writing = false; }
      render();
    });
  });
}

// ============================================================
// Tooltip (custom floating element)
// ============================================================
let tooltipEl = null;
function attachTooltips() {
  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'tl-tooltip';
    tooltipEl.hidden = true;
    document.body.appendChild(tooltipEl);
  }

  document.querySelectorAll('[data-tooltip]').forEach(el => {
    el.addEventListener('mouseenter', () => {
      tooltipEl.textContent = el.dataset.tooltip;
      tooltipEl.hidden = false;
    });
    el.addEventListener('mousemove', (e) => {
      tooltipEl.style.left = (e.clientX + 12) + 'px';
      tooltipEl.style.top = (e.clientY + 12) + 'px';
    });
    el.addEventListener('mouseleave', () => { tooltipEl.hidden = true; });
    // Mobile: show on touchstart, hide on touchend
    el.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      tooltipEl.textContent = el.dataset.tooltip;
      tooltipEl.style.left = (t.clientX + 12) + 'px';
      tooltipEl.style.top = (t.clientY + 12) + 'px';
      tooltipEl.hidden = false;
    }, { passive: true });
    el.addEventListener('touchend', () => {
      setTimeout(() => { tooltipEl.hidden = true; }, 1500);
    });
  });
}

// ============================================================
// Entry editor modal
// ============================================================
function openEditor({ mode, entry = null, dateStr, defaults = {} }) {
  state.editor = { mode, entry, dateStr, defaults };
  renderEditor();
}

function closeEditor() {
  state.editor = null;
  document.getElementById('entry-editor')?.remove();
}

function renderEditor() {
  const { mode, entry, dateStr, defaults } = state.editor;

  const existing = document.getElementById('entry-editor');
  if (existing) existing.remove();

  const defaultActivity = entry?.activity || defaults.activity || state.me.activities[0]?.name || '';
  const startLocal = entry
    ? toLocalDatetime(entry.start)
    : (defaults.start ? toLocalDatetime(defaults.start) : toLocalDatetime(new Date().toISOString()));
  const endLocal = entry
    ? (entry.end ? toLocalDatetime(entry.end) : '')
    : (defaults.end ? toLocalDatetime(defaults.end) : toLocalDatetime(new Date().toISOString()));

  const isLive = !!(entry && entry.end === null);

  const modal = document.createElement('div');
  modal.id = 'entry-editor';
  modal.className = 'modal';
  modal.innerHTML = `
    <div class="modal-content">
      <h3>${mode === 'edit' ? STR.editorTitleEdit : STR.editorTitleNew}</h3>
      <label>${STR.editorActivity}
        <select id="ed-activity">
          ${state.me.activities.map(a => `
            <option value="${escAttr(a.name)}" ${a.name === defaultActivity ? 'selected' : ''}>${esc(a.name)}</option>
          `).join('')}
        </select>
      </label>
      <label>${STR.editorStart}
        <input id="ed-start" type="datetime-local" value="${startLocal}">
      </label>
      <label>${STR.editorEnd}
        <input id="ed-end" type="datetime-local" value="${endLocal}" ${isLive ? 'disabled' : ''}>
      </label>
      ${isLive ? `<p class="live-note">${STR.editorLiveNote}</p>` : ''}
      <div id="ed-error" class="modal-error"></div>
      <div class="modal-actions">
        <button type="button" id="ed-save" class="primary">${STR.editorSave}</button>
        ${mode === 'edit' ? `<button type="button" id="ed-split">${STR.editorSplit}</button>` : ''}
        ${mode === 'edit' ? `<button type="button" id="ed-delete" class="danger">${STR.editorDelete}</button>` : ''}
        <button type="button" id="ed-cancel">${STR.editorCancel}</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  document.getElementById('ed-save').addEventListener('click', handleEditorSave);
  document.getElementById('ed-cancel').addEventListener('click', closeEditor);
  document.getElementById('ed-delete')?.addEventListener('click', handleEditorDelete);
  document.getElementById('ed-split')?.addEventListener('click', handleEditorSplit);

  modal.addEventListener('click', (e) => { if (e.target === modal) closeEditor(); });
  if (mode === 'new') document.getElementById('ed-activity').focus();
}

async function handleEditorSave() {
  const errorEl = document.getElementById('ed-error');
  errorEl.textContent = '';

  const { mode, entry, dateStr } = state.editor;
  const activity = document.getElementById('ed-activity').value;
  const startVal = document.getElementById('ed-start').value;
  const endVal = document.getElementById('ed-end').value;

  if (!startVal) { errorEl.textContent = STR.editorErrorNoStart; return; }

  const startISO = floorToMinuteIso(new Date(startVal).toISOString());
  const endISO = endVal ? floorToMinuteIso(new Date(endVal).toISOString()) : null;

  state.writing = true;
  try {
    if (mode === 'new') {
      const entries = await fetchDay(state.me.username, dateStr, { fresh: true });
      const cand = { id: crypto.randomUUID(), activity, start: startISO, end: endISO };
      validateEntry(cand, entries);
      await saveDay(state.me.username, dateStr, [...entries, cand]);
    } else {
      const cand = { id: entry.id, activity, start: startISO, end: endISO };
      const newDateStr = localDateStr(startISO);

      if (newDateStr === dateStr) {
        const entries = await fetchDay(state.me.username, dateStr, { fresh: true });
        validateEntry(cand, entries.filter(e => e.id !== entry.id));
        const updated = entries.map(e => e.id === entry.id ? cand : e);
        await saveDay(state.me.username, dateStr, updated);
      } else {
        // Move entry to another day
        const oldEntries = await fetchDay(state.me.username, dateStr, { fresh: true });
        const newEntries = await fetchDay(state.me.username, newDateStr, { fresh: true });
        validateEntry(cand, newEntries);
        await saveDay(state.me.username, dateStr, oldEntries.filter(e => e.id !== entry.id));
        await saveDay(state.me.username, newDateStr, [...newEntries, cand]);
      }
    }

    state.writing = false;
    closeEditor();
    render();
  } catch (err) {
    state.writing = false;
    errorEl.textContent = err.message;
  }
}

async function handleEditorDelete() {
  if (!confirm(STR.editorDeleteConfirm)) return;
  const { entry, dateStr } = state.editor;

  state.writing = true;
  try {
    const entries = await fetchDay(state.me.username, dateStr, { fresh: true });
    await saveDay(state.me.username, dateStr, entries.filter(e => e.id !== entry.id));
    state.writing = false;
    closeEditor();
    render();
  } catch (err) {
    state.writing = false;
    alert(STR.alertSaveFailed(err.message));
  }
}

async function handleEditorSplit() {
  const { entry, dateStr } = state.editor;
  const val = prompt(STR.editorSplitPrompt);
  if (!val) return;
  const m = val.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) { alert(STR.editorSplitInvalid); return; }
  const hh = parseInt(m[1], 10), mm = parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) { alert(STR.editorSplitInvalid); return; }

  const startDate = new Date(entry.start);
  const splitDate = new Date(startDate);
  splitDate.setHours(hh, mm, 0, 0);
  const splitISO = splitDate.toISOString();

  const endISO = entry.end || floorToMinuteIso(new Date().toISOString());
  if (new Date(splitISO) <= new Date(entry.start) || new Date(splitISO) >= new Date(endISO)) {
    alert(STR.editorSplitOutOfRange);
    return;
  }

  state.writing = true;
  try {
    const entries = await fetchDay(state.me.username, dateStr, { fresh: true });
    const updated = entries.flatMap(e => {
      if (e.id !== entry.id) return [e];
      return [
        { id: e.id, activity: e.activity, start: e.start, end: splitISO },
        { id: crypto.randomUUID(), activity: e.activity, start: splitISO, end: e.end }
      ];
    });
    await saveDay(state.me.username, dateStr, updated);
    state.writing = false;
    closeEditor();
    render();
  } catch (err) {
    state.writing = false;
    alert(STR.alertSaveFailed(err.message));
  }
}

// ============================================================
// Tasks view (with fixes)
// ============================================================
function renderTasks() {
  const mine = state.me.tasks;
  const theirs = state.partner.tasks;

  const myList = mine.length
    ? mine.map(t => `
        <li class="${t.done ? 'done' : ''}">
          <input type="checkbox" ${t.done ? 'checked' : ''} data-task-id="${t.id}">
          <span class="task-title">${esc(t.title)}</span>
          <span class="task-points">${toFa(t.points || 0)} ${STR.pointsLabel}</span>
          <button class="delete-task" data-task-id="${t.id}" title="${STR.delete}">✕</button>
        </li>`).join('')
    : `<li style="color:#999">${STR.tasksNoTasks}</li>`;

  const theirList = theirs.length
    ? theirs.map(t => `
        <li class="${t.done ? 'done' : ''}">
          <input type="checkbox" ${t.done ? 'checked' : ''} disabled>
          <span class="task-title">${esc(t.title)}</span>
          <span class="task-points">${toFa(t.points || 0)} ${STR.pointsLabel}</span>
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
      </h2>
      <ul class="task-list">${theirList}</ul>
    </section>
    ${renderScoreboard()}
  `;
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
// Scoreboard view
// ============================================================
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
    default: return [0, now];
  }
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
    </section>
  `;
}

document.addEventListener('visibilitychange', async () => {
  if (!state.me) return;

  if (document.hidden) {
    if (state.view === 'live') {
      await stopLivePresence({ writeOffline: true });
    }
  } else if (state.view === 'live') {
    await refreshPartnerPresence();
    await startLivePresence();
    render();
  }
});

init();
setupInstallButton();
