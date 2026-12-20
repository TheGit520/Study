import { decryptToken } from './crypto.js';
import { GitHubClient } from './github.js';

const DEFAULT_ACTIVITIES = [
  'studying', 'eating', 'bathroom', 'shopping',
  'sleeping', 'phone', 'commute', 'class'
];

const state = {
  config: null,
  auth: null,
  me: null,       // { username, token, client, activities, current, tasks, log, shas }
  partner: null,  // { username, current, tasks, log }
  view: 'track',
  analyzeRange: 'day',
  pollTimer: null,
  chart: null,
  writing: false  // prevents polling during in-flight writes
};

// ============================================================
// Initialization
// ============================================================
async function init() {
  try {
    const [configRes, authRes] = await Promise.all([
      fetch('config.json'),
      fetch('auth.json')
    ]);
    if (!configRes.ok || !authRes.ok) throw new Error('config.json or auth.json missing');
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
    document.getElementById('login-error').textContent =
      'Failed to load config.json / auth.json. See README.';
  }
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
    const client = new GitHubClient(state.config.owner, state.config.repo, token);

    // Verify the token works and the Private repo is reachable.
    try {
      await client.getFile('db/activities.json');
    } catch (err) {
      if (String(err.message).includes('401')) throw new Error('INVALID');
      throw err;
    }

    const partnerName = Object.keys(state.auth).find(u => u !== username);
    if (!partnerName) throw new Error('No partner configured in auth.json');

    state.me = { username, token, client, activities: [], current: null, tasks: [], log: [], shas: {} };
    state.partner = { username: partnerName, current: null, tasks: [], log: [] };

    await loadAllData();

    // Seed default activities on first-ever login (no file yet).
    if (state.me.activities.length === 0 && !state.me.shas.activities) {
      state.me.activities = [...DEFAULT_ACTIVITIES];
      await saveActivities();
    }

    document.getElementById('login-screen').hidden = true;
    document.getElementById('app-screen').hidden = false;

    startPolling();
    render();
  } catch (err) {
    console.error(err);
    errorEl.textContent = err.message === 'INVALID'
      ? 'Invalid username or password'
      : 'Login failed: ' + err.message;
  } finally {
    submitBtn.disabled = false;
  }
});

document.getElementById('logout').addEventListener('click', () => {
  stopPolling();
  // Wipe sensitive material from memory.
  if (state.me) { state.me.token = null; state.me.client = null; }
  state.me = null;
  state.partner = null;
  state.chart = null;
  document.getElementById('login-pass').value = '';
  document.getElementById('app-screen').hidden = true;
  document.getElementById('login-screen').hidden = false;
});

// Nav
document.querySelectorAll('nav button[data-view]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.view = btn.dataset.view;
    render();
  });
});

// ============================================================
// Data loading + polling
// ============================================================
async function loadAllData() {
  const { client, username } = state.me;
  const partnerName = state.partner.username;

  const [actR, myCurR, parCurR, myTskR, parTskR, myLogR, parLogR] = await Promise.all([
    client.getFile('db/activities.json'),
    client.getFile(`db/current-${username}.json`),
    client.getFile(`db/current-${partnerName}.json`),
    client.getFile(`db/tasks-${username}.json`),
    client.getFile(`db/tasks-${partnerName}.json`),
    client.getFile(`db/log-${username}.json`),
    client.getFile(`db/log-${partnerName}.json`)
  ]);

  state.me.activities = actR?.content?.activities || [];
  state.me.current = myCurR?.content || null;
  state.me.tasks = myTskR?.content?.tasks || [];
  state.me.log = myLogR?.content?.entries || [];
  state.me.shas = {
    activities: actR?.sha,
    current: myCurR?.sha,
    tasks: myTskR?.sha,
    log: myLogR?.sha
  };

  state.partner.current = parCurR?.content || null;
  state.partner.tasks = parTskR?.content?.tasks || [];
  state.partner.log = parLogR?.content?.entries || [];
}

function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(async () => {
    if (state.writing) return; // don't clobber an in-flight local edit
    try {
      await loadAllData();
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
// Mutations
// ============================================================
async function switchActivity(activity) {
  const { client, username } = state.me;
  const now = new Date().toISOString();
  state.writing = true;
  try {
    // Close previous entry into the log.
    if (state.me.current?.activity) {
      const prev = state.me.current;
      state.me.log.push({ activity: prev.activity, start: prev.start, end: now });
      await client.putFileWithRetry(
        `db/log-${username}.json`,
        { entries: state.me.log },
        `Close ${prev.activity}`
      );
    }
    // Write new current.
    if (activity === null) {
      state.me.current = { activity: null, start: null };
      await client.putFileWithRetry(
        `db/current-${username}.json`, state.me.current, 'Stop tracking'
      );
    } else {
      state.me.current = { activity, start: now };
      await client.putFileWithRetry(
        `db/current-${username}.json`, state.me.current, `Start ${activity}`
      );
    }
  } finally {
    state.writing = false;
  }
  render();
}

async function saveActivities() {
  state.writing = true;
  try {
    await state.me.client.putFileWithRetry(
      'db/activities.json', { activities: state.me.activities }, 'Update activities'
    );
  } finally { state.writing = false; }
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
// Rendering dispatcher
// ============================================================
function render() {
  if (!state.me) return;

  document.querySelectorAll('nav button[data-view]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === state.view);
  });

  if (state.chart) { state.chart.destroy(); state.chart = null; }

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
// Track view
// ============================================================
function renderTrack() {
  const { me, partner } = state;

  const myCurrent = me.current?.activity
    ? `<strong>${esc(me.current.activity)}</strong> since ${fmtTime(me.current.start)}`
    : '<em>Not tracking</em>';
  const partnerCurrent = partner.current?.activity
    ? `<strong>${esc(partner.current.activity)}</strong> since ${fmtTime(partner.current.start)}`
    : '<em>Not tracking</em>';

  const picker = me.activities.length
    ? me.activities.map(a => `
        <button class="activity-btn ${me.current?.activity === a ? 'active' : ''}"
                data-activity="${esc(a)}">${esc(a)}</button>`).join('')
    : '<p>No activities configured. Add one below.</p>';

  return `
    <div class="track-grid">
      <section class="card">
        <h2>Me (${esc(me.username)})</h2>
        <p class="current">${myCurrent}</p>
      </section>
      <section class="card">
        <h2>${esc(partner.username)}</h2>
        <p class="current">${partnerCurrent}</p>
      </section>
    </div>

    <section class="card">
      <h2>Switch activity</h2>
      <div class="activity-grid">
        ${picker}
        <button class="activity-btn stop" data-activity="__STOP__">Stop</button>
      </div>
    </section>

    <section class="card">
      <h2>Manage activities <span style="font-weight:400;color:#999">(shared, honor-system editing)</span></h2>
      <div class="activity-manage">
        ${me.activities.map((a, i) => `
          <div class="activity-row">
            <input type="text" class="activity-input" value="${esc(a)}" data-idx="${i}">
            <button class="delete-activity" data-idx="${i}" title="Delete">✕</button>
          </div>`).join('')}
        <button id="add-activity">+ Add activity</button>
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
      } catch (e) { alert('Switch failed: ' + e.message); }
    });
  });

  document.querySelectorAll('.activity-input').forEach(input => {
    input.addEventListener('blur', async () => {
      const idx = +input.dataset.idx;
      const name = input.value.trim();
      if (!name || state.me.activities[idx] === name) return;
      if (state.me.activities.includes(name)) {
        alert('Activity already exists');
        render(); return;
      }
      state.me.activities[idx] = name;
      try { await saveActivities(); } catch (e) { alert(e.message); }
      render();
    });
  });

  document.querySelectorAll('.delete-activity').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = +btn.dataset.idx;
      if (!confirm(`Delete "${state.me.activities[idx]}"?`)) return;
      state.me.activities.splice(idx, 1);
      try { await saveActivities(); } catch (e) { alert(e.message); }
      render();
    });
  });

  document.getElementById('add-activity')?.addEventListener('click', async () => {
    const name = prompt('New activity name:');
    if (!name?.trim()) return;
    if (state.me.activities.includes(name.trim())) return alert('Already exists');
    state.me.activities.push(name.trim());
    try { await saveActivities(); } catch (e) { alert(e.message); }
    render();
  });
}

// ============================================================
// Analyze view
// ============================================================
function renderAnalyze() {
  const range = state.analyzeRange;
  const [start, end] = rangeBounds(range);

  const myTotals = aggregate(state.me.log, state.me.current, start, end);
  const partnerTotals = aggregate(state.partner.log, state.partner.current, start, end);

  const myTotal = sum(Object.values(myTotals));
  const myStudying = myTotals['studying'] || 0;
  const efficiency = myTotal > 0 ? (myStudying / myTotal * 100).toFixed(1) : '0.0';

  const allNames = [...new Set([...Object.keys(myTotals), ...Object.keys(partnerTotals)])]
    .sort((a, b) => (myTotals[b] || 0) - (myTotals[a] || 0));

  const rows = allNames.length
    ? allNames.map(a => `
        <tr>
          <td>${esc(a)}</td>
          <td>${fmtDur(myTotals[a] || 0)}</td>
          <td>${fmtDur(partnerTotals[a] || 0)}</td>
        </tr>`).join('')
    : '<tr><td colspan="3" style="color:#999">No data in this range.</td></tr>';

  return `
    <div class="range-selector">
      ${['day', 'week', 'month', 'all'].map(r => `
        <button data-range="${r}" class="${range === r ? 'active' : ''}">${r}</button>`).join('')}
    </div>

    <section class="card">
      <h2>Efficiency (my % in "studying")</h2>
      <p class="current">${efficiency}% · <span style="color:#666;font-size:0.9em">
        total tracked: ${fmtDur(myTotal)}</span></p>
    </section>

    <section class="card">
      <h2>Time by activity</h2>
      <div class="chart-wrap"><canvas id="analyze-chart"></canvas></div>
      <table>
        <thead>
          <tr><th>Activity</th><th>${esc(state.me.username)}</th><th>${esc(state.partner.username)}</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  `;
}

function attachAnalyzeHandlers() {
  document.querySelectorAll('.range-selector button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.analyzeRange = btn.dataset.range;
      render();
    });
  });

  const [start, end] = rangeBounds(state.analyzeRange);
  const myTotals = aggregate(state.me.log, state.me.current, start, end);
  const partnerTotals = aggregate(state.partner.log, state.partner.current, start, end);
  const names = [...new Set([...Object.keys(myTotals), ...Object.keys(partnerTotals)])];

  const canvas = document.getElementById('analyze-chart');
  if (!canvas || !window.Chart) return;

  state.chart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: names,
      datasets: [
        {
          label: state.me.username,
          data: names.map(a => ((myTotals[a] || 0) / 60000).toFixed(1)),
          backgroundColor: '#4a9eff'
        },
        {
          label: state.partner.username,
          data: names.map(a => ((partnerTotals[a] || 0) / 60000).toFixed(1)),
          backgroundColor: '#ff6b9d'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { beginAtZero: true, title: { display: true, text: 'Minutes' } }
      }
    }
  });
}

// ============================================================
// Tasks view
// ============================================================
function renderTasks() {
  const mine = state.me.tasks;
  const theirs = state.partner.tasks;

  const myList = mine.length
    ? mine.map(t => `
        <li class="${t.done ? 'done' : ''}">
          <input type="checkbox" ${t.done ? 'checked' : ''} data-task-id="${t.id}">
          <span class="task-title">${esc(t.title)}</span>
          <span class="task-points">${t.points || 0} pt</span>
          <button class="delete-task" data-task-id="${t.id}" title="Delete">✕</button>
        </li>`).join('')
    : '<li style="color:#999">No tasks yet.</li>';

  const theirList = theirs.length
    ? theirs.map(t => `
        <li class="${t.done ? 'done' : ''}">
          <input type="checkbox" ${t.done ? 'checked' : ''} disabled>
          <span class="task-title">${esc(t.title)}</span>
          <span class="task-points">${t.points || 0} pt</span>
        </li>`).join('')
    : '<li style="color:#999">No tasks yet.</li>';

  return `
    <section class="card">
      <h2>My tasks (${esc(state.me.username)})</h2>
      <form id="add-task-form">
        <input id="task-title" placeholder="Task title" required>
        <input id="task-points" type="number" placeholder="Points" value="10" min="0" style="width:80px">
        <button type="submit">Add</button>
      </form>
      <ul class="task-list">${myList}</ul>
    </section>

    <section class="card">
      <h2>${esc(state.partner.username)}'s tasks <span style="font-weight:400;color:#999">(read-only)</span></h2>
      <ul class="task-list">${theirList}</ul>
    </section>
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
    try { await saveTasks(); } catch (err) { alert(err.message); }
    render();
  });

  document.querySelectorAll('.task-list input[type="checkbox"]:not([disabled])')
    .forEach(cb => cb.addEventListener('change', async () => {
      const t = state.me.tasks.find(x => x.id === cb.dataset.taskId);
      if (!t) return;
      t.done = cb.checked;
      t.completedAt = cb.checked ? new Date().toISOString() : null;
      try { await saveTasks(); } catch (e) { alert(e.message); }
      render();
    }));

  document.querySelectorAll('.delete-task').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this task?')) return;
      state.me.tasks = state.me.tasks.filter(t => t.id !== btn.dataset.taskId);
      try { await saveTasks(); } catch (e) { alert(e.message); }
      render();
    });
  });
}

// ============================================================
// Scoreboard view
// ============================================================
function renderScoreboard() {
  const labels = { day: 'Today', week: 'This week', month: 'This month', all: 'All-time' };
  const rows = ['day', 'week', 'month', 'all'].map(r => {
    const [start, end] = rangeBounds(r);
    return `<tr>
      <td>${labels[r]}</td>
      <td>${pointsInRange(state.me.tasks, start, end)}</td>
      <td>${pointsInRange(state.partner.tasks, start, end)}</td>
    </tr>`;
  }).join('');

  return `
    <section class="card">
      <h2>Scoreboard</h2>
      <table>
        <thead>
          <tr>
            <th>Range</th>
            <th>${esc(state.me.username)}</th>
            <th>${esc(state.partner.username)}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p style="color:#999;font-size:0.85rem;margin-top:1rem">
        Points are awarded when a task is completed (checkbox checked).
      </p>
    </section>
  `;
}

// ============================================================
// Helpers
// ============================================================
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function sum(arr) { return arr.reduce((a, b) => a + b, 0); }

function fmtDur(ms) {
  if (ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
      ws.setDate(ws.getDate() - (day === 0 ? 6 : day - 1)); // Monday start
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

/** Aggregate log entries (plus current open entry) into { activity: ms }. */
function aggregate(log, current, start, end) {
  const totals = {};
  const entries = [...log];
  if (current?.activity && current?.start) {
    entries.push({ activity: current.activity, start: current.start, end: new Date().toISOString() });
  }
  for (const e of entries) {
    const es = new Date(e.start).getTime();
    const ee = new Date(e.end).getTime();
    const from = Math.max(es, start);
    const to = Math.min(ee, end);
    if (to <= from) continue;
    totals[e.activity] = (totals[e.activity] || 0) + (to - from);
  }
  return totals;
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

init();
