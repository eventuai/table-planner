'use strict';
/* =====================================================================
   RSVP Table Planner — prototype (vanilla JS, no build step)
   Data lives in localStorage. Floor plan = SVG, guest list = HTML table.
   ===================================================================== */

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const GRID = 10;
const snap = v => Math.round(v / GRID) * GRID;
const snapPt = p => [snap(p.x ?? p[0]), snap(p.y ?? p[1])];
const uid = p => `${p}_${Math.random().toString(36).slice(2, 8)}`;
const natCmp = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = IS_MAC ? '⌘' : 'Ctrl+';
const STATUS = { pending: 'Pending', arrived: 'Arrived', absent: 'Absent' };
const STORE_KEY = 'rsvp-table-planner:v1';
const PREF_KEY = 'rsvp-table-planner:prefs';
const fmtTime = ts => ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

/* ---------- demo data ---------- */
function rng(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function demoData() {
  const r = rng(11);
  const pick = a => a[Math.floor(r() * a.length)];
  const FIRST = ['Aaron', 'Bella', 'Calvin', 'Daisy', 'Edwin', 'Fiona', 'Gary', 'Hannah', 'Ivan', 'Jasmine', 'Kelvin', 'Lydia', 'Marcus', 'Natalie', 'Oscar', 'Priscilla', 'Quentin', 'Rachel', 'Samuel', 'Tiffany', 'Vincent', 'Winnie', 'Xavier', 'Yvonne', 'Zachary', 'Angela', 'Brian', 'Cherry', 'Derek', 'Elaine', 'Felix', 'Grace', 'Henry', 'Iris', 'Jason', 'Karen', 'Leon', 'Mandy', 'Nelson', 'Olivia'];
  const LAST = ['Chan', 'Wong', 'Lee', 'Cheung', 'Lau', 'Ng', 'Ho', 'Leung', 'Tang', 'Yip', 'Kwok', 'Lam', 'Tse', 'Fung', 'Choi', 'Mak', 'Ma', 'Lo', 'Yeung', 'Tsang', 'Tam', 'Chow', 'Siu', 'Poon'];
  const OICS = ['Alice Tan', 'Ben Wong', 'Carmen Lee', 'David Chan', 'Eva Ng', 'Frank Ho'];
  const used = new Set();
  const name = () => { let n; do n = `${pick(FIRST)} ${pick(LAST)}`; while (used.has(n)); used.add(n); return n; };
  const t0 = new Date(); t0.setHours(18, 30, 0, 0);

  const boundaries = [{ id: 'b_room', label: 'Grand Ballroom', points: [[60, 40], [1340, 40], [1340, 880], [260, 880], [260, 700], [60, 700]] }];
  const items = [
    { id: 's_main', kind: 'stage', shape: 'rect', x: 700, y: 110, w: 440, h: 100, label: 'Main Stage' },
    { id: 't_vip1', kind: 'table', shape: 'rect', x: 520, y: 260, w: 240, h: 60, label: 'VIP 1', seats: 12 },
    { id: 't_vip2', kind: 'table', shape: 'rect', x: 880, y: 260, w: 240, h: 60, label: 'VIP 2', seats: 12 },
  ];
  let n = 1;
  for (const y of [420, 600, 780]) for (const x of [400, 640, 880, 1120]) {
    items.push({ id: `t_${n}`, kind: 'table', shape: 'round', x, y, w: 100, h: 100, label: `T${n}`, seats: 10 }); n++;
  }
  for (const y of [420, 600]) { items.push({ id: `t_${n}`, kind: 'table', shape: 'round', x: 170, y, w: 100, h: 100, label: `T${n}`, seats: 10 }); n++; }

  const profiles = [1, 0.92, 1, 0.8, 0.55, 1, 0.3, 0.9, 0.7, 1, 0.45, 0.85, 0.2, 1, 0.75, 0.6];
  const guests = [];
  let gi = 1;
  const gid = () => `G${String(gi++).padStart(4, '0')}`;
  items.filter(i => i.kind === 'table').forEach((t, ti) => {
    const p = profiles[ti % profiles.length];
    const count = t.seats - (r() < 0.35 ? 1 : 0) - (r() < 0.15 ? 1 : 0);
    const oic = OICS[ti % OICS.length];
    for (let k = 0; k < count; k++) {
      const arrived = p === 1 || r() < p;
      const status = arrived ? 'arrived' : (r() < 0.3 ? 'absent' : 'pending');
      guests.push({ id: gid(), name: name(), table: t.id, oic: r() < 0.8 ? oic : pick(OICS), status, type: 'guest', group: '', checkedInAt: arrived ? +t0 + Math.floor(r() * 80) * 60000 : null });
    }
  });
  for (let k = 0; k < 4; k++) guests.push({ id: gid(), name: name(), table: null, oic: pick(OICS), status: 'pending', type: 'guest', group: '', checkedInAt: null });
  let si = 1;
  for (const [group, c] of [['PA', 8], ['FOHK', 6], ['Staff', 4]]) {
    for (let k = 0; k < c; k++) guests.push({ id: `S${String(si++).padStart(3, '0')}`, name: name(), table: null, oic: pick(OICS), status: 'pending', type: 'standby', group, checkedInAt: null });
  }
  return { eventName: 'Annual Gala Dinner 2026', boundaries, items, guests };
}
const blankData = () => ({ eventName: 'New Event', boundaries: [], items: [], guests: [] });

/* ---------- state ---------- */
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.guests) && Array.isArray(s.items) && Array.isArray(s.boundaries)) return s;
  } catch { /* ignore */ }
  return null;
}
let state = loadState() || demoData();
let stats = new Map();
const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } })();
const ui = {
  mode: prefs.mode || 'live', tool: 'select', split: prefs.split || 56,
  selItem: null,          // selected floor shape (design mode)
  focusTable: null,       // table id | '__none' | null — filters list + paste target
  sel: new Set(), anchor: null,
  clip: null,             // { mode: 'copy' | 'cut', ids, tsv }
  view: { x: 0, y: 0, k: 1 },
  tab: 'guests', filter: 'all', group: 'all', query: '', terms: [],
  sort: { key: 'id', dir: 1 }, includeSeated: false,
  draft: null, dropTarget: null, visibleIds: [], dotPos: new Map(),
};
const hist = { undo: [], redo: [] };

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* quota */ } }, 150);
}
const savePrefs = () => localStorage.setItem(PREF_KEY, JSON.stringify({ mode: ui.mode, split: ui.split }));

function pushUndo() {
  hist.undo.push(JSON.stringify(state));
  if (hist.undo.length > 150) hist.undo.shift();
  hist.redo.length = 0;
}
function undo() {
  if (!hist.undo.length) return toast('Nothing to undo');
  hist.redo.push(JSON.stringify(state));
  state = JSON.parse(hist.undo.pop());
  afterChange();
}
function redo() {
  if (!hist.redo.length) return toast('Nothing to redo');
  hist.undo.push(JSON.stringify(state));
  state = JSON.parse(hist.redo.pop());
  afterChange();
}

/* ---------- lookups / derived ---------- */
const tables = () => state.items.filter(i => i.kind === 'table');
const sortedTables = () => tables().sort((a, b) => natCmp(a.label, b.label));
const itemById = id => state.items.find(i => i.id === id);
const boundaryById = id => state.boundaries.find(b => b.id === id);
const shapeById = id => itemById(id) || boundaryById(id);
const guestById = id => state.guests.find(g => g.id === id);
const gmap = () => new Map(state.guests.map(g => [g.id, g]));
const tableLabel = id => (id && itemById(id)?.label) || '';
const focusLabel = () => ui.focusTable === '__none' ? 'Unassigned' : tableLabel(ui.focusTable);

function computeStats() {
  stats = new Map();
  for (const t of tables()) stats.set(t.id, { seats: +t.seats || 0, assigned: 0, arrived: 0, pending: 0, absent: 0, guests: [] });
  for (const g of state.guests) {
    const s = g.table && stats.get(g.table);
    if (s) { s.assigned++; s[g.status]++; s.guests.push(g); } else if (g.table) g.table = null;
  }
  for (const s of stats.values()) {
    s.guests.sort((a, b) => natCmp(a.id, b.id));
    s.missing = s.assigned - s.arrived;
    s.empty = Math.max(0, s.seats - s.arrived);
    s.over = Math.max(0, s.assigned - s.seats);
    // Green = all arrived · Blue = missing < half · Red = missing ≥ half
    s.color = !s.assigned ? 'none' : s.missing === 0 ? 'green' : s.missing < s.assigned / 2 ? 'blue' : 'red';
  }
}

function matchGuest(g, terms) {
  const hay = `${g.id} ${g.name} ${g.oic} ${g.group} ${tableLabel(g.table)}`.toLowerCase();
  return terms.every(t => hay.includes(t));
}

function visibleGuests() {
  let gs = state.guests;
  const f = ui.focusTable;
  if (f === '__none') gs = gs.filter(g => !g.table);
  else if (f) gs = gs.filter(g => g.table === f);
  switch (ui.filter) {
    case 'arrived': case 'pending': case 'absent': gs = gs.filter(g => g.status === ui.filter); break;
    case 'followup': gs = gs.filter(g => g.type !== 'standby' && g.status !== 'arrived'); break;
    case 'standby': gs = gs.filter(g => g.type === 'standby' && (ui.includeSeated || !g.table) && (ui.group === 'all' || (g.group || 'Other') === ui.group)); break;
  }
  if (ui.terms.length) gs = gs.filter(g => matchGuest(g, ui.terms));
  const { key, dir } = ui.sort;
  const ORDER = { arrived: 0, pending: 1, absent: 2 };
  const val = g => key === 'table' ? (tableLabel(g.table) || '￿') : g[key];
  gs = gs.slice().sort((a, b) => (key === 'status' ? ORDER[a.status] - ORDER[b.status] : natCmp(val(a), val(b))) * dir || natCmp(a.id, b.id));
  if (ui.filter === 'followup') gs.sort((a, b) => natCmp(a.oic || '￿', b.oic || '￿'));
  return gs;
}

function nextGuestId(prefix = 'G') {
  const re = new RegExp(`^${prefix}(\\d+)$`, 'i');
  let max = 0;
  for (const g of state.guests) { const m = g.id.match(re); if (m) max = Math.max(max, +m[1]); }
  return `${prefix}${String(max + 1).padStart(prefix === 'S' ? 3 : 4, '0')}`;
}
function nextTableLabel() {
  let max = 0;
  for (const t of tables()) { const m = String(t.label).match(/^T(\d+)$/i); if (m) max = Math.max(max, +m[1]); }
  return `T${max + 1}`;
}

/* =====================================================================
   RENDER
   ===================================================================== */
const svg = $('#svg'), world = $('#world'), tbody = $('#guestTbody');

function render() {
  computeStats();
  prune();
  renderHeader();
  renderToolbar();
  renderMap();
  renderProps();
  renderFocusCard();
  renderFilters();
  if (ui.tab === 'guests') renderList(); else renderSummary();
  renderActions();
}
function afterChange() { render(); save(); }

function prune() {
  const ids = new Set(state.guests.map(g => g.id));
  for (const id of ui.sel) if (!ids.has(id)) ui.sel.delete(id);
  if (ui.clip) { ui.clip.ids = ui.clip.ids.filter(id => ids.has(id)); if (!ui.clip.ids.length) ui.clip = null; }
  if (ui.selItem && !shapeById(ui.selItem)) ui.selItem = null;
  if (ui.focusTable && ui.focusTable !== '__none' && !itemById(ui.focusTable)) ui.focusTable = null;
}

function renderHeader() {
  const gs = state.guests.filter(g => g.type !== 'standby');
  const c = { arrived: 0, pending: 0, absent: 0 };
  gs.forEach(g => c[g.status]++);
  let seats = 0, empty = 0;
  for (const s of stats.values()) { seats += s.seats; empty += s.empty; }
  const pool = state.guests.filter(g => g.type === 'standby' && !g.table).length;
  const pct = gs.length ? Math.round(c.arrived / gs.length * 100) : 0;
  $('#stats').innerHTML = `
    <div class="stat main" title="Checked-in invited guests"><div class="bar"><i style="width:${pct}%"></i></div><b>${c.arrived}</b><span>/ ${gs.length} arrived · ${pct}%</span></div>
    <div class="stat"><b>${c.pending}</b><span>pending</span></div>
    <div class="stat warn"><b>${c.absent}</b><span>absent</span></div>
    <div class="stat" title="Seats minus checked-in"><b>${empty}</b><span>empty of ${seats} seats</span></div>
    <div class="stat sb"><b>${pool}</b><span>standby avail.</span></div>`;
  if (document.activeElement !== $('#eventName')) $('#eventName').value = state.eventName || '';
  document.title = `${state.eventName || 'Event'} · Table Planner`;
}

function hintText() {
  if (ui.mode === 'live') return 'Click table = focus & paste target · double-click = select its guests · drag empty space = lasso seats · drag seats onto a table to move';
  switch (ui.tool) {
    case 'boundary': return ui.draft ? 'Click to add corners · click the first point, double-click or Enter to finish · Esc to cancel' : 'Drag to draw a rectangular area, or click to start a custom shape';
    case 'round': case 'rect': case 'stage': return 'Click on the floor to place · Esc to cancel';
    default: return `Drag to move · corner handle resizes · drag empty space or hold Space to pan · ${MOD}D duplicate · Del delete`;
  }
}

function renderToolbar() {
  const design = ui.mode === 'design';
  document.body.classList.toggle('mode-design', design);
  document.body.classList.toggle('mode-live', !design);
  $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === ui.mode));
  $$('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === ui.tool));
  svg.dataset.tool = design ? ui.tool : 'live';
  $('#undoBtn').disabled = !hist.undo.length;
  $('#redoBtn').disabled = !hist.redo.length;
  $('#undoBtn').title = `Undo (${MOD}Z)`;
  $('#redoBtn').title = `Redo (${IS_MAC ? '⇧⌘Z' : 'Ctrl+Y'})`;
  $('#mapHint').textContent = hintText();
  $('#split').style.setProperty('--split', ui.split + '%');
}

/* ---------- floor map ---------- */
function seatPositions(t, n) {
  const out = [];
  if (!n) return out;
  const off = 13;
  if (t.shape === 'round') {
    const R = t.w / 2 + off;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n;
      out.push([t.x + R * Math.cos(a), t.y + R * Math.sin(a)]);
    }
  } else {
    const a = Math.ceil(n / 2), b = n - a;
    if (t.w >= t.h) {
      const L = t.x - t.w / 2;
      for (let i = 0; i < a; i++) out.push([L + (i + 0.5) * t.w / a, t.y - t.h / 2 - off]);
      for (let i = 0; i < b; i++) out.push([L + (i + 0.5) * t.w / b, t.y + t.h / 2 + off]);
    } else {
      const T = t.y - t.h / 2;
      for (let i = 0; i < a; i++) out.push([t.x - t.w / 2 - off, T + (i + 0.5) * t.h / a]);
      for (let i = 0; i < b; i++) out.push([t.x + t.w / 2 + off, T + (i + 0.5) * t.h / b]);
    }
  }
  return out;
}

function shapeMarkup(it, cls, pad = 0) {
  return it.shape === 'round'
    ? `<circle class="${cls}" cx="${it.x}" cy="${it.y}" r="${it.w / 2 + pad}"/>`
    : `<rect class="${cls}" x="${it.x - it.w / 2 - pad}" y="${it.y - it.h / 2 - pad}" width="${it.w + 2 * pad}" height="${it.h + 2 * pad}" rx="${it.kind === 'stage' ? 6 : 8 + pad}"/>`;
}
function selDecor(it) {
  const k = ui.view.k, pad = it.kind === 'table' ? 24 : 6, hs = 11 / k;
  return `<rect class="selbox" x="${it.x - it.w / 2 - pad}" y="${it.y - it.h / 2 - pad}" width="${it.w + 2 * pad}" height="${it.h + 2 * pad}"/>
    <rect class="handle" data-handle="${it.id}" x="${it.x + it.w / 2 - hs / 2}" y="${it.y + it.h / 2 - hs / 2}" width="${hs}" height="${hs}"/>`;
}

let mapRaf = 0;
const renderMapSoon = () => { if (!mapRaf) mapRaf = requestAnimationFrame(() => { mapRaf = 0; renderMap(); }); };

function renderMap() {
  const k = ui.view.k, design = ui.mode === 'design';
  const terms = ui.terms;
  const matches = terms.length ? new Set(state.guests.filter(g => matchGuest(g, terms)).map(g => g.id)) : null;
  const cutSet = ui.clip?.mode === 'cut' ? new Set(ui.clip.ids) : null;
  ui.dotPos = new Map();
  let h = '<rect class="bg" x="-50000" y="-50000" width="100000" height="100000"/>';

  for (const b of state.boundaries) {
    const pts = b.points.map(p => p.join(',')).join(' ');
    const sel = design && ui.selItem === b.id;
    const minx = Math.min(...b.points.map(p => p[0])), miny = Math.min(...b.points.map(p => p[1]));
    h += `<g class="boundary${sel ? ' sel' : ''}" data-boundary="${b.id}">
      <polygon class="bfill" points="${pts}"/>
      <polygon class="bhit" points="${pts}" style="stroke-width:${14 / k}"/>
      <text class="blabel" x="${minx + 14}" y="${miny + 26}">${esc(b.label || '')}</text>`;
    if (sel) b.points.forEach((p, i) => {
      const s = 11 / k;
      h += `<rect class="vertex" data-boundary="${b.id}" data-vertex="${i}" x="${p[0] - s / 2}" y="${p[1] - s / 2}" width="${s}" height="${s}"/>`;
    });
    h += '</g>';
  }

  for (const it of state.items.filter(i => i.kind === 'stage')) {
    const sel = design && ui.selItem === it.id;
    h += `<g class="stage" data-item="${it.id}">${shapeMarkup(it, 'top')}<text x="${it.x}" y="${it.y}" dy=".35em">${esc(it.label)}</text>${sel ? selDecor(it) : ''}</g>`;
  }

  for (const t of tables()) {
    const s = stats.get(t.id);
    const cls = ['table', `c-${s.color}`];
    if (ui.dropTarget === t.id) cls.push('drop');
    if (matches && !s.guests.some(g => matches.has(g.id))) cls.push('dim');
    h += `<g class="${cls.join(' ')}" data-table="${t.id}" data-item="${t.id}">`;
    if (ui.focusTable === t.id) h += shapeMarkup(t, 'ring', 26);
    h += shapeMarkup(t, 'top');
    const n = Math.max(t.seats, s.assigned);
    seatPositions(t, n).forEach(([x, y], i) => {
      const g = s.guests[i];
      if (!g) { h += `<circle class="seat empty" cx="${x}" cy="${y}" r="5.5"/>`; return; }
      ui.dotPos.set(g.id, [x, y]);
      const c = ['seat', `st-${g.status}`];
      if (g.type === 'standby') c.push('sb');
      if (i >= t.seats) c.push('over');
      if (matches?.has(g.id)) c.push('match');
      if (cutSet?.has(g.id)) c.push('cut');
      if (ui.sel.has(g.id)) c.push('sel');
      h += `<circle class="${c.join(' ')}" data-guest="${esc(g.id)}" cx="${x}" cy="${y}" r="7"><title>${esc(`${g.name} · ${g.id}\n${STATUS[g.status]}${g.oic ? ` · OIC ${g.oic}` : ''}${g.type === 'standby' ? ` · Standby ${g.group}` : ''}`)}</title></circle>`;
    });
    const ty = t.shape === 'round' ? t.y : t.y;
    h += `<text class="tlabel" x="${t.x}" y="${ty - 3}">${esc(t.label)}</text>`;
    h += `<text class="tcount" x="${t.x}" y="${ty + 13}">${s.arrived}/${s.assigned} in · ${s.seats}</text>`;
    if (s.over) h += `<text class="tover" x="${t.x}" y="${ty + 26}">+${s.over} over</text>`;
    if (design && ui.selItem === t.id) h += selDecor(t);
    h += '</g>';
  }

  if (ui.draft) {
    const pts = [...ui.draft.points];
    if (ui.draft.cursor) pts.push(ui.draft.cursor);
    h += `<polyline class="draft" points="${pts.map(p => p.join(',')).join(' ')}" style="stroke-width:2"/>`;
    ui.draft.points.forEach((p, i) => { h += `<circle class="draft-pt${i === 0 ? ' first' : ''}" cx="${p[0]}" cy="${p[1]}" r="${5 / k}"/>`; });
  }
  if (drag?.type === 'bndrect' && drag.moved) {
    const [x0, y0] = snapPt(drag.start), [x1, y1] = drag.cur;
    h += `<rect class="draft" x="${Math.min(x0, x1)}" y="${Math.min(y0, y1)}" width="${Math.abs(x1 - x0)}" height="${Math.abs(y1 - y0)}" style="stroke-width:2"/>`;
  }
  if (drag?.type === 'marquee' && drag.moved) {
    const r = normRect(drag.start, drag.cur);
    h += `<rect class="marquee" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`;
  }
  world.innerHTML = h;
  world.setAttribute('transform', `translate(${ui.view.x} ${ui.view.y}) scale(${k})`);
  $('#zoomLabel').textContent = `${Math.round(k * 100)}%`;
}
const normRect = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

/* ---------- properties (design) ---------- */
function renderProps() {
  const el = $('#props');
  const s = ui.mode === 'design' && ui.selItem ? shapeById(ui.selItem) : null;
  if (!s) { el.hidden = true; el.dataset.for = ''; return; }
  if (el.dataset.for === s.id && !el.hidden && document.activeElement?.tagName === 'INPUT' && el.contains(document.activeElement)) return;
  el.hidden = false;
  el.dataset.for = s.id;
  const field = (lbl, prop, val, type = 'text', extra = '') =>
    `<label><span>${lbl}</span><input data-prop="${prop}" type="${type}" value="${esc(val)}" ${extra}></label>`;
  let h;
  if (s.points) {
    h = `<div class="props-head"><b>Boundary</b><small>${s.points.length} corners</small></div>
      ${field('Name', 'label', s.label || '')}
      <p class="props-note">Drag the square handles to reshape; drag the outline to move.</p>`;
  } else if (s.kind === 'table') {
    const st = stats.get(s.id);
    h = `<div class="props-head"><b>Table</b><small>${st.assigned} assigned · ${st.arrived} in</small></div>
      ${field('Label', 'label', s.label)}
      ${field('Seats', 'seats', s.seats, 'number', 'min="0" max="40"')}
      <div class="seg small"><button data-pact="round" class="${s.shape === 'round' ? 'on' : ''}">Round</button><button data-pact="rect" class="${s.shape === 'rect' ? 'on' : ''}">Long</button></div>
      ${s.shape === 'round'
        ? field('Diameter', 'd', s.w, 'number', 'min="40" step="10"')
        : `<div class="row2">${field('Width', 'w', s.w, 'number', 'min="30" step="10"')}${field('Depth', 'h', s.h, 'number', 'min="20" step="10"')}</div>`}`;
  } else {
    h = `<div class="props-head"><b>Stage</b></div>
      ${field('Label', 'label', s.label)}
      <div class="row2">${field('Width', 'w', s.w, 'number', 'min="30" step="10"')}${field('Depth', 'h', s.h, 'number', 'min="20" step="10"')}</div>`;
  }
  h += `<div class="props-actions">
    ${!s.points && s.shape === 'rect' ? '<button data-pact="rotate" class="btn sm">Rotate 90°</button>' : ''}
    <button data-pact="dup" class="btn sm">Duplicate</button>
    <button data-pact="del" class="btn sm danger">Delete</button></div>`;
  el.innerHTML = h;
}

/* ---------- focused-table card (live) ---------- */
function renderFocusCard() {
  const el = $('#focusCard');
  const t = ui.focusTable && ui.focusTable !== '__none' ? itemById(ui.focusTable) : null;
  if (!t || ui.mode === 'design') { el.hidden = true; return; }
  const s = stats.get(t.id);
  const pool = state.guests.filter(g => g.type === 'standby' && !g.table);
  const groups = [...new Set(pool.map(g => g.group || 'Other'))].sort(natCmp);
  const label = { green: 'All arrived', blue: `${s.missing} missing`, red: `${s.missing} missing`, none: 'No guests' }[s.color];
  el.hidden = false;
  el.innerHTML = `
    <div class="fc-head"><span class="dot c-${s.color}"></span><b>${esc(t.label)}</b><span class="pill c-${s.color}">${label}</span><button class="x" data-fc="close" title="Clear focus">×</button></div>
    <div class="fc-stats">
      <div><b>${s.seats}</b><span>seats</span></div>
      <div><b>${s.arrived}</b><span>checked in</span></div>
      <div><b>${s.empty}</b><span>empty</span></div>
      <div><b>${s.assigned}</b><span>assigned</span></div>
    </div>
    ${s.over ? `<div class="fc-warn">Over capacity by ${s.over}</div>` : ''}
    <div class="fc-actions">
      <button class="btn sm" data-fc="selall" ${s.assigned ? '' : 'disabled'}>Select guests</button>
      ${ui.clip ? `<button class="btn sm primary" data-fc="paste">Paste ${ui.clip.ids.length} here</button>` : ''}
    </div>
    <select class="fc-fill" data-fc="fill">
      <option value="">+ Seat a standby (${pool.length} available)…</option>
      ${groups.map(gr => `<optgroup label="${esc(gr)}">${pool.filter(g => (g.group || 'Other') === gr).sort((a, b) => natCmp(a.id, b.id)).map(g => `<option value="${esc(g.id)}">${esc(g.name)} · ${esc(g.id)}</option>`).join('')}</optgroup>`).join('')}
    </select>`;
}

/* ---------- list filters ---------- */
function renderFilters() {
  const all = state.guests;
  const count = f => all.filter(f).length;
  const counts = {
    all: all.length,
    arrived: count(g => g.status === 'arrived'),
    pending: count(g => g.status === 'pending'),
    absent: count(g => g.status === 'absent'),
    followup: count(g => g.type !== 'standby' && g.status !== 'arrived'),
    standby: count(g => g.type === 'standby' && !g.table),
  };
  $$('#filterChips [data-filter]').forEach(b => {
    b.classList.toggle('on', b.dataset.filter === ui.filter);
    b.querySelector('i').textContent = counts[b.dataset.filter];
  });

  const gc = $('#groupChips');
  gc.hidden = ui.filter !== 'standby';
  if (!gc.hidden) {
    const sb = all.filter(g => g.type === 'standby');
    const groups = [...new Set(sb.map(g => g.group || 'Other'))].sort(natCmp);
    const avail = gr => sb.filter(g => !g.table && (gr === 'all' || (g.group || 'Other') === gr)).length;
    gc.innerHTML = ['all', ...groups].map(gr =>
      `<button data-group="${esc(gr)}" class="${ui.group === gr ? 'on' : ''}">${gr === 'all' ? 'All groups' : esc(gr)} <i>${avail(gr)}</i></button>`).join('') +
      `<label><input type="checkbox" id="incSeated" ${ui.includeSeated ? 'checked' : ''}> include seated</label>`;
  }

  const tf = $('#tableFilter');
  tf.innerHTML = `<option value="">All tables</option><option value="__none">Unassigned</option>` +
    sortedTables().map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join('');
  tf.value = ui.focusTable || '';
  tf.classList.toggle('active', !!ui.focusTable);
  $('#clearFocus').hidden = !ui.focusTable;
}

/* ---------- guest list ---------- */
function hl(s) {
  s = String(s ?? '');
  if (!ui.terms.length) return esc(s);
  const re = new RegExp(`(${ui.terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return s.split(re).map((p, i) => i % 2 ? `<mark>${esc(p)}</mark>` : esc(p)).join('');
}
function tableOptionList() {
  return sortedTables().map(t => {
    const s = stats.get(t.id);
    return { id: t.id, text: s.over ? `${t.label} · over +${s.over}` : `${t.label} · ${s.empty} empty` };
  });
}

function renderList() {
  const rows = visibleGuests();
  ui.visibleIds = rows.map(g => g.id);
  const opts = tableOptionList();
  const cutSet = ui.clip?.mode === 'cut' ? new Set(ui.clip.ids) : null;
  const follow = ui.filter === 'followup';
  let h = '', lastOic = null;
  for (const g of rows) {
    if (follow && (g.oic || '') !== lastOic) {
      lastOic = g.oic || '';
      const grp = rows.filter(x => (x.oic || '') === lastOic);
      const p = grp.filter(x => x.status === 'pending').length, a = grp.length - p;
      h += `<tr class="grouprow"><td colspan="7"><b>OIC: ${esc(lastOic || 'Not assigned')}</b><span>${p} pending · ${a} absent</span><button class="link" data-oic-select="${esc(lastOic)}">Select ${grp.length}</button></td></tr>`;
    }
    const isSb = g.type === 'standby';
    const none = !g.table;
    const tsel = `<select class="tsel${none ? (isSb ? ' sbpick' : ' none') : ''}" data-id="${esc(g.id)}" title="Move / assign table">
      <option value="">${isSb ? 'Assign to table…' : '— Unassigned —'}</option>
      ${opts.map(o => `<option value="${o.id}"${o.id === g.table ? ' selected' : ''}>${esc(o.text)}</option>`).join('')}</select>`;
    const ssel = `<select class="ssel st-${g.status}" data-id="${esc(g.id)}">${Object.entries(STATUS).map(([v, l]) => `<option value="${v}"${v === g.status ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    const act = g.status !== 'arrived'
      ? `<button class="mini" data-checkin="${esc(g.id)}">Check in</button>`
      : `<span class="time" title="Checked in">✓ ${fmtTime(g.checkedInAt)}</span>`;
    const cls = [ui.sel.has(g.id) ? 'selected' : '', cutSet?.has(g.id) ? 'cut' : ''].join(' ');
    h += `<tr data-id="${esc(g.id)}" draggable="true" class="${cls}">
      <td class="c-ck"><input type="checkbox" class="ck"${ui.sel.has(g.id) ? ' checked' : ''}></td>
      <td class="c-id">${hl(g.id)}</td>
      <td class="c-name" title="${esc(g.name)}">${hl(g.name)}${isSb ? `<span class="tag sb">${hl(g.group || 'Standby')}</span>` : ''}</td>
      <td class="c-table">${tsel}</td>
      <td class="c-oic">${hl(g.oic)}</td>
      <td class="c-status">${ssel}</td>
      <td class="c-act">${act}</td></tr>`;
  }
  if (!rows.length) h = `<tr class="emptyrow"><td colspan="7">No guests match${ui.focusTable ? ` in ${esc(focusLabel())}` : ''}.</td></tr>`;
  tbody.innerHTML = h;

  $$('#guestTable th[data-sort]').forEach(th => {
    th.querySelector('.arrow')?.remove();
    if (th.dataset.sort === ui.sort.key) th.insertAdjacentHTML('beforeend', `<span class="arrow">${ui.sort.dir > 0 ? '▲' : '▼'}</span>`);
  });
  syncCheckAll();
  $('#listFoot').innerHTML = `<span>Showing ${rows.length} of ${state.guests.length}</span>
    <span>Click / ${MOD}click / Shift+click to select · drag rows onto a map table · ${MOD}C ${MOD}X ${MOD}V · paste rows from Excel to import</span>`;
}

function renderSummary() {
  const rows = sortedTables().map(t => ({ t, s: stats.get(t.id) }));
  const tot = { seats: 0, assigned: 0, arrived: 0, pending: 0, absent: 0, empty: 0 };
  let body = '';
  for (const { t, s } of rows) {
    for (const k in tot) tot[k] += s[k];
    const pct = s.seats ? Math.round(s.arrived / s.seats * 100) : 0;
    const status = { green: 'All arrived', blue: `${s.missing} missing`, red: `${s.missing} missing`, none: 'No guests' }[s.color];
    body += `<tr data-table="${t.id}" class="${ui.focusTable === t.id ? 'focus' : ''}">
      <td><span class="tname"><span class="dot c-${s.color}"></span>${esc(t.label)}</span></td>
      <td>${s.seats}</td><td>${s.assigned}</td>
      <td>${s.arrived}<span class="meter"><i style="width:${Math.min(100, pct)}%"></i></span></td>
      <td>${s.pending}</td><td>${s.absent}</td>
      <td class="empty-num">${s.empty}</td>
      <td><span class="pill c-${s.color}">${status}</span>${s.over ? `<span class="pill over">+${s.over} over</span>` : ''}</td></tr>`;
  }
  const un = state.guests.filter(g => !g.table && g.type !== 'standby').length;
  const sb = state.guests.filter(g => !g.table && g.type === 'standby').length;
  body += `<tr data-table="__none" class="muted ${ui.focusTable === '__none' ? 'focus' : ''}"><td>Unassigned</td><td>–</td><td>${un}</td><td colspan="4"></td><td>${sb} standby in pool</td></tr>`;
  $('#summaryTable').innerHTML = `
    <thead><tr><th>Table</th><th>Total seats</th><th>Assigned</th><th>Checked-in</th><th>Pending</th><th>Absent</th><th>Empty seats</th><th>Status</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td>Total · ${rows.length} tables</td><td>${tot.seats}</td><td>${tot.assigned}</td><td>${tot.arrived}</td><td>${tot.pending}</td><td>${tot.absent}</td><td>${tot.empty}</td><td></td></tr></tfoot>`;
}

function renderActions() {
  const n = ui.sel.size;
  const sc = $('#selCount');
  sc.textContent = n ? `${n} selected` : 'None selected';
  sc.classList.toggle('has', !!n);
  $$('#actionbar [data-need-sel]').forEach(b => { b.disabled = !n; });
  const pb = $('#pasteBtn');
  pb.disabled = !ui.clip;
  pb.textContent = ui.clip ? `Paste ${ui.clip.ids.length} → ${focusLabel() || 'pick a table'}` : 'Paste';
  pb.classList.toggle('primary', !!ui.clip && !!ui.focusTable);
  $('#copyBtn').title = `Copy (${MOD}C)`; $('#cutBtn').title = `Cut (${MOD}X)`;
  $('#bulkMove').innerHTML = `<option value="">Move to…</option><option value="__none">Unassigned</option>` +
    tableOptionList().map(o => `<option value="${o.id}">${esc(o.text)}</option>`).join('');
}

function syncCheckAll() {
  const ck = $('#ckAll');
  const k = ui.visibleIds.filter(id => ui.sel.has(id)).length;
  ck.checked = ui.visibleIds.length > 0 && k === ui.visibleIds.length;
  ck.indeterminate = k > 0 && k < ui.visibleIds.length;
}
function syncSelection() {
  for (const tr of tbody.querySelectorAll('tr[data-id]')) {
    const on = ui.sel.has(tr.dataset.id);
    tr.classList.toggle('selected', on);
    const ck = tr.querySelector('.ck');
    if (ck) ck.checked = on;
  }
  syncCheckAll();
  renderActions();
  renderMapSoon();
}
function scrollRowIntoView(id) {
  tbody.querySelector(`tr[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
}

/* =====================================================================
   ACTIONS
   ===================================================================== */
function setFocus(id) {
  ui.focusTable = id || null;
  render();
}
function setMode(m) {
  ui.mode = m; ui.tool = 'select'; ui.draft = null;
  if (m === 'live') ui.selItem = null;
  savePrefs(); render();
}
function setTool(t) {
  ui.tool = t; ui.draft = null;
  if (t !== 'select') ui.selItem = null;
  render();
}

function setStatus(ids, st) {
  const m = gmap();
  const list = ids.map(id => m.get(id)).filter(g => g && g.status !== st);
  if (!list.length) return;
  pushUndo();
  for (const g of list) { g.status = st; g.checkedInAt = st === 'arrived' ? Date.now() : null; }
  afterChange();
  if (list.length > 1) toast(`${list.length} guests → ${STATUS[st]}`, { undo: true });
}

function checkIn(id) {
  const g = guestById(id);
  if (!g) return;
  if (g.status === 'arrived') return toast(`${g.name} already checked in at ${fmtTime(g.checkedInAt)} · ${tableLabel(g.table) || 'no table'}`, { warn: true });
  setStatus([id], 'arrived');
  toast(`✓ ${g.name} checked in — ${tableLabel(g.table) ? `Table ${tableLabel(g.table)}` : 'no table assigned'}${g.oic ? ` · OIC ${g.oic}` : ''}`, { ok: true, undo: true });
  const tr = tbody.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
  if (tr) { tr.classList.add('flash'); scrollRowIntoView(id); }
}

function moveGuests(ids, tid) {
  tid = tid && tid !== '__none' ? tid : null;
  const m = gmap();
  const list = ids.map(id => m.get(id)).filter(g => g && g.table !== tid);
  if (!list.length) return;
  pushUndo();
  for (const g of list) {
    g.table = tid;
    // Standby fill-ins are on site: seating them checks them in.
    if (tid && g.type === 'standby' && g.status !== 'arrived') { g.status = 'arrived'; g.checkedInAt = Date.now(); }
  }
  afterChange();
  const s = tid && stats.get(tid);
  let msg = `Moved ${plural(list.length, 'guest')} → ${tid ? tableLabel(tid) : 'Unassigned'}`;
  if (s?.over) msg += ` · OVER capacity by ${s.over}`;
  else if (s) msg += ` · ${s.empty} empty seat${s.empty === 1 ? '' : 's'}`;
  toast(msg, { undo: true, warn: !!s?.over });
}

function deleteGuests(ids) {
  const set = new Set(ids);
  if (!set.size) return;
  pushUndo();
  state.guests = state.guests.filter(g => !set.has(g.id));
  ui.sel.clear();
  afterChange();
  toast(`Deleted ${plural(set.size, 'guest')}`, { undo: true });
}

function selectTableGuests(tid, additive) {
  const ids = (stats.get(tid)?.guests || []).map(g => g.id);
  if (!additive) ui.sel = new Set(ids); else ids.forEach(id => ui.sel.add(id));
  ui.anchor = ids[0] || null;
  syncSelection();
  toast(`Selected ${plural(ids.length, 'guest')} at ${tableLabel(tid)}`);
}

/* ---------- clipboard ---------- */
function toTSV(ids) {
  const m = gmap();
  const gs = ids.map(id => m.get(id)).filter(Boolean)
    .sort((a, b) => natCmp(tableLabel(a.table) || '￿', tableLabel(b.table) || '￿') || natCmp(a.id, b.id));
  const clean = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  return [['ID', 'Name', 'Table', 'OIC', 'Status', 'Type', 'Group'].join('\t'),
    ...gs.map(g => [g.id, g.name, tableLabel(g.table), g.oic, STATUS[g.status], g.type === 'standby' ? 'Standby' : 'Guest', g.group].map(clean).join('\t'))].join('\n');
}
function doCopy(mode) {
  const ids = [...ui.sel].filter(id => guestById(id));
  if (!ids.length) { toast('Select guests first'); return null; }
  const tsv = toTSV(ids);
  ui.clip = { mode, ids, tsv };
  render();
  toast(`${mode === 'cut' ? 'Cut' : 'Copied'} ${plural(ids.length, 'guest')} — ${ui.focusTable ? `press ${MOD}V to paste into ${focusLabel()}` : `click a table, then ${MOD}V`}${mode === 'copy' ? ' (also on clipboard for Excel)' : ''}`);
  return tsv;
}
function pasteInternal() {
  const clip = ui.clip;
  if (!clip) return toast('Nothing to paste');
  if (!ui.focusTable) return toast('Pick a paste target: click a table on the map, or choose one in the table filter', { warn: true });
  const tid = ui.focusTable === '__none' ? null : ui.focusTable;
  if (clip.mode === 'cut') {
    const ids = clip.ids.filter(id => guestById(id));
    ui.clip = null;
    moveGuests(ids, tid);
    ui.sel = new Set(ids);
    syncSelection();
    return;
  }
  // copy → duplicates with fresh IDs (e.g. the same person needs a second seat / plus-one placeholder)
  pushUndo();
  const m = gmap(), newIds = [];
  for (const id of clip.ids) {
    const g = m.get(id);
    if (!g) continue;
    const ng = { ...g, id: nextGuestId(g.type === 'standby' ? 'S' : 'G'), table: tid, status: 'pending', checkedInAt: null };
    if (tid && ng.type === 'standby') { ng.status = 'arrived'; ng.checkedInAt = Date.now(); }
    state.guests.push(ng);
    newIds.push(ng.id);
  }
  ui.sel = new Set(newIds);
  afterChange();
  toast(`Pasted ${newIds.length} ${newIds.length === 1 ? 'copy' : 'copies'} into ${tid ? tableLabel(tid) : 'Unassigned'} (new IDs ${newIds[0]}${newIds.length > 1 ? '…' : ''})`, { undo: true });
}

/* ---------- import / export ---------- */
function parseDelimited(text) {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = firstLine.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
const parseStatus = v => /arriv|check|yes|present|✓|attend/i.test(v) ? 'arrived' : /absent|no.?show|declin|^no$/i.test(v) ? 'absent' : 'pending';

function importGuests(rows, source) {
  if (!rows.length) return toast('Nothing to import', { warn: true });
  let idx = { id: 0, name: 1, table: 2, oic: 3, status: 4, type: 5, group: 6 };
  const H = rows[0].map(h => h.trim().toLowerCase());
  const isHeader = H.some(h => /^(guest\s*)?(id|name)$|^oic$|^table/.test(h));
  if (isHeader) {
    idx = {};
    const set = (k, i) => { if (idx[k] === undefined) idx[k] = i; };
    H.forEach((h, i) => {
      if (/^(guest\s*)?(id|no\.?|#)$/.test(h)) set('id', i);
      else if (/name/.test(h)) set('name', i);
      else if (/table/.test(h)) set('table', i);
      else if (/oic|officer|in.?charge|host/.test(h)) set('oic', i);
      else if (/status|rsvp|check/.test(h)) set('status', i);
      else if (/type|category/.test(h)) set('type', i);
      else if (/group|pool|dept/.test(h)) set('group', i);
    });
    rows = rows.slice(1);
  } else if (rows.every(r => r.length === 1)) {
    idx = { name: 0 };   // a plain list of names
  }
  const get = (r, k) => idx[k] === undefined ? '' : String(r[idx[k]] ?? '').trim();
  const byId = new Map(state.guests.map(g => [g.id.toLowerCase(), g]));
  const tIndex = new Map();
  for (const t of tables()) {
    tIndex.set(String(t.label).toLowerCase(), t.id);
    tIndex.set(t.id.toLowerCase(), t.id);
    const m = String(t.label).match(/^t\s*(\d+)$/i);
    if (m) tIndex.set(m[1], t.id);
  }
  const defaultTable = ui.focusTable && ui.focusTable !== '__none' ? ui.focusTable : null;
  const hasTable = idx.table !== undefined;

  pushUndo();
  let added = 0, updated = 0;
  const touched = [];
  for (const r of rows) {
    const name = get(r, 'name');
    let id = get(r, 'id');
    if (!name && !id) continue;
    const tRaw = get(r, 'table');
    const table = hasTable ? (tRaw ? tIndex.get(tRaw.toLowerCase()) ?? null : null) : defaultTable;
    const stRaw = get(r, 'status');
    const typeRaw = get(r, 'type');
    const group = get(r, 'group');
    const type = /stand|^sb$/i.test(typeRaw) ? 'standby' : 'guest';
    const ex = id && byId.get(id.toLowerCase());
    if (ex) {
      if (name) ex.name = name;
      if (hasTable) ex.table = table;
      if (get(r, 'oic')) ex.oic = get(r, 'oic');
      if (stRaw) { const st = parseStatus(stRaw); if (st !== ex.status) { ex.status = st; ex.checkedInAt = st === 'arrived' ? Date.now() : null; } }
      if (typeRaw) ex.type = type;
      if (idx.group !== undefined) ex.group = group;
      updated++; touched.push(ex.id);
    } else {
      if (!id) id = nextGuestId(type === 'standby' ? 'S' : 'G');
      const st = parseStatus(stRaw);
      const g = { id, name: name || id, table, oic: get(r, 'oic'), status: st, type, group, checkedInAt: st === 'arrived' ? Date.now() : null };
      state.guests.push(g);
      byId.set(id.toLowerCase(), g);
      added++; touched.push(id);
    }
  }
  if (!added && !updated) { hist.undo.pop(); return toast('No guest rows found', { warn: true }); }
  ui.sel = new Set(touched);
  afterChange();
  toast(`Imported from ${source}: ${added} added, ${updated} updated${!hasTable && defaultTable ? ` → ${tableLabel(defaultTable)}` : ''}`, { undo: true, ok: true });
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportCSV() {
  const q = v => { v = String(v ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const lines = [['Guest ID', 'Name', 'Table', 'OIC', 'Status', 'Type', 'Group', 'Checked in'].join(',')];
  for (const g of [...state.guests].sort((a, b) => natCmp(a.id, b.id))) {
    lines.push([g.id, g.name, tableLabel(g.table), g.oic, STATUS[g.status], g.type === 'standby' ? 'Standby' : 'Guest', g.group, g.checkedInAt ? new Date(g.checkedInAt).toISOString() : ''].map(q).join(','));
  }
  download(`${(state.eventName || 'guests').replace(/[^\w-]+/g, '_')}_guests.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
}
function importProject(text) {
  let s;
  try { s = JSON.parse(text); } catch { return toast('Not a valid JSON file', { warn: true }); }
  if (!s || !Array.isArray(s.guests) || !Array.isArray(s.items) || !Array.isArray(s.boundaries)) return toast('JSON is missing guests / items / boundaries', { warn: true });
  pushUndo();
  state = s;
  ui.sel.clear(); ui.focusTable = null; ui.selItem = null; ui.clip = null;
  afterChange(); fit();
  toast('Project imported', { undo: true, ok: true });
}
function replaceState(s, msg) {
  pushUndo();
  state = s;
  ui.sel.clear(); ui.focusTable = null; ui.selItem = null; ui.clip = null; ui.draft = null;
  afterChange(); fit();
  toast(msg, { undo: true });
}

/* ---------- floor plan editing ---------- */
function placeItem(tool, p) {
  pushUndo();
  const x = snap(p.x), y = snap(p.y);
  let it;
  if (tool === 'round') it = { id: uid('t'), kind: 'table', shape: 'round', x, y, w: 100, h: 100, seats: 10, label: nextTableLabel() };
  else if (tool === 'rect') it = { id: uid('t'), kind: 'table', shape: 'rect', x, y, w: 200, h: 60, seats: 8, label: nextTableLabel() };
  else it = { id: uid('s'), kind: 'stage', shape: 'rect', x, y, w: 360, h: 100, label: 'Stage' };
  state.items.push(it);
  ui.selItem = it.id;
  ui.tool = 'select';
  afterChange();
}
function duplicateShape(id) {
  const s = shapeById(id);
  if (!s) return;
  pushUndo();
  if (s.points) {
    const b = { id: uid('b'), label: `${s.label || 'Area'} copy`, points: s.points.map(([x, y]) => [x + 40, y + 40]) };
    state.boundaries.push(b); ui.selItem = b.id;
  } else {
    const c = { ...s, id: uid(s.kind === 'table' ? 't' : 's'), x: s.x + 40, y: s.y + 40 };
    if (c.kind === 'table') c.label = nextTableLabel();
    state.items.push(c); ui.selItem = c.id;
  }
  afterChange();
}
function deleteShape(id) {
  const s = shapeById(id);
  if (!s) return;
  pushUndo();
  let freed = 0;
  if (s.points) state.boundaries = state.boundaries.filter(b => b.id !== id);
  else {
    state.items = state.items.filter(i => i.id !== id);
    state.guests.forEach(g => { if (g.table === id) { g.table = null; freed++; } });
  }
  if (ui.focusTable === id) ui.focusTable = null;
  ui.selItem = null;
  afterChange();
  toast(`Deleted ${s.label || 'shape'}${freed ? ` · ${plural(freed, 'guest')} now unassigned` : ''}`, { undo: true });
}
function addDraftPoint(p) {
  const s = snapPt(p), pts = ui.draft.points, first = pts[0], now = Date.now();
  if (pts.length >= 3 && Math.hypot(s[0] - first[0], s[1] - first[1]) <= 14 / ui.view.k) return finishDraft();
  if (ui.draft.lastT && now - ui.draft.lastT < 350) return finishDraft();   // double-click
  const last = pts[pts.length - 1];
  if (!last || last[0] !== s[0] || last[1] !== s[1]) pts.push(s);
  ui.draft.lastT = now;
  render();
}
function finishDraft() {
  const pts = ui.draft?.points || [];
  if (pts.length < 3) return toast('A boundary needs at least 3 corners', { warn: true });
  pushUndo();
  const b = { id: uid('b'), label: state.boundaries.length ? `Area ${state.boundaries.length + 1}` : 'Room', points: pts };
  state.boundaries.push(b);
  ui.draft = null; ui.tool = 'select'; ui.selItem = b.id;
  afterChange();
}

/* ---------- view ---------- */
function applyView() { renderMapSoon(); }
function toWorld(e) {
  const r = svg.getBoundingClientRect();
  return { x: (e.clientX - r.left - ui.view.x) / ui.view.k, y: (e.clientY - r.top - ui.view.y) / ui.view.k };
}
function zoomAt(cx, cy, f) {
  const r = svg.getBoundingClientRect();
  const k2 = clamp(ui.view.k * f, 0.15, 4);
  const wx = (cx - r.left - ui.view.x) / ui.view.k, wy = (cy - r.top - ui.view.y) / ui.view.k;
  ui.view.x = cx - r.left - wx * k2;
  ui.view.y = cy - r.top - wy * k2;
  ui.view.k = k2;
  applyView();
}
function fit() {
  const r = svg.getBoundingClientRect();
  if (!r.width) return;
  const xs = [], ys = [];
  state.boundaries.forEach(b => b.points.forEach(([x, y]) => { xs.push(x); ys.push(y); }));
  state.items.forEach(i => { const pad = i.kind === 'table' ? 24 : 0; xs.push(i.x - i.w / 2 - pad, i.x + i.w / 2 + pad); ys.push(i.y - i.h / 2 - pad, i.y + i.h / 2 + pad); });
  if (!xs.length) { ui.view = { x: r.width / 2 - 400, y: r.height / 2 - 300, k: 1 }; return applyView(); }
  const bx = Math.min(...xs), by = Math.min(...ys), bw = Math.max(...xs) - bx, bh = Math.max(...ys) - by;
  const top = 64, bottom = 84, side = 24;
  const k = clamp(Math.min((r.width - 2 * side) / bw, (r.height - top - bottom) / bh), 0.15, 2);
  ui.view = { k, x: (r.width - bw * k) / 2 - bx * k, y: top + (r.height - top - bottom - bh * k) / 2 - by * k };
  applyView();
}

/* =====================================================================
   EVENTS — map
   ===================================================================== */
let drag = null, spaceDown = false, lastTableClick = {};

svg.addEventListener('pointerdown', e => {
  if (e.button === 2) return;
  const p = toWorld(e), tgt = e.target, design = ui.mode === 'design';
  const mod = e.shiftKey || e.metaKey || e.ctrlKey;
  const base = { sx: e.clientX, sy: e.clientY, start: p, moved: false };
  document.activeElement?.blur?.();

  if (e.button === 1 || spaceDown) {
    e.preventDefault();
    drag = { ...base, type: 'pan', vx: ui.view.x, vy: ui.view.y };
    svg.classList.add('grabbing');
    return;
  }
  if (design && ui.tool === 'boundary') {
    if (ui.draft?.points.length) addDraftPoint(p);
    else drag = { ...base, type: 'bndrect', cur: snapPt(p) };
    return;
  }
  if (design && ['round', 'rect', 'stage'].includes(ui.tool)) { placeItem(ui.tool, p); return; }

  const seat = tgt.closest('[data-guest]');
  if (seat) {
    const id = seat.dataset.guest, was = ui.sel.has(id);
    if (mod) { was ? ui.sel.delete(id) : ui.sel.add(id); }
    else if (!was) ui.sel = new Set([id]);
    ui.anchor = id;
    syncSelection();
    scrollRowIntoView(id);
    drag = { ...base, type: 'guests', collapse: !mod && was ? id : null };
    return;
  }

  if (design) {
    const handle = tgt.closest('[data-handle]');
    if (handle) { drag = { ...base, type: 'resize', id: handle.dataset.handle }; return; }
    const vtx = tgt.closest('[data-vertex]');
    if (vtx) { drag = { ...base, type: 'vertex', id: vtx.dataset.boundary, idx: +vtx.dataset.vertex }; return; }
    const itemEl = tgt.closest('[data-item]');
    if (itemEl) {
      const it = itemById(itemEl.dataset.item);
      ui.selItem = it.id;
      if (it.kind === 'table') ui.focusTable = it.id;
      drag = { ...base, type: 'move', id: it.id, orig: { x: it.x, y: it.y } };
      render();
      return;
    }
    const bEl = tgt.closest('[data-boundary]');
    if (bEl) {
      const b = boundaryById(bEl.dataset.boundary);
      ui.selItem = b.id;
      drag = { ...base, type: 'move', id: b.id, boundary: true, orig: b.points.map(q => [...q]) };
      render();
      return;
    }
    drag = { ...base, type: 'pan', vx: ui.view.x, vy: ui.view.y, clear: true };
    svg.classList.add('grabbing');
    return;
  }

  const tEl = tgt.closest('[data-table]');
  if (tEl) { drag = { ...base, type: 'tableclick', id: tEl.dataset.table, mod }; return; }
  drag = { ...base, type: 'marquee', cur: p, additive: mod, base: new Set(ui.sel) };
});

window.addEventListener('pointermove', e => {
  if (!drag) {
    if (ui.draft && ui.mode === 'design' && e.target.closest?.('#svg')) { ui.draft.cursor = snapPt(toWorld(e)); renderMapSoon(); }
    return;
  }
  if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
  const first = !drag.moved;
  drag.moved = true;
  const p = toWorld(e);
  switch (drag.type) {
    case 'pan':
      ui.view.x = drag.vx + e.clientX - drag.sx;
      ui.view.y = drag.vy + e.clientY - drag.sy;
      applyView();
      break;
    case 'move': {
      if (first) pushUndo();
      const dx = snap(p.x - drag.start.x), dy = snap(p.y - drag.start.y);
      if (drag.boundary) boundaryById(drag.id).points = drag.orig.map(([x, y]) => [x + dx, y + dy]);
      else { const it = itemById(drag.id); it.x = drag.orig.x + dx; it.y = drag.orig.y + dy; }
      renderMapSoon();
      break;
    }
    case 'resize': {
      if (first) pushUndo();
      const it = itemById(drag.id);
      const w = Math.max(30, snap(Math.abs(p.x - it.x) * 2)), h = Math.max(20, snap(Math.abs(p.y - it.y) * 2));
      if (it.shape === 'round') it.w = it.h = Math.max(40, Math.max(w, h));
      else { it.w = w; it.h = h; }
      renderMapSoon();
      break;
    }
    case 'vertex':
      if (first) pushUndo();
      boundaryById(drag.id).points[drag.idx] = snapPt(p);
      renderMapSoon();
      break;
    case 'bndrect':
      drag.cur = snapPt(p);
      renderMapSoon();
      break;
    case 'marquee': {
      drag.cur = p;
      const r = normRect(drag.start, p);
      const next = drag.additive ? new Set(drag.base) : new Set();
      for (const [id, [x, y]] of ui.dotPos) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) next.add(id);
      ui.sel = next;
      syncSelection();
      break;
    }
    case 'guests': {
      if (!ui.sel.size) break;
      const ghost = $('#ghost');
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const tid = el?.closest?.('[data-table]')?.dataset.table || null;
      if (tid !== ui.dropTarget) { ui.dropTarget = tid; renderMapSoon(); }
      ghost.hidden = false;
      ghost.textContent = `Move ${plural(ui.sel.size, 'guest')}${tid ? ` → ${tableLabel(tid)}` : ''}`;
      ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 12}px)`;
      break;
    }
  }
});

window.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  svg.classList.remove('grabbing');
  switch (d.type) {
    case 'pan':
      if (!d.moved && d.clear) { ui.selItem = null; ui.focusTable = null; render(); }
      break;
    case 'move': case 'resize': case 'vertex':
      if (d.moved) afterChange();
      break;
    case 'bndrect': {
      const [x0, y0] = snapPt(d.start), [x1, y1] = d.cur;
      if (d.moved && Math.abs(x1 - x0) >= 20 && Math.abs(y1 - y0) >= 20) {
        pushUndo();
        const b = { id: uid('b'), label: state.boundaries.length ? `Area ${state.boundaries.length + 1}` : 'Room',
          points: [[Math.min(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.max(y0, y1)], [Math.min(x0, x1), Math.max(y0, y1)]] };
        state.boundaries.push(b);
        ui.tool = 'select'; ui.selItem = b.id;
        afterChange();
      } else {
        ui.draft = { points: [[x0, y0]], cursor: null, lastT: Date.now() };
        render();
      }
      break;
    }
    case 'marquee':
      if (!d.moved && !d.additive) { ui.sel.clear(); ui.focusTable = null; render(); }
      else renderMapSoon();
      break;
    case 'guests': {
      $('#ghost').hidden = true;
      const tid = ui.dropTarget;
      ui.dropTarget = null;
      if (d.moved && tid) moveGuests([...ui.sel], tid);
      else if (!d.moved && d.collapse) { ui.sel = new Set([d.collapse]); syncSelection(); }
      else renderMapSoon();
      break;
    }
    case 'tableclick': {
      const now = Date.now();
      if (lastTableClick.id === d.id && now - lastTableClick.t < 400) { lastTableClick = {}; selectTableGuests(d.id, d.mod); }
      else {
        lastTableClick = { id: d.id, t: now };
        if (d.mod) selectTableGuests(d.id, true);
        else setFocus(d.id);
      }
      break;
    }
  }
});

svg.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY, -50, 50) * 0.01));
  else { ui.view.x -= e.deltaX; ui.view.y -= e.deltaY; applyView(); }
}, { passive: false });

/* HTML5 drag from the guest list onto a map table */
const DND = 'application/x-guest-ids';
svg.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes(DND)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const tid = e.target.closest?.('[data-table]')?.dataset.table || null;
  if (tid !== ui.dropTarget) { ui.dropTarget = tid; renderMapSoon(); }
});
svg.addEventListener('dragleave', e => { if (!svg.contains(e.relatedTarget)) { ui.dropTarget = null; renderMapSoon(); } });
svg.addEventListener('drop', e => {
  e.preventDefault();
  let ids = [];
  try { ids = JSON.parse(e.dataTransfer.getData(DND) || '[]'); } catch { /* ignore */ }
  const tid = ui.dropTarget;
  ui.dropTarget = null;
  if (tid && ids.length) moveGuests(ids, tid); else renderMapSoon();
});

$('#zoomIn').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.25); };
$('#zoomOut').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 0.8); };
$('#zoomFit').onclick = fit;

$$('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$$('#modeSeg button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

/* properties panel */
let propsUndo = false;
$('#props').addEventListener('focusin', () => { propsUndo = false; });
$('#props').addEventListener('input', e => {
  const prop = e.target.dataset.prop, s = shapeById(ui.selItem);
  if (!prop || !s) return;
  const v = e.target.value, num = parseFloat(v);
  if (prop !== 'label' && !Number.isFinite(num)) return;
  if (!propsUndo) { pushUndo(); propsUndo = true; }
  if (prop === 'label') s.label = v;
  else if (prop === 'seats') s.seats = clamp(Math.round(num), 0, 40);
  else if (prop === 'd') s.w = s.h = clamp(num, 40, 400);
  else if (prop === 'w') s.w = clamp(num, 30, 3000);
  else if (prop === 'h') s.h = clamp(num, 20, 3000);
  afterChange();
});
$('#props').addEventListener('click', e => {
  const a = e.target.closest('[data-pact]')?.dataset.pact, s = shapeById(ui.selItem);
  if (!a || !s) return;
  if (a === 'dup') return duplicateShape(s.id);
  if (a === 'del') return deleteShape(s.id);
  pushUndo();
  if (a === 'round' && s.shape !== 'round') { s.shape = 'round'; s.w = s.h = 100; }
  if (a === 'rect' && s.shape !== 'rect') { s.shape = 'rect'; s.w = 200; s.h = 60; }
  if (a === 'rotate') [s.w, s.h] = [s.h, s.w];
  $('#props').dataset.for = '';
  afterChange();
});

/* focus card */
$('#focusCard').addEventListener('click', e => {
  const a = e.target.closest('[data-fc]')?.dataset.fc;
  if (a === 'close') setFocus(null);
  if (a === 'selall') selectTableGuests(ui.focusTable, false);
  if (a === 'paste') pasteInternal();
});
$('#focusCard').addEventListener('change', e => {
  if (e.target.dataset.fc === 'fill' && e.target.value) moveGuests([e.target.value], ui.focusTable);
});

/* splitter */
$('#splitter').addEventListener('pointerdown', e => {
  const sp = e.currentTarget, main = $('#split').getBoundingClientRect();
  sp.setPointerCapture(e.pointerId);
  sp.classList.add('dragging');
  const move = ev => { ui.split = clamp((ev.clientX - main.left) / main.width * 100, 25, 75); $('#split').style.setProperty('--split', ui.split + '%'); };
  const up = () => { sp.classList.remove('dragging'); sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up); savePrefs(); };
  sp.addEventListener('pointermove', move);
  sp.addEventListener('pointerup', up);
});

/* =====================================================================
   EVENTS — list
   ===================================================================== */
function clickGuest(id, e, toggle) {
  const mod = e.metaKey || e.ctrlKey;
  if (e.shiftKey && ui.anchor && ui.visibleIds.includes(ui.anchor)) {
    const a = ui.visibleIds.indexOf(ui.anchor), b = ui.visibleIds.indexOf(id);
    const range = ui.visibleIds.slice(Math.min(a, b), Math.max(a, b) + 1);
    if (mod || toggle) range.forEach(x => ui.sel.add(x)); else ui.sel = new Set(range);
  } else if (mod || toggle) {
    ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id);
    ui.anchor = id;
  } else {
    ui.sel = new Set([id]);
    ui.anchor = id;
  }
  syncSelection();
}

tbody.addEventListener('click', e => {
  const oic = e.target.closest('[data-oic-select]');
  if (oic) {
    const o = oic.dataset.oicSelect;
    const ids = visibleGuests().filter(g => (g.oic || '') === o).map(g => g.id);
    ui.sel = new Set(ids); syncSelection();
    return toast(`Selected ${plural(ids.length, 'guest')} for ${o || 'no OIC'} — ${MOD}C to copy the list`);
  }
  const ci = e.target.closest('[data-checkin]');
  if (ci) return checkIn(ci.dataset.checkin);
  const tr = e.target.closest('tr[data-id]');
  if (!tr || e.target.closest('select, button')) return;
  clickGuest(tr.dataset.id, e, e.target.classList.contains('ck'));
});
tbody.addEventListener('dblclick', e => {
  const tr = e.target.closest('tr[data-id]');
  if (tr && !e.target.closest('select, button, input')) openGuestDialog(tr.dataset.id);
});
tbody.addEventListener('change', e => {
  const id = e.target.dataset.id;
  if (e.target.classList.contains('tsel')) moveGuests([id], e.target.value || null);
  if (e.target.classList.contains('ssel')) setStatus([id], e.target.value);
});
tbody.addEventListener('dragstart', e => {
  const tr = e.target.closest?.('tr[data-id]');
  if (!tr) return;
  if (!ui.sel.has(tr.dataset.id)) { ui.sel = new Set([tr.dataset.id]); ui.anchor = tr.dataset.id; syncSelection(); }
  e.dataTransfer.setData(DND, JSON.stringify([...ui.sel]));
  e.dataTransfer.setData('text/plain', toTSV([...ui.sel]));
  e.dataTransfer.effectAllowed = 'copyMove';
  const img = $('#dragImg');
  img.textContent = `Move ${plural(ui.sel.size, 'guest')} — drop on a table`;
  e.dataTransfer.setDragImage(img, 12, 12);
});

$('#ckAll').addEventListener('change', e => {
  if (e.target.checked) ui.visibleIds.forEach(id => ui.sel.add(id));
  else ui.visibleIds.forEach(id => ui.sel.delete(id));
  syncSelection();
});
$('#guestTable thead').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]');
  if (!th) return;
  const k = th.dataset.sort;
  ui.sort = { key: k, dir: ui.sort.key === k ? -ui.sort.dir : 1 };
  renderList();
});

const search = $('#search');
search.addEventListener('input', () => {
  ui.query = search.value;
  ui.terms = ui.query.toLowerCase().split(/\s+/).filter(Boolean);
  renderList();
  renderMapSoon();
});
search.addEventListener('keydown', e => {
  if (e.key === 'Escape') { search.value = ''; search.dispatchEvent(new Event('input')); return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const rows = visibleGuests();
  const q = ui.query.trim().toLowerCase();
  const exact = rows.find(g => g.id.toLowerCase() === q);
  const target = exact || (rows.length === 1 ? rows[0] : null);
  if (target) { checkIn(target.id); search.select(); }
  else if (!rows.length) toast('No match', { warn: true });
  else toast(`${rows.length} matches — refine the search, or click Check in on the right row`);
});

$('#filterChips').addEventListener('click', e => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  ui.filter = b.dataset.filter;
  if (ui.filter === 'standby' && ui.focusTable) ui.focusTable = null;
  render();
});
$('#groupChips').addEventListener('click', e => {
  const b = e.target.closest('[data-group]');
  if (b) { ui.group = b.dataset.group; render(); }
});
$('#groupChips').addEventListener('change', e => {
  if (e.target.id === 'incSeated') { ui.includeSeated = e.target.checked; render(); }
});
$('#tableFilter').addEventListener('change', e => setFocus(e.target.value || null));
$('#clearFocus').addEventListener('click', () => setFocus(null));

$$('.tabs [data-tab]').forEach(b => b.addEventListener('click', () => {
  ui.tab = b.dataset.tab;
  $$('.tabs [data-tab]').forEach(x => x.classList.toggle('on', x === b));
  $('#guestsView').hidden = ui.tab !== 'guests';
  $('#tablesView').hidden = ui.tab !== 'tables';
  render();
}));
$('#summaryTable').addEventListener('click', e => {
  const tr = e.target.closest('tbody tr[data-table]');
  if (tr) setFocus(tr.dataset.table);
});
$('#summaryTable').addEventListener('dblclick', e => {
  const tr = e.target.closest('tbody tr[data-table]');
  if (tr) { ui.focusTable = tr.dataset.table; $('.tabs [data-tab="guests"]').click(); }
});

/* action bar */
$('#addGuestBtn').addEventListener('click', () => openGuestDialog(null));
$$('#actionbar [data-bulk]').forEach(b => b.addEventListener('click', () => setStatus([...ui.sel], b.dataset.bulk)));
$('#bulkMove').addEventListener('change', e => { if (e.target.value) moveGuests([...ui.sel], e.target.value); e.target.value = ''; });
const writeClipboard = tsv => { if (tsv) navigator.clipboard?.writeText(tsv).catch(() => {}); };
$('#copyBtn').addEventListener('click', () => writeClipboard(doCopy('copy')));
$('#cutBtn').addEventListener('click', () => writeClipboard(doCopy('cut')));
$('#pasteBtn').addEventListener('click', pasteInternal);
$('#delBtn').addEventListener('click', () => deleteGuests([...ui.sel]));

/* =====================================================================
   EVENTS — global
   ===================================================================== */
const dlg = $('#guestDlg'), form = $('#guestForm');
const isTextField = el => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
  (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file'].includes(el.type)));
const isFormField = el => isTextField(el) || el?.tagName === 'SELECT';

document.addEventListener('keydown', e => {
  if (dlg.open) return;
  const t = e.target, mod = e.metaKey || e.ctrlKey, k = e.key;
  if (k === ' ' && !isFormField(t)) {
    e.preventDefault();
    if (!spaceDown) { spaceDown = true; svg.classList.add('space'); }
    return;
  }
  if (isTextField(t)) { if (k === 'Escape') t.blur(); return; }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (isFormField(t)) return;
  if (mod && k.toLowerCase() === 'a') { e.preventDefault(); ui.sel = new Set(ui.visibleIds); syncSelection(); return; }
  if (mod && k.toLowerCase() === 'd') { e.preventDefault(); if (ui.mode === 'design' && ui.selItem) duplicateShape(ui.selItem); return; }
  if (mod || e.altKey) return;   // copy / cut / paste arrive as clipboard events
  if (k === 'Escape') {
    if (ui.draft) { ui.draft = null; render(); }
    else if (ui.mode === 'design' && ui.tool !== 'select') setTool('select');
    else if (ui.selItem) { ui.selItem = null; render(); }
    else if (ui.sel.size) { ui.sel.clear(); syncSelection(); }
    else if (ui.clip) { ui.clip = null; render(); }
    else if (ui.focusTable) setFocus(null);
    return;
  }
  if (k === 'Enter' && ui.draft) { finishDraft(); return; }
  if (k === 'Delete' || k === 'Backspace') {
    e.preventDefault();
    if (ui.mode === 'design' && ui.selItem) deleteShape(ui.selItem);
    else if (ui.sel.size) deleteGuests([...ui.sel]);
    return;
  }
  if (k === '/') { e.preventDefault(); search.focus(); search.select(); return; }
  if (ui.mode === 'design') {
    const tools = { v: 'select', b: 'boundary', t: 'round', r: 'rect', s: 'stage' };
    if (tools[k.toLowerCase()]) { setTool(tools[k.toLowerCase()]); return; }
    if (ui.selItem && k.startsWith('Arrow')) {
      e.preventDefault();
      const step = e.shiftKey ? GRID * 5 : GRID;
      const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0;
      const dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
      const s = shapeById(ui.selItem);
      pushUndo();
      if (s.points) s.points = s.points.map(([x, y]) => [x + dx, y + dy]); else { s.x += dx; s.y += dy; }
      afterChange();
    }
  }
});
document.addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; svg.classList.remove('space'); } });
window.addEventListener('blur', () => { spaceDown = false; svg.classList.remove('space'); });

const clipboardActive = () => !dlg.open && !isTextField(document.activeElement) && document.getSelection().isCollapsed;
document.addEventListener('copy', e => {
  if (!clipboardActive() || !ui.sel.size) return;
  const tsv = doCopy('copy');
  if (tsv) { e.clipboardData.setData('text/plain', tsv); e.preventDefault(); }
});
document.addEventListener('cut', e => {
  if (!clipboardActive() || !ui.sel.size) return;
  const tsv = doCopy('cut');
  if (tsv) { e.clipboardData.setData('text/plain', tsv); e.preventDefault(); }
});
document.addEventListener('paste', e => {
  if (dlg.open || isTextField(document.activeElement)) return;
  e.preventDefault();
  const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n');
  const ours = ui.clip && (!text.trim() || text.trim() === ui.clip.tsv.trim());
  if (ours) return pasteInternal();
  if (/[\t\n,]/.test(text.trim())) return importGuests(parseDelimited(text), 'clipboard');
  if (ui.clip) return pasteInternal();
  if (text.trim()) return importGuests([[text.trim()]], 'clipboard');
});

/* header / menu */
$('#eventName').addEventListener('input', e => { state.eventName = e.target.value; document.title = `${state.eventName} · Table Planner`; save(); });
$('#undoBtn').addEventListener('click', undo);
$('#redoBtn').addEventListener('click', redo);
$('#menuBtn').addEventListener('click', e => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; });
document.addEventListener('click', e => { if (!e.target.closest('.menu-wrap')) $('#menu').hidden = true; });
let fileMode = 'csv';
$('#menu').addEventListener('click', e => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (!a) return;
  $('#menu').hidden = true;
  if (a === 'export-csv') exportCSV();
  if (a === 'export-json') download(`${(state.eventName || 'event').replace(/[^\w-]+/g, '_')}_plan.json`, JSON.stringify(state, null, 2), 'application/json');
  if (a === 'import-csv' || a === 'import-json') {
    fileMode = a === 'import-csv' ? 'csv' : 'json';
    const fi = $('#fileInput');
    fi.accept = fileMode === 'csv' ? '.csv,.tsv,.txt' : '.json';
    fi.click();
  }
  if (a === 'reset-demo') replaceState(demoData(), 'Demo data restored');
  if (a === 'clear-all') replaceState(blankData(), 'Blank event — switch to Design to draw the room');
});
$('#fileInput').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const text = await file.text();
  if (fileMode === 'json') importProject(text); else importGuests(parseDelimited(text), file.name);
});

/* guest dialog */
let editingId = null;
function openGuestDialog(id) {
  editingId = id || null;
  const g = id ? guestById(id) : {
    id: nextGuestId(ui.filter === 'standby' ? 'S' : 'G'), name: '', oic: '', status: 'pending',
    table: ui.focusTable && ui.focusTable !== '__none' ? ui.focusTable : null,
    type: ui.filter === 'standby' ? 'standby' : 'guest',
    group: ui.filter === 'standby' && ui.group !== 'all' ? ui.group : '',
  };
  if (!g) return;
  const f = form.elements;
  $('#dlgTitle').textContent = id ? `Edit ${g.name}` : 'Add guest';
  f.gtable.innerHTML = `<option value="">— Unassigned —</option>` + tableOptionList().map(o => `<option value="${o.id}">${esc(o.text)}</option>`).join('');
  f.gid.value = g.id; f.gname.value = g.name; f.gtable.value = g.table || ''; f.goic.value = g.oic || '';
  f.gstatus.value = g.status; f.gtype.value = g.type; f.ggroup.value = g.group || '';
  $('#oicList').innerHTML = [...new Set(state.guests.map(x => x.oic).filter(Boolean))].sort(natCmp).map(o => `<option value="${esc(o)}">`).join('');
  $('#groupList').innerHTML = [...new Set(state.guests.map(x => x.group).filter(Boolean))].sort(natCmp).map(o => `<option value="${esc(o)}">`).join('');
  $('#dlgDelete').hidden = !id;
  dlg.showModal();
  f.gname.focus();
}
form.addEventListener('submit', e => {
  const action = e.submitter?.value;
  if (action === 'cancel') return;
  if (action === 'delete') { deleteGuests([editingId]); return; }
  const f = form.elements;
  const id = f.gid.value.trim(), name = f.gname.value.trim();
  if (!id || !name) { e.preventDefault(); toast('Guest ID and name are required', { warn: true }); return; }
  const clash = state.guests.find(g => g.id.toLowerCase() === id.toLowerCase() && g.id !== editingId);
  if (clash) { e.preventDefault(); toast(`ID ${id} already belongs to ${clash.name}`, { warn: true }); f.gid.focus(); return; }
  pushUndo();
  let g = editingId && guestById(editingId);
  if (!g) { g = { checkedInAt: null }; state.guests.push(g); }
  const status = f.gstatus.value;
  Object.assign(g, {
    id, name, table: f.gtable.value || null, oic: f.goic.value.trim(), type: f.gtype.value, group: f.ggroup.value.trim(),
    checkedInAt: status === 'arrived' ? (g.status === 'arrived' && g.checkedInAt ? g.checkedInAt : Date.now()) : null, status,
  });
  if (editingId && editingId !== id && ui.sel.delete(editingId)) ui.sel.add(id);
  afterChange();
  toast(editingId ? `Saved ${name}` : `Added ${name} (${id})`, { ok: true });
});

/* toasts */
function toast(msg, opt = {}) {
  const el = document.createElement('div');
  el.className = `toast${opt.warn ? ' warn' : ''}${opt.ok ? ' ok' : ''}`;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (opt.undo) {
    const b = document.createElement('button');
    b.textContent = 'Undo';
    b.onclick = () => { undo(); el.remove(); };
    el.append(b);
  }
  const box = $('#toasts');
  box.append(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, opt.undo ? 5000 : 2800);
}

/* ---------- boot ---------- */
render();
requestAnimationFrame(fit);
let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(fit, 150); });
