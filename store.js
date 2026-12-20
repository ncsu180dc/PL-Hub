/* Data layer. Talks to the Google Apps Script backend when CD_CONFIG.API_URL
 * is set; otherwise runs the same logic against localStorage (demo mode). */
(function () {
  const TEAM_SLOTS = [
    { id: "t1", slot: "Team 1", discovery: false },
    { id: "t2", slot: "Team 2", discovery: false },
    { id: "t3", slot: "Team 3", discovery: false },
    { id: "t4", slot: "Team 4", discovery: false },
    { id: "t5", slot: "Team 5", discovery: false },
    { id: "t6", slot: "Team 6", discovery: false },
    { id: "t7", slot: "Team 7", discovery: false },
    { id: "t8", slot: "Team 8", discovery: false },
    { id: "d1", slot: "Discovery Team 1", discovery: true },
    { id: "d2", slot: "Discovery Team 2", discovery: true },
  ];
  const PL_SECTIONS = ["profile", "sprints", "checkins", "attendance", "midcycle", "final"];
  const ALL_SECTIONS = PL_SECTIONS.concat(["cdNotes"]);
  const DEMO_ADMIN_PASSCODE = "180dc-admin";

  const apiUrl = (window.CD_CONFIG && window.CD_CONFIG.API_URL || "").trim();
  const mode = apiUrl ? "remote" : "local";

  async function sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // ---- Local (demo) backend: mirrors apps-script/Code.gs ----
  const LS_PREFIX = "cd180:";
  const kv = {
    get(k) { const v = localStorage.getItem(LS_PREFIX + k); return v ? JSON.parse(v) : null; },
    set(k, v) { localStorage.setItem(LS_PREFIX + k, JSON.stringify(v)); },
    del(k) { localStorage.removeItem(LS_PREFIX + k); },
  };

  function defaultSettings() {
    return { cycleName: "Spring 2027", cycleStart: "", finalDate: "", teamNames: {} };
  }
  function getSettings() { return Object.assign(defaultSettings(), kv.get("settings") || {}); }

  function mergeAdminFields(section, oldVal, newVal) {
    // Keep fields only CDs may write when a project leader saves.
    if (section === "final") {
      newVal = Object.assign({}, newVal || {});
      newVal.scores = (oldVal && oldVal.scores) || {};
    }
    if (section === "checkins" && Array.isArray(newVal)) {
      const old = {};
      (oldVal || []).forEach((c) => { old[c.id] = c; });
      newVal = newVal.map((c) => Object.assign({}, c, { cdNote: old[c.id] ? old[c.id].cdNote || "" : "" }));
    }
    return newVal;
  }

  function teamPublic(id) {
    const profile = kv.get(`team:${id}:profile`) || {};
    return { id, claimed: !!kv.get(`pin:${id}`), profile };
  }
  function teamSections(id) {
    const out = {};
    ALL_SECTIONS.forEach((s) => { out[s] = kv.get(`team:${id}:${s}`); });
    out.meta = kv.get(`meta:${id}`) || {};
    return out;
  }
  function checkTeam(id) { if (!TEAM_SLOTS.some((t) => t.id === id)) throw new Error("Unknown team."); }
  async function checkPin(id, pin) {
    const stored = kv.get(`pin:${id}`);
    if (!stored) throw new Error("This team has not been set up yet.");
    if (stored !== await sha256(id + ":" + pin)) throw new Error("Wrong team PIN.");
  }
  async function checkAdmin(passcode) {
    const stored = kv.get("adminHash");
    const expected = stored || await sha256(DEMO_ADMIN_PASSCODE);
    if (expected !== await sha256(passcode || "")) throw new Error("Wrong admin passcode.");
  }
  function touch(id, section, by) {
    const meta = kv.get(`meta:${id}`) || {};
    meta[section] = { at: new Date().toISOString(), by: by || "" };
    kv.set(`meta:${id}`, meta);
  }

  const local = {
    async bootstrap() {
      return { settings: getSettings(), teams: TEAM_SLOTS.map((t) => teamPublic(t.id)) };
    },
    async claimTeam({ teamId, pin, profile, by }) {
      checkTeam(teamId);
      if (kv.get(`pin:${teamId}`)) throw new Error("This team is already set up. Log in with its PIN, or ask a CD to reset it.");
      if (!/^\d{4,8}$/.test(pin || "")) throw new Error("PIN must be 4–8 digits.");
      kv.set(`pin:${teamId}`, await sha256(teamId + ":" + pin));
      kv.set(`team:${teamId}:profile`, profile);
      touch(teamId, "profile", by);
      return { sections: teamSections(teamId) };
    },
    async teamLogin({ teamId, pin }) {
      checkTeam(teamId); await checkPin(teamId, pin);
      return { sections: teamSections(teamId) };
    },
    async saveSection({ teamId, pin, section, value, by }) {
      checkTeam(teamId); await checkPin(teamId, pin);
      if (!PL_SECTIONS.includes(section)) throw new Error("Not allowed.");
      const merged = mergeAdminFields(section, kv.get(`team:${teamId}:${section}`), value);
      kv.set(`team:${teamId}:${section}`, merged);
      touch(teamId, section, by);
      return { value: merged };
    },
    async adminAll({ passcode }) {
      await checkAdmin(passcode);
      return { settings: getSettings(), teams: TEAM_SLOTS.map((t) => Object.assign(teamPublic(t.id), { sections: teamSections(t.id) })) };
    },
    async adminSaveSection({ passcode, teamId, section, value, by }) {
      await checkAdmin(passcode); checkTeam(teamId);
      if (!ALL_SECTIONS.includes(section)) throw new Error("Unknown section.");
      kv.set(`team:${teamId}:${section}`, value);
      touch(teamId, section, by);
      return { value };
    },
    async adminResetPin({ passcode, teamId, pin }) {
      await checkAdmin(passcode); checkTeam(teamId);
      if (pin) {
        if (!/^\d{4,8}$/.test(pin)) throw new Error("PIN must be 4–8 digits.");
        kv.set(`pin:${teamId}`, await sha256(teamId + ":" + pin));
      } else kv.del(`pin:${teamId}`);
      return {};
    },
    async adminSaveSettings({ passcode, settings }) {
      await checkAdmin(passcode);
      kv.set("settings", Object.assign(getSettings(), settings));
      return { settings: getSettings() };
    },
    async adminClearTeam({ passcode, teamId }) {
      await checkAdmin(passcode); checkTeam(teamId);
      ALL_SECTIONS.forEach((s) => kv.del(`team:${teamId}:${s}`));
      kv.del(`pin:${teamId}`); kv.del(`meta:${teamId}`);
      return {};
    },
  };

  // ---- Remote backend (Google Apps Script web app) ----
  async function remoteCall(action, payload) {
    // text/plain avoids a CORS preflight, which Apps Script does not answer.
    const res = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ action }, payload || {})),
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`Server error (${res.status}).`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Request failed.");
    return data.result;
  }

  async function call(action, payload) {
    if (mode === "remote") return remoteCall(action, payload);
    if (!local[action]) throw new Error("Unknown action " + action);
    return local[action](payload || {});
  }

  window.Store = { call, mode, TEAM_SLOTS, PL_SECTIONS, DEMO_ADMIN_PASSCODE };
})();
