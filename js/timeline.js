import { toFa, formatTime, formatDuration } from './strings.js';

const DAY_MINUTES = 1440;

export function localMinutes(iso) {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

export function nowMinutes() {
  return localMinutes(new Date().toISOString());
}

function escAttr(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Build the list of segments (tracked entries + gaps) for a day.
 * Gaps are inserted before/between/after entries so untracked time is visible.
 */
export function buildSegments(entries, isToday) {
  const sorted = [...entries].sort((a, b) => new Date(a.start) - new Date(b.start));
  const segments = [];
  let cursor = 0;

  for (const e of sorted) {
    const es = localMinutes(e.start);
    let ee;
    if (e.end) ee = localMinutes(e.end);
    else ee = isToday ? nowMinutes() : DAY_MINUTES;

    const effectiveStart = Math.max(es, cursor);
    if (effectiveStart >= ee) continue; // skip fully-overlapping (corrupt data)

    if (effectiveStart > cursor + 0.01) {
      segments.push({ type: 'gap', start: cursor, end: effectiveStart });
    }

    segments.push({
      type: 'entry',
      start: effectiveStart,
      end: Math.min(ee, DAY_MINUTES),
      entry: e,
      isLive: e.end === null
    });

    cursor = Math.min(ee, DAY_MINUTES);
  }

  if (cursor < DAY_MINUTES - 0.01) {
    segments.push({ type: 'gap', start: cursor, end: DAY_MINUTES });
  }

  return segments;
}

export function renderDayBar({ entries, dateStr, isToday, colors, owner }) {
  const segments = buildSegments(entries, isToday);

  const segHtml = segments.map(seg => {
    const left = (seg.start / DAY_MINUTES) * 100;
    const width = Math.max((seg.end - seg.start) / DAY_MINUTES * 100, 0.15);

    if (seg.type === 'gap') {
      return `<div class="tl-gap" style="left:${left}%;width:${width}%"
                data-owner="${owner}"
                data-gap-start="${seg.start}"
                data-gap-end="${seg.end}"
                data-tooltip="${escAttr('بازهٔ خالی — ' + formatDuration((seg.end - seg.start) * 60000))}"></div>`;
    }

    const color = colors[seg.entry.activity] || '#9ca3af';
    const startStr = formatTime(seg.entry.start);
    const endStr = seg.entry.end ? formatTime(seg.entry.end) : 'الان';
    const durMs = (seg.end - seg.start) * 60000;
    const tip = `${seg.entry.activity} — ${startStr} تا ${endStr} — ${formatDuration(durMs)}`;

    return `<div class="tl-seg ${seg.isLive ? 'live' : ''}" style="left:${left}%;width:${width}%;background:${color}"
              data-entry-id="${seg.entry.id}"
              data-owner="${owner}"
              data-tooltip="${escAttr(tip)}"></div>`;
  }).join('');

  const ticks = [];
  for (let h = 0; h <= 24; h += 3) {
    const pct = (h / 24) * 100;
    ticks.push(`<span class="tl-tick" style="left:${pct}%">${toFa(h)}</span>`);
  }

  const nowLine = isToday
    ? `<div class="tl-now" style="left:${(nowMinutes() / DAY_MINUTES) * 100}%"></div>`
    : '';

  return `
    <div class="tl" data-owner="${owner}">
      <div class="tl-bar" data-date="${dateStr}" data-owner="${owner}">
        ${segHtml}
        ${nowLine}
      </div>
      <div class="tl-axis">${ticks.join('')}</div>
    </div>
  `;
}
