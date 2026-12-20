/**
 * 180 Degrees Consulting NC State — Project Leader Dashboard backend.
 *
 * Paste this file into Extensions → Apps Script of a Google Sheet owned by the
 * CD team, set the ADMIN_PASSCODE script property, and deploy as a Web app
 * (Execute as: Me, Who has access: Anyone). See README.md for the full steps.
 *
 * All data lives in the "Data" tab of the Sheet as JSON. Do not edit that tab
 * by hand; use the "CD Dashboard → Build readable tabs" menu to get
 * spreadsheet-friendly copies of check-ins, attendance, mid-cycle and finals.
 */

const TEAM_SLOTS = [
  { id: 't1', slot: 'Team 1' }, { id: 't2', slot: 'Team 2' }, { id: 't3', slot: 'Team 3' },
  { id: 't4', slot: 'Team 4' }, { id: 't5', slot: 'Team 5' }, { id: 't6', slot: 'Team 6' },
  { id: 't7', slot: 'Team 7' }, { id: 't8', slot: x'Team 8' },
  { id: 'd1', slot: 'Discovery Team 1' }, { id: 'd2', slot: 'Discovery Team 2' },
];
const PL_SECTIONS = ['profile', 'sprints', 'checkins', 'attendance', 'midcycle', 'final'];
const ALL_SECTIONS = PL_SECTIONS.concat(['cdNotes']);
const DATA_SHEET = 'Data';
const CHUNK = 45000; // Sheets caps a cell at 50,000 characters.

function doGet() {
  return json_({ ok: true, result: { message: '180DC CD Dashboard API is running.' } });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Bad request.' });
  }
  const lock = LockService.getScriptLock();
  const writes = req.action !== 'bootstrap' && req.action !== 'teamLogin' && req.action !== 'adminAll';
  try {
    if (writes) lock.waitLock(20000);
    const fn = ACTIONS[req.action];
    if (!fn) throw new Error('Unknown action.');
    return json_({ ok: true, result: fn(req) });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    if (writes) try { lock.releaseLock(); } catch (e2) {}
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- key/value storage in the Data tab ----------
let ROWS_ = null;
function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(DATA_SHEET);
  if (!sh) {
    sh = ss.insertSheet(DATA_SHEET);
    sh.getRange(1, 1, 1, 4).setValues([['key', 'updatedAt', 'updatedBy', 'json (chunked across columns)']]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function rows_() {
  if (ROWS_) return ROWS_;
  const sh = sheet_();
  const last = sh.getLastRow();
  ROWS_ = {};
  if (last < 2) return ROWS_;
  const width = Math.max(4, sh.getLastColumn());
  const vals = sh.getRange(2, 1, last - 1, width).getValues();
  vals.forEach((r, i) => {
    if (!r[0]) return;
    ROWS_[r[0]] = { row: i + 2, text: r.slice(3).join('') };
  });
  return ROWS_;
}
function get_(key) {
  const r = rows_()[key];
  if (!r || !r.text) return null;
  return JSON.parse(r.text);
}
function set_(key, value, by) {
  const sh = sheet_();
  const text = JSON.stringify(value);
  const chunks = [];
  for (let i = 0; i < text.length; i += CHUNK) chunks.push(text.slice(i, i + CHUNK));
  if (!chunks.length) chunks.push('');
  const rows = rows_();
  let row = rows[key] ? rows[key].row : sh.getLastRow() + 1;
  const oldWidth = Math.max(4, sh.getLastColumn());
  const line = [key, new Date(), by || ''].concat(chunks);
  while (line.length < oldWidth) line.push('');
  sh.getRange(row, 1, 1, line.length).setValues([line]);
  rows[key] = { row, text };
}
function del_(key) {
  const r = rows_()[key];
  if (!r) return;
  sheet_().getRange(r.row, 1, 1, Math.max(4, sheet_().getLastColumn())).clearContent();
  delete rows_()[key];
}

// ---------- helpers ----------
function sha256_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}
function settings_() {
  return Object.assign({ cycleName: 'Spring 2027', cycleStart: '', finalDate: '', teamNames: {} }, get_('settings') || {});
}
function checkTeam_(id) { if (!TEAM_SLOTS.some((t) => t.id === id)) throw new Error('Unknown team.'); }
function checkPin_(id, pin) {
  const stored = get_('pin:' + id);
  if (!stored) throw new Error('This team has not been set up yet.');
  if (stored !== sha256_(id + ':' + pin)) throw new Error('Wrong team PIN.');
}
function checkAdmin_(passcode) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSCODE');
  if (!expected) throw new Error('ADMIN_PASSCODE is not set in Script Properties.');
  if (String(passcode || '') !== expected) throw new Error('Wrong admin passcode.');
}
function touch_(id, section, by) {
  const meta = get_('meta:' + id) || {};
  meta[section] = { at: new Date().toISOString(), by: by || '' };
  set_('meta:' + id, meta, by);
}
function teamPublic_(id) {
  return { id, claimed: !!get_('pin:' + id), profile: get_('team:' + id + ':profile') || {} };
}
function teamSections_(id) {
  const out = {};
  ALL_SECTIONS.forEach((s) => { out[s] = get_('team:' + id + ':' + s); });
  out.meta = get_('meta:' + id) || {};
  return out;
}
function mergeAdminFields_(section, oldVal, newVal) {
  if (section === 'final') {
    newVal = Object.assign({}, newVal || {});
    newVal.scores = (oldVal && oldVal.scores) || {};
  }
  if (section === 'checkins' && Array.isArray(newVal)) {
    const old = {};
    (oldVal || []).forEach((c) => { old[c.id] = c; });
    newVal = newVal.map((c) => Object.assign({}, c, { cdNote: old[c.id] ? old[c.id].cdNote || '' : '' }));
  }
  return newVal;
}

// ---------- actions ----------
const ACTIONS = {
  bootstrap() {
    return { settings: settings_(), teams: TEAM_SLOTS.map((t) => teamPublic_(t.id)) };
  },
  claimTeam(req) {
    checkTeam_(req.teamId);
    if (get_('pin:' + req.teamId)) throw new Error('This team is already set up. Log in with its PIN, or ask a CD to reset it.');
    if (!/^\d{4,8}$/.test(req.pin || '')) throw new Error('PIN must be 4–8 digits.');
    set_('pin:' + req.teamId, sha256_(req.teamId + ':' + req.pin), req.by);
    set_('team:' + req.teamId + ':profile', req.profile || {}, req.by);
    touch_(req.teamId, 'profile', req.by);
    return { sections: teamSections_(req.teamId) };
  },
  teamLogin(req) {
    checkTeam_(req.teamId); checkPin_(req.teamId, req.pin);
    return { sections: teamSections_(req.teamId) };
  },
  saveSection(req) {
    checkTeam_(req.teamId); checkPin_(req.teamId, req.pin);
    if (PL_SECTIONS.indexOf(req.section) < 0) throw new Error('Not allowed.');
    const key = 'team:' + req.teamId + ':' + req.section;
    const merged = mergeAdminFields_(req.section, get_(key), req.value);
    set_(key, merged, req.by);
    touch_(req.teamId, req.section, req.by);
    return { value: merged };
  },
  adminAll(req) {
    checkAdmin_(req.passcode);
    return {
      settings: settings_(),
      teams: TEAM_SLOTS.map((t) => Object.assign(teamPublic_(t.id), { sections: teamSections_(t.id) })),
    };
  },
  adminSaveSection(req) {
    checkAdmin_(req.passcode); checkTeam_(req.teamId);
    if (ALL_SECTIONS.indexOf(req.section) < 0) throw new Error('Unknown section.');
    set_('team:' + req.teamId + ':' + req.section, req.value, req.by);
    touch_(req.teamId, req.section, req.by);
    return { value: req.value };
  },
  adminResetPin(req) {
    checkAdmin_(req.passcode); checkTeam_(req.teamId);
    if (req.pin) {
      if (!/^\d{4,8}$/.test(req.pin)) throw new Error('PIN must be 4–8 digits.');
      set_('pin:' + req.teamId, sha256_(req.teamId + ':' + req.pin), 'CD');
    } else {
      del_('pin:' + req.teamId);
    }
    return {};
  },
  adminSaveSettings(req) {
    checkAdmin_(req.passcode);
    const s = Object.assign(settings_(), req.settings || {});
    set_('settings', s, req.by);
    return { settings: s };
  },
  adminClearTeam(req) {
    checkAdmin_(req.passcode); checkTeam_(req.teamId);
    ALL_SECTIONS.forEach((s) => del_('team:' + req.teamId + ':' + s));
    del_('pin:' + req.teamId); del_('meta:' + req.teamId);
    return {};
  },
};

// ---------- readable tabs for CDs ----------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('CD Dashboard')
    .addItem('Build readable tabs', 'buildReadableTabs')
    .addToUi();
}

function buildReadableTabs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const out = { 'Check-ins': [], 'Attendance': [], 'Mid-Cycle': [], 'Sprint Goals': [], 'Finals': [] };
  out['Check-ins'].push(['Team', 'Client', 'Week', 'Date', 'Status', 'Consultants', 'Client update', 'Deliverables', 'Blockers', 'Notes', 'CD note']);
  out['Attendance'].push(['Team', 'Date', 'Type', 'Title', 'Person', 'Mark']);
  out['Mid-Cycle'].push(['Team', 'Person', 'Role', 'Overall', 'Slack', 'Speaks up', 'Contributes', 'Insights', 'Timely', 'Reliable', 'Comments']);
  out['Sprint Goals'].push(['Team', 'Sprint', 'Start', 'End', 'Goal', 'Owner', 'Due', 'Status']);
  out['Finals'].push(['Team', 'Date', 'Location', 'Deck link', 'Status', 'Avg CD score', 'CD comments']);
  TEAM_SLOTS.forEach((t) => {
    const s = teamSections_(t.id);
    const p = s.profile || {};
    const team = p.teamName || t.slot;
    const people = {};
    (p.consultants || []).forEach((c) => { people[c.id] = c; });
    (s.checkins || []).forEach((c) => out['Check-ins'].push([team, p.client || '', c.week || '', c.date || '', c.status || '', c.consultants || '', c.client || '', c.deliverables || '', c.blockers || '', c.notes || '', c.cdNote || '']));
    (s.attendance || []).forEach((a) => Object.keys(a.marks || {}).forEach((pid) => out['Attendance'].push([team, a.date || '', a.type || '', a.title || '', people[pid] ? people[pid].name : pid, a.marks[pid]])));
    const mc = s.midcycle || {};
    Object.keys(mc.people || {}).forEach((pid) => {
      const r = mc.people[pid] || {};
      const c = people[pid] || { name: pid, role: '' };
      out['Mid-Cycle'].push([team, c.name, c.role, r.overall || '', r.slack || '', r.speaks || '', r.contributes || '', r.insights || '', r.timely || '', r.reliable || '', r.comments || '']);
    });
    (s.sprints || []).forEach((sp) => (sp.goals || []).forEach((g) => out['Sprint Goals'].push([team, sp.name || '', sp.start || '', sp.end || '', g.text || '', g.owner || '', g.due || '', g.status || ''])));
    const f = s.final || {};
    const scores = Object.keys(f.scores || {}).map((k) => f.scores[k]);
    const avg = scores.length ? scores.map((x) => ['framing', 'analysis', 'visuals', 'delivery', 'qa'].reduce((a, k) => a + (+x[k] || 0), 0) / 5).reduce((a, b) => a + b, 0) / scores.length : '';
    out['Finals'].push([team, f.date || '', f.location || '', f.deckLink || '', f.status || '', avg, scores.map((x) => x.comments || '').filter(String).join(' | ')]);
  });
  Object.keys(out).forEach((name) => {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.clearContents();
    const rows = out[name];
    const width = rows[0].length;
    sh.getRange(1, 1, rows.length, width).setValues(rows.map((r) => r.concat(Array(width - r.length).fill('')).slice(0, width)));
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, width).setFontWeight('bold');
  });
}
