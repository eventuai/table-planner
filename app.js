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
/* Guest record (schema 2). The planner keeps the check-in system's facts and works out the
   display status from them (deriveStatus); `status` and `checkedInAt` are never saved.
     id, name, org, remark, oic, table, type: 'guest' | 'standby'   planner-owned
     seat: null | number              planner-owned: seat number at the table (1 = first seat); cleared when
                                      the table changes (see seatSlots)
     dietary: text                    dietary instruction from the guest data; not shown in the guest list,
                                      only in the table lists (optional column) and their A3 print-out
     main: null | guest id            a plus guest: one row and one seat each, linked to the main guest;
                                      a guest may bring several (ids G0001+1, G0001+2, G0001+3 …)
     rsvp: RSVP key                   from the RSVP system (a plus guest takes the main guest's, unless
                                      marked Absent on their own)
     rsvpWas: RSVP key                planner-only: the RSVP before the planner marked the guest Absent
     reserved: bool                   dinner_reserved in the CMS, kept for syncing but not shown: special
                                      guests are marked with a remark
     checkins: [{ at, via, dinner }]  this person's own check-ins (each plus guest has their own QR);
                                      via: 'kiosk' | 'qr' | 'admin' | 'planner' | 'legacy',
                                      dinner: 'yes' | 'no' | null (null = not asked, e.g. skipped the kiosk);
                                      dinnerSet: { at, via: 'planner' } when staff changed the answer in the
                                      planner (double-click Dining), to sync back to the check-in system
     ref: null | { list, guest, plus } ids in the check-in system, for syncing (plus: 1, 2, 3 … for plus guests) */
const STATUS = { arrived: 'Checked-in', nodinner: 'Checked-in',   // nodinner: checked in, answered no to dining (see the Dining column)
                pending: 'Pending', absent: 'Absent', standby: 'Standby' };
const RSVP = { 'to be invited': 'To be invited', onhold: 'On hold', invited: 'Invited', confirmed: 'Confirmed', unconfirmed: 'Unconfirmed', declined: 'Declined', absent: 'Absent' };
/* RSVP text from the check-in system (any case / spacing, 'on hold', 'decline') → RSVP key, or null */
function normRsvp(s) {
  const k = String(s ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (k === 'on hold') return 'onhold';
  if (k === 'decline') return 'declined';
  return k in RSVP ? k : null;
}
const STORE_KEY = 'rsvp-table-planner:v1';
const PREF_KEY = 'rsvp-table-planner:prefs';
const VIEW_KEY = 'rsvp-table-planner:view';   // map / table lists pan + zoom, kept across reloads
const WORK_KEY = 'rsvp-table-planner:work';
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
/* large: a bigger ballroom with 55 tables (3 VIP + 52 rounds of 12) and about 690 guests.
   The default demo stays exactly as before (saved demo events are matched against it). */
function demoData({ plusGuests = true, large = false } = {}) {
  const r = rng(11);
  const pick = a => a[Math.floor(r() * a.length)];
  const FIRST = ['Aaron', 'Bella', 'Calvin', 'Daisy', 'Edwin', 'Fiona', 'Gary', 'Hannah', 'Ivan', 'Jasmine', 'Kelvin', 'Lydia', 'Marcus', 'Natalie', 'Oscar', 'Priscilla', 'Quentin', 'Rachel', 'Samuel', 'Tiffany', 'Vincent', 'Winnie', 'Xavier', 'Yvonne', 'Zachary', 'Angela', 'Brian', 'Cherry', 'Derek', 'Elaine', 'Felix', 'Grace', 'Henry', 'Iris', 'Jason', 'Karen', 'Leon', 'Mandy', 'Nelson', 'Olivia'];
  const LAST = ['Chan', 'Wong', 'Lee', 'Cheung', 'Lau', 'Ng', 'Ho', 'Leung', 'Tang', 'Yip', 'Kwok', 'Lam', 'Tse', 'Fung', 'Choi', 'Mak', 'Ma', 'Lo', 'Yeung', 'Tsang', 'Tam', 'Chow', 'Siu', 'Poon'];
  if (large) {   // more names, so ~690 guests don't all sound alike
    FIRST.push('Adrian', 'Bonnie', 'Cyrus', 'Doris', 'Eric', 'Flora', 'Gordon', 'Helen', 'Isaac', 'Joyce', 'Kenneth', 'Louisa', 'Matthew', 'Nancy', 'Patrick', 'Queenie', 'Raymond', 'Stella', 'Terence', 'Ursula', 'Victor', 'Wendy', 'Alan', 'Catherine', 'Dennis', 'Emily', 'Gilbert', 'Ivy', 'Justin', 'Kitty');
    LAST.push('Hui', 'Kong', 'Law', 'Mok', 'Pang', 'Sze', 'Wan', 'Yau', 'Chu', 'Kwan', 'Cheng', 'Lai', 'Shum', 'Tong', 'Wu', 'Yuen');
  }
  const OICS = ['Alice Tan', 'Ben Wong', 'Carmen Lee', 'David Chan', 'Eva Ng', 'Frank Ho', ...(large ? ['Gloria Lam', 'Harry Fung', 'Ivy Tsang', 'Jacky Mak'] : [])];
  const ORGS = ['Harbour Bank', 'Pearl Technologies', 'Lion Rock Media', 'Victoria Insurance', 'Peak Properties', 'Jade & Partners LLP', 'Sunrise Medical', 'Kowloon Logistics', 'Golden Bay Hotels', 'City University'];
  const r2 = rng(99);   // separate stream so names / statuses match earlier demo data
  // Every guest has a remark: the group used to plan who sits together. Each table's guests mostly
  // share one group (VIP 1, VIP 2, T1, T2…), with a few mixed in from other groups.
  const GROUPS = ['VIP Host', 'VIP Sponsor', 'Client', 'Client', 'Partner', 'Sponsor', 'Media', 'Supplier', 'Board', 'Government', 'Speaker', 'Alumni', 'Client', 'Partner', 'Sponsor', 'Community'];
  const r3 = rng(321);   // separate stream so names / statuses stay as before
  const remarkFor = ti => ti == null || r3() < 0.12 ? GROUPS[2 + Math.floor(r3() * (GROUPS.length - 2))] : GROUPS[ti % GROUPS.length];
  const orgFor = ti => r2() < 0.75 ? ORGS[ti % ORGS.length] : ORGS[Math.floor(r2() * ORGS.length)];
  const used = new Set();
  const name = () => { let n; do n = `${pick(FIRST)} ${pick(LAST)}`; while (used.has(n)); used.add(n); return n; };
  const t0 = new Date(); t0.setHours(18, 30, 0, 0);

  const boundaries = large
    ? [{ id: 'b_room', label: 'Grand Ballroom', points: [[60, 40], [2060, 40], [2060, 1500], [60, 1500]] }]
    : [{ id: 'b_room', label: 'Grand Ballroom', points: [[60, 40], [1340, 40], [1340, 880], [260, 880], [260, 700], [60, 700]] }];
  const items = large ? [
    { id: 's_main', kind: 'stage', shape: 'rect', x: 1060, y: 120, w: 640, h: 120, label: 'Main Stage' },
    { id: 't_vip1', kind: 'table', shape: 'rect', x: 640, y: 300, w: 300, h: 60, label: 'VIP 1', seats: 14 },
    { id: 't_vip2', kind: 'table', shape: 'rect', x: 1060, y: 300, w: 300, h: 60, label: 'VIP 2', seats: 14 },
    { id: 't_vip3', kind: 'table', shape: 'rect', x: 1480, y: 300, w: 300, h: 60, label: 'VIP 3', seats: 14 },
  ] : [
    { id: 's_main', kind: 'stage', shape: 'rect', x: 700, y: 110, w: 440, h: 100, label: 'Main Stage' },
    { id: 't_vip1', kind: 'table', shape: 'rect', x: 520, y: 260, w: 240, h: 60, label: 'VIP 1', seats: 12 },
    { id: 't_vip2', kind: 'table', shape: 'rect', x: 880, y: 260, w: 240, h: 60, label: 'VIP 2', seats: 12 },
  ];
  let n = 1;
  if (large) {   // 6 rows of rounds: 9, 9, 9, 9, 8, 8 (the short rows centred) = 52
    [9, 9, 9, 9, 8, 8].forEach((cols, row) => {
      for (let c = 0; c < cols; c++) { items.push({ id: `t_${n}`, kind: 'table', shape: 'round', x: 260 + (9 - cols) * 100 + c * 200, y: 480 + row * 180, w: 110, h: 110, label: `T${n}`, seats: 12 }); n++; }
    });
  } else {
  for (const y of [420, 600, 780]) for (const x of [400, 640, 880, 1120]) {
    items.push({ id: `t_${n}`, kind: 'table', shape: 'round', x, y, w: 100, h: 100, label: `T${n}`, seats: 10 }); n++;
  }
  for (const y of [420, 600]) { items.push({ id: `t_${n}`, kind: 'table', shape: 'round', x: 170, y, w: 100, h: 100, label: `T${n}`, seats: 10 }); n++; }
  }
  const nVip = large ? 3 : 2;
  // each table's remark: what it is for, from the group (and organization) most of its guests share
  const PURPOSE = { 'VIP Host': 'Host & guest of honour', 'VIP Sponsor': 'Title sponsor', Client: 'Clients', Partner: 'Partners', Sponsor: 'Sponsors',
    Media: 'Press', Supplier: 'Suppliers', Board: 'Board of directors', Government: 'Government officials', Speaker: 'Speakers & panel', Alumni: 'Alumni', Community: 'Community groups' };
  const WITH_ORG = new Set(['Client', 'Partner', 'Sponsor', 'Supplier']);
  items.filter(i => i.kind === 'table').forEach((t, ti) => {
    const gr = GROUPS[ti % GROUPS.length];
    t.remark = WITH_ORG.has(gr) ? `${PURPOSE[gr]} · ${ORGS[ti % ORGS.length]}` : PURPOSE[gr];
  });

  const profiles = [1, 0.92, 1, 0.8, 0.55, 1, 0.3, 0.9, 0.7, 1, 0.45, 0.85, 0.2, 1, 0.75, 0.6];
  // Schema 2 facts come from their own random stream, so names, seats and arrivals stay as before.
  const r4 = rng(2026);
  const r6 = rng(2027);   // staff check-ins' dining answers: their own stream, so everything else stays as before
  const PENDING_RSVP = ['confirmed', 'confirmed', 'confirmed', 'confirmed', 'unconfirmed', 'invited'];
  const v2 = ({ status, checkedInAt, ...g }, vip = false) => {
    const out = { ...g, main: null, rsvp: 'confirmed', reserved: vip, checkins: [] };
    if (status === 'arrived') {
      const admin = vip && r4() < 0.5;   // VIPs often walk past the kiosk: checked in by staff, who mostly ask too
      const staffAnswer = () => r6() < 0.25 ? null : r6() < 0.08 ? 'no' : 'yes';   // about 1 in 4 missed: not asked
      out.checkins = [{ at: checkedInAt, via: admin ? 'admin' : r4() < 0.7 ? 'qr' : 'kiosk', dinner: admin ? staffAnswer() : r4() < 0.08 ? 'no' : 'yes' }];
    } else if (status === 'absent') out.rsvp = r4() < 0.6 ? 'absent' : 'declined';
    else if (status === 'pending') out.rsvp = PENDING_RSVP[Math.floor(r4() * PENDING_RSVP.length)];
    return out;
  };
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
      const g = v2({ id: gid(), name: name(), org: orgFor(ti), remark: remarkFor(ti), table: t.id, oic: r() < 0.8 ? oic : pick(OICS), status, type: 'guest', checkedInAt: arrived ? +t0 + Math.floor(r() * 80) * 60000 : null }, ti < nVip);
      // some guests bring plus guests (+1, +2, +3): own row, own seat, own QR check-in, sitting next to them
      const prev = guests[guests.length - 1];
      const head = prev && prev.table === t.id ? (prev.main ? guests.find(x => x.id === prev.main) : prev) : null;
      const nPlus = head ? guests.filter(x => x.main === head.id).length : 0;
      if (plusGuests && k > 0 && head && nPlus < 3 && r4() < (nPlus ? 0.4 : 0.18)) Object.assign(g, { id: `${head.id}+${nPlus + 1}`, main: head.id, org: head.org, remark: head.remark, oic: head.oic, reserved: false });
      guests.push(g);
    }
  });
  // not seated: two of them have checked in (find them with Unassigned + Checked-in)
  for (let k = 0; k < (large ? 12 : 4); k++) guests.push(v2({ id: gid(), name: name(), org: orgFor(k * 3), remark: remarkFor(null), table: null, oic: pick(OICS), status: k < (large ? 5 : 2) ? 'arrived' : 'pending', type: 'guest', checkedInAt: +t0 + (95 + k * 7) * 60000 }));
  let si = 1;
  for (const [pool, c] of large ? [['PA', 20], ['FOHK', 14], ['Staff', 10]] : [['PA', 8], ['FOHK', 6], ['Staff', 4]]) {
    for (let k = 0; k < c; k++) guests.push(v2({ id: `S${String(si++).padStart(3, '0')}`, name: name(), org: pool === 'Staff' ? 'Event Team' : '', remark: pool, table: null, oic: pick(OICS), status: 'standby', type: 'standby', checkedInAt: null }));
  }
  // dietary instructions from their own random stream, so everything above stays as before
  const r5 = rng(4242);
  const DIETS = ['Vegetarian', 'Vegetarian', 'No beef', 'No beef', 'Halal', 'No seafood', 'Nut allergy', 'Gluten-free', 'Vegan', 'No pork', 'No spicy food', 'Severe shellfish allergy, no shellfish stock'];
  for (const g of guests) g.dietary = g.type !== 'standby' && r5() < 0.14 ? DIETS[Math.floor(r5() * DIETS.length)] : '';
  items.push(...demoDoors(boundaries, large));
  return { schema: 2, eventName: large ? 'Grand Charity Ball 2026' : 'Annual Gala Dinner 2026', boundaries, items, guests, doorsSeeded: true, remarksSeeded: true, dietarySeeded: true, tableRemarksSeeded: true, diningAskedSeeded: true, demo: (plusGuests ? 'plus' : 'noplus') + (large ? '-large' : '') };
}
/* Demo with the same room and guest list, but no one seated yet: for practising seat assignment.
   Check-in statuses stay as they are; only the table assignments are cleared. */
function demoEmptyTables(opts) {
  const d = demoData(opts);
  for (const g of d.guests) g.table = null;
  return d;
}
/* There are no standby groups any more: an old group value becomes the remark
   (kept in front of any existing remark), and the field is dropped. */
function migrateGroups(guests) {
  for (const g of guests) {
    if (g.type === 'standby' && g.status === 'pending') g.status = 'standby';
    if (!('group' in g)) continue;
    const gr = String(g.group || '').trim(), rm = String(g.remark || '').trim();
    if (gr && rm.toLowerCase() !== gr.toLowerCase() && !rm.toLowerCase().startsWith(gr.toLowerCase())) g.remark = rm ? `${gr}, ${rm}` : gr;
    delete g.group;
  }
}
/* Schema 1 → 2: the single saved status becomes the facts it stood for.
   arrived → confirmed + one check-in at checkedInAt · pending / standby → confirmed · absent → absent */
function migrateV2(s) {
  if (s.schema >= 2) return;
  for (const g of s.guests) {
    const old = g.status;
    if (!normRsvp(g.rsvp)) g.rsvp = old === 'absent' ? 'absent' : 'confirmed';
    if (!Array.isArray(g.checkins)) g.checkins = old === 'arrived' ? [{ at: g.checkedInAt ?? null, via: 'legacy', dinner: null }] : [];
    g.reserved = !!g.reserved;
    g.main = g.main || null;
    delete g.status; delete g.checkedInAt;
  }
  s.schema = 2;
}
function demoDoors(boundaries, large = false) {
  const d1 = { id: 'd_main', kind: 'door', shape: 'door', x: large ? 1060 : 800, y: large ? 1500 : 880, w: 120, h: 14, angle: 0, swing: 1, label: 'Main Entrance' };
  const d2 = { id: 'd_side', kind: 'door', shape: 'door', x: large ? 2060 : 1340, y: large ? 840 : 520, w: 80, h: 14, angle: 0, swing: 1, label: 'Side Door' };
  const out = [d1, d2];
  if (large) out.push({ id: 'd_side2', kind: 'door', shape: 'door', x: 60, y: 840, w: 80, h: 14, angle: 0, swing: 1, label: 'Side Door' });
  out.forEach(d => snapDoorToWall(d, boundaries));
  return out;
}
const blankData = () => ({ schema: 2, eventName: 'New Event', boundaries: [], items: [], guests: [], startedBlank: true });   // chosen on purpose: stays blank after a reload

/* ---------- state ---------- */
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.guests) && Array.isArray(s.items) && Array.isArray(s.boundaries)) return s;
  } catch { /* ignore */ }
  return null;
}
/* First visit — or a saved event that is still completely empty — starts with the demo guests
   assigned to tables, without plus guests (Data ▸ Start blank for an empty event). */
const isUntouchedBlank = s => !s.startedBlank && !s.guests.length && !s.items.length && !s.boundaries.length;
let state = loadState();
if (!state || isUntouchedBlank(state)) state = demoData({ plusGuests: false });
// One-off backfill: demo data saved before guests had an organization.
// One-off: add the demo entrances to a demo room saved before doors existed.
if (!state.doorsSeeded) {
  state.doorsSeeded = true;
  if (!state.items.some(i => i.kind === 'door') && state.boundaries.some(b => b.id === 'b_room')) state.items.push(...demoDoors(state.boundaries));
}
if (!state.guests.some(g => 'remark' in g)) {
  const demo = new Map(demoData().guests.map(g => [g.id, g]));
  for (const g of state.guests) { const d = demo.get(g.id); g.remark = d && d.name === g.name ? (d.remark || '') : ''; }
}
migrateGroups(state.guests);
migrateV2(state);
// One-off: demo guests saved when only a few had a remark get their group remark. A remark that
// isn't one of the old sample remarks was typed by someone, so it is kept.
if (!state.remarksSeeded) {
  state.remarksSeeded = true;
  const OLD = new Set(['', 'vegetarian', 'wheelchair access', 'halal', 'speaker', 'no seafood', 'press', 'vegetarian, wheelchair access', 'needs parking', 'vip host', 'plus-one tbc']);
  const demo = new Map(demoData().guests.map(g => [g.id, g]));
  for (const g of state.guests) {
    const d = demo.get(g.id);
    if (d && d.name === g.name && OLD.has(String(g.remark || '').trim().toLowerCase())) g.remark = d.remark;
  }
}
// One-off: demo guests saved before guests had a dietary instruction get the demo's.
if (!state.dietarySeeded) {
  state.dietarySeeded = true;
  if (!state.guests.some(g => g.dietary)) {
    const demo = new Map([...demoData({ plusGuests: false }).guests, ...demoData().guests].map(g => [g.id, g]));
    for (const g of state.guests) { const d = demo.get(g.id); if (d && d.name === g.name) g.dietary = d.dietary; }
  }
}
// One-off: a demo event saved before tables had a remark gets the demo's. Only when its tables are exactly
// a demo's (same ids and names), so a real event is left alone; a remark already typed is kept.
if (!state.tableRemarksSeeded) {
  state.tableRemarksSeeded = true;
  const mine = state.items.filter(i => i.kind === 'table');
  for (const large of [false, true]) {
    const demo = new Map(demoData({ large }).items.filter(i => i.kind === 'table').map(t => [t.id, t]));
    if (mine.length !== demo.size || !mine.every(t => demo.get(t.id)?.label === t.label)) continue;
    for (const t of mine) if (!t.remark) t.remark = demo.get(t.id).remark;
    break;
  }
}
// One-off: a demo event saved when the default demo still had plus guests (G0017+1 …) becomes the
// no-plus demo: each plus guest turns into the plain guest it is there (same name, seat and check-ins).
// A demo loaded on purpose with plus guests is marked demo: 'plus' and left alone, and so is any real event
// (its guests' names don't all match the demo's).
if (!state.demo && state.guests.some(g => g.main)) {
  const plain = demoData({ plusGuests: false }).guests, byName = new Map(plain.map(g => [g.name, g]));
  if (state.guests.every(g => byName.has(g.name))) {
    const idMap = new Map();
    for (const g of state.guests) {
      if (!g.main) continue;
      const d = byName.get(g.name);
      idMap.set(g.id, d.id);
      Object.assign(g, { id: d.id, main: null, org: d.org, remark: d.remark, oic: d.oic, reserved: d.reserved, ref: null });
    }
    state.demo = 'noplus';
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    try {     // the working list keeps those guests under their new ids
      const w = JSON.parse(localStorage.getItem(WORK_KEY));
      if (Array.isArray(w)) localStorage.setItem(WORK_KEY, JSON.stringify(w.map(id => idMap.get(id) || id)));
    } catch { /* ignore */ }
  }
}
if (!state.guests.some(g => 'org' in g)) {
  const demo = new Map(demoData().guests.map(g => [g.id, g]));
  for (const g of state.guests) { const d = demo.get(g.id); g.org = d && d.name === g.name ? d.org : ''; }
}
// One-off: in a demo event saved when staff check-ins never asked the dining question, those check-ins get the
// demo's answer now (most are asked; a few are still not). Only when every guest's id and name are the demo's,
// so a real event is left alone, and only check-ins nobody has answered or changed since.
if (!state.diningAskedSeeded) {
  state.diningAskedSeeded = true;
  for (const large of [false, true]) {
    const demo = new Map(demoData({ large, plusGuests: state.demo === 'plus' }).guests.map(g => [g.id, g]));
    if (!state.guests.every(g => demo.get(g.id)?.name === g.name)) continue;
    for (const g of state.guests) {
      const c = g.checkins?.[0], d = demo.get(g.id).checkins?.[0];
      if (g.checkins.length === 1 && c.via === 'admin' && c.dinner == null && !c.dinnerSet && d?.via === 'admin') c.dinner = d.dinner;
    }
    break;
  }
}
let stats = new Map();
const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } })();
const savedView = (() => { try { return JSON.parse(localStorage.getItem(VIEW_KEY)) || {}; } catch { return {}; } })();
/* Default view: map | list side by side (50/50), table lists take ~64% of the map pane, working list collapsed. */
const VIEW_DEFAULTS = { split: 50, tlOpen: true, tlFrac: 0.64, workOpen: false, workH: 260, workW: 520 };
const defaultTlH = () => Math.round(Math.max(110, (window.innerHeight - 60) * VIEW_DEFAULTS.tlFrac));
const ui = {
  mode: prefs.mode || 'live', tool: 'select',
  viewOnly: !!prefs.viewOnly,
  viewFields: prefs.viewFields || {},
  viewList: !!prefs.viewList,          // View: the right column (guest list + working list) shown; hidden by default   // View: the table lists' Show boxes, kept in this browser over the plan's own (null = auto)   // View: Live without changes — no drags, no table moves, no edits (Design is never on with it) split: prefs.split || VIEW_DEFAULTS.split,
  selItem: null,          // selected floor shape (design mode)
  focusTable: null,       // table id | '__none' | null — filters list + paste target
  focusMore: [],
  fStatuses: [],          // chips chosen together (filter === 'multi') or struck out of All (filter === 'minus')
  followOmit: [],         // OIC follow-up: 'pending' / 'absent' struck out with Shift/⌘-click (never both)
  hintHidden: !prefs.tipsShown,     // map tips are hidden until shown with ? in the zoom bar (× hides them again)          // extra chosen tables (Shift/⌘-click on the map); focusTable is the first
  sel: new Set(), anchor: null,
  clip: null,             // { mode: 'copy' | 'cut', ids, tsv }
  view: { x: 0, y: 0, k: 1 },
  tab: 'guests', filter: 'all', group: 'all', org: 'all', remark: 'all', query: '', terms: [],
  sort: { key: 'id', dir: 1 },
  tableSort: { key: 'seat', dir: 1 },   // the guest list's sort while it shows one table
  draft: null, dropTarget: null, dropSeat: null, visibleIds: [], dotPos: new Map(),   // dropSeat: { tid, i } seat under dragged guests
  // working list: a scratch list of guests for easy selection
  workSort: { key: null, dir: 1 },
  workF: { open: false, q: '', terms: [], status: 'all', statuses: [], table: '', org: 'all' }, workVisibleIds: [],
  work: [], workOpen: prefs.workOpen ?? VIEW_DEFAULTS.workOpen, workH: prefs.workH || VIEW_DEFAULTS.workH, workW: prefs.workW || VIEW_DEFAULTS.workW,
  listZoom: Math.min(1, prefs.listZoom || 1), workZoom: Math.min(1, prefs.workZoom || 1),   // guest list / working list zoom (100% at most)
  fcMin: !!prefs.fcMin,                // the table card on the floor plan shrunk to its header
  showTime: prefs.showTime ?? false,   // checked-in time in the guest lists (hidden by default)
  showSeat: prefs.showSeat ?? true,    // the Seat column in the guest lists (shown by default)
  dineView: 'hide',    // guest list and the guests not dining: 'hide' them | 'all' (listed too) (show all / hide them under the list; until reload)
  mapSeatNo: prefs.mapSeatNo ?? true,  // seat numbers beside the seats on the floor map (shown by default)
  tlOpen: prefs.tlOpen ?? VIEW_DEFAULTS.tlOpen, tlH: prefs.tlH || defaultTlH(),   // table lists under the map
  printOrient: prefs.printOrient === 'portrait' ? 'portrait' : 'landscape',          // A3 print-out of the table lists
  tlView: savedView.tl ? { set: true, ...savedView.tl } : { set: false, x: 12, y: 12, k: 1 },   // pan / zoom of the table lists canvas
  tlOic: 'all',           // table lists: 'all' | an OIC | '' (no OIC) — the other guests are dimmed
  tlOrder: [],            // guest ids in the order the table lists show them (Shift+click ranges)
  lastList: 'main',       // last area used: 'main' | 'work' | 'map' — decides where ⌘A / Delete / paste act
};
try { ui.work = JSON.parse(localStorage.getItem(WORK_KEY)) || []; } catch { ui.work = []; }
const hist = { undo: [], redo: [] };

/* status / checkedInAt are worked out from the guest's facts on every render: never saved or kept in undo */
const DERIVED = new Set(['status', 'checkedInAt', 'seatNo']);
const snapshot = space => JSON.stringify(state, function (k, v) { return DERIVED.has(k) && this && Array.isArray(this.checkins) ? undefined : v; }, space);
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(STORE_KEY, snapshot()); } catch { /* quota */ } }, 150);
}
const savePrefs = () => localStorage.setItem(PREF_KEY, JSON.stringify({ mode: ui.mode, viewOnly: ui.viewOnly, viewFields: ui.viewFields, viewList: ui.viewList, split: ui.split, workOpen: ui.workOpen, workH: ui.workH, workW: ui.workW, showTime: ui.showTime, showSeat: ui.showSeat, mapSeatNo: ui.mapSeatNo, listZoom: ui.listZoom, workZoom: ui.workZoom, tipsShown: !ui.hintHidden, fcMin: ui.fcMin, tlOpen: ui.tlOpen, tlH: ui.tlH, printOrient: ui.printOrient }));
const saveWork = () => localStorage.setItem(WORK_KEY, JSON.stringify(ui.work));
/* The map and table lists views (pan + zoom) survive a reload. The map keeps its zoom and the world point
   at its centre, so a different window size still shows the same spot. Saved a moment after the last change. */
let viewTimer, mapViewReady = false;
function saveViewSoon() {
  clearTimeout(viewTimer);
  viewTimer = setTimeout(() => {
    const out = {};
    const r = svg.getBoundingClientRect();
    if (mapViewReady && r.width) { const { x, y, k } = ui.view; out.map = { k, cx: (r.width / 2 - x) / k, cy: (r.height / 2 - y) / k }; }
    else if (savedView.map) out.map = savedView.map;
    if (ui.tlView.set) { const { x, y, k } = ui.tlView; out.tl = { x, y, k }; }
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(out)); savedView.map = out.map; } catch { /* quota */ }
  }, 300);
}
function restoreMapView() {
  const m = savedView.map, r = svg.getBoundingClientRect();
  if (!m || !r.width || ![m.k, m.cx, m.cy].every(Number.isFinite)) return false;
  const k = clamp(m.k, 0.15, 4);
  ui.view = { k, x: r.width / 2 - m.cx * k, y: r.height / 2 - m.cy * k };
  applyView();
  return true;
}

/* Undo / redo steps are { state, sel, work }: a data change keeps the whole event (state), the selection
   and the working list before it; a working-list change (add, remove, clear) keeps the working list and
   the selection (state: null); a selection change (click, lasso, select all, deselect…) keeps only the
   selection before it (state: null, no work). Selection changes are recorded once they settle, so a lasso drag or a quick run of
   clicks is one step. */
let selMark = [];          // the selection as the history last saw it
let selTimer = 0;
const selKey = ids => [...ids].sort().join('\n');
function pushHist(entry) {
  hist.undo.push(entry);
  if (hist.undo.length > 150) hist.undo.shift();
  hist.redo.length = 0;
}
/* record a pending selection change now (before a data change or an undo) */
function flushSel() {
  clearTimeout(selTimer); selTimer = 0;
  if (selKey(ui.sel) === selKey(selMark)) return false;
  pushHist({ state: null, sel: selMark });
  selMark = [...ui.sel];
  return true;
}
/* called whenever the selection may have changed (renderActions runs on every render and selection sync) */
function noteSel() {
  if (selKey(ui.sel) === selKey(selMark)) return;
  clearTimeout(selTimer);
  selTimer = setTimeout(() => { if (flushSel()) renderToolbar(); }, 350);
}
/* View only: look, search, filter and select, but the plan never changes. Each way in to a change checks
   viewOnly() first (it says why, at most every 2 s); pushUndo refuses too, in case one is missed. */
const VIEW_ONLY_MSG = 'View only: switch to Live to make changes';
let viewOnlyToastAt = 0;
function viewOnly() {
  if (!ui.viewOnly) return false;
  if (Date.now() - viewOnlyToastAt > 2000) { viewOnlyToastAt = Date.now(); toast(VIEW_ONLY_MSG, { warn: true }); }
  return true;
}
const VIEW_ONLY_STOP = Object.assign(new Error(VIEW_ONLY_MSG), { viewOnly: true });
window.addEventListener('error', e => { if (e.error?.viewOnly) { e.preventDefault(); viewOnly(); } });
function pushUndo() {
  if (ui.viewOnly) throw VIEW_ONLY_STOP;
  flushSel();
  pushHist({ state: snapshot(), sel: [...ui.sel], work: [...ui.work] });
}
function pushWorkUndo() {
  flushSel();
  pushHist({ state: null, sel: [...ui.sel], work: [...ui.work] });
}
function restoreHist(from, to) {
  flushSel();
  if (!from.length) return false;
  const e = from.pop();
  to.push({ state: e.state === null ? null : snapshot(), sel: [...ui.sel], ...(e.work ? { work: [...ui.work] } : {}) });
  if (e.state !== null) state = JSON.parse(e.state);
  if (e.work) { ui.work = [...e.work]; saveWork(); }
  const ids = new Set(state.guests.map(g => g.id));
  ui.sel = new Set(e.sel.filter(id => ids.has(id)));
  selMark = [...ui.sel];
  if (e.state !== null) afterChange();
  else if (e.work) render();
  else { syncSelection(); renderToolbar(); }
  return true;
}
function undo() { if (viewOnly()) return; if (!restoreHist(hist.undo, hist.redo)) toast('Nothing to undo'); }
function redo() { if (viewOnly()) return; if (!restoreHist(hist.redo, hist.undo)) toast('Nothing to redo'); }

/* ---------- lookups / derived ---------- */
const tables = () => state.items.filter(i => i.kind === 'table');
const sortedTables = () => tables().sort((a, b) => natCmp(a.label, b.label));
const itemById = id => state.items.find(i => i.id === id);
const boundaryById = id => state.boundaries.find(b => b.id === id);
const shapeById = id => itemById(id) || boundaryById(id);
const guestById = id => state.guests.find(g => g.id === id);
const gmap = () => new Map(state.guests.map(g => [g.id, g]));
const tableLabel = id => (id && itemById(id)?.label) || '';
const focusIds = () => ui.focusTable && ui.focusTable !== '__none' ? [ui.focusTable, ...ui.focusMore] : [];
const focusLabel = () => ui.focusTable === '__none' ? 'Unassigned' : focusIds().map(tableLabel).join(', ');

/* ---------- display status: worked out from the guest's facts (first rule that matches) ----------
   checked in + dinner 'no'           → nodinner  (hidden from the planner: see listHidden)
   standby, not checked in / no seat  → standby   (the pool, as before)
   checked in                         → arrived   (with no seat too: Unassigned + Checked-in finds them)
   RSVP declined / absent             → absent
   anything else                      → pending   (a plus guest whose party is in stays pending until their own QR) */
const mainOf = (g, byId) => (g.main && byId.get(g.main)) || null;
const rsvpOf = (g, byId = gmap()) => (g.main && normRsvp(g.rsvp) === 'absent' ? 'absent' : null)   // a plus guest marked absent on their own
  || normRsvp(mainOf(g, byId)?.rsvp) || normRsvp(g.rsvp) || 'confirmed';
const checkedIn = g => (g.checkins?.length || 0) > 0;
/* the dinner answer of this person's latest check-in that has one; null = not asked (counts as staying) */
const dinnerOf = g => { const c = g.checkins || []; for (let i = c.length - 1; i >= 0; i--) if (c[i].dinner) return c[i].dinner; return null; };
function deriveStatus(g, byId) {
  const inn = checkedIn(g);
  if (inn && dinnerOf(g) === 'no') return 'nodinner';
  if (g.type === 'standby' && !(inn && g.table)) return 'standby';
  if (inn) return 'arrived';
  const rsvp = rsvpOf(g, byId);
  if (rsvp === 'declined' || rsvp === 'absent') return 'absent';
  return 'pending';
}
/* A guest (main or plus guest) who checked in but isn't staying for dinner needs no seat: the guest list,
   working list, map seats, table lists and table counts all leave them out (their table assignment is kept,
   so they come back in place if the answer changes). */
const listHidden = g => g.status === 'nodinner';
let guestIndex = new Map();   // id → guest, rebuilt on every render
function deriveAll() {
  const byId = guestIndex = gmap();
  for (const g of state.guests) {
    if (!Array.isArray(g.checkins)) g.checkins = [];
    g.status = deriveStatus(g, byId);
    g.seatNo = null;
    const ts = g.checkins.map(c => c.at).filter(Boolean);
    g.checkedInAt = ts.length ? Math.min(...ts) : null;
  }
}

/* ---------- seats ----------
   g.seat is the guest's seat number at their table (1 = the first seat, the same order the seats go round
   the table on the map), or null when not arranged yet. Moving a guest to another table clears it.
   seatSlots lays a table out: one slot per seat (more when over capacity). Guests with a seat number sit
   there; anyone without one (or whose seat is taken / past the end) fills the free seats in guest ID order.
   g.seatNo (worked out, not saved) is where the guest ends up. */
function seatSlots(gs, seats) {
  const n = Math.max(seats, gs.length), slots = Array(n).fill(null), rest = [];
  for (const g of gs) {
    const i = Number.isInteger(g.seat) ? g.seat - 1 : -1;
    if (i >= 0 && i < n && !slots[i]) slots[i] = g; else rest.push(g);
  }
  let j = 0;
  for (const g of rest) { while (slots[j]) j++; slots[j] = g; }
  return slots;
}
/* Put guests at a table starting at seat slot `at` (0-based), then write every seat number at that table down.
   Guests from other tables move here.
   mode 'insert' (the lists): they go in just there and the guests from there on shift along into the nearest
     empty seats (an empty seat dropped on with one guest is simply taken).
   mode 'place' (the map): they land exactly on the seat dropped on (and the ones after it); whoever sat there
     takes the seat the guest came from at this table (a swap), else the nearest empty seat. */
function seatGuests(ids, tid, at, mode = 'insert') {
  if (viewOnly()) return;
  const m = gmap(), s = stats.get(tid);
  const movers = ids.map(id => m.get(id)).filter(g => g && !listHidden(g));
  if (!s || !movers.length) return;
  const mv = new Set(movers);
  const slots = s.slots.map(g => (g && mv.has(g) ? null : g));
  at = clamp(at, 0, slots.length);
  const bumped = [];
  if (mode === 'place') {
    const left = movers.map(g => s.slots.indexOf(g));
    movers.forEach((g, k) => {
      const i = at + k;
      while (slots.length <= i) slots.push(null);
      if (slots[i]) bumped.push({ g: slots[i], from: i, to: left[k] });
      slots[i] = g;
    });
    for (const b of bumped) {
      let i = b.to >= 0 && !slots[b.to] ? b.to : -1;
      for (let d = 1; i < 0 && d < slots.length; d++) {     // the nearest empty seat
        if (b.from + d < slots.length && !slots[b.from + d]) i = b.from + d;
        else if (b.from - d >= 0 && !slots[b.from - d]) i = b.from - d;
      }
      if (i < 0) slots.push(b.g); else slots[i] = b.g;
    }
  } else if (slots[at] === null && movers.length === 1) slots[at] = movers[0];   // an empty seat: just sit there
  else {
    slots.splice(at, 0, ...movers);
    // take out as many empty seats as guests were put in: the nearest after them first, then before
    let drop = movers.length;
    for (let i = at + movers.length; i < slots.length && drop; ) if (slots[i] === null) { slots.splice(i, 1); drop--; } else i++;
    for (let i = at - 1; i >= 0 && drop; i--) if (slots[i] === null) { slots.splice(i, 1); drop--; }
  }
  const before = new Map(s.guests.concat(movers).map(g => [g.id, `${g.table}|${g.seatNo}`]));
  const moved = movers.filter(g => g.table !== tid).length;
  pushUndo();
  slots.forEach((g, i) => { if (g) { g.table = tid; g.seat = i + 1; } });
  afterChange();
  const changed = [...before].filter(([id, k]) => { const g = m.get(id); return `${g.table}|${g.seatNo}` !== k; }).length;
  if (!changed) { hist.undo.pop(); return; }
  const lbl = tableLabel(tid), ns = stats.get(tid);
  let msg = moved ? `Moved ${plural(moved, 'guest')} → ${lbl}, seat ${movers[0].seatNo}` : movers.length === 1 ? `${movers[0].name} → seat ${movers[0].seatNo} at ${lbl}` : `Seated ${plural(movers.length, 'guest')} at ${lbl} from seat ${movers[0].seatNo}`;
  if (bumped.length === 1 && movers.length === 1) msg += ` · ${bumped[0].g.name} → seat ${bumped[0].g.seatNo}`;
  toast(ns?.over ? `${msg} · OVER capacity by ${ns.over}` : msg, { undo: true, warn: !!ns?.over });
}

function computeStats() {
  deriveAll();
  stats = new Map();
  for (const t of tables()) stats.set(t.id, { seats: +t.seats || 0, assigned: 0, ...Object.fromEntries(Object.keys(STATUS).map(k => [k, 0])), guests: [] });
  for (const g of state.guests) {
    if (listHidden(g)) continue;   // keeps its table, but takes no seat on the map or in the table lists
    const s = g.table && stats.get(g.table);
    if (s) { s.assigned++; s[g.status]++; s.guests.push(g); } else if (g.table) { g.table = null; g.seat = null; }
  }
  for (const s of stats.values()) {
    s.guests.sort((a, b) => natCmp(a.id, b.id));
    s.slots = seatSlots(s.guests, s.seats);
    s.slots.forEach((g, i) => { if (g) g.seatNo = i + 1; });
    s.missing = s.assigned - s.arrived;
    s.empty = Math.max(0, s.seats - s.arrived);
    s.over = Math.max(0, s.assigned - s.seats);
    // Green = all arrived · Blue = missing < half · Red = missing ≥ half
    s.color = !s.assigned ? 'none' : s.missing === 0 ? 'green' : s.missing < s.assigned / 2 ? 'blue' : 'red';
  }
}

/* A remark is one free-text value per guest; guests are grouped by the whole remark (case-insensitive). */
const remarkValues = g => { const r = String(g.remark || '').trim(); return r ? [r] : []; };
function remarkIndex() {
  const m = new Map();   // lower-case tag → { label, n }
  for (const g of state.guests) for (const t of new Set(remarkValues(g).map(x => x.toLowerCase()))) {
    const e = m.get(t) || { label: remarkValues(g).find(x => x.toLowerCase() === t), n: 0 };
    e.n++; m.set(t, e);
  }
  return [...m.entries()].sort((a, b) => natCmp(a[1].label, b[1].label));
}
/* Remark filter: 'all' | '__any' (has a remark) | '__none' (no remark) | lower-case remark. */
const remarkMatch = (g, key) => key === '__any' ? remarkValues(g).length > 0
  : key === '__none' ? !remarkValues(g).length : remarkValues(g).some(t => t.toLowerCase() === key);
/* Search text → terms.
   Plain text: words split on spaces; every word must appear somewhere (case-insensitive).
   Text starting with // : the rest is a case-insensitive regular expression, tested against
   each field on its own (so ^ and $ mean the start / end of a field). terms = [RegExp].
   An invalid pattern keeps the previous terms, so the list doesn't blank out mid-typing. */
function parseQuery(text, prevTerms = []) {
  if (!text.startsWith('//')) return { terms: text.toLowerCase().split(/\s+/).filter(Boolean), regex: false };
  const pat = text.slice(2);
  if (!pat.trim()) return { terms: [], regex: true };
  try { return { terms: [new RegExp(pat, 'i')], regex: true }; }
  catch (err) { return { terms: prevTerms, regex: true, error: err.message.replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, '') }; }
}
function markSearchBox(input, q) {
  const box = input.closest('.searchbox');
  box.classList.toggle('regex', q.regex);
  box.classList.toggle('invalid', !!q.error);
  box.querySelector('.rx-tag').hidden = !q.regex;
  box.title = q.error ? `Regular expression error: ${q.error} (showing the last valid results)` : '';
}
const searchFields = g => [g.id, g.name, g.org || '', g.oic || '', g.remark || '', tableLabel(g.table) || '', g.dietary || ''];
/* The standby pool is grouped by remark (case-insensitive; blank = "No remark"). */
const poolKey = g => String(g.remark || '').trim().toLowerCase() || '__none';
function poolGroups(list) {
  const m = new Map();      // key → { label, n }
  for (const g of list) { const k = poolKey(g); const e = m.get(k) || { label: k === '__none' ? 'No remark' : String(g.remark).trim(), n: 0 }; e.n++; m.set(k, e); }
  return [...m.entries()].sort((a, b) => (a[0] === '__none') - (b[0] === '__none') || natCmp(a[1].label, b[1].label));
}
function matchGuest(g, terms) {
  if (terms[0] instanceof RegExp) return searchFields(g).some(f => terms[0].test(f));
  const hay = searchFields(g).join(' ').toLowerCase();
  return terms.every(t => hay.includes(t));
}

// what each status chip matches; Standby pool is unseated standbys, optionally one remark group
const LIST_CHIPS = ['arrived', 'pending', 'absent', 'standby'];
const inPool = (g, grp = ui.group) => g.type === 'standby' && !g.table && (grp === 'all' || poolKey(g) === grp);
/* The chips are still Checked-in / Pending / Absent / Standby: each new state counts under the nearest one
   (Not dining has checked in). */
const CHIP_OF = { arrived: 'arrived', nodinner: 'arrived', pending: 'pending', absent: 'absent', standby: 'standby' };
const chipKey = g => CHIP_OF[g.status];
const chipMatch = (g, k, grp) => k === 'standby' ? inPool(g, grp) : chipKey(g) === k;

const inFollowup = g => g.type !== 'standby' && chipKey(g) !== 'arrived' && !ui.followOmit.includes(chipKey(g));

const listGuests = () => state.guests.filter(g => !listHidden(g));
/* the guest list's pool: Dining only (on by default) leaves out the guests not staying for dinner; off, they're listed too */
const listPool = () => ui.dineView === 'all' ? state.guests : listGuests();
/* The guest list filtered to one table keeps its own sort, seat order by default (not guest ID). In seat
   order, rows can be dragged up and down to arrange the seats, and the table's empty seats are listed too
   (when no other filter hides anyone). */
const oneTable = () => ui.focusTable && ui.focusTable !== '__none' && !ui.focusMore.length && stats.has(ui.focusTable) ? ui.focusTable : null;
const listSort = () => oneTable() ? ui.tableSort : ui.sort;
const arrangeTable = () => { const s = listSort(); return oneTable() && s.key === 'seat' && s.dir > 0 && ui.filter !== 'followup' ? oneTable() : null; };
const listUnfiltered = () => ui.dineView === 'hide' && ui.filter === 'all' && ui.org === 'all' && ui.remark === 'all' && !ui.terms.length;
function visibleGuests() {
  let gs = listPool();
  const f = ui.focusTable;
  if (f === '__none') gs = gs.filter(g => !g.table);
  else if (f) { const ts = new Set(focusIds()); gs = gs.filter(g => ts.has(g.table)); }
  switch (ui.filter) {
    case 'arrived': case 'pending': case 'absent': gs = gs.filter(g => chipKey(g) === ui.filter); break;
    case 'standby': gs = gs.filter(g => inPool(g)); break;
    case 'multi': gs = gs.filter(g => ui.fStatuses.some(k => chipMatch(g, k))); break;          // several chips (Shift/⌘-click)
    case 'minus': gs = gs.filter(g => !ui.fStatuses.some(k => chipMatch(g, k, 'all'))); break;  // All with chips struck out
    case 'followup': gs = gs.filter(inFollowup); break;
    case 'nodining': gs = gs.filter(listHidden); break;   // only while all guests are shown (show all)
  }
  if (ui.org !== 'all') gs = gs.filter(g => (g.org || '') === ui.org);
  if (ui.remark !== 'all') gs = gs.filter(g => remarkMatch(g, ui.remark));
  if (ui.terms.length) gs = gs.filter(g => matchGuest(g, ui.terms));
  gs = sortGuests(gs, listSort());
  if (ui.filter === 'followup') gs.sort((a, b) => natCmp(a.oic || '￿', b.oic || '￿'));
  return gs;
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
  if (ui.tab === 'guests') { renderList(); renderWork(); } else renderSummary();
  renderTableLists();
  renderActions();
}
function afterChange() { render(); save(); selMark = [...ui.sel]; }   // a selection change made by a data change is part of that step

function prune() {
  const ids = new Set(state.guests.map(g => g.id));
  for (const id of ui.sel) if (!ids.has(id)) ui.sel.delete(id);
  if (ui.clip) { ui.clip.ids = ui.clip.ids.filter(id => ids.has(id)); if (!ui.clip.ids.length) ui.clip = null; }
  if (ui.selItem && !shapeById(ui.selItem)) ui.selItem = null;
  if (ui.work.some(id => !ids.has(id))) { ui.work = ui.work.filter(id => ids.has(id)); saveWork(); }
  if (ui.focusTable && ui.focusTable !== '__none' && !itemById(ui.focusTable)) ui.focusTable = ui.focusMore.shift() || null;
  ui.focusMore = focusIds().length ? [...new Set(ui.focusMore)].filter(id => id !== ui.focusTable && itemById(id)) : [];
}

function renderHeader() {
  if (document.activeElement !== $('#eventName')) $('#eventName').value = state.eventName || '';
  document.title = `${state.eventName || 'Event'} · Table Planner`;
}

function hintText() {
  if (ui.mode === 'live') return 'Click table = focus (filters the list) · Shift/⌘-click = choose several tables · double-click table = select its guests · double-click seat = select all with that status · drag empty space = lasso seats · Space + drag = pan · drag seats onto a table to move, or onto a seat to sit there (swaps with whoever sat there)';
  switch (ui.tool) {
    case 'boundary': return ui.draft ? 'Click to add corners · click the first point, double-click or Enter to finish · Esc to cancel' : 'Drag to draw a rectangular area, or click to start a custom shape';
    case 'round': case 'rect': case 'stage': return 'Click on the floor to place · Esc to cancel';
    case 'door': return 'Click on or near a wall to place a door — it snaps onto the wall and opens into the room · Esc to cancel';
    default: return `Drag to move · corner handle resizes · drag empty space or hold Space to pan · ${MOD}D duplicate · Del delete`;
  }
}

function renderToolbar() {
  const design = ui.mode === 'design';
  document.body.classList.toggle('mode-design', design);
  document.body.classList.toggle('mode-live', !design);
  document.body.classList.toggle('view-only', ui.viewOnly);
  document.body.classList.toggle('list-hidden', ui.viewOnly && !ui.viewList);
  $('#listToggle').classList.toggle('on', ui.viewList);
  $('#listToggle').title = ui.viewList ? 'Hide the guest list and working list' : 'Show the guest list and working list';
  $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === (ui.viewOnly ? 'view' : ui.mode)));
  $('#eventName').readOnly = ui.viewOnly;
  $$('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === ui.tool));
  svg.dataset.tool = design ? ui.tool : 'live';
  $('#undoBtn').disabled = !hist.undo.length;
  $('#redoBtn').disabled = !hist.redo.length;
  $('#undoBtn').title = `Undo (${MOD}Z)`;
  $('#redoBtn').title = `Redo (${IS_MAC ? '⇧⌘Z' : 'Ctrl+Y'})`;
  $('#mapHint').hidden = ui.hintHidden;
  $('#mapHint').innerHTML = `<span>${esc(hintText())}</span><button class="hint-x" data-hint="hide" title="Hide tips (? at the top, next to Design | Live, shows them again)">×</button>`;
  $('#hintToggle').classList.toggle('on', !ui.hintHidden);
  $('#hintToggle').title = ui.hintHidden ? 'Show tips' : 'Hide tips';
  document.body.classList.toggle('tips-off', ui.hintHidden);     // also hides the guest list's shortcut tips
  $('#split').style.setProperty('--split', ui.split + '%');
}

/* ---------- floor map ---------- */
/* Seat positions around a table, in seat-number order, clockwise round the table. Seat 1: at 6 o'clock
   on a round table, the bottom-left seat on a rectangle. */
/* Seat numbers on the map: beside each seat, on the side away from the table. Like the other map text
   they zoom with the map. */
function seatOut(t, x, y) {
  if (t.shape === 'round') { const dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; }
  return Math.abs(y - t.y) > t.h / 2 ? [0, Math.sign(y - t.y)] : [Math.sign(x - t.x), 0];
}
/* A table's remark on the floor map: on one line inside the table, cut with … to what fits there
   (a round table is narrower that far below its centre). Widths are measured in the remark's own font. */
const textCtx = document.createElement('canvas').getContext('2d');
const remarkFit = new Map();   // "width|remark" → what is drawn
function mapRemark(t) {
  const r = String(t.remark || '').trim();
  if (!r) return '';
  const w = t.shape === 'round' ? 2 * Math.sqrt(Math.max(0, (t.w / 2) ** 2 - 25 ** 2)) - 8 : t.w - 16;
  const key = `${Math.round(w)}|${r}`;
  if (remarkFit.has(key)) return remarkFit.get(key);
  textCtx.font = `italic 9.5px ${getComputedStyle(document.body).fontFamily}`;
  const fits = s => textCtx.measureText(s).width <= w;
  let out = r;
  if (!fits(r)) {
    let n = r.length - 1;
    while (n > 1 && !fits(r.slice(0, n).trimEnd() + '…')) n--;
    out = r.slice(0, n).trimEnd() + '…';
  }
  remarkFit.set(key, out);
  return out;
}
function seatPositions(t, n) {
  const out = [];
  if (!n) return out;
  const off = 13;
  if (t.shape === 'round') {
    const R = t.w / 2 + off;
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 2 + i * 2 * Math.PI / n;   // y points down: from 6 o'clock, a growing angle goes clockwise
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
    // clockwise round the table, starting from the bottom-left seat (lowest, then leftmost)
    const from6 = ([x, y]) => { const d = Math.atan2(y - t.y, x - t.x) - Math.PI / 2; return ((d % TAU) + TAU + 1e-9) % TAU; };
    out.sort((p, q) => from6(p) - from6(q));
    const first = out.reduce((b, p, i) => (p[1] > out[b][1] + 0.5 || (Math.abs(p[1] - out[b][1]) <= 0.5 && p[0] < out[b][0]) ? i : b), 0);
    out.push(...out.splice(0, first));
  }
  return out;
}
const TAU = 2 * Math.PI;

/* The seat nearest a map point (world units), if one is close enough to drop guests on: { tid, i } (i 0-based). */
function seatAt(p) {
  const R = clamp(9 / ui.view.k, 10, 18);   // about 9px on screen, but zoomed far out the table itself stays a target
  let best = null;
  for (const t of tables()) {
    if (Math.abs(p.x - t.x) > t.w / 2 + 20 + R || Math.abs(p.y - t.y) > t.h / 2 + 20 + R) continue;
    const s = stats.get(t.id);
    seatPositions(t, Math.max(t.seats, s.assigned)).forEach(([x, y], i) => {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < R && (!best || d < best.d)) best = { tid: t.id, i, d };
    });
  }
  return best && { tid: best.tid, i: best.i };
}
function setDropSeat(seat) {
  const a = ui.dropSeat, same = a === seat || (a && seat && a.tid === seat.tid && a.i === seat.i);
  if (!same) { ui.dropSeat = seat; renderMapSoon(); }
}

function pointInPoly([x, y], P) {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/* Put a door on the nearest boundary wall (within maxDist), aligned to it, opening into the room.
   Local frame: the door runs along +x; swing 1 = opens toward local +y. */
function snapDoorToWall(d, boundaries = state.boundaries, maxDist = 40) {
  let best = null;
  for (const b of boundaries) {
    const P = b.points;
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      if (!L2) continue;
      const t = clamp(((d.x - ax) * dx + (d.y - ay) * dy) / L2, 0, 1);
      const px = ax + t * dx, py = ay + t * dy, dist = Math.hypot(d.x - px, d.y - py);
      if (dist <= maxDist && (!best || dist < best.dist)) best = { dist, px, py, ang: Math.atan2(dy, dx), poly: P };
    }
  }
  if (!best) return false;
  d.x = Math.round(best.px); d.y = Math.round(best.py);
  d.angle = ((Math.round(best.ang * 180 / Math.PI) % 360) + 360) % 360;
  const nx = -Math.sin(best.ang), ny = Math.cos(best.ang);      // local +y in world space
  d.swing = pointInPoly([d.x + nx * 12, d.y + ny * 12], best.poly) ? 1 : -1;
  return true;
}
function doorMarkup(d, sel) {
  const { x, y, w } = d, h = d.h || 14, hw = w / 2, sw = d.swing || 1, a = d.angle || 0;
  const r = hw, yi = y + sw * r;                                   // leaf tips (inside the room)
  const sL = sw > 0 ? 0 : 1, sR = sw > 0 ? 1 : 0;
  const ay = y - sw * (h / 2 + 4), ty = y - sw * (h / 2 + 11);     // arrow on the outside, pointing in
  // label sits outside the room, kept upright
  const rad = a * Math.PI / 180, off = -sw * (h / 2 + 26);
  const lx = x - Math.sin(rad) * off, ly = y + Math.cos(rad) * off;
  return `<g class="door${sel ? ' sel' : ''}" data-item="${d.id}">
    <g transform="rotate(${a} ${x} ${y})">
      <rect class="opening" x="${x - hw}" y="${y - h / 2}" width="${w}" height="${h}"/>
      <path class="swing" d="M${x - hw} ${yi} A${r} ${r} 0 0 ${sL} ${x} ${y} M${x + hw} ${yi} A${r} ${r} 0 0 ${sR} ${x} ${y}"/>
      <path class="leaf" d="M${x - hw} ${y}V${yi}M${x + hw} ${y}V${yi}"/>
      <path class="jamb" d="M${x - hw} ${y - h / 2}v${h}M${x + hw} ${y - h / 2}v${h}"/>
      <polygon class="arrow" points="${x - 7},${ty} ${x + 7},${ty} ${x},${ay}"/>
      ${sel ? selDecor(d) : ''}
    </g>
    <text class="dlabel" x="${lx}" y="${ly}" dy=".35em">${esc(d.label || 'Door')}</text>
  </g>`;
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

  for (const d of state.items.filter(i => i.kind === 'door')) h += doorMarkup(d, design && ui.selItem === d.id);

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
    if (focusIds().includes(t.id)) h += shapeMarkup(t, 'ring', 26);
    h += shapeMarkup(t, 'top');
    const n = Math.max(t.seats, s.assigned);
    const dropI = ui.dropSeat?.tid === t.id ? ui.dropSeat.i : -1;
    const seatNos = ui.mapSeatNo;
    seatPositions(t, n).forEach(([x, y], i) => {
      const g = s.slots[i];
      if (seatNos) { const [nx, ny] = seatOut(t, x, y); h += `<text class="seatno" x="${x + nx * 14}" y="${y + ny * 14}">${i + 1}</text>`; }
      if (i === dropI) h += `<circle class="seat-drop" cx="${x}" cy="${y}" r="11"/>`;
      if (!g) { h += `<circle class="seat empty" cx="${x}" cy="${y}" r="5.5"/>`; return; }
      ui.dotPos.set(g.id, [x, y]);
      const c = ['seat', `st-${g.status}`];
      if (g.type === 'standby') c.push('sb');
      if (i >= t.seats) c.push('over');
      if (matches?.has(g.id)) c.push('match');
      if (cutSet?.has(g.id)) c.push('cut');
      if (ui.sel.has(g.id)) c.push('sel');
      h += `<circle class="${c.join(' ')}" data-guest="${esc(g.id)}" cx="${x}" cy="${y}" r="7"><title>${esc(`${g.name} · ${g.id}${g.org ? `\n${g.org}` : ''}\n${STATUS[g.status]}${g.oic ? ` · OIC ${g.oic}` : ''}${g.type === 'standby' && g.status !== 'standby' ? ' · Standby' : ''}${g.remark ? `\nRemark: ${g.remark}` : ''}${g.dietary ? `\nDietary: ${g.dietary}` : ''}`)}</title></circle>`;
      if (g.remark) h += `<circle class="rmdot" cx="${x + 5.5}" cy="${y - 5.5}" r="2.8"/>`;
    });
    // name, counts, then the table's remark (cut to fit inside the table; hover the table for all of it)
    const rmk = mapRemark(t), ty = t.y - (rmk ? 5 : 0);
    if (t.remark?.trim()) h += `<title>${esc(`${t.label} · ${t.remark.trim()}`)}</title>`;
    h += `<text class="tlabel" x="${t.x}" y="${ty - 3}">${esc(t.label)}</text>`;
    h += `<text class="tcount" x="${t.x}" y="${ty + 13}">${s.arrived}/${s.assigned} in · ${s.seats}</text>`;
    if (rmk) h += `<text class="trmk" x="${t.x}" y="${ty + 26}">${esc(rmk)}</text>`;
    if (s.over) h += `<text class="tover" x="${t.x}" y="${ty + (rmk ? 38 : 26)}">+${s.over} over</text>`;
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
  if (mapViewReady) saveViewSoon();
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
      ${field('Remark', 'remark', s.remark || '', 'text', 'placeholder="What the table is for, e.g. Sponsors"')}
      ${field('Seats', 'seats', s.seats, 'number', 'min="0" max="40"')}
      <div class="seg small"><button data-pact="round" class="${s.shape === 'round' ? 'on' : ''}">Round</button><button data-pact="rect" class="${s.shape === 'rect' ? 'on' : ''}">Long</button></div>
      ${s.shape === 'round'
        ? field('Diameter', 'd', s.w, 'number', 'min="40" step="10"')
        : `<div class="row2">${field('Width', 'w', s.w, 'number', 'min="30" step="10"')}${field('Depth', 'h', s.h, 'number', 'min="20" step="10"')}</div>`}`;
  } else if (s.kind === 'door') {
    h = `<div class="props-head"><b>Door / entrance</b></div>
      ${field('Label', 'label', s.label)}
      <div class="row2">${field('Width', 'w', s.w, 'number', 'min="40" step="10"')}${field('Angle°', 'angle', s.angle || 0, 'number', 'step="15"')}</div>
      <p class="props-note">Drag along a wall — it snaps on (hold Alt to place freely).</p>
      <div class="props-actions"><button data-pact="rotate" class="btn sm">Rotate 90°</button><button data-pact="flip" class="btn sm">Flip side</button><button data-pact="snapwall" class="btn sm">Snap to wall</button></div>`;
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
function orgSummary(gs) {
  const m = new Map();
  for (const g of gs) if (g.org) m.set(g.org, (m.get(g.org) || 0) + 1);
  if (!m.size) return '';
  const list = [...m].sort((a, b) => b[1] - a[1] || natCmp(a[0], b[0]));
  return `<div class="fc-orgs">${list.slice(0, 4).map(([o, n]) => `<span title="${esc(o)}">${esc(o)} <b>${n}</b></span>`).join('')}${list.length > 4 ? `<span>+${list.length - 4} more</span>` : ''}</div>`;
}
function renderFocusCard() {
  const el = $('#focusCard');
  const t = ui.focusTable && ui.focusTable !== '__none' ? itemById(ui.focusTable) : null;
  if (!t || ui.mode === 'design') { el.hidden = true; return; }
  el.classList.toggle('min', ui.fcMin);     // shrunk: only the header row (name + status) shows
  if (ui.focusMore.length) {                       // several tables chosen: one combined card
    const ss = focusIds().map(id => stats.get(id)).filter(Boolean);
    const sum = k => ss.reduce((n, x) => n + x[k], 0);
    const guests = ss.flatMap(x => x.guests), missing = sum('missing');
    el.hidden = false;
    el.innerHTML = `
    <div class="fc-head"><button class="fc-toggle" data-fc="min" title="${ui.fcMin ? 'Expand' : 'Shrink'}">▾</button><b data-fc="min">${ss.length} tables</b><span class="pill ${missing ? 'c-blue' : 'c-green'}">${missing ? `${missing} missing` : 'All checked-in'}</span><button class="x" data-fc="close" title="Clear focus">×</button></div>
    <div class="fc-tables">${focusIds().map(id => `<span>${esc(tableLabel(id))}</span>`).join('')}</div>
    <div class="fc-stats">
      <div><b>${sum('seats')}</b><span>seats</span></div>
      <div><b>${sum('arrived')}</b><span>checked in</span></div>
      <div><b>${sum('empty')}</b><span>empty</span></div>
      <div><b>${sum('assigned')}</b><span>assigned</span></div>
    </div>
    ${orgSummary(guests)}
    <div class="fc-actions">
      <button class="btn sm" data-fc="selall" ${guests.length ? '' : 'disabled'}>Select guests</button>
      <button class="btn sm" data-fc="work" ${guests.length ? '' : 'disabled'} title="Add these tables' guests to the working list (W when nothing is selected)">+ Working list</button>
    </div>
    <div class="fc-note">Shift/${MOD}-click a table to add or remove it</div>`;
    return;
  }
  const s = stats.get(t.id);
  const pool = state.guests.filter(g => g.type === 'standby' && !g.table);
  const groups = poolGroups(pool);
  const label = { green: 'All checked-in', blue: `${s.missing} missing`, red: `${s.missing} missing`, none: 'No guests' }[s.color];
  el.hidden = false;
  el.innerHTML = `
    <div class="fc-head"><button class="fc-toggle" data-fc="min" title="${ui.fcMin ? 'Expand' : 'Shrink'}">▾</button><span class="dot c-${s.color}"></span><b data-fc="min">${esc(t.label)}</b><span class="pill c-${s.color}">${label}</span><button class="x" data-fc="close" title="Clear focus">×</button></div>
    <div class="fc-stats">
      <div><b>${s.seats}</b><span>seats</span></div>
      <div><b>${s.arrived}</b><span>checked in</span></div>
      <div><b>${s.empty}</b><span>empty</span></div>
      <div><b>${s.assigned}</b><span>assigned</span></div>
    </div>
    ${s.over ? `<div class="fc-warn">Over capacity by ${s.over}</div>` : ''}
    ${orgSummary(s.guests)}
    <div class="fc-actions">
      <button class="btn sm" data-fc="selall" ${s.assigned ? '' : 'disabled'}>Select guests</button>
      <button class="btn sm" data-fc="work" ${s.assigned ? '' : 'disabled'} title="Add this table's guests to the working list (W when nothing is selected)">+ Working list</button>
    </div>
    <select class="fc-fill" data-fc="fill">
      <option value="">+ Seat a standby (${pool.length} available)…</option>
      ${groups.map(([k, v]) => `<optgroup label="${esc(v.label)}">${pool.filter(g => poolKey(g) === k).sort((a, b) => natCmp(a.id, b.id)).map(g => `<option value="${esc(g.id)}">${esc(g.name)} · ${esc(g.id)}</option>`).join('')}</optgroup>`).join('')}
    </select>`;
}

/* ---------- list filters ---------- */
/* While Shift is held, each chip shows what a Shift-click on it would do to the list: −N takes
   its guests away, +N adds them (or brings back a crossed-out chip), no sign = no Shift action. */
let shiftHeld = false;
function chipShiftSign(f, F = ui.filter, sts = ui.fStatuses) {
  if (F === 'all' || F === 'minus') return LIST_CHIPS.includes(f) ? (sts.includes(f) ? '+' : '−') : '';
  if (F === 'followup') return f === 'pending' || f === 'absent' ? (ui.followOmit.includes(f) ? '+' : '−') : '';
  if (F === 'multi') return LIST_CHIPS.includes(f) ? (sts.includes(f) ? '−' : '+') : '';
  if (LIST_CHIPS.includes(F)) return LIST_CHIPS.includes(f) && f !== F ? '+' : '';   // one status chip on
  return '';
}
/* A click on status chip f: a plain click shows just that chip; Shift/⌘-click adds it to / takes it
   out of the chosen chips. From All it strikes the chip out (All − Checked-in − Standby). Shared by
   the guest list and the working list. */
function chipClick(F, sts, f, mod) {
  if (!(mod && LIST_CHIPS.includes(f))) return { filter: f, sts: [] };
  const toggle = cur => LIST_CHIPS.filter(k => k === f ? !cur.includes(k) : cur.includes(k));
  if (F === 'all' || F === 'minus') {
    const next = toggle(F === 'minus' ? sts : []);
    const filter = !next.length || next.length === LIST_CHIPS.length ? 'all' : 'minus';
    return { filter, sts: filter === 'minus' ? next : [] };
  }
  const next = toggle(F === 'multi' ? sts : LIST_CHIPS.includes(F) ? [F] : []);
  const filter = !next.length || next.length === LIST_CHIPS.length ? 'all' : next.length === 1 ? next[0] : 'multi';
  return { filter, sts: filter === 'multi' ? next : [] };
}
/* on / struck-out / Shift-hint state of one chip button */
function paintChip(b, f, F, sts, n, extraMinus = false) {
  const minus = F === 'minus';
  b.classList.toggle('on', f === F || (F === 'multi' && sts.includes(f)) || (minus && f === 'all'));
  b.classList.toggle('minus', (minus && sts.includes(f)) || extraMinus);
  const sign = shiftHeld ? chipShiftSign(f, F, sts) : '';
  b.classList.toggle('will-minus', sign === '−');
  b.classList.toggle('will-plus', sign === '+');
  b.querySelector('i').textContent = sign + n;
}
function setShiftHeld(v) { if (v !== shiftHeld) { shiftHeld = v; renderFilterChips(); renderWorkChips(); } }

function renderFilterChips() {
  const all = listPool();
  const count = f => all.filter(f).length;
  const counts = {
    all: all.length,
    arrived: count(g => chipKey(g) === 'arrived'),
    pending: count(g => chipKey(g) === 'pending'),
    absent: count(g => chipKey(g) === 'absent'),
    followup: count(inFollowup),
    standby: count(g => g.type === 'standby' && !g.table),
    nodining: count(listHidden),
  };
  $('#filterChips [data-filter="nodining"]').hidden = ui.dineView !== 'all';   // the No dining chip: only with show all
  $$('#filterChips [data-filter]').forEach(b => {
    // 'minus' (Shift/⌘-click from All): All stays on, struck-out chips are crossed through
    // in OIC follow-up, Pending / Absent struck out of it are crossed through the same way
    const f = b.dataset.filter;
    paintChip(b, f, ui.filter, ui.fStatuses, counts[f], ui.filter === 'followup' && ui.followOmit.includes(f));
  });
}

function renderFilters() {
  const all = state.guests;
  renderFilterChips();

  const gc = $('#groupChips');
  gc.hidden = !(ui.filter === 'standby' || (ui.filter === 'multi' && ui.fStatuses.includes('standby')));
  if (!gc.hidden) {
    const sb = all.filter(g => g.type === 'standby');
    const groups = poolGroups(sb);
    if (ui.group !== 'all' && !groups.some(([k]) => k === ui.group)) ui.group = 'all';
    const avail = k => sb.filter(g => !g.table && (k === 'all' || poolKey(g) === k)).length;
    gc.innerHTML = [['all', { label: 'All' }], ...groups].map(([k, v]) =>
      `<button data-group="${esc(k)}" class="${ui.group === k ? 'on' : ''}" title="${k === 'all' ? 'All standbys' : 'Standbys with this remark'}">${esc(v.label)} <i>${avail(k)}</i></button>`).join('');
  }

  const tf = $('#tableFilter');
  tf.innerHTML = `<option value="">All tables</option><option value="__none">Unassigned</option>` +
    sortedTables().map(t => `<option value="${t.id}">${esc(t.label)}</option>`).join('');
  if (ui.focusMore.length) tf.insertAdjacentHTML('afterbegin', `<option value="__multi">${esc(focusLabel())}</option>`);
  tf.value = ui.focusMore.length ? '__multi' : ui.focusTable || '';
  tf.classList.toggle('active', !!ui.focusTable);

  const orgCounts = new Map();
  for (const g of all) orgCounts.set(g.org || '', (orgCounts.get(g.org || '') || 0) + 1);
  if (ui.org !== 'all' && !orgCounts.has(ui.org)) ui.org = 'all';
  const of = $('#orgFilter');
  of.innerHTML = `<option value="all">All organizations</option>` +
    [...orgCounts.keys()].filter(Boolean).sort(natCmp).map(o => `<option value="${esc(o)}">${esc(o)} (${orgCounts.get(o)})</option>`).join('') +
    (orgCounts.has('') ? `<option value="">— No organization — (${orgCounts.get('')})</option>` : '');
  of.value = ui.org;
  of.classList.toggle('active', ui.org !== 'all');

  const rIdx = remarkIndex(), anyN = all.filter(g => remarkValues(g).length).length;
  if (ui.remark !== 'all' && !['__any', '__none'].includes(ui.remark) && !rIdx.some(([k]) => k === ui.remark)) ui.remark = 'all';
  const rf = $('#remarkFilter');
  rf.innerHTML = `<option value="all">All remarks</option>` + (anyN ? `<option value="__any">Any remark (${anyN})</option>` : '') +
    rIdx.map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)} (${v.n})</option>`).join('') +
    (all.length > anyN ? `<option value="__none">— No remark — (${all.length - anyN})</option>` : '');
  rf.value = ui.remark;
  rf.classList.toggle('active', ui.remark !== 'all');
  $('#clearFocus').hidden = !ui.focusTable;
}

/* ---------- guest list ---------- */
function hl(s) {
  s = String(s ?? '');
  if (!ui.terms.length) return esc(s);
  if (ui.terms[0] instanceof RegExp) {
    let out = '', last = 0;
    for (const m of s.matchAll(new RegExp(ui.terms[0].source, 'gi'))) {
      if (!m[0]) continue;                      // skip empty matches such as ^ or a*
      out += esc(s.slice(last, m.index)) + `<mark>${esc(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    return out + esc(s.slice(last));
  }
  const re = new RegExp(`(${ui.terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
  return s.split(re).map((p, i) => i % 2 ? `<mark>${esc(p)}</mark>` : esc(p)).join('');
}
function tableOptionList() {
  return sortedTables().map(t => {
    const s = stats.get(t.id);
    return { id: t.id, text: s.over ? `${t.label} · over +${s.over}` : `${t.label} · ${s.empty} empty` };
  });
}

/* Status cell tooltip: the facts behind the status */
function statusTip(g) {
  const byId = guestIndex, m = mainOf(g, byId);
  return [`RSVP: ${RSVP[rsvpOf(g, byId)]}${m ? ` (with ${m.name})` : ''}`,
    checkedIn(g) ? `Checked in ${fmtTime(g.checkedInAt)}${{ yes: ' · dining', no: ' · not dining' }[dinnerOf(g)] || ''}` : 'Not checked in',
    'Double-click to change: Checked-in / Pending / Absent'].filter(Boolean).join('\n');
}
/* the Dining column (guest list, while the guests not dining are shown): the check-in's dining answer (checkins[].dinner) */
function dinnerCell(g) {   // double-click to change (see setDining)
  if (!checkedIn(g)) return '';
  const d = dinnerOf(g);
  return d === 'yes' ? '<span class="dn yes">Yes</span>' : d === 'no' ? '<span class="dn no">No</span>'
    : '<span class="dn ask" title="Checked in without being asked (counts as dining)">Not asked</span>';
}
function rowHTML(g, opts, cutSet, workSet, inWorkTable) {
  const isSb = g.type === 'standby';
  const none = !g.table;
  const tsel = `<select class="tsel${none ? (isSb ? ' sbpick' : ' none') : ''}" data-id="${esc(g.id)}" title="Move / assign table"${ui.viewOnly ? ' disabled' : ''}>
    <option value="">${isSb ? 'Assign to table…' : '— Unassigned —'}</option>
    ${opts.map(o => `<option value="${o.id}"${o.id === g.table ? ' selected' : ''}>${esc(o.text)}</option>`).join('')}</select>`;
  // status: double-click the cell to change it (see openCellPick)
  const ssel = `<span class="ssel st-${g.status} ro" title="${esc(statusTip(g))}">${STATUS[g.status]}</span>`;
  let act = checkedIn(g) ? `<span class="time" title="Checked in">✓ ${fmtTime(g.checkedInAt)}</span>` : '';
  if (inWorkTable) act += `<button class="wrm" data-wrm="${esc(g.id)}" title="Remove from working list">×</button>`;
  const sel = ui.sel.has(g.id);
  const cls = [sel ? 'selected' : '', cutSet?.has(g.id) ? 'cut' : '', !inWorkTable && workSet?.has(g.id) ? 'inwork' : ''].join(' ');
  return `<tr data-id="${esc(g.id)}" draggable="${!ui.viewOnly}" class="${cls}">
    <td class="c-ck"><input type="checkbox" class="ck"${sel ? ' checked' : ''}></td>
    <td class="c-seat"${g.seatNo && !Number.isInteger(g.seat) ? ' title="Not arranged yet: the first free seat"' : ''}>${g.seatNo ? `<span class="${Number.isInteger(g.seat) ? '' : 'auto'}">${g.seatNo}</span>` : ''}</td>
    <td class="c-id"${!inWorkTable && workSet?.has(g.id) ? ' title="In working list"' : ''}>${hl(g.id)}</td>
    <td class="c-name" title="${esc(g.name + (g.org ? `\n${g.org}` : ''))}"><div class="nm">${hl(g.name)}${isSb && g.status !== 'standby' ? `<span class="tag sb" title="Standby guest">Standby</span>` : ''}</div>${g.org ? `<div class="org">${hl(g.org)}</div>` : ''}</td>
    <td class="c-remark" title="${esc(g.remark ? `${g.remark}\n` : '')}Double-click to change">${hl(g.remark || '')}</td>
    <td class="c-table">${tsel}</td>
    <td class="c-oic" title="Double-click to change">${hl(g.oic)}</td>
    <td class="c-status">${ssel}</td>${!inWorkTable && ui.dineView !== 'hide' ? `
    <td class="c-dinner"${checkedIn(g) ? ' title="Double-click to change"' : ''}>${dinnerCell(g)}</td>` : ''}
    <td class="c-act">${act}</td></tr>`;
}

function sortGuests(gs, { key, dir }) {
  const ORDER = { arrived: 0, nodinner: 1, pending: 2, standby: 3, absent: 4 };
  if (key === 'seat') return gs.slice().sort((a, b) => (natCmp(tableLabel(a.table) || '￿', tableLabel(b.table) || '￿') || (a.seatNo ?? 1e9) - (b.seatNo ?? 1e9)) * dir || natCmp(a.id, b.id));
  if (key === 'dinner') {   // Yes, Not asked, No, then not checked in
    const rank = g => !checkedIn(g) ? 3 : { yes: 0, no: 2 }[dinnerOf(g)] ?? 1;
    return gs.slice().sort((a, b) => (rank(a) - rank(b)) * dir || natCmp(a.id, b.id));
  }
  const val = g => key === 'table' ? (tableLabel(g.table) || '￿') : key === 'org' ? (g.org || '￿') : key === 'remark' ? (g.remark || '￿') : g[key];
  return gs.slice().sort((a, b) => (key === 'status' ? ORDER[a.status] - ORDER[b.status] : natCmp(val(a), val(b))) * dir || natCmp(a.id, b.id));
}
function workMatches(g) {
  const f = ui.workF;
  const k = chipKey(g);
  if (f.status === 'multi' ? !f.statuses.includes(k) : f.status === 'minus' ? f.statuses.includes(k) : f.status !== 'all' && k !== f.status) return false;
  if (f.table && (f.table === '__none' ? !!g.table : g.table !== f.table)) return false;
  if (f.org !== 'all' && (g.org || '') !== f.org) return false;
  return !f.terms.length || matchGuest(g, f.terms);
}
const workFilterOn = () => { const f = ui.workF; return f.status !== 'all' || !!f.table || f.org !== 'all' || f.terms.length > 0; };
function renderWorkFilters(gs, shown) {
  const f = ui.workF, on = workFilterOn();
  const btn = $('#workFilterBtn');
  btn.classList.toggle('open', f.open);
  btn.classList.toggle('active', on);
  btn.querySelector('span').textContent = on ? `Filtered ${shown.length}/${gs.length}` : 'Filter';
  $('#workFilters').hidden = !f.open || !ui.workOpen;
  if (!f.open) return;
  renderWorkChips(gs);
  // table + organization choices come from who is in the working list
  const tc = new Map(), oc = new Map();
  for (const g of gs) { tc.set(g.table || '__none', (tc.get(g.table || '__none') || 0) + 1); oc.set(g.org || '', (oc.get(g.org || '') || 0) + 1); }
  if (f.table && !tc.has(f.table)) f.table = '';
  if (f.org !== 'all' && !oc.has(f.org)) f.org = 'all';
  const tf = $('#workTableF');
  tf.innerHTML = `<option value="">All tables</option>` + (tc.has('__none') ? `<option value="__none">Unassigned (${tc.get('__none')})</option>` : '') +
    sortedTables().filter(t => tc.has(t.id)).map(t => `<option value="${t.id}">${esc(t.label)} (${tc.get(t.id)})</option>`).join('');
  tf.value = f.table; tf.classList.toggle('active', !!f.table);
  const of = $('#workOrgF');
  of.innerHTML = `<option value="all">All organizations</option>` +
    [...oc.keys()].filter(Boolean).sort(natCmp).map(o => `<option value="${esc(o)}">${esc(o)} (${oc.get(o)})</option>`).join('') +
    (oc.has('') ? `<option value="">— No organization — (${oc.get('')})</option>` : '');
  of.value = f.org; of.classList.toggle('active', f.org !== 'all');
  if (document.activeElement !== $('#workSearch')) $('#workSearch').value = f.q;
  $('#workShown').textContent = on ? `${shown.length} of ${gs.length} shown` : '';
  $('#workFClear').hidden = !on;
}
const workGuests = () => { const m = gmap(); return ui.work.map(id => m.get(id)).filter(g => g && !listHidden(g)); };
function renderWorkChips(gs = workGuests()) {
  if (!ui.workF.open) return;
  const f = ui.workF, n = st => gs.filter(g => st === 'all' || chipKey(g) === st).length;
  $$('#workChips [data-wstatus]').forEach(b => paintChip(b, b.dataset.wstatus, f.status, f.statuses, n(b.dataset.wstatus)));
}
/* Filter chips / dropdowns (not typing in search) drop selected working-list guests they hide. */
function workFiltersChanged(trim) {
  renderWork();
  if (trim) {
    const vis = new Set(ui.workVisibleIds), before = ui.sel.size;
    for (const id of ui.work) if (!vis.has(id)) ui.sel.delete(id);
    if (ui.sel.size !== before) { if (ui.anchor && !ui.sel.has(ui.anchor)) ui.anchor = null; syncSelection(); return; }
  }
  syncWorkCheck();
  renderActions();
}
/* When the list pane takes more than 70% of the width, the guest list and the working list
   sit side by side; otherwise the working list is under the guest list. */
const stackedLayout = matchMedia('(max-width: 860px)');
function applyListLayout() {
  const gv = $('#guestsView');
  const side = ui.split < 30 && !stackedLayout.matches;     // list pane wider than 70%
  gv.classList.toggle('side', side);
  gv.classList.toggle('work-collapsed', !ui.workOpen);
  if (side) {   // keep the guest list at least ~380px wide
    const max = Math.max(260, gv.getBoundingClientRect().width - 380);
    gv.style.setProperty('--workW', Math.round(clamp(ui.workW, 260, max)) + 'px');
  }
  $('#workResizer').title = side ? 'Drag to resize the working list (width)' : 'Drag to resize the working list';
}
function renderWork() {
  applyListLayout();
  const panel = $('#workPanel');
  panel.classList.toggle('collapsed', !ui.workOpen);
  $('#guestsView').style.setProperty('--workH', ui.workH + 'px');
  $('#workResizer').hidden = !ui.workOpen;
  $('#workToggle').title = ui.workOpen ? 'Collapse' : 'Expand';
  $('.work-title').title = ui.workOpen ? 'Collapse the working list' : 'Expand the working list';
  const gs = workGuests();
  let shown = gs.filter(workMatches);
  if (ui.workSort.key) shown = sortGuests(shown, ui.workSort);       // otherwise: the order guests were added
  $$('#workTable th[data-wsort]').forEach(th => {
    th.querySelector('.arrow')?.remove();
    if (th.dataset.wsort === ui.workSort.key) th.insertAdjacentHTML('beforeend', `<span class="arrow">${ui.workSort.dir > 0 ? '▲' : '▼'}</span>`);
  });
  ui.workVisibleIds = shown.map(g => g.id);
  renderWorkFilters(gs, shown);
  const c = { arrived: 0, pending: 0, absent: 0, standby: 0 };
  gs.forEach(g => c[chipKey(g)]++);
  $('#workCount').textContent = gs.length;
  $('#workSum').textContent = gs.length ? `${c.arrived} checked-in · ${c.pending} pending · ${c.absent} absent${c.standby ? ` · ${c.standby} standby` : ''}` : 'drop guests here';
  const selInWork = shown.filter(g => ui.sel.has(g.id)).length;
  $('#workRemove').disabled = !selInWork;
  $('#workClear').disabled = !gs.length;
  if (!ui.workOpen) return;
  const opts = tableOptionList();
  const cutSet = ui.clip?.mode === 'cut' ? new Set(ui.clip.ids) : null;
  const mainTerms = ui.terms;
  if (ui.workF.terms.length) ui.terms = ui.workF.terms;     // highlight the working-list search in its rows
  try {
    $('#workTbody').innerHTML = shown.length
      ? shown.map(g => rowHTML(g, opts, cutSet, null, true)).join('')
      : gs.length ? `<tr class="emptyrow"><td colspan="9">No guests in the working list match the filter. <button class="link" data-wclear>Clear filters</button></td></tr>`
      : `<tr class="work-empty"><td colspan="9">Drag guests here from the list or the map, press <b>W</b> to add the selected guests, or paste (${MOD}V) copied guests.</td></tr>`;
  } finally { ui.terms = mainTerms; }
  syncWorkCheck();
}
/* With no guests selected, W works on the chosen table: the focused one (map click / Table filter),
   or in Design mode the selected table shape. */
function workTableTarget() {
  if (focusIds().length) return focusIds();
  const it = ui.mode === 'design' && ui.selItem && itemById(ui.selItem);
  return it && it.kind === 'table' ? [it.id] : null;
}
function tableToWork(tid, remove) {
  const tids = [].concat(tid), label = tids.map(tableLabel).join(', ');
  const ids = tids.flatMap(t => (stats.get(t)?.guests || []).map(g => g.id));
  if (!ids.length) return toast(`${label} ${tids.length > 1 ? 'have' : 'has'} no guests`);
  remove ? removeFromWork(ids) : addToWork(ids, label);
}
function syncWorkCheck() {
  const ck = $('#ckWork'), ids = ui.workVisibleIds;
  const k = ids.filter(id => ui.sel.has(id)).length;
  ck.checked = ids.length > 0 && k === ids.length;
  ck.indeterminate = k > 0 && k < ids.length;
  if (ui.tab === 'guests') {
    $('#workRemove').disabled = !k;
  }
}

function renderList() {
  let rows = visibleGuests();
  ui.visibleIds = rows.map(g => g.id);
  const opts = tableOptionList();
  const cutSet = ui.clip?.mode === 'cut' ? new Set(ui.clip.ids) : null;
  const workSet = new Set(ui.work);
  const follow = ui.filter === 'followup';
  let h = '', lastOic = null;
  const arrange = arrangeTable(), empties = arrange && listUnfiltered() ? stats.get(arrange).slots : null;
  if (empties) empties.forEach((g, i) => { if (!g) rows.splice(i, 0, { seatRow: i }); });   // empty seats in their place
  for (const g of rows) {
    if (g.seatRow != null) { h += `<tr class="seatrow" data-seat="${g.seatRow}"><td></td><td class="c-seat"><span class="auto">${g.seatRow + 1}</span></td><td colspan="8"><span class="seat-empty"><i class="sdot"></i>Empty</span></td></tr>`; continue; }
    if (follow && (g.oic || '') !== lastOic) {
      lastOic = g.oic || '';
      const grp = rows.filter(x => (x.oic || '') === lastOic);
      const p = grp.filter(x => chipKey(x) === 'pending').length, a = grp.filter(x => chipKey(x) === 'absent').length;
      const parts = [!ui.followOmit.includes('pending') && `${p} pending`, !ui.followOmit.includes('absent') && `${a} absent`].filter(Boolean).join(' · ');
      h += `<tr class="grouprow"><td colspan="10"><b>OIC: ${esc(lastOic || 'Not assigned')}</b><span>${parts}</span><button class="link" data-oic-select="${esc(lastOic)}">Select ${grp.length}</button></td></tr>`;
    }
    h += rowHTML(g, opts, cutSet, workSet, false);
  }
  rows = rows.filter(g => g.seatRow == null);
  if (!rows.length && !empties) h = `<tr class="emptyrow"><td colspan="10">No guests match${ui.focusTable ? ` in ${esc(focusLabel())}` : ''}.</td></tr>`;
  tbody.innerHTML = h;

  const srt = listSort();
  $$('#guestTable th[data-sort]').forEach(th => {
    th.querySelector('.arrow')?.remove();
    if (th.dataset.sort === srt.key) th.insertAdjacentHTML('beforeend', `<span class="arrow">${srt.dir > 0 ? '▲' : '▼'}</span>`);
  });
  tbody.classList.toggle('arrange', !!arrange);
  $('#guestTable').classList.toggle('show-dinner', ui.dineView !== 'hide');
  syncCheckAll();
  // guests not dining: hidden, with "show all" to list them too (and "hide" to hide them again)
  const nNoDinner = state.guests.length - listGuests().length, v = ui.dineView;
  const dl = (to, text, tip) => ` <button class="link" data-nodinner="${to}" title="${tip}">${text}</button>`;
  const dineNote = !nNoDinner ? (v === 'hide' ? '' : dl('hide', 'hide them', 'Hide the Dining column'))   // the last one changed to Yes: still a way back
    : v === 'hide' ? ` <span class="muted" title="Guests and plus guests who checked in but aren't dining">· ${plural(nNoDinner, 'guest')} not dining hidden</span>${dl('all', 'show all', 'Also list the guests not dining, with a Dining column to change their answer')}`
    : ` <span class="muted">· including ${plural(nNoDinner, 'guest')} not dining</span>${dl('hide', 'hide them', 'Hide the guests not dining again')}`;
  $('#listFoot').innerHTML = `<span>Showing ${rows.length} of ${listPool().length}${dineNote}</span>
    <span class="list-tip">Click / ${MOD}click / Shift+click to select · drag rows onto a map table or the working list · hover a list + A selects / deselects all in it · W adds selection · D deselects · X takes the selected out of the working list (none selected: clears it) · ${MOD}C ${MOD}X ${MOD}V · paste rows from Excel to import</span>`;
}

function renderSummary() {
  const rows = sortedTables().map(t => ({ t, s: stats.get(t.id) }));
  const tot = { seats: 0, assigned: 0, arrived: 0, pending: 0, absent: 0, empty: 0 };
  let body = '';
  for (const { t, s } of rows) {
    for (const k in tot) tot[k] += s[k];
    const pct = s.seats ? Math.round(s.arrived / s.seats * 100) : 0;
    const status = { green: 'All checked-in', blue: `${s.missing} missing`, red: `${s.missing} missing`, none: 'No guests' }[s.color];
    body += `<tr data-table="${t.id}" class="${focusIds().includes(t.id) ? 'focus' : ''}">
      <td><span class="tname"><span class="dot c-${s.color}"></span>${esc(t.label)}</span></td>
      <td class="c-trmk"${t.remark ? ` title="${esc(t.remark)}"` : ''}>${esc(t.remark || '')}</td>
      <td>${s.seats}</td><td>${s.assigned}</td>
      <td>${s.arrived}<span class="meter"><i style="width:${Math.min(100, pct)}%"></i></span></td>
      <td>${s.pending}</td><td>${s.absent}</td>
      <td class="empty-num">${s.empty}</td>
      <td><span class="pill c-${s.color}">${status}</span>${s.over ? `<span class="pill over">+${s.over} over</span>` : ''}</td></tr>`;
  }
  const un = state.guests.filter(g => !g.table && g.type !== 'standby').length;
  const sb = state.guests.filter(g => !g.table && g.type === 'standby').length;
  body += `<tr data-table="__none" class="muted ${ui.focusTable === '__none' ? 'focus' : ''}"><td>Unassigned</td><td class="c-trmk"></td><td>–</td><td>${un}</td><td colspan="4"></td><td>${sb} standby in pool</td></tr>`;
  $('#summaryTable').innerHTML = `
    <thead><tr><th>Table</th><th class="c-trmk">Remark</th><th>Total seats</th><th>Assigned</th><th>Checked-in</th><th>Pending</th><th>Absent</th><th>Empty seats</th><th>Status</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td>Total · ${rows.length} tables</td><td class="c-trmk"></td><td>${tot.seats}</td><td>${tot.assigned}</td><td>${tot.arrived}</td><td>${tot.pending}</td><td>${tot.absent}</td><td>${tot.empty}</td><td></td></tr></tfoot>`;
}

function renderActions() {
  const n = ui.sel.size;
  const sc = $('#selCount');
  const vis = new Set(ui.visibleIds);
  const hidden = [...ui.sel].filter(id => !vis.has(id)).length;
  // selected guests the list hides are easy to act on by mistake, so that part is in red
  sc.innerHTML = n ? `${n} selected${hidden ? ` <span class="hidden-sel">· ${hidden} not in list</span>` : ''}` : 'None selected';
  sc.title = hidden ? `${hidden} selected guest${hidden === 1 ? ' is' : 's are'} hidden by the current filter / search / table` : '';
  sc.classList.toggle('has', !!n);
  $$('#actionbar [data-need-sel]').forEach(b => { b.disabled = !n; });
  $('#listWrap').classList.toggle('show-ctx', !!ui.clip);
  $('#workPanel').classList.toggle('show-ctx', !!ui.clip);
  $('#bulkMove').innerHTML = `<option value="">Move to…</option><option value="__none">Unassigned</option>` +
    tableOptionList().map(o => `<option value="${o.id}">${esc(o.text)}</option>`).join('');
  noteSel();
}

function syncCheckAll() {
  const ck = $('#ckAll');
  const k = ui.visibleIds.filter(id => ui.sel.has(id)).length;
  ck.checked = ui.visibleIds.length > 0 && k === ui.visibleIds.length;
  ck.indeterminate = k > 0 && k < ui.visibleIds.length;
}
/* reveal: after a selection, bring selected guests into view wherever they are off-screen.
   `primary` = the guest just clicked (always revealed if hidden); otherwise the selection is
   revealed only when none of it is visible in that view. */
function syncSelection(reveal) {
  for (const tr of $$('#guestTbody tr[data-id], #workTbody tr[data-id]')) {
    const on = ui.sel.has(tr.dataset.id);
    tr.classList.toggle('selected', on);
    const ck = tr.querySelector('.ck');
    if (ck) ck.checked = on;
  }
  for (const li of $$('#tlGrid li[data-gid]')) li.classList.toggle('sel', ui.sel.has(li.dataset.gid));
  syncCheckAll();
  syncWorkCheck();
  renderActions();
  renderMapSoon();
  if (reveal !== undefined && ui.sel.size) revealSelection(typeof reveal === 'string' ? reveal : null);
}
function scrollRowIntoView(id) { revealInList(tbody, [id], id); revealInList($('#workTbody'), [id], id); }

function rowVisible(wrap, tr) {
  const w = wrap.getBoundingClientRect(), r = tr.getBoundingClientRect();
  const head = wrap.querySelector('thead')?.getBoundingClientRect().height || 0;
  return r.top >= w.top + head - 1 && r.bottom <= w.bottom + 1;
}
function revealInList(tb, ids, primary) {
  const wrap = tb.closest('.table-wrap');
  if (!wrap || !wrap.offsetParent) return;           // hidden / collapsed
  const rows = ids.map(id => tb.querySelector(`tr[data-id="${CSS.escape(id)}"]`)).filter(Boolean);
  if (!rows.length) return;
  const p = primary && tb.querySelector(`tr[data-id="${CSS.escape(primary)}"]`);
  let target = null;
  if (p) { if (!rowVisible(wrap, p)) target = p; }
  else if (!rows.some(tr => rowVisible(wrap, tr))) target = rows.reduce((a, b) => (a.offsetTop <= b.offsetTop ? a : b));
  if (!target) return;
  // screen positions, so it works with the list zoom (offsetTop is not scaled)
  const head = wrap.querySelector('thead')?.getBoundingClientRect().height || 0;
  const wr = wrap.getBoundingClientRect(), tr = target.getBoundingClientRect();
  const top = wrap.scrollTop + tr.top - wr.top - wrap.clientTop - head - (wrap.clientHeight - head - tr.height) / 2;
  wrap.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

/* ---------- guest list / working list zoom ----------
   − / + step through LIST_ZOOMS, the % button resets to 100%, ⌘/Ctrl + wheel (or pinch) over a list zooms it.
   The table itself is scaled (CSS zoom), so the list keeps its size and shows more (or fewer) rows. */
const LIST_ZOOMS = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];   // 100% at most
const ZOOM_KEY = { main: 'listZoom', work: 'workZoom' };
function applyListZoom() {
  for (const [which, key] of Object.entries(ZOOM_KEY)) {
    const z = ui[key];
    $(which === 'main' ? '#guestTable' : '#workTable').style.zoom = z === 1 ? '' : z;
    const zm = $(`[data-zoom-list="${which}"]`);
    zm.querySelector('.lz-pct').textContent = `${Math.round(z * 100)}%`;
    zm.classList.toggle('zoomed', z !== 1);
    zm.querySelector('[data-lz="out"]').disabled = z <= LIST_ZOOMS[0];
    zm.querySelector('[data-lz="in"]').disabled = z >= LIST_ZOOMS[LIST_ZOOMS.length - 1];
  }
}
function setListZoom(which, z) {
  const key = ZOOM_KEY[which];
  z = Math.round(clamp(z, LIST_ZOOMS[0], LIST_ZOOMS[LIST_ZOOMS.length - 1]) * 100) / 100;
  if (z === ui[key]) return;
  ui[key] = z;
  applyListZoom(); savePrefs(); closeCellPick();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-lz]');
  if (!b) return;
  const which = b.closest('[data-zoom-list]').dataset.zoomList, z = ui[ZOOM_KEY[which]];
  const act = b.dataset.lz;
  setListZoom(which, act === 'reset' ? 1
    : act === 'in' ? LIST_ZOOMS.find(v => v > z + 0.001) ?? z
    : [...LIST_ZOOMS].reverse().find(v => v < z - 0.001) ?? z);
});
for (const [which, sel] of [['main', '#listWrap'], ['work', '#workWrap']]) {
  $(sel).addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setListZoom(which, ui[ZOOM_KEY[which]] * Math.exp(-clamp(e.deltaY, -50, 50) * 0.01));
  }, { passive: false });
}

/* the part of the map not covered by the floating toolbars / cards */
function mapViewport() {
  const r = svg.getBoundingClientRect();
  const v = { left: r.left + 30, top: r.top + 70, right: r.right - 30, bottom: r.bottom - 70 };
  for (const el of [$('#focusCard'), $('#props')]) {
    if (el.hidden) continue;
    const c = el.getBoundingClientRect();
    if (c.left > r.left + r.width / 2) v.right = Math.min(v.right, c.left - 16);
  }
  return v;
}
const toScreen = ([x, y]) => { const r = svg.getBoundingClientRect(); return [r.left + ui.view.x + x * ui.view.k, r.top + ui.view.y + y * ui.view.k]; };
function revealOnMap(ids, primary) {
  const pts = ids.map(id => ui.dotPos.get(id)).filter(Boolean);
  if (!pts.length) return;
  const v = mapViewport();
  const inView = p => { const [x, y] = toScreen(p); return x >= v.left && x <= v.right && y >= v.top && y <= v.bottom; };
  const pp = primary && ui.dotPos.get(primary);
  let focus = null;
  if (pp) { if (!inView(pp)) focus = pp; }
  else if (!pts.some(inView)) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    focus = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }
  if (!focus) return;
  const r = svg.getBoundingClientRect();
  const cx = (v.left + v.right) / 2 - r.left, cy = (v.top + v.bottom) / 2 - r.top;
  animateView(cx - focus[0] * ui.view.k, cy - focus[1] * ui.view.k);
}
let viewAnim = 0;
function animateView(tx, ty) {
  cancelAnimationFrame(viewAnim);
  const x0 = ui.view.x, y0 = ui.view.y, t0 = performance.now(), dur = 320;
  const step = now => {
    const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 3);
    ui.view.x = x0 + (tx - x0) * e;
    ui.view.y = y0 + (ty - y0) * e;
    renderMap();
    if (t < 1) viewAnim = requestAnimationFrame(step);
  };
  viewAnim = requestAnimationFrame(step);
}
function revealSelection(primary) {
  const ids = [...ui.sel];
  revealInList(tbody, ids, primary);
  revealInList($('#workTbody'), ids, primary);
  revealOnMap(ids, primary);
}

/* ---------- table lists (under the floor map) ----------
   One card per table, showing its guests' names. The layout lives in state.listLayout so it is
   saved, exported and undoable with the plan, and is edited in Design mode:
     cards  : [{ id, tables: [tableId…], title }]  — order of the cards; a card may combine tables
     hidden : [tableId…]                           — tables that get no list
     layout : 'rows' = rows of lists like the floor plan (row sizes in `rows`, e.g. [2, 5, 5, 4])
              'cols' = a fixed grid of `cols` columns (0 = as many as fit)
     rows   : [n…] — how many lists go in each row (layout 'rows')
     rowAlign : ['left' | 'center' | 'right'…] — alignment of each row (layout 'rows'; by default centred, bottom row right)
     cols   : 0 = auto-fit, otherwise a fixed number of columns (layout 'cols')
     sort   : 'seat' | 'name' | 'missing'          — order of names inside a list
     fields : { org, id, time, remark, oic, dietary } — extra details next to each name (remark unset = auto, see tlShowRemark)
   Tables in no card and not hidden get their own card at the end (so new tables just appear). */
const TL_SORTS = { seat: 'Seat order', name: 'Name A–Z', missing: 'Not checked-in first' };
function tlCfg() {
  const L = state.listLayout || (state.listLayout = {});
  if (!Array.isArray(L.cards)) L.cards = [];
  if (!Array.isArray(L.hidden)) L.hidden = [];
  if (!L.fields) L.fields = { org: true, id: true, time: false };
  if (!L.guestIdShown) { L.guestIdShown = true; L.fields.id = true; }   // one-off: the guest ID (under the name) is on by default
  if (!(L.cols >= 0)) L.cols = 0;
  if (!TL_SORTS[L.sort]) L.sort = 'seat';
  if (L.layout !== 'rows' && L.layout !== 'cols') {          // default: follow the floor plan
    L.layout = 'rows';
    const rows = floorRows(sortedTables().map(t => ({ id: `l_${t.id}`, tables: [t.id], title: '' })));
    if (!L.cards.length) L.cards = rows.flat();
    L.rows = rows.map(r => r.length);
    L.rowAlign = tlDefaultAlign(L.rows.length);
  }
  if (!Array.isArray(L.rows)) L.rows = [];
  if (!Array.isArray(L.rowAlign)) L.rowAlign = [];
  // View: the Show boxes chosen there lie over the plan's, which stay as they are (a copy: nothing is changed in View)
  if (ui.viewOnly && Object.keys(ui.viewFields).length) return { ...L, fields: { ...L.fields, ...ui.viewFields } };
  return L;
}
/* Default row alignment: centred, with the bottom row aligned right. */
const tlDefaultAlign = n => Array.from({ length: n }, (_, i) => n > 1 && i === n - 1 ? 'right' : 'center');
/* Group lists into rows the way their tables sit on the floor plan: tables within ~60 of each
   other vertically share a row, left to right inside a row. */
function floorRows(cards) {
  const pos = c => itemById(c.tables[0]) || { x: 0, y: 0 }, rows = [];
  for (const c of [...cards].sort((a, b) => pos(a).y - pos(b).y)) {
    const row = rows[rows.length - 1];
    if (row && pos(c).y - pos(row[0]).y < 60) row.push(c); else rows.push([c]);
  }
  return rows.map(r => r.sort((a, b) => pos(a).x - pos(b).x));
}
/* Split the lists into the rows they are drawn in. */
function tlRowsOf(cards, L) {
  const sizes = L.layout === 'rows' ? L.rows.filter(n => n > 0) : [];
  const per = L.layout === 'cols' ? (L.cols || tlAutoCols()) : 0;
  const out = [];
  let i = 0, r = 0;
  while (i < cards.length) {
    const n = per || sizes[r++] || Math.max(...sizes, 1);
    out.push(cards.slice(i, i + n)); i += n;
  }
  return out;
}
function tlAutoCols() {
  const w = $('#tlGrid').clientWidth || 800, cw = tlCardW() + 10;
  return Math.max(1, Math.floor((w - 24) / cw));
}
const tlCardW = () => { const L = tlCfg(), F = L.fields; return 150 + (F.org ? 96 : 0) + (tlShowRemark(L) ? 96 : 0) + (F.time ? 40 : 0) + (F.oic ? 70 : 0) + (F.dietary ? 110 : 0); };
const isTable = id => itemById(id)?.kind === 'table';
function tlCards() {
  const L = tlCfg(), placed = new Set(), out = [];
  for (const c of L.cards) {
    const ts = (c.tables || []).filter(t => isTable(t) && !placed.has(t));
    ts.forEach(t => placed.add(t));
    if (ts.length) out.push({ id: c.id, tables: ts, title: c.title || '' });
  }
  const hidden = new Set(L.hidden.filter(isTable));
  for (const t of sortedTables()) if (!placed.has(t.id) && !hidden.has(t.id)) out.push({ id: `l_${t.id}`, tables: [t.id], title: '' });
  return out;
}
/* Change the layout: the current cards are written out in full first, then fn edits them. */
function editLayout(fn, msg) {
  if (viewOnly()) return;
  pushUndo();
  const L = tlCfg();
  L.cards = tlCards().map(c => ({ id: c.id, tables: [...c.tables], title: c.title }));
  L.hidden = L.hidden.filter(isTable);
  fn(L);
  L.cards = L.cards.filter(c => c.tables.length);
  afterChange();
  if (msg) toast(msg, { undo: true });
}
function tlSortGuests(s, sort) {
  if (sort === 'seat') return s.slots;      // seat order: the same order the seats go round the table on the map (empty seats too)
  const gs = s.guests;
  if (sort === 'name') return gs.slice().sort((a, b) => natCmp(a.name, b.name));
  if (sort === 'missing') { const O = { pending: 0, absent: 1, standby: 2, arrived: 3 }; return gs.slice().sort((a, b) => O[a.status] - O[b.status] || natCmp(a.id, b.id)); }
  return gs;
}
/* Remark text (a column after the name): on unless the user turned it off; when they never chose, hidden
   if over half the guests have a remark (then it is mostly grouping, not a note worth reading at the table). */
const tlShowRemark = L => L.fields.remark ?? !(state.guests.filter(g => g.remark).length > state.guests.length / 2);
const tlColor = (assigned, missing) => !assigned ? 'none' : !missing ? 'green' : missing < assigned / 2 ? 'blue' : 'red';

function tlNamesHTML(tid, s, L, ctx) {
  const n = Math.max(s.seats, s.guests.length);
  if (!n) return '<div class="tl-none">No seats</div>';
  const F = L.fields, seatNo = L.sort === 'seat';
  const gs = tlSortGuests(s, L.sort);
  // one row per seat (12 seats → 12 rows); rows past the seat count are over capacity.
  // In seat order every row is a seat: dropping guests on one seats them there (data-seat).
  return `<ul class="tl-names${F.id ? ' with-id' : ''}" data-tl-seats="${tid}">${Array.from({ length: n }, (_, i) => {
    const g = gs[i], no = seatNo ? `<small class="tl-seat">${i + 1}</small>` : '', at = seatNo ? ` data-seat="${i}"` : '';
    if (!g) return `<li class="empty"${at}>${no}<i class="sdot"></i><span class="tl-nm">Empty</span></li>`;
    ctx.order.push(g.id);
    const over = i >= s.seats ? ' over' : '';
    const cls = [`st-${g.status}`, ui.sel.has(g.id) ? 'sel' : '', ctx.cut?.has(g.id) ? 'cut' : '', ctx.matches && !ctx.matches.has(g.id) ? 'nomatch' : ''].join(' ');
    const tip = `${g.name} · ${g.id}${g.org ? `\n${g.org}` : ''}\n${STATUS[g.status]}${g.checkedInAt ? ` ${fmtTime(g.checkedInAt)}` : ''}${g.oic ? ` · OIC ${g.oic}` : ''}${g.remark ? `\nRemark: ${g.remark}` : ''}${g.dietary ? `\nDietary: ${g.dietary}` : ''}`;
    return `<li data-gid="${esc(g.id)}"${at} draggable="${!ui.viewOnly}" class="${cls}${over}" title="${esc(tip)}">${no}<i class="sdot" title="${esc(STATUS[g.status])} · double-click = select every ${esc(STATUS[g.status].toLowerCase())} guest"></i>` +
      // the guest ID is small text under the name
      (F.id ? `<span class="tl-who"><span class="tl-nm">${hl(g.name)}</span><small class="tl-id">${hl(g.id)}</small></span>` : `<span class="tl-nm">${hl(g.name)}</span>`) +
      (F.org && g.org ? `<small class="tl-org">${hl(g.org)}</small>` : '') +
      // remark, OIC and dietary are always drawn when turned on (empty too), so they line up as columns
      (ctx.remark ? `<small class="tl-rmk">${hl(g.remark || '')}</small>` : '') +
      (F.oic ? `<small class="tl-oic">${hl(g.oic || '')}</small>` : '') +
      (F.dietary ? `<small class="tl-diet">${hl(g.dietary || '')}</small>` : '') +
      (F.time && g.checkedInAt ? `<small class="tl-time">${fmtTime(g.checkedInAt)}</small>` : '') + '</li>';
  }).join('')}</ul>`;
}
/* x/y in a table list's header: empty seats / seats at the table ("Full" when none is empty) */
/* a table's remark (what it is for), after its name in the table lists; set in Design */
const tlRemarkHTML = tid => { const r = itemById(tid)?.remark?.trim(); return r ? `<small class="tl-trmk" title="${esc(r)}">${esc(r)}</small>` : ''; };
function tlEmptyHTML(seats, assigned, cls = 'tl-cnt') {
  const empty = Math.max(0, seats - assigned);
  return empty
    ? `<span class="${cls}" title="${empty} of ${seats} seats empty">${empty}/${seats}</span>`
    : `<span class="${cls} full" title="No empty seat (${seats} seats)">Full</span>`;
}
function tlCardHTML(c, L, ctx, design) {
  const ss = c.tables.map(t => stats.get(t)), multi = c.tables.length > 1;
  const sum = k => ss.reduce((n, s) => n + s[k], 0);
  const assigned = sum('assigned'), color = tlColor(assigned, sum('missing')), over = sum('over');
  const labels = c.tables.map(tableLabel).join(' + ');
  const fids = focusIds();
  const cls = ['tl-card', `c-${color}`];
  if (c.tables.some(t => fids.includes(t))) cls.push('focus');
  if (ctx.matches && !ss.some(s => s.guests.some(g => ctx.matches.has(g.id)))) cls.push('dim');
  let h = `<section class="${cls.join(' ')}" data-card="${esc(c.id)}"${multi ? '' : ` data-tl-table="${c.tables[0]}"`}>
    <header class="tl-ch" data-tl-focus="${c.tables.join(' ')}" title="${design ? 'Click to select on the map' : 'Click = focus on the map · Shift/⌘-click = add · double-click = select its guests'}">`;
  if (design) {
    const others = sortedTables().filter(t => !c.tables.includes(t.id));
    h += `<span class="tl-grip" draggable="true" title="Drag to reorder">⠿</span>
      <input class="tl-title" data-tltitle="${esc(c.id)}" value="${esc(c.title)}" placeholder="${esc(labels)}" title="List title (leave blank to use the table names)">
      <span class="tl-cnt">${sum('seats')}<small> seats</small></span>
      <select class="tl-add" data-tladd="${esc(c.id)}" title="Add another table to this list"><option value="">+</option>${others.map(t => `<option value="${t.id}">Add ${esc(t.label)}</option>`).join('')}</select>
      <button class="tl-x" data-tlhide="${esc(c.id)}" title="Hide this list">×</button>`;
  } else {
    // empty seats / seats (over capacity: the red +n instead)
    h += `<span class="dot c-${color}"></span><b>${esc(c.title || labels)}</b>${multi ? '' : tlRemarkHTML(c.tables[0])}${tlEmptyHTML(sum('seats'), sum('assigned'))}${over ? `<span class="tl-over">+${over}</span>` : ''}`;
  }
  h += '</header>';
  c.tables.forEach((t, i) => {
    const s = ss[i];
    if (multi) h += `<div class="tl-sub" data-tl-table="${t}" data-tl-focus="${t}"><span class="dot c-${s.color}"></span>${esc(tableLabel(t))}${design ? `<span class="n">${s.seats} seats</span>` : tlRemarkHTML(t) + tlEmptyHTML(s.seats, s.assigned, 'n')}${design ? `<button class="tl-x" data-tlsplit="${esc(c.id)}|${t}" title="Move to its own list">×</button>` : ''}</div>`;
    h += tlNamesHTML(t, s, L, ctx);
  });
  return h + '</section>';
}
function renderTableLists() {
  const panel = $('#tlPanel'), L = tlCfg(), design = ui.mode === 'design';
  panel.classList.toggle('collapsed', !ui.tlOpen);
  panel.classList.toggle('design', design);
  $('#mapPane').style.setProperty('--tlH', ui.tlH + 'px');
  $('#tlResizer').hidden = !ui.tlOpen;
  const cards = tlCards();
  const ss = cards.flatMap(c => c.tables.map(t => stats.get(t)));
  const arrived = ss.reduce((n, s) => n + s.arrived, 0), assigned = ss.reduce((n, s) => n + s.assigned, 0);
  const seated = ss.flatMap(s => s.guests), oicN = new Map();
  for (const g of seated) oicN.set(g.oic || '', (oicN.get(g.oic || '') || 0) + 1);
  if (ui.tlOic !== 'all' && !oicN.has(ui.tlOic)) ui.tlOic = 'all';
  const oicF = $('#tlOicF');   // floats over the canvas, next to Print
  oicF.innerHTML = `<option value="all">All OICs</option>` +
    [...oicN.keys()].filter(Boolean).sort(natCmp).map(o => `<option value="${esc(o)}">${esc(o)} (${oicN.get(o)})</option>`).join('') +
    (oicN.has('') ? `<option value="">— No OIC — (${oicN.get('')})</option>` : '');
  oicF.value = ui.tlOic;
  oicF.classList.toggle('active', ui.tlOic !== 'all');
  $('#tlHead').innerHTML = `<button class="tl-toggle" data-tl="toggle" title="${ui.tlOpen ? 'Collapse' : 'Expand'}">▾</button><b>Table lists</b><i class="tl-n">${cards.length}</i>
    <span class="grow"></span>
    <label class="chk tl-rmchk" title="Show each guest's guest ID under the name (also on the print-out)"><input type="checkbox" data-tlfield="id"${L.fields.id ? ' checked' : ''}>Guest ID</label>
    <label class="chk tl-rmchk" title="Show each guest's organization (also on the print-out)"><input type="checkbox" data-tlfield="org"${L.fields.org ? ' checked' : ''}>Organization</label>
    <label class="chk tl-rmchk" title="Show each guest's remark (also on the print-out)"><input type="checkbox" data-tlfield="remark"${tlShowRemark(L) ? ' checked' : ''}>Remark</label>
    <label class="chk tl-rmchk" title="Show each guest's OIC (also on the print-out)"><input type="checkbox" data-tlfield="oic"${L.fields.oic ? ' checked' : ''}>OIC</label>
    <label class="chk tl-rmchk" title="Show each guest's dietary instruction (also on the print-out)"><input type="checkbox" data-tlfield="dietary"${L.fields.dietary ? ' checked' : ''}>Dietary</label>
    <span class="tl-zoomer"><button data-tl="zout" title="Zoom out">−</button><button class="lz-pct" id="tlZoom" data-tl="z100" title="Reset to 100%">${Math.round(ui.tlView.k * 100)}%</button><button data-tl="zin" title="Zoom in">+</button><button data-tl="fit" title="Fit all lists">Fit</button></span>` +
    (design ? `<span class="tl-tip">Drag ⠿ to reorder · + combines tables · × hides</span>` : '');

  $('#tlSum').textContent = `${arrived}/${assigned} checked-in`;
  const D = $('#tlDesign');
  D.hidden = !design;
  if (design && !D.contains(document.activeElement)) {
    const hidden = L.hidden.filter(isTable).sort((a, b) => natCmp(tableLabel(a), tableLabel(b)));
    const chk = (k, label) => `<label class="chk"><input type="checkbox" data-tlfield="${k}"${L.fields[k] ? ' checked' : ''}>${label}</label>`;
    const lay = L.layout === 'rows' ? 'rows' : String(L.cols);
    D.innerHTML = `<label><b>Layout</b><select data-tlset="layout"><option value="rows"${lay === 'rows' ? ' selected' : ''}>Rows like the floor plan</option><option value="0"${lay === '0' ? ' selected' : ''}>Columns: auto</option>${[1, 2, 3, 4, 5, 6, 8].map(n => `<option value="${n}"${lay === String(n) ? ' selected' : ''}>${n} columns</option>`).join('')}</select></label>
      ${L.layout === 'rows' ? `<label title="How many lists in each row, top to bottom (e.g. 2/5/5/4)"><b>Rows</b><input class="tl-rows" data-tlrows value="${esc(L.rows.join('/'))}" placeholder="2/5/5/4" spellcheck="false"></label><button class="btn sm" data-tl="floorrows" title="Set the order and row sizes from where the tables sit on the floor plan">From floor plan</button>` : ''}
      <label><b>Names</b><select data-tlset="sort">${Object.entries(TL_SORTS).map(([k, v]) => `<option value="${k}"${L.sort === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <span class="grp"><b>Show</b>${chk('time', 'Check-in time')}</span>
      <span class="grp"><b>Arrange</b><button class="btn sm" data-tl="bylabel" title="Order the lists by table name">By name</button><button class="btn sm" data-tl="bypos" title="Order the lists row by row as the tables sit on the floor plan">By floor position</button><button class="btn sm" data-tl="reset" title="One list per table, by name, nothing hidden">Reset</button></span>
      ${hidden.length ? `<span class="tl-hidden"><b>Hidden</b>${hidden.map(t => `<button data-tlunhide="${t}" title="Show this list again">+ ${esc(tableLabel(t))}</button>`).join('')}</span>` : ''}`;
  }
  const grid = $('#tlGrid');
  grid.style.setProperty('--cardW', tlCardW() + 'px');
  if (!ui.tlOpen) return;
  const ctx = {
    order: [],
    remark: tlShowRemark(L),
    // guests that match the search and the OIC choice; the others are dimmed
    matches: ui.terms.length || ui.tlOic !== 'all'
      ? new Set(state.guests.filter(g => (ui.tlOic === 'all' || (g.oic || '') === ui.tlOic) && (!ui.terms.length || matchGuest(g, ui.terms))).map(g => g.id)) : null,
    cut: ui.clip?.mode === 'cut' ? new Set(ui.clip.ids) : null,
  };
  const byRows = L.layout === 'rows', ALIGN = { left: 'Align this row left', center: 'Centre this row', right: 'Align this row right' };
  const rowHTML = (r, i) => {
    const al = byRows ? (ALIGN[L.rowAlign[i]] ? L.rowAlign[i] : 'center') : 'left';
    const ctl = design && byRows ? `<span class="tl-align" title="Row ${i + 1} alignment">${Object.entries(ALIGN).map(([k, t]) =>
      `<button data-tlalign="${i}|${k}" class="${k === al ? 'on' : ''}" title="${t}">${{ left: '⇤', center: '↔', right: '⇥' }[k]}</button>`).join('')}</span>` : '';
    return `<div class="tl-row al-${al}">${ctl}${r.map(c => tlCardHTML(c, L, ctx, design)).join('')}</div>`;
  };
  grid.innerHTML = cards.length
    ? `<div class="tl-board${design && byRows ? ' aligning' : ''}" id="tlBoard">${tlRowsOf(cards, L).map(rowHTML).join('')}</div>`
    : `<div class="tl-empty-all">${tables().length ? 'All lists are hidden — switch to Design and show them again.' : 'No tables yet — add tables to the floor plan in Design.'}</div>`;
  ui.tlOrder = ctx.order;
  if (!ui.tlView.set) tlFit(); else applyTlView();
}

/* The table lists are a canvas like the map: Space + drag to pan (in Design, dragging empty space pans too), wheel to scroll,
   ⌘/Ctrl + wheel (or pinch) to zoom, − / + / Fit in the header. */
function applyTlView() {
  const b = $('#tlBoard'), v = ui.tlView;
  if (b) b.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
  const z = $('#tlZoom');
  if (z) z.textContent = Math.round(v.k * 100) + '%';
  saveViewSoon();
}
function tlFit() {
  const b = $('#tlBoard'), g = $('#tlGrid');
  if (!b || !g.clientWidth) return;
  const bw = b.offsetWidth, bh = b.offsetHeight, gw = g.clientWidth - 24, gh = g.clientHeight - 24;
  const k = clamp(Math.min(gw / bw, gh / bh), 0.12, 1);     // every list in view
  ui.tlView = { set: true, k, x: Math.max(12, (g.clientWidth - bw * k) / 2), y: 12 };
  applyTlView();
}
function tlZoomAt(cx, cy, f) {
  const g = $('#tlGrid').getBoundingClientRect(), v = ui.tlView;
  const k = clamp(v.k * f, 0.12, 2.5), px = cx - g.left, py = cy - g.top;
  v.x = px - (px - v.x) * (k / v.k); v.y = py - (py - v.y) * (k / v.k); v.k = k;
  applyTlView();
}
let tlDropEl = null;
function tlMarkDrop(el, cls = 'drop') {
  if (tlDropEl && (tlDropEl !== el || !tlDropEl.classList.contains(cls))) tlDropEl.classList.remove('drop', 'drop-before', 'drop-after');
  tlDropEl = el || null;
  if (el) el.classList.add(cls);
}
/* After the map area changes size: keep a deliberate zoom (same centre), otherwise refit. */
function mapAreaResized(before, keepZoom) {
  const after = svg.getBoundingClientRect();
  if (keepZoom) { ui.view.x += (after.width - before.width) / 2; ui.view.y += (after.height - before.height) / 2; applyView(); }
  else fit();
}

/* ---------- printing the table lists (A3, for the hotel) ----------
   The print-out follows the table lists: the same cards, order, rows and hidden lists, and the same
   Organization / Guest ID / Remark / OIC / Dietary choices. Check-in status and times are left out (they
   mean nothing on paper); absent guests are struck through. Everything goes on one A3 page, zoomed to fit.
   ⌘/Ctrl+P prints the same page. */
const PRINT_ORIENTS = { landscape: 'A3 landscape', portrait: 'A3 portrait' };
function togglePrintMenu(btn) {
  const m = $('#tlPrintMenu');
  if (!m.hidden) { m.hidden = true; return; }
  m.innerHTML = `<div class="pm-h">Print table lists</div>` +
    Object.entries(PRINT_ORIENTS).map(([k, v]) => `<button data-print="${k}"${ui.printOrient === k ? ' class="on"' : ''}>${v}</button>`).join('') +
    `<hr><div class="pm-note">Prints all the lists shown on one A3 page, laid out as on screen (hide a list in Design to leave it out), with the Organization, Guest ID, Remark, OIC and Dietary columns that are turned on.</div>`;
  m.hidden = false;
  const r = btn.getBoundingClientRect();
  m.style.top = r.bottom + 6 + 'px';
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px';   // under the button, kept on screen
}
function printTableLists(orient) {
  ui.printOrient = orient; savePrefs();
  buildPrintArea();
  window.print();
}
function buildPrintArea() {
  computeStats();
  const L = tlCfg(), F = L.fields, cards = tlCards(), seatNo = L.sort === 'seat';
  const showRm = tlShowRemark(L);
  const mm = 54 + (showRm ? 28 : 0) + (F.oic ? 22 : 0) + (F.dietary ? 32 : 0);   // card width
  $('#printPage').textContent = `@page { size: A3 ${ui.printOrient}; margin: 10mm; }`;
  const names = s => {
    const gs = tlSortGuests(s, L.sort), n = Math.max(s.seats, gs.length);
    if (!n) return '<div class="pr-none">No seats</div>';
    let h = '<table class="pr-names">';
    for (let i = 0; i < n; i++) {
      const g = gs[i], over = i >= s.seats ? ' over' : '';
      const no = seatNo ? `<td class="pr-no">${i + 1}</td>` : '';
      if (!g) { h += `<tr class="empty">${no}<td class="pr-nm">&nbsp;</td>${showRm ? '<td></td>' : ''}${F.oic ? '<td></td>' : ''}${F.dietary ? '<td></td>' : ''}</tr>`; continue; }
      h += `<tr class="${g.status === 'absent' ? 'absent' : ''}${over}">${no}` +
        // guest ID and organization share one small line under the name, to keep the rows short
        `<td class="pr-nm">${esc(g.name)}${F.id || (F.org && g.org) ? `<small>${F.id ? `<span class="pr-id">${esc(g.id)}</span>` : ''}${F.id && F.org && g.org ? ' · ' : ''}${F.org && g.org ? esc(g.org) : ''}</small>` : ''}</td>` +
        (showRm ? `<td class="pr-rmk">${esc(g.remark || '')}</td>` : '') +
        (F.oic ? `<td class="pr-oic">${esc(g.oic || '')}</td>` : '') +
        (F.dietary ? `<td class="pr-diet">${esc(g.dietary || '')}</td>` : '') + '</tr>';
    }
    return h + '</table>';
  };
  const card = c => {
    const ss = c.tables.map(t => stats.get(t)), multi = c.tables.length > 1;
    const seats = ss.reduce((n, s) => n + s.seats, 0), all = ss.flatMap(s => s.guests);
    const guests = all.filter(g => g.status !== 'absent').length;
    let h = `<section class="pr-card" style="width:${mm}mm"><header><b>${esc(c.title || c.tables.map(tableLabel).join(' + '))}</b><span>${guests} / ${seats}</span></header>`;
    c.tables.forEach((t, i) => {
      if (multi) h += `<div class="pr-sub">${esc(tableLabel(t))}<span>${ss[i].guests.filter(g => g.status !== 'absent').length} / ${ss[i].seats}</span></div>`;
      h += names(ss[i]);
    });
    return h + '</section>';
  };
  const rows = tlRowsOf(cards, L);   // the same rows as on screen
  const ALIGN = { left: 'left', center: 'center', right: 'right' };
  const all = cards.flatMap(c => c.tables.flatMap(t => stats.get(t).guests)).filter(g => g.status !== 'absent');
  const nDiet = all.filter(g => String(g.dietary || '').trim()).length;
  const now = new Date();
  $('#printArea').innerHTML = `<header class="pr-head"><h1>${esc(state.eventName || 'Event')}</h1>
      <span>Table lists · ${plural(cards.reduce((n, c) => n + c.tables.length, 0), 'table')} · ${plural(all.length, 'guest')}${F.dietary ? ` · ${nDiet} with dietary instructions` : ''}</span>
      <span class="grow"></span><span>Printed ${esc(now.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }))} ${esc(fmtTime(+now))}</span></header>` +
    (cards.length ? `<div class="pr-board">${rows.map((r, i) => `<div class="pr-row" style="text-align:${L.layout === 'rows' ? ALIGN[L.rowAlign[i]] || 'center' : 'left'}">${r.map(card).join('')}</div>`).join('')}</div>`
      : '<p>No table lists to print.</p>');
  // one page: measure the board at full size (off screen, page wide) and zoom it to fill what is left under the heading
  const area = $('#printArea'), board = area.querySelector('.pr-board');
  if (!board) return;
  const [pw, ph] = ui.printOrient === 'portrait' ? [277, 400] : [400, 277];     // A3 minus the 10 mm margins
  const PX = 96 / 25.4;                                                         // CSS px per mm
  area.classList.add('measure'); area.style.width = pw + 'mm';
  const bw = board.offsetWidth / PX, bh = board.offsetHeight / PX;
  const head = area.querySelector('.pr-head'), hh = (head.offsetHeight + parseFloat(getComputedStyle(head).marginBottom)) / PX;
  area.classList.remove('measure'); area.style.width = '';
  const k = Math.min(pw / bw, (ph - hh) / bh, 1.6) * 0.97;                      // a little room for rounding; small boards grow up to 160%
  board.style.zoom = k.toFixed(4);
}
window.addEventListener('beforeprint', buildPrintArea);
document.addEventListener('click', e => {
  const m = $('#tlPrintMenu');
  if (m.hidden) return;
  const b = e.target.closest('[data-print]');
  if (b) { m.hidden = true; return printTableLists(b.dataset.print); }
  if (!e.target.closest('#tlPrintMenu, [data-tl="print"]')) m.hidden = true;
});

/* ---------- working list actions ---------- */
function addToWork(ids, what = 'guests') {
  const have = new Set(ui.work);
  const add = ids.filter(id => !have.has(id) && guestById(id));
  if (!ids.length) return toast('Nothing to add');
  if (!add.length) return toast(`All ${plural(ids.length, 'guest')} already in the working list`);
  pushWorkUndo();
  ui.work.push(...add);
  saveWork();
  if (!ui.workOpen) { ui.workOpen = true; savePrefs(); }
  render();
  const dup = ids.length - add.length;
  toast(`Added ${plural(add.length, 'guest')} (${what}) to working list${dup ? ` · ${dup} already there` : ''}`, { undo: true });
}
function removeFromWork(ids) {
  const rm = new Set(ids);
  const n = ui.work.filter(id => rm.has(id)).length;
  if (!n) return;
  pushWorkUndo();
  ui.work = ui.work.filter(id => !rm.has(id));
  saveWork();
  render();
  toast(`Removed ${plural(n, 'guest')} from working list (not deleted)`, { undo: true });
}

/* =====================================================================
   ACTIONS
   ===================================================================== */
function setFocus(id) {
  ui.focusTable = id || null;
  ui.focusMore = [];
  filtersChanged();
}
/* Shift/⌘-click a table: add it to (or take it out of) the chosen tables */
function toggleFocus(id) {
  const ids = focusIds();
  if (!ids.length) return setFocus(id);
  const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
  ui.focusTable = next[0] || null;
  ui.focusMore = next.slice(1);
  filtersChanged();
}
/* After any list filter changes, keep only the selected guests the list still shows,
   so nothing selected is hidden from view. */
function filtersChanged() {
  render();
  const vis = new Set(visibleGuests().map(g => g.id));
  const before = ui.sel.size;
  for (const id of [...ui.sel]) if (!vis.has(id)) ui.sel.delete(id);
  if (ui.sel.size !== before) {
    if (ui.anchor && !ui.sel.has(ui.anchor)) ui.anchor = null;
    syncSelection();
  }
}
function setMode(m) {
  const listWas = document.body.classList.contains('list-hidden'), before = svg.getBoundingClientRect();
  ui.viewOnly = m === 'view';
  if (ui.viewOnly) { m = 'live'; ui.clip = null; ui.viewFields = {}; }
  ui.mode = m; ui.tool = 'select'; ui.draft = null;
  if (m === 'live') ui.selItem = null;
  savePrefs(); render();
  if (document.body.classList.contains('list-hidden') !== listWas) { mapRect = before; mapKeepCentre(); }   // View hides / shows the right column
}
function setTool(t) {
  ui.tool = t; ui.draft = null;
  if (t !== 'select') ui.selItem = null;
  render();
}



function moveGuests(ids, tid) {
  if (viewOnly()) return;
  tid = tid && tid !== '__none' ? tid : null;
  const m = gmap();
  const list = ids.map(id => m.get(id)).filter(g => g && g.table !== tid);
  if (!list.length) return;
  pushUndo();
  for (const g of list) {
    g.table = tid;
    g.seat = null;     // a new table: they take the first free seat until arranged
  }
  afterChange();
  const s = tid && stats.get(tid);
  let msg = `Moved ${plural(list.length, 'guest')} → ${tid ? tableLabel(tid) : 'Unassigned'}`;
  if (s?.over) msg += ` · OVER capacity by ${s.over}`;
  else if (s) msg += ` · ${s.empty} empty seat${s.empty === 1 ? '' : 's'}`;
  toast(msg, { undo: true, warn: !!s?.over });
}

function selectSameStatus(status, additive) {
  if (!status) return;
  const gs = state.guests.filter(g => g.table && stats.has(g.table) && g.status === status && !listHidden(g));
  const ids = gs.map(g => g.id);
  if (!additive) ui.sel = new Set(ids); else ids.forEach(id => ui.sel.add(id));
  ui.anchor = ids[0] || null;
  syncSelection(true);
  const nTables = new Set(gs.map(g => g.table)).size;
  toast(`Selected ${plural(ids.length, `${STATUS[status].toLowerCase()} guest`)} across ${plural(nTables, 'table')}${additive ? ' (added)' : ''}`);
}
function selectTableGuests(tid, additive) {
  const tids = [].concat(tid);
  const ids = tids.flatMap(t => (stats.get(t)?.guests || []).map(g => g.id));
  if (!additive) ui.sel = new Set(ids); else ids.forEach(id => ui.sel.add(id));
  ui.anchor = ids[0] || null;
  syncSelection(true);
  toast(`Selected ${plural(ids.length, 'guest')} at ${tids.map(tableLabel).join(', ')}`);
}

/* ---------- clipboard ---------- */
function toTSV(ids) {
  const m = gmap();
  const gs = ids.map(id => m.get(id)).filter(Boolean)
    .sort((a, b) => natCmp(tableLabel(a.table) || '￿', tableLabel(b.table) || '￿') || (a.seatNo ?? 1e9) - (b.seatNo ?? 1e9) || natCmp(a.id, b.id));
  const clean = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  return [['Guest ID', 'Name', 'Organization', 'Table', 'Seat', 'OIC', 'Status', 'Type', 'Remark', 'Dietary'].join('\t'),
    ...gs.map(g => [g.id, g.name, g.org, tableLabel(g.table), g.seatNo ?? '', g.oic, STATUS[g.status], g.type === 'standby' ? 'Standby' : 'Guest', g.remark, g.dietary].map(clean).join('\t'))].join('\n');
}
function doCopy(mode) {
  const ids = [...ui.sel].filter(id => guestById(id));
  if (!ids.length) { toast('Select guests first'); return null; }
  const tsv = toTSV(ids);
  ui.clip = { mode, ids, tsv, source: ui.lastList };
  render();
  toast(`${mode === 'cut' ? 'Cut' : 'Copied'} ${plural(ids.length, 'guest')} — paste in the guest list (into the table chosen in the Table filter) or in the Working list${mode === 'copy' ? ' · also on clipboard for Excel' : ''}`);
  return tsv;
}
const MAP_PASTE_MSG = 'Paste works in the guest list or the Working list — click in one of them first (or use its Paste button)';
function setCtx(ctx) {
  if (ui.lastList === ctx) return;
  ui.lastList = ctx;
  $('#listWrap').classList.toggle('ctx', ctx === 'main');
  $('#workPanel').classList.toggle('ctx', ctx === 'work');
}

/* Paste only happens in a list:
   - full guest list → into the table chosen in its Table filter (cut = move, copy = duplicate)
   - Working list    → adds the guests to the Working list */
function pasteInternal(target = ui.lastList) {
  if (viewOnly()) return;
  const clip = ui.clip;
  if (!clip) return toast('Nothing to paste');
  if (target === 'map') return toast(MAP_PASTE_MSG, { warn: true });
  const ids = clip.ids.filter(id => guestById(id));
  if (target === 'work') {
    if (clip.mode === 'cut' && clip.source === 'work') return toast('Those guests are already in the Working list');
    if (clip.mode === 'cut') ui.clip = null;
    addToWork(ids, 'pasted');
    ui.sel = new Set(ids);
    syncSelection(true);
    return;
  }
  if (ui.focusMore.length) return toast('Several tables are chosen — choose just one table to paste into', { warn: true });
  if (!ui.focusTable) return toast('Choose a table in the Table filter above the guest list, then paste', { warn: true });
  const tid = ui.focusTable === '__none' ? null : ui.focusTable;
  if (clip.mode === 'cut') {
    ui.clip = null;
    const last = hist.undo[hist.undo.length - 1];
    moveGuests(ids, tid);
    if (clip.source === 'work') {   // cut out of the Working list, in the same undo step as the move
      if (hist.undo[hist.undo.length - 1] === last) pushWorkUndo();   // nothing moved: the cut is its own step
      ui.work = ui.work.filter(id => !ids.includes(id)); saveWork(); renderWork();
    }
    ui.sel = new Set(ids);
    syncSelection(true);
    return;
  }
  // copy → the same guests are assigned to the table (the planner never creates guests)
  moveGuests(ids, tid);
  ui.sel = new Set(ids);
  syncSelection(true);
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

function importGuests(rows, source, intoWork = false) {
  if (viewOnly()) return;
  if (!rows.length) return toast('Nothing to import', { warn: true });
  let idx = { id: 0, name: 1, org: 2, table: 3, oic: 4, status: 5, type: 6, remark: 7, dietary: 8 };
  const H = rows[0].map(h => h.trim().toLowerCase());
  const isHeader = H.some(h => /^(guest\s*)?(id|name)$|^oic$|^table|^org|organi[sz]ation|company/.test(h));
  if (isHeader) {
    idx = {};
    const set = (k, i) => { if (idx[k] === undefined) idx[k] = i; };
    H.forEach((h, i) => {
      if (/^(guest\s*)?(id|no\.?|#)$/.test(h)) set('id', i);
      else if (/^org|organi[sz]ation|company|affiliation|employer|firm/.test(h)) set('org', i);
      else if (/diet|food|meal|allerg/.test(h)) set('dietary', i);
      else if (/remark|note|comment|special|request/.test(h)) set('remark', i);
      else if (/name/.test(h)) set('name', i);
      else if (/table/.test(h)) set('table', i);
      else if (/oic|officer|in.?charge|host/.test(h)) set('oic', i);
      else if (/status|rsvp|check/.test(h)) set('status', i);
      else if (/type|category/.test(h)) set('type', i);
      else if (/group|pool|dept/.test(h)) set('group', i);
    });
    if (idx.remark === undefined && idx.group !== undefined) idx.remark = idx.group;
    delete idx.group;
    rows = rows.slice(1);
  } else if (rows.every(r => r.length === 1)) {
    idx = { name: 0 };   // a plain list of names
  }
  const get = (r, k) => idx[k] === undefined ? '' : String(r[idx[k]] ?? '').trim();
  const byId = new Map(state.guests.map(g => [g.id.toLowerCase(), g]));
  const byName = new Map();
  for (const g of state.guests) { const k = g.name.trim().toLowerCase(); byName.set(k, byName.has(k) ? null : g); }   // null = name not unique
  const tIndex = new Map();
  for (const t of tables()) {
    tIndex.set(String(t.label).toLowerCase(), t.id);
    tIndex.set(t.id.toLowerCase(), t.id);
    const m = String(t.label).match(/^t\s*(\d+)$/i);
    if (m) tIndex.set(m[1], t.id);
  }
  const defaultTable = !intoWork && !ui.focusMore.length && ui.focusTable && ui.focusTable !== '__none' ? ui.focusTable : null;
  const hasTable = idx.table !== undefined;

  pushUndo();
  let updated = 0, skipped = 0;
  const touched = [], skippedSample = [];
  for (const r of rows) {
    const name = get(r, 'name');
    let id = get(r, 'id');
    if (!name && !id) continue;
    const tRaw = get(r, 'table');
    const table = hasTable ? (tRaw ? tIndex.get(tRaw.toLowerCase()) ?? null : null) : defaultTable;
    const typeRaw = get(r, 'type');
    const type = /stand|^sb$/i.test(typeRaw) ? 'standby' : 'guest';
    // a single-column list may hold IDs or names
    const ex = (id && byId.get(id.toLowerCase())) || (!id && name && (byId.get(name.toLowerCase()) || byName.get(name.toLowerCase())));
    if (ex) {
      if (name) ex.name = name;
      if (idx.org !== undefined && get(r, 'org')) ex.org = get(r, 'org');
      if (idx.remark !== undefined) ex.remark = get(r, 'remark');
      if (idx.dietary !== undefined) ex.dietary = get(r, 'dietary');
      if (hasTable && ex.table !== table) { ex.table = table; ex.seat = null; }
      if (get(r, 'oic')) ex.oic = get(r, 'oic');
      // the Status column is ignored: status is managed in the check-in system
      if (typeRaw) ex.type = type;
      updated++; touched.push(ex.id);
    } else {
      skipped++;                                        // not in the guest list: the planner doesn't add guests
      if (skippedSample.length < 3) skippedSample.push(id || name);
    }
  }
  const skipMsg = skipped ? `${skipped} not in the guest list, skipped (${skippedSample.join(', ')}${skipped > 3 ? '…' : ''})` : '';
  if (!updated) { hist.undo.pop(); return toast(skipped ? `No matching guests — ${skipMsg}` : 'No guest rows found', { warn: true }); }
  ui.sel = new Set(touched);
  if (intoWork) { const have = new Set(ui.work); ui.work.push(...touched.filter(id => !have.has(id))); saveWork(); }
  afterChange();
  const onlyKeys = Object.keys(idx).every(k => k === 'id' || k === 'name');   // a plain list of IDs / names changes nothing
  toast(`From ${source}${intoWork ? ' into the Working list' : ''}: ${updated} ${onlyKeys ? 'matched' : 'updated'}${!hasTable && defaultTable ? ` → ${tableLabel(defaultTable)}` : ''}${skipMsg ? ` · ${skipMsg}` : ''}`, { undo: true, ok: !skipped, warn: !!skipped });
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
  const lines = [['Guest ID', 'Name', 'Organization', 'Table', 'Seat', 'OIC', 'Status', 'Type', 'Remark', 'Checked in', 'Dietary'].join(',')];
  for (const g of [...state.guests].sort((a, b) => natCmp(a.id, b.id))) {
    lines.push([g.id, g.name, g.org, tableLabel(g.table), g.seatNo ?? '', g.oic, STATUS[g.status], g.type === 'standby' ? 'Standby' : 'Guest', g.remark, g.checkedInAt ? new Date(g.checkedInAt).toISOString() : '', g.dietary].map(q).join(','));
  }
  download(`${(state.eventName || 'guests').replace(/[^\w-]+/g, '_')}_guests.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
}
function importProject(text) {
  if (viewOnly()) return;
  let s;
  try { s = JSON.parse(text); } catch { return toast('Not a valid JSON file', { warn: true }); }
  if (!s || !Array.isArray(s.guests) || !Array.isArray(s.items) || !Array.isArray(s.boundaries)) return toast('JSON is missing guests / items / boundaries', { warn: true });
  pushUndo();
  migrateGroups(s.guests); migrateV2(s);   // project files saved before schema 2
  state = s;
  ui.sel.clear(); ui.focusTable = null; ui.selItem = null; ui.clip = null;
  afterChange(); fit();
  toast('Project imported', { undo: true, ok: true });
}
function replaceState(s, msg) {
  if (viewOnly()) return;
  pushUndo();
  migrateGroups(s.guests || []); if (s.guests) migrateV2(s);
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
  else if (tool === 'door') {
    const n = state.items.filter(i => i.kind === 'door').length;
    it = { id: uid('d'), kind: 'door', shape: 'door', x, y, w: 100, h: 14, angle: 0, swing: 1, label: n ? `Door ${n + 1}` : 'Entrance' };
    if (!snapDoorToWall(it, state.boundaries, 60)) toast('Tip: click near a boundary wall and the door snaps onto it');
  }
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
    const c = { ...s, id: uid(s.kind === 'table' ? 't' : s.kind === 'door' ? 'd' : 's'), x: s.x + 40, y: s.y + 40 };
    if (c.kind === 'door') snapDoorToWall(c);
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
    state.guests.forEach(g => { if (g.table === id) { g.table = null; g.seat = null; freed++; } });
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
let drag = null, spaceDown = false, lastTableClick = {}, lastSeatClick = {};

svg.addEventListener('pointerdown', e => {
  cancelAnimationFrame(viewAnim);
  setCtx('map');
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
  if (design && ['round', 'rect', 'stage', 'door'].includes(ui.tool)) { placeItem(ui.tool, p); return; }

  const seat = tgt.closest('[data-guest]');
  if (seat) {
    const id = seat.dataset.guest, was = ui.sel.has(id), now = Date.now();
    // double-click a seat → select every seated guest with the same status, across all tables
    if (lastSeatClick.id === id && now - lastSeatClick.t < 400) {
      lastSeatClick = {};
      selectSameStatus(guestById(id)?.status, mod);
      return;
    }
    lastSeatClick = { id, t: now };
    if (mod) { was ? ui.sel.delete(id) : ui.sel.add(id); }
    else if (!was) ui.sel = new Set([id]);
    ui.anchor = id;
    syncSelection();
    if (ui.sel.has(id)) { revealInList(tbody, [id], id); revealInList($('#workTbody'), [id], id); }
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
      if (it.kind === 'table') { ui.focusTable = it.id; ui.focusMore = []; }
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
      else {
        const it = itemById(drag.id);
        it.x = drag.orig.x + dx; it.y = drag.orig.y + dy;
        if (it.kind === 'door' && !e.altKey) snapDoorToWall(it);
      }
      renderMapSoon();
      break;
    }
    case 'resize': {
      if (first) pushUndo();
      const it = itemById(drag.id);
      if (it.kind === 'door') {
        const a = (it.angle || 0) * Math.PI / 180;
        it.w = Math.max(40, snap(Math.abs((p.x - it.x) * Math.cos(a) + (p.y - it.y) * Math.sin(a)) * 2));
        renderMapSoon();
        break;
      }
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
      if (ui.viewOnly) break;
      const ghost = $('#ghost');
      if (mapTrash.hidden) showTlTrash(true);
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const trash = el?.closest?.('.tl-trash');
      TRASHES.forEach(t => t.classList.toggle('over', t === trash));
      drag.toTrash = !!trash;
      const onMap = !trash && !!el?.closest?.('#svg');
      const seat = onMap ? seatAt(p) : null;
      setDropSeat(seat);
      // a seat row in the table lists (seat order) takes them there, like a list drag
      const tlLi = trash ? null : el?.closest?.('#tlGrid ul[data-tl-seats] > li[data-seat]');
      const tlEl = trash || tlLi ? null : el?.closest?.('#tlGrid [data-tl-table], #tlGrid ul[data-tl-seats]');
      const tid = trash ? null : seat?.tid || el?.closest?.('[data-table]')?.dataset.table || tlLi?.parentElement.dataset.tlSeats || tlEl?.dataset.tlTable || tlEl?.dataset.tlSeats || null;
      if (tlLi) { const r = tlLi.getBoundingClientRect(); tlMarkDrop(tlLi, tlLi.classList.contains('empty') ? 'drop' : e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after'); }
      else tlMarkDrop(tlEl);
      drag.tlSeat = tlLi ? +tlLi.dataset.seat + (tlLi.classList.contains('drop-after') ? 1 : 0) : null;
      if (tid !== ui.dropTarget) { ui.dropTarget = tid; renderMapSoon(); }
      drag.toWork = !trash && !!el?.closest?.('#workPanel');
      workPanel.classList.toggle('drop', drag.toWork);
      ghost.hidden = false;
      const seatNo = seat ? seat.i + 1 : drag.tlSeat != null ? null : 0;
      ghost.textContent = drag.toTrash ? `Unassign ${plural(ui.sel.size, 'guest')}` : drag.toWork ? `Add ${plural(ui.sel.size, 'guest')} to working list` : `Move ${plural(ui.sel.size, 'guest')}${tid ? ` → ${tableLabel(tid)}${seatNo ? `, seat ${seatNo}` : ''}` : ''}`;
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
      else { renderMapSoon(); if (d.moved) syncSelection(true); }
      break;
    case 'guests': {
      $('#ghost').hidden = true;
      tlMarkDrop(null);
      showTlTrash(false);
      const tid = ui.dropTarget, seat = ui.dropSeat;
      ui.dropTarget = null; ui.dropSeat = null;
      workPanel.classList.remove('drop');
      if (d.moved && d.toTrash) unassignGuests([...ui.sel]);
      else if (d.moved && seat) seatGuests([...ui.sel], seat.tid, seat.i, 'place');
      else if (d.moved && tid && d.tlSeat != null) seatGuests([...ui.sel], tid, d.tlSeat);
      else if (d.moved && d.toWork) { addToWork([...ui.sel], 'from map'); renderMapSoon(); }
      else if (d.moved && tid) moveGuests([...ui.sel], tid);
      else if (!d.moved && d.collapse) { ui.sel = new Set([d.collapse]); syncSelection(); }
      else renderMapSoon();
      break;
    }
    case 'tableclick': {
      const now = Date.now();
      if (lastTableClick.id === d.id && now - lastTableClick.t < 400) {
        lastTableClick = {};
        if (d.mod && !focusIds().includes(d.id)) toggleFocus(d.id);   // the first click took it out: keep it chosen
        selectTableGuests(d.id, d.mod);
      } else {
        lastTableClick = { id: d.id, t: now };
        d.mod ? toggleFocus(d.id) : setFocus(d.id);
      }
      break;
    }
  }
});

svg.addEventListener('wheel', e => {
  e.preventDefault();
  cancelAnimationFrame(viewAnim);
  if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY, -50, 50) * 0.01));
  else { ui.view.x -= e.deltaX; ui.view.y -= e.deltaY; applyView(); }
}, { passive: false });

/* HTML5 drag from the guest list onto a map table */
const DND = 'application/x-guest-ids';
svg.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes(DND)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const seat = seatAt(toWorld(e));
  setDropSeat(seat);
  const tid = seat?.tid || e.target.closest?.('[data-table]')?.dataset.table || null;
  if (tid !== ui.dropTarget) { ui.dropTarget = tid; renderMapSoon(); }
});
svg.addEventListener('dragleave', e => { if (!svg.contains(e.relatedTarget)) { ui.dropTarget = null; ui.dropSeat = null; renderMapSoon(); } });
svg.addEventListener('drop', e => {
  e.preventDefault();
  let ids = [];
  try { ids = JSON.parse(e.dataTransfer.getData(DND) || '[]'); } catch { /* ignore */ }
  const tid = ui.dropTarget, seat = ui.dropSeat;
  ui.dropTarget = null; ui.dropSeat = null;
  if (seat && ids.length) seatGuests(ids, seat.tid, seat.i, 'place');
  else if (tid && ids.length) moveGuests(ids, tid); else renderMapSoon();
});

/* + / − step through these zoom levels. A map sitting on one of them was zoomed on purpose,
   so dragging the splitter keeps that zoom; any other zoom (e.g. after Fit) is refitted. */
const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400];
const atZoomStep = () => ZOOM_STEPS.includes(Math.round(ui.view.k * 100)) && Math.abs(ui.view.k * 100 - Math.round(ui.view.k * 100)) < 0.01;
function zoomStep(dir) {
  const cur = ui.view.k * 100;
  const t = dir > 0 ? (ZOOM_STEPS.find(z => z > cur + 0.5) ?? 400) : ([...ZOOM_STEPS].reverse().find(z => z < cur - 0.5) ?? 15);
  const r = svg.getBoundingClientRect();
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, t / 100 / ui.view.k);
  ui.view.k = clamp(t / 100, 0.15, 4);            // land exactly on the step
  applyView();
}
$('#zoomIn').onclick = () => zoomStep(1);
$('#zoomOut').onclick = () => zoomStep(-1);
$('#zoomFit').onclick = fit;
$('#zoomLabel').onclick = () => {   // the % resets to 100%, keeping the middle of the view where it is
  const r = svg.getBoundingClientRect();
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / ui.view.k);
  ui.view.k = 1; applyView();
};

$$('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$$('#modeSeg button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

/* properties panel */
let propsUndo = false;
$('#props').addEventListener('focusin', () => { propsUndo = false; });
$('#props').addEventListener('input', e => {
  const prop = e.target.dataset.prop, s = shapeById(ui.selItem);
  if (!prop || !s) return;
  const v = e.target.value, num = parseFloat(v);
  if (prop !== 'label' && prop !== 'remark' && !Number.isFinite(num)) return;
  if (!propsUndo) { pushUndo(); propsUndo = true; }
  if (prop === 'label') s.label = v;
  else if (prop === 'remark') { if (v.trim()) s.remark = v; else delete s.remark; }
  else if (prop === 'seats') s.seats = clamp(Math.round(num), 0, 40);
  else if (prop === 'd') s.w = s.h = clamp(num, 40, 400);
  else if (prop === 'w') s.w = clamp(num, 30, 3000);
  else if (prop === 'h') s.h = clamp(num, 20, 3000);
  else if (prop === 'angle') s.angle = ((Math.round(num) % 360) + 360) % 360;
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
  if (a === 'rotate') { if (s.kind === 'door') s.angle = ((s.angle || 0) + 90) % 360; else [s.w, s.h] = [s.h, s.w]; }
  if (a === 'flip') s.swing = -(s.swing || 1);
  if (a === 'snapwall' && !snapDoorToWall(s, state.boundaries, 400)) { hist.undo.pop(); return toast('No boundary wall nearby', { warn: true }); }
  $('#props').dataset.for = '';
  afterChange();
});

/* focus card */
$('#focusCard').addEventListener('click', e => {
  const a = e.target.closest('[data-fc]')?.dataset.fc;
  if (a === 'close') setFocus(null);
  if (a === 'min') { ui.fcMin = !ui.fcMin; savePrefs(); renderFocusCard(); }
  if (a === 'selall') selectTableGuests(focusIds(), false);
  if (a === 'work') tableToWork(focusIds());
});
$('#focusCard').addEventListener('change', e => {
  if (e.target.dataset.fc === 'fill' && e.target.value) moveGuests([e.target.value], ui.focusTable);
});

/* splitter */
/* Drag handles (map/list splitter, working-list resizer). Robust to fast drags: no text selection
   or native row drag can start, and the drag always ends — on pointerup, pointercancel, lost capture,
   window blur, or a move that arrives with the button already released. */
function bindResizeHandle(el, cursor, begin) {
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    getSelection()?.removeAllRanges();
    document.body.style.setProperty('--resize-cursor', cursor);   // begin() may override it
    const onDrag = begin(e);
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    el.classList.add('dragging');
    document.body.classList.add('resizing');
    let done = false;
    const move = ev => { if (ev.pointerId !== e.pointerId) return; if (!(ev.buttons & 1)) return end(); ev.preventDefault(); onDrag(ev); };
    const end = () => {
      if (done) return; done = true;
      el.classList.remove('dragging');
      document.body.classList.remove('resizing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      el.removeEventListener('lostpointercapture', end);
      savePrefs();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    el.addEventListener('lostpointercapture', end);
  });
}
// no row drag or text selection can start while a handle is being dragged
document.addEventListener('dragstart', e => {
  if (!document.body.classList.contains('resizing') && !ui.viewOnly) return;
  e.preventDefault();
  if (ui.viewOnly) e.stopImmediatePropagation();   // View: nothing is dragged, so the lists never show the trash
}, true);
document.addEventListener('selectstart', e => { if (document.body.classList.contains('resizing')) e.preventDefault(); }, true);

/* The map pane changed width (the right column shown / hidden): same zoom and centre, or fit when not at a zoom step. */
let mapRect = null;
function mapKeepCentre() {
  applyListLayout();
  const after = svg.getBoundingClientRect();
  if (mapRect && atZoomStep()) { ui.view.x += (after.width - mapRect.width) / 2; ui.view.y += (after.height - mapRect.height) / 2; applyView(); }
  else fit();
  mapRect = after;
}
$('#listToggle').addEventListener('click', () => {
  mapRect = svg.getBoundingClientRect();
  ui.viewList = !ui.viewList; savePrefs(); renderToolbar(); mapKeepCentre();
});
bindResizeHandle($('#splitter'), 'col-resize', () => {
  const main = $('#split').getBoundingClientRect();
  const keepZoom = atZoomStep();
  return ev => {
    const before = svg.getBoundingClientRect();
    ui.split = clamp((ev.clientX - main.left) / main.width * 100, 25, 75);
    $('#split').style.setProperty('--split', ui.split + '%');
    applyListLayout();
    if (keepZoom) {        // same zoom, same centre
      const after = svg.getBoundingClientRect();
      ui.view.x += (after.width - before.width) / 2; ui.view.y += (after.height - before.height) / 2;
      applyView();
    } else fit();
  };
});
bindResizeHandle($('#workResizer'), 'row-resize', () => {
  const view = $('#guestsView').getBoundingClientRect();
  const side = $('#guestsView').classList.contains('side');
  document.body.style.setProperty('--resize-cursor', side ? 'col-resize' : 'row-resize');
  return ev => {
    if (side) { ui.workW = Math.round(clamp(view.right - ev.clientX - 3, 260, view.width - 380)); $('#guestsView').style.setProperty('--workW', ui.workW + 'px'); }
    else { ui.workH = Math.round(clamp(view.bottom - ev.clientY - 30, 90, view.height - 220)); $('#guestsView').style.setProperty('--workH', ui.workH + 'px'); }
  };
});

/* =====================================================================
   EVENTS — list
   ===================================================================== */
function clickGuest(id, e, toggle, order = ui.visibleIds) {
  const mod = e.metaKey || e.ctrlKey;
  if (e.shiftKey && ui.anchor && order.includes(ui.anchor)) {
    const a = order.indexOf(ui.anchor), b = order.indexOf(id);
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    if (mod || toggle) range.forEach(x => ui.sel.add(x)); else ui.sel = new Set(range);
  } else if (mod || toggle) {
    ui.sel.has(id) ? ui.sel.delete(id) : ui.sel.add(id);
    ui.anchor = id;
  } else {
    ui.sel = new Set([id]);
    ui.anchor = id;
  }
  setCursor(id);
  syncSelection(ui.sel.has(id) ? id : true);
}
/* A plain click on a guest who is already part of a multi-selection waits a moment before selecting just
   that guest, so a double-click (guest list Status / Remark / OIC, table lists) can act on the whole selection.
   keepMultiOnDbl() is called by the double-click handlers: it cancels the wait, or puts the selection back
   if a slow double-click let it run. */
let collapseT = 0, multiClick = null;
function clickGuestDeferred(id, e, toggle, order) {
  clearTimeout(collapseT);
  if (!(e.shiftKey || e.metaKey || e.ctrlKey || toggle) && ui.sel.has(id) && ui.sel.size > 1) {
    if (e.detail > 1) return;                    // the second click of a double-click: keep the selection
    multiClick = { id, sel: new Set(ui.sel), t: Date.now() };
    collapseT = setTimeout(() => clickGuest(id, { detail: 1 }, false, order), 450);
    return;
  }
  clickGuest(id, e, toggle, order);
}
function keepMultiOnDbl(id, e) {
  clearTimeout(collapseT);
  const p = multiClick;
  multiClick = null;
  if (p && p.id === id && Date.now() - p.t < 800 && !(e.shiftKey || e.metaKey || e.ctrlKey) && (ui.sel.size !== p.sel.size || !ui.sel.has(id))) { ui.sel = p.sel; syncSelection(); }
}
/* Keyboard selection in the guest list / working list.
   The cursor is the moving end of a Shift range; it only counts while the anchor it was set with is unchanged. */
function setCursor(id) { ui.cursor = id; ui.cursorAnchor = ui.anchor; }
function arrowSelect(step, extend) {
  const list = ui.lastList === 'work' ? 'work' : 'main';
  const order = list === 'work' ? ui.workVisibleIds : ui.visibleIds;
  if (!order.length) return;
  const has = id => id != null && order.includes(id);
  const cur = has(ui.cursor) && ui.cursorAnchor === ui.anchor ? ui.cursor
    : has(ui.anchor) ? ui.anchor : order.find(id => ui.sel.has(id));
  let next;
  if (!cur) {                                   // nothing selected in this list yet: start at the top / bottom
    next = order[step > 0 ? 0 : order.length - 1];
    ui.sel = new Set([next]); ui.anchor = next;
  } else {
    next = order[clamp(order.indexOf(cur) + step, 0, order.length - 1)];
    if (extend) {
      const anchor = has(ui.anchor) ? ui.anchor : cur;
      const span = (x, y) => { const a = order.indexOf(x), b = order.indexOf(y); return order.slice(Math.min(a, b), Math.max(a, b) + 1); };
      span(anchor, cur).forEach(id => ui.sel.delete(id));     // shrink or grow the range; picks outside it stay
      span(anchor, next).forEach(id => ui.sel.add(id));
      ui.anchor = anchor;
    } else {
      ui.sel = new Set([next]); ui.anchor = next;
    }
  }
  setCursor(next);
  syncSelection();
  $(list === 'work' ? '#workTbody' : '#guestTbody').querySelector(`tr[data-id="${CSS.escape(next)}"]`)?.scrollIntoView({ block: 'nearest' });
}

function bindRows(tb, list) {
  const order = () => list === 'work' ? ui.workVisibleIds : ui.visibleIds;
  tb.addEventListener('click', e => {
    ui.lastList = list;
    const oic = e.target.closest('[data-oic-select]');
    if (oic) {
      const o = oic.dataset.oicSelect;
      const ids = visibleGuests().filter(g => (g.oic || '') === o).map(g => g.id);
      ui.sel = new Set(ids); syncSelection(true);
      return toast(`Selected ${plural(ids.length, 'guest')} for ${o || 'no OIC'} — ${MOD}C to copy the list`);
    }
    const rm = e.target.closest('[data-wrm]');
    if (rm) return removeFromWork([rm.dataset.wrm]);
    const tr = e.target.closest('tr[data-id]');
    if (!tr || e.target.closest('select, button')) return;
    clickGuestDeferred(tr.dataset.id, e, e.target.classList.contains('ck'), order());
    if (e.target.classList.contains('ck')) e.target.blur();      // keep ↑/↓ working after ticking a box
  });
  // double-click Remark, OIC or Status edits just that value (ID, name and organization are not edited here)
  tb.addEventListener('dblclick', e => {
    const tr = e.target.closest('tr[data-id]'), td = e.target.closest('td');
    if (!tr || !td || e.target.closest('select, button, input')) return;
    const id = tr.dataset.id;
    keepMultiOnDbl(id, e);   // double-clicking a row of a multi-selection keeps it, so the change goes to all of it
    getSelection()?.removeAllRanges();
    openCellPick(td, id);
  });
  tb.addEventListener('change', e => {
    const id = e.target.dataset.id;
    // Changing a dropdown on a selected row applies it to the whole selection (like a spreadsheet fill).
    const ids = ui.sel.has(id) && ui.sel.size > 1 ? [...ui.sel] : [id];
    if (e.target.classList.contains('tsel')) moveGuests(ids, e.target.value || null);
  });
  tb.addEventListener('dragstart', e => {
    const tr = e.target.closest?.('tr[data-id]');
    if (!tr) return;
    ui.lastList = list;
    if (!ui.sel.has(tr.dataset.id)) { ui.sel = new Set([tr.dataset.id]); ui.anchor = tr.dataset.id; syncSelection(); }
    e.dataTransfer.setData(DND, JSON.stringify([...ui.sel]));
    e.dataTransfer.setData('text/plain', toTSV([...ui.sel]));
    e.dataTransfer.effectAllowed = 'copyMove';
    const img = $('#dragImg');
    img.textContent = `${plural(ui.sel.size, 'guest')} — drop on a map table, a seat in the table lists${list === 'main' ? ', the working list' : ''} or the trash (unassign)`;
    showTlTrash(true);
    e.dataTransfer.setDragImage(img, 12, 12);
  });
}
bindRows(tbody, 'main');
bindRows($('#workTbody'), 'work');

/* The guest list showing one table in seat order: drop guests on a row to seat them just above / below it,
   or on an empty seat to sit there (guests from other tables move to this one). */
let listDropEl = null;
function listMarkDrop(el, cls) {
  if (listDropEl && (listDropEl !== el || !listDropEl.classList.contains(cls))) listDropEl.classList.remove('drop', 'drop-before', 'drop-after');
  listDropEl = el || null;
  if (el) el.classList.add(cls);
}
tbody.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes(DND) || !arrangeTable()) return;
  const tr = e.target.closest('tr[data-id], tr.seatrow');
  if (!tr) return listMarkDrop(null);
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const r = tr.getBoundingClientRect();
  listMarkDrop(tr, tr.classList.contains('seatrow') ? 'drop' : e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
});
tbody.addEventListener('dragleave', e => { if (!tbody.contains(e.relatedTarget)) listMarkDrop(null); });
document.addEventListener('dragend', () => listMarkDrop(null), true);
tbody.addEventListener('drop', e => {
  const tr = listDropEl, below = !!tr?.classList.contains('drop-after'), tid = arrangeTable();
  listMarkDrop(null);
  if (!tr || !tid) return;
  e.preventDefault();
  let ids = [];
  try { ids = JSON.parse(e.dataTransfer.getData(DND) || '[]'); } catch { /* ignore */ }
  const at = tr.dataset.seat != null ? +tr.dataset.seat : (guestById(tr.dataset.id)?.seatNo || 1) - 1 + (below ? 1 : 0);
  if (ids.length) seatGuests(ids, tid, at);
});

/* working list panel */
const workPanel = $('#workPanel');
workPanel.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes(DND)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  workPanel.classList.add('drop');
});
workPanel.addEventListener('dragleave', e => { if (!workPanel.contains(e.relatedTarget)) workPanel.classList.remove('drop'); });
workPanel.addEventListener('drop', e => {
  e.preventDefault();
  workPanel.classList.remove('drop');
  let ids = [];
  try { ids = JSON.parse(e.dataTransfer.getData(DND) || '[]'); } catch { /* ignore */ }
  if (ids.length) addToWork(ids, 'dragged');
});
/* Dragging from empty space in the guest list or working list draws a lasso: every row it touches
   is selected (⌘/Ctrl or Shift adds to the selection). Near the top / bottom edge the list scrolls. */
let listLassoEnd = 0;
function bindListLasso(wrap, tb, list) {
  wrap.style.position = 'relative';
  wrap.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('tbody tr[data-id], thead, input, select, button, a, label')) return;
    const r0 = wrap.getBoundingClientRect();
    if (e.clientX - r0.left > wrap.clientWidth || e.clientY - r0.top > wrap.clientHeight) return;   // scrollbars
    e.preventDefault();                                          // no text selection while sweeping
    getSelection()?.removeAllRanges();
    const add = e.metaKey || e.ctrlKey || e.shiftKey;
    const base = add ? new Set(ui.sel) : new Set();
    const toContent = (cx, cy) => { const r = wrap.getBoundingClientRect(); return { x: cx - r.left + wrap.scrollLeft, y: cy - r.top + wrap.scrollTop }; };
    const start = toContent(e.clientX, e.clientY);
    let cx = e.clientX, cy = e.clientY, box = null, raf = 0, key = '';
    const update = () => {
      const p = toContent(cx, cy);
      const x = Math.min(start.x, p.x), y = Math.min(start.y, p.y), w = Math.abs(p.x - start.x), h = Math.abs(p.y - start.y);
      if (!box) {
        if (w < 4 && h < 4) return;                              // not a drag yet: let the click clear the selection
        box = document.createElement('div'); box.className = 'list-lasso'; wrap.appendChild(box);
        ui.lastList = list;
      }
      Object.assign(box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      const top = wrap.getBoundingClientRect().top - wrap.scrollTop;
      const hits = [...tb.querySelectorAll('tr[data-id]')].filter(tr => {
        const b = tr.getBoundingClientRect(), t = b.top - top;
        return t < y + h && t + b.height > y;
      }).map(tr => tr.dataset.id);
      const k = hits.join('\n');
      if (k === key) return;
      key = k;
      ui.sel = new Set([...base, ...hits]);
      ui.anchor = hits[0] || null;
      setCursor(p.y < start.y ? hits[0] : hits[hits.length - 1]);
      syncSelection();
    };
    const tick = () => {                                         // auto-scroll while the pointer is near an edge
      const r = wrap.getBoundingClientRect(), head = wrap.querySelector('thead')?.getBoundingClientRect().height || 0;
      const up = r.top + head + 24 - cy, down = cy - (r.top + wrap.clientHeight - 24);
      if (box && (up > 0 || down > 0)) { wrap.scrollTop += up > 0 ? -Math.min(up, 40) / 2 : Math.min(down, 40) / 2; update(); }
      raf = requestAnimationFrame(tick);
    };
    const move = ev => { cx = ev.clientX; cy = ev.clientY; update(); };
    const end = () => {
      cancelAnimationFrame(raf);
      if (box) { box.remove(); listLassoEnd = Date.now(); }
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('blur', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('blur', end);
    raf = requestAnimationFrame(tick);
  });
}
bindListLasso($('#listWrap'), tbody, 'main');
bindListLasso($('#workWrap'), $('#workTbody'), 'work');
// Clicking empty space in the guest list or working list (below/around the rows) clears the selection.
for (const wrap of [$('#listWrap'), $('#workWrap')]) wrap.addEventListener('click', e => {
  if (Date.now() - listLassoEnd < 300) return;                  // the end of a lasso, not a click
  if (e.target.closest('tbody tr[data-id], thead, input, select, button, a')) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  const r = wrap.getBoundingClientRect();                       // ignore clicks on the scrollbars
  if (e.clientX - r.left > wrap.clientWidth || e.clientY - r.top > wrap.clientHeight) return;
  if (getSelection().toString()) return;                       // finished selecting text, not a click
  if (ui.sel.size) { ui.sel.clear(); ui.anchor = null; syncSelection(); }
});
$('#workToggle').addEventListener('click', () => { ui.workOpen = !ui.workOpen; savePrefs(); renderWork(); });
// A mouse / tap on a button or checkbox doesn't leave it focused: no focus ring, and Space (pan) /
// Enter stay with the shortcuts instead of pressing it again (e.g. zoom + once more). Tab still
// reaches them, and buttons in the edit dialog behave as usual.
const NO_FOCUS = 'button, input[type="checkbox"], input[type="radio"], label.chk';
document.addEventListener('mousedown', e => {
  const b = e.target.closest(NO_FOCUS);
  if (!b || b.closest('dialog')) return;
  e.preventDefault();                                            // buttons: never take focus
  const a = document.activeElement;
  // still ends typing in a field, as a click would, unless the button belongs with that field (a search box, a picker)
  const box = a && isFormField(a) && a.closest('.cell-pick, .searchbox, .work-filters');
  if (a && isFormField(a) && !(box && box.contains(b))) a.blur();
});
document.addEventListener('click', e => {                         // checkboxes reached through their label
  const b = e.target.closest(NO_FOCUS);
  if (b && e.detail && !b.closest('dialog') && document.activeElement?.matches?.(NO_FOCUS)) document.activeElement.blur();
});
$('.work-head').addEventListener('click', e => {   // the title toggles too; collapsed beside the guest list, so does the whole strip
  if (e.target.closest('#workToggle')) return;
  const strip = !ui.workOpen && $('#guestsView').classList.contains('side');
  if (strip || e.target.closest('[data-worktoggle]')) $('#workToggle').click();
});
$('.work-head').addEventListener('dblclick', e => { if (!e.target.closest('button, input, label, [data-worktoggle]')) $('#workToggle').click(); });
const workSelShown = () => ui.workVisibleIds.filter(id => ui.sel.has(id));
$('#workRemove').addEventListener('click', () => removeFromWork(workSelShown()));
$('#workFilterBtn').addEventListener('click', () => {
  ui.workF.open = !ui.workF.open;
  if (ui.workF.open && !ui.workOpen) { ui.workOpen = true; savePrefs(); }
  renderWork();
  if (ui.workF.open) $('#workSearch').focus();
});
const ws = $('#workSearch');
ws.addEventListener('focus', () => { ui.lastList = 'work'; setCtx('work'); });
ws.addEventListener('input', () => {
  const q = parseQuery(ws.value, ui.workF.terms);
  ui.workF.q = ws.value; ui.workF.terms = q.terms; markSearchBox(ws, q);
  workFiltersChanged(false);
});
ws.addEventListener('keydown', e => { if (e.key === 'Escape' && ws.value) { e.stopPropagation(); ws.value = ''; ws.dispatchEvent(new Event('input')); } });
$('#workChips').addEventListener('click', e => {
  const b = e.target.closest('[data-wstatus]');
  if (!b) return;
  const f = ui.workF, next = chipClick(f.status, f.statuses, b.dataset.wstatus, e.shiftKey || e.metaKey || e.ctrlKey);
  f.status = next.filter; f.statuses = next.sts;
  workFiltersChanged(true);
});
$('#workTableF').addEventListener('change', e => { ui.workF.table = e.target.value; workFiltersChanged(true); });
$('#workOrgF').addEventListener('change', e => { ui.workF.org = e.target.value; workFiltersChanged(true); });
function clearWorkFilters() { Object.assign(ui.workF, { q: '', terms: [], status: 'all', statuses: [], table: '', org: 'all' }); ws.value = ''; markSearchBox(ws, { regex: false }); workFiltersChanged(false); }
$('#workFClear').addEventListener('click', clearWorkFilters);
$('#workTbody').addEventListener('click', e => { if (e.target.closest('[data-wclear]')) clearWorkFilters(); });
$('#workClear').addEventListener('click', () => {
  const n = ui.work.length;
  if (!n) return;
  pushWorkUndo();
  ui.work = []; saveWork(); render();
  toast(`Cleared working list (${plural(n, 'guest')})`, { undo: true });
});
const applyShowTime = () => {     // the Show checked-in time / Show seat checkboxes (both guest lists)
  $('#showTimeToggle').checked = ui.showTime; $('#guestsView').classList.toggle('show-time', ui.showTime);
  $('#showSeatToggle').checked = ui.showSeat; $('#guestsView').classList.toggle('hide-seat', !ui.showSeat);
};
$('#showTimeToggle').addEventListener('change', e => { ui.showTime = e.target.checked; savePrefs(); applyShowTime(); });
$('#seatNoToggle').checked = ui.mapSeatNo;
$('#seatNoToggle').addEventListener('change', e => { ui.mapSeatNo = e.target.checked; savePrefs(); renderMapSoon(); });
$('#showSeatToggle').addEventListener('change', e => { ui.showSeat = e.target.checked; savePrefs(); applyShowTime(); });
$('#listFoot').addEventListener('click', e => {   // "show all" / "hide them": the guests not staying for dinner
  const b = e.target.closest('[data-nodinner]');
  if (!b) return;
  ui.dineView = b.dataset.nodinner;
  if (ui.dineView === 'hide' && ui.filter === 'nodining') ui.filter = 'all';   // its chip goes with them
  filtersChanged();
});
applyShowTime();
$('#ckWork').addEventListener('change', e => {
  ui.lastList = 'work';
  ui.workVisibleIds.forEach(id => e.target.checked ? ui.sel.add(id) : ui.sel.delete(id));
  syncSelection(true);
});

$('#ckAll').addEventListener('change', e => {
  ui.lastList = 'main';
  if (e.target.checked) ui.visibleIds.forEach(id => ui.sel.add(id));
  else ui.visibleIds.forEach(id => ui.sel.delete(id));
  syncSelection(true);
});
// Working list headers: ascending → descending → back to the order guests were added.
$('#workTable thead').addEventListener('click', e => {
  const th = e.target.closest('th[data-wsort]');
  if (!th) return;
  const k = th.dataset.wsort, s = ui.workSort;
  ui.workSort = s.key !== k ? { key: k, dir: 1 } : s.dir > 0 ? { key: k, dir: -1 } : { key: null, dir: 1 };
  renderWork();
});
$('#guestTable thead').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]');
  if (!th) return;
  const k = th.dataset.sort, cur = listSort();
  const next = { key: k, dir: cur.key === k ? -cur.dir : 1 };
  if (oneTable()) ui.tableSort = next; else ui.sort = next;
  renderList();
});

const search = $('#search');
search.addEventListener('focus', () => { ui.lastList = 'main'; });
search.addEventListener('input', () => {
  const q = parseQuery(search.value, ui.terms);
  ui.query = search.value;
  ui.terms = q.terms;
  markSearchBox(search, q);
  renderList();
  renderWork();
  renderTableLists();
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
  if (target) { ui.lastList = 'main'; ui.sel = new Set([target.id]); ui.anchor = target.id; setCursor(target.id); syncSelection(target.id); search.select(); }   // Enter = select the match
  else if (!rows.length) toast('No match', { warn: true });
  else toast(`${rows.length} matches — refine the search`);
});

$('#filterChips').addEventListener('click', e => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  const f = b.dataset.filter, mod = e.shiftKey || e.metaKey || e.ctrlKey;
  if (mod && ui.filter === 'followup' && (f === 'pending' || f === 'absent')) {
    // OIC follow-up: strike Pending or Absent out of it (or bring it back). It always keeps one of
    // them: striking out the second one brings the first back.
    ui.followOmit = ui.followOmit.includes(f) ? ui.followOmit.filter(k => k !== f) : [f];
    filtersChanged();
    return;
  }
  ui.followOmit = [];
  const next = chipClick(ui.filter, ui.fStatuses, f, mod);
  ui.filter = next.filter; ui.fStatuses = next.sts;
  if (ui.filter === 'standby' && ui.focusTable) ui.focusTable = null;
  filtersChanged();
});
$('#groupChips').addEventListener('click', e => {
  const b = e.target.closest('[data-group]');
  if (b) { ui.group = b.dataset.group; filtersChanged(); }
});
$('#tableFilter').addEventListener('change', e => setFocus(e.target.value || null));
$('#orgFilter').addEventListener('change', e => { ui.org = e.target.value; filtersChanged(); });
$('#remarkFilter').addEventListener('change', e => { ui.remark = e.target.value; filtersChanged(); });
$('#clearFocus').addEventListener('click', () => setFocus(null));
function toggleHint(hide = !ui.hintHidden) { ui.hintHidden = hide; savePrefs(); renderToolbar(); }
$('#mapHint').addEventListener('click', e => { if (e.target.closest('[data-hint="hide"]')) toggleHint(true); });
$('#hintToggle').addEventListener('click', () => toggleHint());
/* Reset view: everything looks as on a first visit — default split / panel sizes, no search, filters,
   chips, selection or sorting, list zoom 100%, checked-in time hidden, Guests tab, the table lists'
   Remark / Organization / Guest ID / OIC / Dietary boxes at their defaults — then the map and the table
   lists are fitted. Those boxes are saved with the plan, so resetting them is an undo step (only when
   one changes). Kept: the rest of the plan, the working list's guests, the Design / Live mode and the clipboard. */
const TL_FIELD_DEFAULTS = { org: true, id: true, oic: false, dietary: false };   // remark: unset = auto (see tlShowRemark)
function resetView() {
  const F = tlCfg().fields;
  const fieldsChanged = 'remark' in F || Object.entries(TL_FIELD_DEFAULTS).some(([k, v]) => !!F[k] !== v);
  if (ui.viewOnly) ui.viewFields = { ...TL_FIELD_DEFAULTS, remark: null };   // View: only this browser's Show boxes are reset
  else if (fieldsChanged) editLayout(L => { const { remark, ...rest } = L.fields; L.fields = { ...rest, ...TL_FIELD_DEFAULTS }; });
  const d = VIEW_DEFAULTS;
  Object.assign(ui, {
    split: d.split, tlOpen: d.tlOpen, tlH: defaultTlH(), workOpen: d.workOpen, workH: d.workH, workW: d.workW,
    listZoom: 1, workZoom: 1, showTime: false, showSeat: true, dineView: 'hide', mapSeatNo: true, hintHidden: true,
    selItem: null, focusTable: null, focusMore: [], filter: 'all', fStatuses: [], followOmit: [],
    group: 'all', org: 'all', remark: 'all', tlOic: 'all', query: '', terms: [], sort: { key: 'id', dir: 1 },
    workSort: { key: null, dir: 1 },
    workF: { open: false, q: '', terms: [], status: 'all', statuses: [], table: '', org: 'all' },
    sel: new Set(), anchor: null, cursor: null, cursorAnchor: null, lastList: 'main',
  });
  savePrefs();
  for (const box of [search, ws]) { box.value = ''; markSearchBox(box, parseQuery('', [])); }
  applyShowTime();
  applyListZoom();
  if (ui.tab !== 'guests') $('.tabs [data-tab="guests"]').click();
  render();
  syncSelection();
  for (const el of [$('#listWrap'), $('#workWrap')]) el.scrollTop = el.scrollLeft = 0;
  requestAnimationFrame(() => { fit(); tlFit(); });
  toast(fieldsChanged ? 'View reset · table list options back to the defaults' : 'View reset', { undo: fieldsChanged && !ui.viewOnly });
}
$('#resetViewBtn').addEventListener('click', resetView);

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
  if (tr) { ui.focusTable = tr.dataset.table; ui.focusMore = []; $('.tabs [data-tab="guests"]').click(); }
});

/* action bar */
$('#bulkMove').addEventListener('change', e => { if (e.target.value) moveGuests([...ui.sel], e.target.value); e.target.value = ''; });
// which list the mouse is over, for the A (select all) shortcut
$('#guestsView').addEventListener('mouseover', e => {
  ui.hoverList = $('#workPanel').contains(e.target) ? 'work' : $('#listWrap').contains(e.target) ? 'main' : null;
});
$('#guestsView').addEventListener('mouseleave', () => { ui.hoverList = null; });
// clicking anywhere in the guest-list side sets the paste / ⌘A / Delete context
$('#guestsView').addEventListener('pointerdown', e => setCtx($('#workPanel').contains(e.target) ? 'work' : 'main'), true);

/* table lists */
const tlPanel = $('#tlPanel'), TL_CARD = 'application/x-tl-card';
function toggleTableLists() {
  const before = svg.getBoundingClientRect(), keep = atZoomStep();
  ui.tlOpen = !ui.tlOpen; savePrefs(); renderTableLists();
  mapAreaResized(before, keep);
}
bindResizeHandle($('#tlResizer'), 'row-resize', () => {
  const pane = $('#mapPane').getBoundingClientRect(), keep = atZoomStep();
  return ev => {
    const before = svg.getBoundingClientRect();
    ui.tlH = Math.round(clamp(pane.bottom - ev.clientY - 3, 110, pane.height - 160));
    $('#mapPane').style.setProperty('--tlH', ui.tlH + 'px');
    mapAreaResized(before, keep);
  };
});
function tlFocus(ids, e) {
  if (ui.mode === 'design') { ui.selItem = ids[0]; ui.focusTable = ids[0]; ui.focusMore = ids.slice(1); filtersChanged(); return; }
  if (e.shiftKey || e.metaKey || e.ctrlKey) { ids.forEach(id => toggleFocus(id)); return; }
  ui.focusTable = ids[0]; ui.focusMore = ids.slice(1); filtersChanged();
}
tlPanel.addEventListener('pointerdown', () => setCtx('map'), true);
let tlPanEnd = 0;   // a click that ends a pan selects / focuses nothing
let tlAbort = null; // stops the table lists' one-finger pan / lasso (a second finger turns it into a two-finger pan)
tlPanel.addEventListener('click', e => {
  if (Date.now() - tlPanEnd < 300 && tlGridEl.contains(e.target)) return;
  const t = e.target, act = t.closest('[data-tl]')?.dataset.tl;
  if (act === 'toggle') return toggleTableLists();
  if (act === 'zin' || act === 'zout' || act === 'z100') {   // the % between − and + resets to 100%
    const r = $('#tlGrid').getBoundingClientRect();
    return tlZoomAt(r.left + r.width / 2, r.top + r.height / 2, act === 'z100' ? 1 / ui.tlView.k : act === 'zin' ? 1.25 : 0.8);
  }
  if (act === 'fit') return tlFit();
  if (act === 'print') return togglePrintMenu(t.closest('[data-tl]'));
  if (act === 'floorrows') return editLayout(L => { const rows = floorRows(L.cards); L.cards = rows.flat(); L.rows = rows.map(r => r.length); L.rowAlign = tlDefaultAlign(L.rows.length); L.layout = 'rows'; }, 'Lists arranged like the floor plan');
  if (act === 'reset') return editLayout(L => { L.cards = []; L.hidden = []; }, 'Lists reset: one per table');
  if (act === 'bylabel') return editLayout(L => L.cards.sort((a, b) => natCmp(tableLabel(a.tables[0]), tableLabel(b.tables[0]))));
  if (act === 'bypos') return editLayout(L => {      // row by row (tables within ~60 of each other vertically share a row), left to right
    const pos = c => itemById(c.tables[0]), rows = [];
    for (const c of [...L.cards].sort((a, b) => pos(a).y - pos(b).y)) {
      const row = rows[rows.length - 1];
      if (row && pos(c).y - pos(row[0]).y < 60) row.push(c); else rows.push([c]);
    }
    L.cards = rows.flatMap(r => r.sort((a, b) => pos(a).x - pos(b).x));
    if (L.layout === 'rows') L.rows = rows.map(r => r.length);
  });
  const align = t.closest('[data-tlalign]')?.dataset.tlalign;
  if (align) {
    const [i, v] = align.split('|');
    return editLayout(L => { for (let j = 0; j <= +i; j++) L.rowAlign[j] ||= 'center'; L.rowAlign[+i] = v; });
  }
  const hide = t.closest('[data-tlhide]')?.dataset.tlhide;
  if (hide) return editLayout(L => {
    const c = L.cards.find(x => x.id === hide);
    if (c) { L.hidden.push(...c.tables); c.tables = []; }
  }, 'List hidden — show it again under Hidden');
  const unhide = t.closest('[data-tlunhide]')?.dataset.tlunhide;
  if (unhide) return editLayout(L => { L.hidden = L.hidden.filter(x => x !== unhide); L.cards.push({ id: uid('l'), tables: [unhide], title: '' }); });
  const split = t.closest('[data-tlsplit]')?.dataset.tlsplit;
  if (split) {
    const [cid, tid] = split.split('|');
    return editLayout(L => {
      const i = L.cards.findIndex(x => x.id === cid);
      if (i < 0) return;
      L.cards[i].tables = L.cards[i].tables.filter(x => x !== tid);
      L.cards.splice(i + 1, 0, { id: uid('l'), tables: [tid], title: '' });
    });
  }
  const li = t.closest('li[data-gid]');
  if (li) { clickGuestDeferred(li.dataset.gid, e, false, ui.tlOrder); return; }
  const head = t.closest('[data-tl-focus]');
  if (head && !t.closest('input, select, button, .tl-grip')) tlFocus(head.dataset.tlFocus.split(' '), e);
});
tlPanel.addEventListener('dblclick', e => {
  const li = e.target.closest('li[data-gid]');
  if (li) {
    // the status dot: every seated guest with that status, like double-clicking a seat on the map;
    // a guest in a multi-selection: the status picker for all of them; one guest: nothing more than
    // the clicks (no details editor)
    const id = li.dataset.gid;
    keepMultiOnDbl(id, e);
    getSelection()?.removeAllRanges();
    if (e.target.closest('.sdot')) return selectSameStatus(guestById(id)?.status, e.shiftKey || e.metaKey || e.ctrlKey);
    if (ui.sel.has(id) && ui.sel.size > 1) openCellPick(li, id, 'c-status');
    return;
  }
  const head = e.target.closest('[data-tl-focus]');
  if (head && ui.mode === 'live' && !e.target.closest('input, select, button')) selectTableGuests(head.dataset.tlFocus.split(' '), e.shiftKey || e.metaKey || e.ctrlKey);
});
tlPanel.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (d.tlset === 'layout') return editLayout(L => {
    if (t.value === 'rows') { L.layout = 'rows'; if (!L.rows.length) L.rows = floorRows(L.cards).map(r => r.length); }
    else { L.layout = 'cols'; L.cols = +t.value; }
  });
  if (d.tlrows !== undefined) {
    const rows = t.value.split(/[^0-9]+/).map(Number).filter(n => n > 0);
    if (!rows.length) { toast('Type the number of lists per row, e.g. 2/5/5/4', { warn: true }); return renderTableLists(); }
    return editLayout(L => { L.rows = rows; });
  }
  if (d.tlset) return editLayout(L => { L[d.tlset] = d.tlset === 'cols' ? +t.value : t.value; });
  if (d.tloic !== undefined) { ui.tlOic = t.value; return renderTableLists(); }
  if (d.tlfield && ui.viewOnly) { ui.viewFields = { ...ui.viewFields, [d.tlfield]: t.checked }; savePrefs(); return render(); }
  if (d.tlfield) return editLayout(L => { L.fields = { ...L.fields, [d.tlfield]: t.checked }; });
  if (d.tladd && t.value) {
    const tid = t.value;
    return editLayout(L => {
      for (const c of L.cards) c.tables = c.tables.filter(x => x !== tid);
      L.hidden = L.hidden.filter(x => x !== tid);
      L.cards.find(c => c.id === d.tladd)?.tables.push(tid);
    }, `${tableLabel(tid)} added to the list`);
  }
  if (d.tltitle !== undefined) return editLayout(L => { const c = L.cards.find(x => x.id === d.tltitle); if (c) c.title = t.value.trim(); });
});
tlPanel.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('.tl-title, .tl-rows')) e.target.blur(); });
/* canvas, like the live floor map: Space + drag (or the middle button) pans; in Live, dragging empty
   space draws a lasso that selects the guests it touches (⌘/Ctrl or Shift adds) and a click on empty
   space deselects all; in Design, dragging empty space pans. Wheel pans, ⌘/Ctrl + wheel zooms. */
const tlGridEl = $('#tlGrid');
tlGridEl.addEventListener('pointerdown', e => {
  const onItem = e.target.closest('li[data-gid], .tl-ch, .tl-sub, input, select, button, .tl-grip');
  if (e.button === 0 && !spaceDown && !onItem && ui.mode === 'live') return tlLasso(e);
  if (!(e.button === 1 || spaceDown || (e.button === 0 && !onItem))) return;
  e.preventDefault();
  getSelection()?.removeAllRanges();
  const v = ui.tlView, sx = e.clientX, sy = e.clientY, ox = v.x, oy = v.y, pid = e.pointerId;
  tlGridEl.classList.add('panning');
  const move = ev => { if (ev.pointerId !== pid) return; if (!(ev.buttons & 5)) return end(); tlPanEnd = Date.now(); v.x = ox + ev.clientX - sx; v.y = oy + ev.clientY - sy; v.set = true; applyTlView(); };
  const end = ev => {
    if (ev?.pointerId !== undefined && ev.pointerId !== pid) return;
    tlGridEl.classList.remove('panning'); tlAbort = null;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('blur', end);
  };
  tlAbort = end;
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);
});
function tlLasso(e) {
  e.preventDefault();
  getSelection()?.removeAllRanges();
  const add = e.metaKey || e.ctrlKey || e.shiftKey, before = new Set(ui.sel), base = add ? before : new Set();
  const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
  let box = null, key = '';
  const move = ev => {
    if (ev.pointerId !== pid) return;     // a second finger doesn't move the lasso
    const x = Math.min(sx, ev.clientX), y = Math.min(sy, ev.clientY), w = Math.abs(ev.clientX - sx), h = Math.abs(ev.clientY - sy);
    if (!box) {
      if (w < 4 && h < 4) return;
      box = document.createElement('div'); box.className = 'tl-lasso'; tlGridEl.appendChild(box);
    }
    const g = tlGridEl.getBoundingClientRect();
    Object.assign(box.style, { left: x - g.left + 'px', top: y - g.top + 'px', width: w + 'px', height: h + 'px' });
    const hits = [...tlGridEl.querySelectorAll('li[data-gid]')].filter(li => {
      const b = li.getBoundingClientRect();
      return b.left < x + w && b.right > x && b.top < y + h && b.bottom > y;
    }).map(li => li.dataset.gid);
    const k = hits.join('\n');
    if (k === key) return;
    key = k;
    ui.sel = new Set([...base, ...hits]);
    ui.anchor = hits[0] || null;
    syncSelection();
  };
  const end = ev => {
    if (ev?.pointerId !== undefined && ev.pointerId !== pid) return;
    tlAbort = null;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('blur', end);
    if (box) box.remove();
    else if (ev?.type === 'pointerup' && !add && ui.sel.size) { ui.sel.clear(); ui.anchor = null; setCursor(null); syncSelection(); }   // click on empty space
  };
  tlAbort = () => { end(); if (key) { ui.sel = before; syncSelection(); } };   // a second finger: no lasso after all
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);
}
tlGridEl.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) tlZoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY, -50, 50) * 0.01));
  else { ui.tlView.x -= e.deltaX; ui.tlView.y -= e.deltaY; applyTlView(); }
  ui.tlView.set = true;
}, { passive: false });
tlGridEl.addEventListener('scroll', () => { tlGridEl.scrollTop = 0; tlGridEl.scrollLeft = 0; });   // the canvas moves, never the box

/* Touch screens: two fingers move the floor map / table lists canvas, and pinching zooms it.
   One finger keeps its own job (lasso, dragging seats); a second finger cancels that and takes over.
   Until every finger is up, no new one-finger action starts. */
function touchCanvas(el, { cancel, pan, zoom }) {
  const pts = new Map();          // pointerId → [x, y] of the fingers on this canvas
  let last = null;                // midpoint + distance of the first two fingers at the last move
  const measure = () => {
    const [[x1, y1], [x2, y2]] = [...pts.values()];
    return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, d: Math.hypot(x2 - x1, y2 - y1) || 1 };
  };
  window.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !el.contains(e.target)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size < 2) return;
    e.stopPropagation(); e.preventDefault();          // the canvas's own pointerdown never sees a second finger
    if (pts.size === 2) { cancel(); last = measure(); }
  }, true);
  window.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (!last || pts.size < 2) return;
    const m = measure();
    pan(m.x - last.x, m.y - last.y);
    if (Math.abs(m.d / last.d - 1) > 0.002) zoom(m.x, m.y, m.d / last.d);
    last = m;
  }, true);
  const up = e => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size < 2) last = null;
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}
/* the map's one-finger action, stopped without acting on it (a lasso puts the selection back) */
function cancelMapDrag() {
  const d = drag;
  if (!d) return;
  drag = null;
  svg.classList.remove('grabbing');
  if (d.type === 'marquee') { ui.sel = d.base; syncSelection(); }
  else if (d.type === 'guests') { $('#ghost').hidden = true; tlMarkDrop(null); showTlTrash(false); ui.dropTarget = null; ui.dropSeat = null; workPanel.classList.remove('drop'); }
  else if (d.moved && ['move', 'resize', 'vertex'].includes(d.type)) afterChange();
  renderMapSoon();
}
touchCanvas(svg, {
  cancel: cancelMapDrag,
  pan: (dx, dy) => { cancelAnimationFrame(viewAnim); ui.view.x += dx; ui.view.y += dy; applyView(); },
  zoom: (x, y, f) => zoomAt(x, y, f),
});
touchCanvas(tlGridEl, {
  cancel: () => tlAbort?.(),
  pan: (dx, dy) => { const v = ui.tlView; v.x += dx; v.y += dy; v.set = true; tlPanEnd = Date.now(); applyTlView(); },
  zoom: (x, y, f) => { ui.tlView.set = true; tlPanEnd = Date.now(); tlZoomAt(x, y, f); },
});
tlPanel.addEventListener('dragstart', e => {
  if (spaceDown) { e.preventDefault(); return; }      // Space + drag pans the canvas
  const grip = e.target.closest?.('.tl-grip');
  if (grip) {
    const card = grip.closest('.tl-card');
    e.dataTransfer.setData(TL_CARD, card.dataset.card);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setDragImage(card, 20, 16);
    requestAnimationFrame(() => card.classList.add('dragging'));
    return;
  }
  const li = e.target.closest?.('li[data-gid]');
  if (!li) return;
  const id = li.dataset.gid;
  if (!ui.sel.has(id)) { ui.sel = new Set([id]); ui.anchor = id; syncSelection(); }
  e.dataTransfer.setData(DND, JSON.stringify([...ui.sel]));
  e.dataTransfer.setData('text/plain', toTSV([...ui.sel]));
  e.dataTransfer.effectAllowed = 'copyMove';
  const img = $('#dragImg');
  img.textContent = `${plural(ui.sel.size, 'guest')} — drop on a seat in a table list, a map table, the working list or the trash (unassign)`;
  showTlTrash(true);
  e.dataTransfer.setDragImage(img, 12, 12);
});
tlPanel.addEventListener('dragend', () => { tlMarkDrop(null); showTlTrash(false); $$('.tl-card.dragging').forEach(c => c.classList.remove('dragging')); });
/* Trash bins (top right of the table lists, top right of the floor map) while guests are dragged:
   dropping guests on one takes them off their table. */
const tlTrash = $('#tlTrash'), mapTrash = $('#mapTrash'), TRASHES = [tlTrash, mapTrash];
function showTlTrash(on) {
  if (ui.viewOnly) on = false;
  if (on) tlTrash.style.top = ($('#tlGrid').offsetTop + 10) + 'px';
  tlTrash.hidden = !on || !ui.tlOpen;
  mapTrash.hidden = !on;
  TRASHES.forEach(t => t.classList.remove('over'));
}
function unassignGuests(ids) {
  if (viewOnly()) return;
  ids = ids.filter(id => guestById(id)?.table);
  if (!ids.length) return toast('Those guests have no table');
  moveGuests(ids, null);
}
document.addEventListener('drop', () => showTlTrash(false), true);   // the dragged row may be redrawn before its dragend
document.addEventListener('dragend', () => showTlTrash(false), true); // drag cancelled (Esc / dropped nowhere)
for (const trash of TRASHES) {
  trash.addEventListener('dragover', e => {
    if (!e.dataTransfer.types.includes(DND)) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    tlMarkDrop(null);
    if (ui.dropTarget || ui.dropSeat) { ui.dropTarget = null; ui.dropSeat = null; renderMapSoon(); }
    trash.classList.add('over');
  });
  trash.addEventListener('dragleave', e => { if (!trash.contains(e.relatedTarget)) trash.classList.remove('over'); });
  trash.addEventListener('drop', e => {
    e.preventDefault(); e.stopPropagation();
    let ids = [];
    try { ids = JSON.parse(e.dataTransfer.getData(DND) || '[]'); } catch { /* ignore */ }
    showTlTrash(false);
    unassignGuests(ids);
  });
}
tlPanel.addEventListener('dragover', e => {
  const types = e.dataTransfer.types;
  if (types.includes(TL_CARD)) {
    const card = e.target.closest('.tl-card');
    if (!card) return tlMarkDrop(null);
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = card.getBoundingClientRect();
    tlMarkDrop(card, e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
  } else if (types.includes(DND)) {
    // seat order: a seat row takes the guests there (empty seat) or just above / below it
    const li = e.target.closest('ul[data-tl-seats] > li[data-seat]');
    if (li) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const r = li.getBoundingClientRect();
      return tlMarkDrop(li, li.classList.contains('empty') ? 'drop' : e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
    }
    const el = e.target.closest('[data-tl-table], ul[data-tl-seats]');
    tlMarkDrop(el);
    if (!el) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }
});
tlPanel.addEventListener('dragleave', e => { if (!tlPanel.contains(e.relatedTarget)) tlMarkDrop(null); });
tlPanel.addEventListener('drop', e => {
  const el = tlDropEl, below = !!el?.classList.contains('drop-after');
  tlMarkDrop(null);
  if (!el) return;
  e.preventDefault();
  const from = e.dataTransfer.getData(TL_CARD);
  if (from) {
    const to = el.dataset.card, after = el.classList.contains('drop-after') || e.clientX >= el.getBoundingClientRect().left + el.offsetWidth / 2;
    if (from === to) return;
    return editLayout(L => {
      const i = L.cards.findIndex(c => c.id === from);
      if (i < 0) return;
      const [c] = L.cards.splice(i, 1);
      const j = L.cards.findIndex(x => x.id === to);
      L.cards.splice(j < 0 ? L.cards.length : j + (after ? 1 : 0), 0, c);
    });
  }
  let ids = [];
  try { ids = JSON.parse(e.dataTransfer.getData(DND) || '[]'); } catch { /* ignore */ }
  if (!ids.length) return;
  const ul = el.dataset.seat != null && el.closest('ul[data-tl-seats]');
  if (ul) return seatGuests(ids, ul.dataset.tlSeats, +el.dataset.seat + (below ? 1 : 0));
  const tid = el.dataset.tlTable || el.dataset.tlSeats;
  if (tid) moveGuests(ids, tid);
});

/* =====================================================================
   EVENTS — global
   ===================================================================== */
const dlg = $('#guestDlg'), form = $('#guestForm');
const isTextField = el => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
  (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file'].includes(el.type)));
const isFormField = el => isTextField(el) || el?.tagName === 'SELECT';
// The key a shortcut means. With another input method on (Chinese / Japanese IME, a Cyrillic or
// Greek layout…) e.key is 'Process', a full-width '／' or a letter like 'ф', so fall back to the
// physical key. A plain ASCII e.key is kept, so Dvorak and other Latin layouts still match by letter.
const CODE_KEYS = { Space: ' ', Slash: '/', Escape: 'Escape', Enter: 'Enter', Backspace: 'Backspace', Delete: 'Delete' };
const shortcutKey = e => {
  const k = e.key || '';
  if (k.length > 1 && k !== 'Process' && k !== 'Unidentified') return k;     // named keys: Escape, ArrowUp, Shift…
  if (k.length === 1 && k.charCodeAt(0) < 128) return k;
  const c = e.code || '';
  if (/^Key[A-Z]$/.test(c)) return e.shiftKey ? c[3] : c[3].toLowerCase();
  if (/^Digit\d$/.test(c)) return c[5];
  return CODE_KEYS[c] || k;
};

document.addEventListener('keydown', e => {
  if (dlg.open) return;
  const t = e.target, mod = e.metaKey || e.ctrlKey, k = shortcutKey(e);
  if (e.isComposing && isTextField(t)) return;     // Esc / Enter while picking IME candidates belong to the IME
  if (k === ' ' && !isFormField(t)) {
    e.preventDefault();
    if (!spaceDown) { spaceDown = true; svg.classList.add('space'); tlGridEl.classList.add('space'); }
    return;
  }
  if (isTextField(t)) { if (k === 'Escape') t.blur(); return; }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (isFormField(t)) return;
  if (mod && k.toLowerCase() === 'a') { e.preventDefault(); ui.sel = new Set(ui.lastList === 'work' ? ui.workVisibleIds : ui.visibleIds); syncSelection(true); return; }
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
    else if (ui.lastList === 'work' && workSelShown().length) removeFromWork(workSelShown());
    return;
  }
  if (k.toLowerCase() === 'a' && ui.hoverList && ui.tab === 'guests') {     // A over a list = select everyone shown in it; again = deselect
    const list = ui.hoverList, ids = list === 'work' ? ui.workVisibleIds : ui.visibleIds;
    ui.lastList = list; setCtx(list);
    if (ids.length && ids.every(id => ui.sel.has(id))) { ids.forEach(id => ui.sel.delete(id)); ui.anchor = null; }
    else { ui.sel = new Set(ids); ui.anchor = ids[0] || null; }
    setCursor(ui.anchor);
    syncSelection();
    return;
  }
  if (k.toLowerCase() === 'w' && ui.sel.size) { e.shiftKey ? removeFromWork([...ui.sel]) : addToWork([...ui.sel], 'selected'); return; }
  if (k.toLowerCase() === 'w' && workTableTarget()) { tableToWork(workTableTarget(), e.shiftKey); return; }   // nothing selected: the chosen table
  if (k.toLowerCase() === 'd' && ui.mode !== 'design') {     // D = deselect guests (in Design, D is the Door tool; Esc deselects there)
    if (ui.sel.size) { ui.sel.clear(); ui.anchor = null; setCursor(null); syncSelection(); }
    return;
  }
  if (k.toLowerCase() === 'x' && !mod && !e.altKey && ui.tab === 'guests') {   // X = take the selected guests out of the working list; none selected there: clear it (Undo in the toast)
    if (workSelShown().length) removeFromWork(workSelShown());
    else if (ui.work.length) $('#workClear').click(); else toast('Working list is already empty');
    return;
  }
  if (k === '/') { e.preventDefault(); search.focus(); search.select(); return; }
  if ((k === 'ArrowUp' || k === 'ArrowDown') && ui.tab === 'guests' && !(ui.mode === 'design' && ui.selItem)) {
    e.preventDefault();
    arrowSelect(k === 'ArrowUp' ? -1 : 1, e.shiftKey);
    return;
  }
  if (ui.mode === 'design') {
    const tools = { v: 'select', b: 'boundary', t: 'round', r: 'rect', s: 'stage', d: 'door' };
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
document.addEventListener('keyup', e => { if (shortcutKey(e) === ' ') { spaceDown = false; svg.classList.remove('space'); tlGridEl.classList.remove('space'); } });
window.addEventListener('blur', () => { spaceDown = false; svg.classList.remove('space'); tlGridEl.classList.remove('space'); });
// Shift held: chips that a Shift-click would take away show −N. keyup is lost if Shift is let go
// in another window, so blur clears it and moving over the chips re-reads it.
document.addEventListener('keydown', e => { if (e.key === 'Shift') setShiftHeld(true); });
document.addEventListener('keyup', e => { if (e.key === 'Shift') setShiftHeld(false); });
window.addEventListener('blur', () => setShiftHeld(false));
$('#filterChips').addEventListener('pointermove', e => setShiftHeld(e.shiftKey));
$('#workChips').addEventListener('pointermove', e => setShiftHeld(e.shiftKey));

const clipboardActive = () => !dlg.open && !isTextField(document.activeElement) && document.getSelection().isCollapsed;
document.addEventListener('copy', e => {
  if (!clipboardActive() || !ui.sel.size) return;
  const tsv = doCopy('copy');
  if (tsv) { e.clipboardData.setData('text/plain', tsv); e.preventDefault(); }
});
document.addEventListener('cut', e => {
  if (!clipboardActive() || !ui.sel.size) return;
  const tsv = doCopy(ui.viewOnly ? 'copy' : 'cut');
  if (tsv) { e.clipboardData.setData('text/plain', tsv); e.preventDefault(); }
});
document.addEventListener('paste', e => {
  if (dlg.open || isTextField(document.activeElement)) return;
  e.preventDefault();
  if (viewOnly()) return;
  if (ui.lastList === 'map') return toast(MAP_PASTE_MSG, { warn: true });
  const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n');
  const ours = ui.clip && (!text.trim() || text.trim() === ui.clip.tsv.trim());
  if (ours) return pasteInternal();
  const intoWork = ui.lastList === 'work';
  if (/[\t\n,]/.test(text.trim())) return importGuests(parseDelimited(text), 'clipboard', intoWork);
  if (ui.clip) return pasteInternal();
  if (text.trim()) return importGuests([[text.trim()]], 'clipboard', intoWork);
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
  if (a === 'export-json') download(`${(state.eventName || 'event').replace(/[^\w-]+/g, '_')}_plan.json`, snapshot(2), 'application/json');
  if (a === 'import-csv' || a === 'import-json') {
    fileMode = a === 'import-csv' ? 'csv' : 'json';
    const fi = $('#fileInput');
    fi.accept = fileMode === 'csv' ? '.csv,.tsv,.txt' : '.json';
    fi.click();
  }
  if (a === 'load-demo') replaceState(demoData(), 'Demo loaded: guests assigned to tables');
  if (a === 'load-demo-empty') replaceState(demoEmptyTables(), 'Demo loaded: empty tables, no guest assigned yet');
  if (a === 'load-demo-noplus') replaceState(demoData({ plusGuests: false }), 'Demo loaded: guests assigned to tables, no plus guests');
  if (a === 'load-demo-empty-noplus') replaceState(demoEmptyTables({ plusGuests: false }), 'Demo loaded: empty tables, no plus guests');
  if (a === 'load-demo-large') replaceState(demoData({ large: true }), 'Large demo loaded: 55 tables, guests assigned');
  if (a === 'load-demo-large-empty') replaceState(demoEmptyTables({ large: true }), 'Large demo loaded: 55 tables, no guest assigned yet');
  if (a === 'clear-all') replaceState(blankData(), 'Blank event — switch to Design to draw the room');
});
$('#fileInput').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const text = await file.text();
  if (fileMode === 'json') importProject(text); else importGuests(parseDelimited(text), file.name);
});

/* ---------- in-cell picker: double-click Remark, OIC or Status in the guest list / working list ----------
   Shows the values already in use (with how many guests have each) to pick from; Remark and OIC also take
   a new value typed in the box. When the row is part of a selection the change goes to every selected guest. */
const CELL_FIELDS = { 'c-remark': ['remark', 'Remark'], 'c-oic': ['oic', 'OIC'], 'c-status': ['status', 'Status'], 'c-dinner': ['dinner', 'Dining'] };
/* Dining (guest list, while the guests not dining are shown): staff change a checked-in guest's answer when they
   change their mind. It goes on their latest check-in, marked dinnerSet for syncing back; No frees their seat,
   Yes takes it again (their table is kept). */
const DINING_ACTIONS = [
  { v: 'yes', label: 'Yes', cls: 'dn yes' },
  { v: 'no', label: 'No', cls: 'dn no' },
];
function setDining(g, v) {
  const c = g.checkins?.[g.checkins.length - 1];
  if (!c) return;
  c.dinner = v;
  c.dinnerSet = { at: Date.now(), via: 'planner' };
}
let cellPick = null;
function closeCellPick() {
  if (!cellPick) return;
  cellPick.el.remove();
  document.removeEventListener('pointerdown', cellPick.outside, true);
  window.removeEventListener('resize', closeCellPick);
  cellPick.wrap?.removeEventListener('scroll', closeCellPick);
  cellPick = null;
}
/* Status itself is worked out from the check-in system's facts; the picker changes the facts behind it:
     Checked-in  adds a check-in made in the planner (no dining answer: staff can set one in the Dining column)
     Pending     removes the check-ins, and an Absent / Declined RSVP goes back to what it was (or Confirmed)
     Absent      removes the check-ins and sets the RSVP to Absent (the RSVP it had is kept in rsvpWas)
   The dining answer is changed in the Dining column instead (setDining). */
const isAbsentRsvp = r => r === 'absent' || r === 'declined';
const STATUS_ACTIONS = [
  { v: 'arrived', label: 'Checked-in', cls: 'ssel st-arrived' },
  { v: 'pending', label: 'Pending', cls: 'ssel st-pending' },
  { v: 'absent', label: 'Absent', cls: 'ssel st-absent' },
];
const statusState = g => checkedIn(g) ? 'arrived' : isAbsentRsvp(rsvpOf(g, guestIndex)) ? 'absent' : 'pending';
function setStatus(g, v) {
  if (v === 'arrived') { if (!checkedIn(g)) g.checkins = [{ at: Date.now(), via: 'planner', dinner: null }]; return; }
  g.checkins = [];
  const own = normRsvp(g.rsvp);
  if (v === 'absent' && !isAbsentRsvp(own)) { g.rsvpWas = g.rsvp; g.rsvp = 'absent'; }
  if (v === 'pending' && isAbsentRsvp(own)) { g.rsvp = normRsvp(g.rsvpWas) && !isAbsentRsvp(normRsvp(g.rsvpWas)) ? g.rsvpWas : 'confirmed'; delete g.rsvpWas; }
}
function cellPickOptions(field) {
  if (field === 'status') return STATUS_ACTIONS;
  if (field === 'dinner') return DINING_ACTIONS;
  const m = new Map();
  for (const g of state.guests) {
    const v = String(g[field] || '').trim();
    if (!v) continue;
    const e = m.get(v.toLowerCase()) || { v, label: v, n: 0 };
    e.n++; m.set(v.toLowerCase(), e);
  }
  return [...m.values()].sort((a, b) => natCmp(a.label, b.label));
}
function openCellPick(td, id, cellClass = [...td.classList].find(c => CELL_FIELDS[c])) {
  if (viewOnly()) return;
  closeCellPick();
  const [field, name] = CELL_FIELDS[cellClass] || [];
  const g = guestById(id);
  if (!field || !g) return;
  let ids = ui.sel.has(id) && ui.sel.size > 1 ? [...ui.sel] : [id];
  if (field === 'dinner') {   // only a checked-in guest has a dining answer
    ids = ids.filter(i => checkedIn(guestById(i) || {}));
    if (!ids.length) return toast('Not checked in yet: no dining answer to change');
  }
  const cur = field === 'status' ? statusState(g) : field === 'dinner' ? (dinnerOf(g) || '') : String(g[field] || '').trim();
  const typed = field !== 'status' && field !== 'dinner', all = cellPickOptions(field);
  const el = document.createElement('div');
  el.className = 'cell-pick';
  el.innerHTML = `<div class="cp-head">${esc(name)}${ids.length > 1 ? ` · ${plural(ids.length, 'guest')}` : ''}</div>` +
    (typed ? `<input class="cp-q" placeholder="Type to filter or add new ${esc(name)}" value="" spellcheck="false">` : '') +
    `<div class="cp-list"></div>`;
  document.body.appendChild(el);
  const q = el.querySelector('.cp-q'), list = el.querySelector('.cp-list');
  let shown = [], active = -1;
  const draw = () => {
    const t = (q?.value || '').trim(), tl = t.toLowerCase();
    shown = all.filter(o => !tl || o.label.toLowerCase().includes(tl));
    const exact = all.some(o => o.label.toLowerCase() === tl);
    const rows = shown.map(o => ({ ...o }));
    if (typed && t && !exact) rows.unshift({ v: t, label: t, add: true });
    if (typed && cur && !tl) rows.push({ v: '', label: `No ${name}`, clear: true });
    shown = rows;
    if (active >= shown.length) active = shown.length - 1;
    list.innerHTML = shown.map((o, i) => `<button type="button" data-i="${i}" class="cp-opt${i === active ? ' active' : ''}${o.v === cur && !o.add ? ' cur' : ''}${o.clear ? ' clear' : ''}">` +
      (o.cls ? `<span class="${o.cls}">${esc(o.label)}</span>` : o.add ? `<span>Add “${esc(o.label)}”</span>` : `<span>${esc(o.label)}</span>`) +
      (o.n ? `<i>${o.n}</i>` : '') + (o.v === cur && !o.add ? '<b>✓</b>' : '') + '</button>').join('') ||
      `<div class="cp-empty">No ${esc(name)} yet — type one</div>`;
    list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  };
  draw();
  // place under the cell, kept on screen
  const r = td.getBoundingClientRect(), w = Math.max(200, r.width);
  el.style.minWidth = w + 'px';
  const h = el.offsetHeight, below = innerHeight - r.bottom - 8;
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)) + 'px';
  el.style.top = (below >= h || below >= r.top ? r.bottom + 2 : Math.max(8, r.top - h - 2)) + 'px';
  const pick = i => { const o = shown[i]; if (o) applyCellPick(field, name, ids, o.v); };
  list.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) pick(+b.dataset.i); });
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeCellPick(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      active = Math.max(0, Math.min(shown.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))); draw();
    }
    if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation();
      if (active >= 0) return pick(active);
      const t = q?.value.trim();
      if (t) applyCellPick(field, name, ids, all.find(o => o.label.toLowerCase() === t.toLowerCase())?.v ?? t);
    }
  });
  q?.addEventListener('input', () => { active = -1; draw(); });
  const outside = e => { if (!el.contains(e.target)) closeCellPick(); };
  const wrap = td.closest('.table-wrap');
  cellPick = { el, outside, wrap };
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', closeCellPick);
  wrap?.addEventListener('scroll', closeCellPick);
  if (q) q.focus(); else { active = Math.max(0, shown.findIndex(o => o.v === cur)); draw(); list.querySelector('.active')?.focus(); }
}
function applyCellPick(field, name, ids, value) {
  if (viewOnly()) return;
  closeCellPick();
  const now = g => field === 'status' ? statusState(g) : field === 'dinner' ? dinnerOf(g) : String(g[field] || '').trim();
  const gs = ids.map(guestById).filter(g => g && now(g) !== value && (field !== 'dinner' || checkedIn(g)));
  if (!gs.length) return;
  pushUndo();
  for (const g of gs) {
    if (field === 'status') setStatus(g, value);
    else if (field === 'dinner') setDining(g, value);
    else g[field] = value;
  }
  afterChange();
  const shown = field === 'status' ? STATUS_ACTIONS.find(o => o.v === value).label : field === 'dinner' ? DINING_ACTIONS.find(o => o.v === value).label : value || `no ${name}`;
  const seat = field !== 'dinner' ? '' : value === 'no' ? ' · seat freed'
    : gs.length === 1 && gs[0].table ? ` · back at ${tableLabel(gs[0].table)}` : ' · back in their seats';
  toast(`${gs.length === 1 ? gs[0].name : plural(gs.length, 'guest')}: ${name} → ${shown}${seat}`, { undo: true });
}

/* guest dialog */
let editingId = null;
function openGuestDialog(id) {
  if (viewOnly()) return;
  // edit only: the planner never creates guests
  const g = id && guestById(id);
  if (!g) return;
  editingId = id;
  const f = form.elements;
  $('#dlgTitle').textContent = `Edit ${g.name}`;
  f.gtable.innerHTML = `<option value="">— Unassigned —</option>` + tableOptionList().map(o => `<option value="${o.id}">${esc(o.text)}</option>`).join('');
  f.gid.value = g.id; f.gname.value = g.name; f.gorg.value = g.org || ''; f.gremark.value = g.remark || ''; f.gtable.value = g.table || ''; f.goic.value = g.oic || ''; f.gdiet.value = g.dietary || '';
  f.gstatus.value = g.status; f.gtype.value = g.type;
  f.gstatus.title = statusTip(g).split('\n').slice(0, -1).join('\n');
  $('#remarkList').innerHTML = remarkIndex().map(([, v]) => `<option value="${esc(v.label)}">`).join('');
  $('#orgList').innerHTML = [...new Set(state.guests.map(x => x.org).filter(Boolean))].sort(natCmp).map(o => `<option value="${esc(o)}">`).join('');
  $('#oicList').innerHTML = [...new Set(state.guests.map(x => x.oic).filter(Boolean))].sort(natCmp).map(o => `<option value="${esc(o)}">`).join('');
  dlg.showModal();
  f.gname.focus();
}
form.addEventListener('submit', e => {
  const action = e.submitter?.value;
  if (action === 'cancel') return;
  const f = form.elements;
  const id = f.gid.value.trim(), name = f.gname.value.trim();
  if (!id || !name) { e.preventDefault(); toast('Guest ID and name are required', { warn: true }); return; }
  const clash = state.guests.find(g => g.id.toLowerCase() === id.toLowerCase() && g.id !== editingId);
  if (clash) { e.preventDefault(); toast(`Guest ID ${id} already belongs to ${clash.name}`, { warn: true }); f.gid.focus(); return; }
  pushUndo();
  const g = editingId && guestById(editingId);
  if (!g) { hist.undo.pop(); return; }
  if ((f.gtable.value || null) !== g.table) g.seat = null;
  Object.assign(g, {   // status is not editable here
    id, name, org: f.gorg.value.trim(), remark: f.gremark.value.trim(), table: f.gtable.value || null, oic: f.goic.value.trim(), type: f.gtype.value, dietary: f.gdiet.value.trim(),
  });
  if (editingId && editingId !== id && ui.sel.delete(editingId)) ui.sel.add(id);
  afterChange();
  toast(`Saved ${name}`, { ok: true });
});

/* toasts */
function toast(msg, opt = {}) {
  const el = document.createElement('div');
  el.className = `toast${opt.warn ? ' warn' : ''}${opt.ok ? ' ok' : ''}`;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (opt.undo || opt.action) {
    // a toast's Undo takes back its own action, with any selection steps made after it
    const mark = hist.undo[hist.undo.length - 1];
    const [label, fn] = opt.action || ['Undo', () => { if (!hist.undo.includes(mark)) return toast('Already undone'); while (hist.undo.includes(mark)) undo(); }];
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { fn(); el.remove(); };
    el.append(b);
  }
  const box = $('#toasts');
  box.append(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, opt.undo || opt.action ? 5000 : 2800);
}

/* Touch: press + hold starts a drag (guest rows, table list names, the map), so the tablet's own
   long-press menu (Copy / Open / Share…) only gets in the way: it is blocked for touch and pen, except
   in text fields, where it is how you paste. A mouse right-click keeps the browser's menu. */
let lastPointer = 'mouse';
document.addEventListener('pointerdown', e => { lastPointer = e.pointerType; }, true);
document.addEventListener('contextmenu', e => {
  const type = e.pointerType || lastPointer;     // Chrome says which pointer opened the menu; others: the last one pressed
  if (type === 'mouse' || e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
  e.preventDefault();
});

/* ---------- boot ---------- */
$('#listWrap').classList.add('ctx');
applyListZoom();
render();
requestAnimationFrame(() => { if (!restoreMapView()) fit(); mapViewReady = true; saveViewSoon(); });
let resizeT;
window.addEventListener('resize', () => { applyListLayout(); clearTimeout(resizeT); resizeT = setTimeout(() => { if (!atZoomStep()) fit(); }, 150); });
