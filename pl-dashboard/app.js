/* 180 Degrees Consulting NC State — Project Leader Dashboard (vanilla JS, no build step). */
(function () {
  "use strict";

  // ---------- constants ----------
  const STATUS = ["On track", "At risk", "Off track"];
  const GOAL_STATUS = ["Not started", "In progress", "Done", "Blocked"];
  const DELIV_STATUS = ["Not started", "In progress", "In review", "Done"];
  const FINAL_STATUS = ["Not started", "Drafting", "Rehearsed", "Presented"];
  const SESSION_TYPES = ["Team meeting", "Client meeting", "Workshop", "General body meeting", "Other"];
  const MARKS = ["", "P", "L", "E", "A"];
  const MARK_LABEL = { P: "Present", L: "Late", E: "Excused", A: "Absent" };
  const ROLES = ["Consultant", "DCP"];
  const WEEKLY_RATINGS = [
    ["wq", "Work quality"],
    ["comm", "Communication"],
    ["part", "Participation"],
  ];
  const MID_CRITERIA = [
    ["overall", "Overall performance", "Overall"],
    ["slack", "Responsive via Slack", "Communication"],
    ["speaks", "Speaks up during team meetings", "Communication"],
    ["contributes", "Contributes to deliverables", "Participation"],
    ["insights", "Provides valuable insights", "Participation"],
    ["timely", "Timely assignment completion", "Respect"],
    ["reliable", "Reliable team member", "Respect"],
  ];
  const DCP_NA = ["contributes", "timely"]; // N/A for Discovery Consultants, per the benchmark template
  const MID_TEAM = [
    ["onTrack", "How on track is the team with client deliverables?"],
    ["clientComm", "How easy is it to communicate with the client?"],
    ["teamComm", "How efficiently does the team communicate?"],
  ];
  const FINAL_RUBRIC = [
    ["framing", "Problem framing"],
    ["analysis", "Analysis & recommendations"],
    ["visuals", "Slide design"],
    ["delivery", "Delivery"],
    ["qa", "Q&A"],
  ];

  // ---------- state ----------
  const state = {
    boot: null,
    role: null, // "pl" | "admin"
    team: null, // { id, pin, by, sections }
    admin: null, // { passcode, name, data }
    adminTab: "teams",
    adminTeamId: null,
    tab: "overview",
    ui: {}, // transient UI (open forms etc.)
    loginTeamId: "",
  };

  // ---------- utils ----------
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const fmtDate = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
    if (isNaN(d)) return esc(iso);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const fmtWhen = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const avg = (arr) => { const v = arr.map(Number).filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const fmt1 = (n) => (n == null ? "—" : n.toFixed(1));
  const pct = (n) => (n == null ? "—" : Math.round(n * 100) + "%");
  const clone = (o) => JSON.parse(JSON.stringify(o == null ? null : o));
  const slotOf = (id) => Store.TEAM_SLOTS.find((t) => t.id === id);

  function weekOf(dateISO) {
    const start = state.boot && state.boot.settings.cycleStart;
    if (!start || !dateISO) return "";
    const diff = (new Date(dateISO + "T12:00:00") - new Date(start + "T12:00:00")) / 86400000;
    return Math.floor(diff / 7) + 1;
  }
  function weeksSoFar() {
    const start = state.boot && state.boot.settings.cycleStart;
    if (!start) return null;
    const w = weekOf(todayISO());
    return w > 0 ? w : 0;
  }

  function toast(msg, isErr) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.className = "toast"; }, isErr ? 4200 : 1800);
  }
  async function guard(fn) {
    try { return await fn(); } catch (e) { console.error(e); toast(e.message || String(e), true); return undefined; }
  }

  function statusPill(s) {
    if (!s) return `<span class="pill">No status</span>`;
    const cls = s === "On track" || s === "Done" || s === "Presented" ? "good" : s === "At risk" || s === "In progress" || s === "In review" || s === "Drafting" || s === "Rehearsed" ? "warn" : s === "Off track" || s === "Blocked" ? "bad" : "";
    return `<span class="pill ${cls}">${esc(s)}</span>`;
  }
  function ratePill(n, lowAt) {
    if (n == null) return `<span class="pill">—</span>`;
    const cls = n >= 4 ? "good" : n >= (lowAt || 3) ? "warn" : "bad";
    return `<span class="pill ${cls}">${fmt1(n)}</span>`;
  }
  function pctPill(n) {
    if (n == null) return `<span class="pill">—</span>`;
    const cls = n >= 0.85 ? "good" : n >= 0.7 ? "warn" : "bad";
    return `<span class="pill ${cls}">${pct(n)}</span>`;
  }
  function choice(name, value, max, opts) {
    opts = opts || {};
    let h = `<div class="choice" data-choice="${esc(name)}"><input type="hidden" name="${esc(name)}" value="${esc(value || "")}">`;
    for (let i = 1; i <= (max || 5); i++) {
      h += `<button type="button" class="${String(value) === String(i) ? "on" : ""}" data-action="pick" data-val="${i}" ${opts.disabled ? "disabled" : ""}>${i}</button>`;
    }
    return h + `</div>`;
  }
  const options = (list, sel, placeholder) =>
    (placeholder != null ? `<option value="">${esc(placeholder)}</option>` : "") +
    list.map((o) => { const v = typeof o === "string" ? o : o.value; const l = typeof o === "string" ? o : o.label; return `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(l)}</option>`; }).join("");

  function formData(form) {
    const out = {};
    new FormData(form).forEach((v, k) => {
      if (k.endsWith("[]")) { const kk = k.slice(0, -2); (out[kk] = out[kk] || []).push(v); } else out[k] = typeof v === "string" ? v.trim() : v;
    });
    return out;
  }

  // ---------- session ----------
  function saveSession() {
    const s = {};
    if (state.role === "pl" && state.team) s.pl = { id: state.team.id, pin: state.team.pin, by: state.team.by };
    if (state.role === "admin" && state.admin) s.admin = { passcode: state.admin.passcode, name: state.admin.name };
    sessionStorage.setItem("cd180-session", JSON.stringify(s));
  }
  function clearSession() { sessionStorage.removeItem("cd180-session"); }

  // ---------- current team context ----------
  function ctx() {
    if (state.role === "pl" && state.team) return { id: state.team.id, sections: state.team.sections, admin: false };
    if (state.role === "admin" && state.adminTeamId) {
      const t = state.admin.data.teams.find((x) => x.id === state.adminTeamId);
      return { id: t.id, sections: t.sections, admin: true };
    }
    return null;
  }
  function sec(c, name, fallback) { const v = c.sections[name]; return v == null ? clone(fallback) : v; }
  function profileOf(sections) { return Object.assign({ teamName: "", client: "", pls: [], consultants: [], deliverables: [] }, sections.profile || {}); }
  function roster(c) { return profileOf(c.sections).consultants || []; }
  function teamTitle(id, profile) { return (profile && profile.teamName) || slotOf(id).slot; }

  async function save(section, value, quiet) {
    const c = ctx();
    if (!c) return;
    let res;
    if (state.role === "pl") {
      res = await guard(() => Store.call("saveSection", { teamId: c.id, pin: state.team.pin, section, value, by: state.team.by }));
    } else {
      res = await guard(() => Store.call("adminSaveSection", { passcode: state.admin.passcode, teamId: c.id, section, value, by: state.admin.name }));
    }
    if (!res) return false;
    c.sections[section] = res.value;
    c.sections.meta = c.sections.meta || {};
    c.sections.meta[section] = { at: new Date().toISOString(), by: state.role === "pl" ? state.team.by : state.admin.name };
    if (section === "profile") {
      const t = state.boot.teams.find((x) => x.id === c.id);
      if (t) t.profile = res.value;
    }
    if (!quiet) toast("Saved");
    render();
    return true;
  }

  // ---------- health / metrics (shared by PL overview and CD views) ----------
  function health(id, sections) {
    const p = profileOf(sections);
    const people = p.consultants || [];
    const checkins = (sections.checkins || []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const last = checkins[0];
    const sprints = sections.sprints || [];
    const goals = sprints.flatMap((s) => s.goals || []);
    const goalsDone = goals.filter((g) => g.status === "Done").length;
    const blockedGoals = goals.filter((g) => g.status === "Blocked").length;
    const deliv = p.deliverables || [];
    const delivDone = deliv.filter((d) => d.status === "Done").length;
    const att = attendanceStats(sections.attendance || [], people);
    const mc = sections.midcycle || {};
    const mcDone = people.filter((x) => mc.people && mc.people[x.id] && mc.people[x.id].overall).length;
    const final = sections.final || {};
    const finalScores = Object.values(final.scores || {});
    const finalAvg = avg(finalScores.map((s) => avg(FINAL_RUBRIC.map(([k]) => s[k]))).filter((x) => x != null));
    const wk = weeksSoFar();
    const weeksWithCheckin = new Set(checkins.map((c) => String(c.week || weekOf(c.date)))).size;
    const flags = [];
    if (!p.teamName && !people.length) flags.push("Team not set up");
    if (wk && wk > 0 && last && weekOf(last.date) < wk) flags.push(`No check-in for week ${wk}`);
    if (wk && wk > 0 && !last) flags.push("No check-ins yet");
    if (last && last.status === "Off track") flags.push("Latest check-in: off track");
    if (last && last.status === "At risk") flags.push("Latest check-in: at risk");
    if (last && last.blockers) flags.push("Blocker raised");
    if (blockedGoals) flags.push(`${blockedGoals} blocked sprint goal${blockedGoals > 1 ? "s" : ""}`);
    att.people.forEach((x) => { if (x.rate != null && x.rate < 0.75 && x.total >= 3) flags.push(`${x.name}: ${pct(x.rate)} attendance`); });
    const recent = checkins.slice(0, 3).flatMap((c) => Object.entries(c.ratings || {}).map(([pid, r]) => ({ pid, r })));
    people.forEach((x) => {
      const a = avg(recent.filter((y) => y.pid === x.id).flatMap((y) => WEEKLY_RATINGS.map(([k]) => y.r[k])));
      if (a != null && a < 3) flags.push(`${x.name}: low weekly ratings (${fmt1(a)})`);
    });
    return {
      p, people, checkins, last, goals: goals.length, goalsDone, deliv: deliv.length, delivDone, att, mcDone,
      mcSubmitted: !!mc.submittedAt, final, finalAvg, finalScores, wk, weeksWithCheckin, flags,
    };
  }

  function attendanceStats(sessions, people) {
    const res = people.map((x) => {
      const counts = { P: 0, L: 0, E: 0, A: 0 };
      sessions.forEach((s) => { const m = s.marks && s.marks[x.id]; if (m && counts[m] != null) counts[m]++; });
      const total = counts.P + counts.L + counts.A;
      return { id: x.id, name: x.name, role: x.role, counts, total, rate: total ? (counts.P + counts.L) / total : null };
    });
    const totP = res.reduce((a, r) => a + r.counts.P + r.counts.L, 0);
    const tot = res.reduce((a, r) => a + r.total, 0);
    return { people: res, rate: tot ? totP / tot : null, sessions: sessions.length };
  }

  // ---------- top-level render ----------
  function render() {
    renderSession();
    const app = $("#app");
    if (!state.boot) { app.innerHTML = `<div class="loading">Loading…</div>`; return; }
    if (state.role === "pl" && state.team) app.innerHTML = teamView();
    else if (state.role === "admin" && state.admin) app.innerHTML = state.adminTeamId ? teamView() : adminView();
    else if (state.ui.screen === "pl-login") app.innerHTML = plLoginView();
    else if (state.ui.screen === "admin-login") app.innerHTML = adminLoginView();
    else app.innerHTML = landingView();
  }

  function renderSession() {
    const el = $("#session");
    if (state.role === "pl" && state.team) {
      el.innerHTML = `<span class="pill brand">Project Leader</span><span class="small">${esc(state.team.by)}</span><button class="btn sm" data-action="logout">Log out</button>`;
    } else if (state.role === "admin" && state.admin) {
      el.innerHTML = `<span class="pill brand">Consulting Director</span><span class="small">${esc(state.admin.name)}</span><button class="btn sm" data-action="refresh">Refresh</button><button class="btn sm" data-action="logout">Log out</button>`;
    } else el.innerHTML = state.boot ? `<span class="small muted">${esc(state.boot.settings.cycleName || "")}</span>` : "";
  }

  // ---------- landing & login ----------
  function landingView() {
    return `<div class="landing stack">
      <div><h1>Welcome</h1><p class="muted">Sprint goals, weekly check-ins, mid-cycle evaluations, final presentations, and attendance for every ${esc(state.boot.settings.cycleName || "")} project team, in one place.</p></div>
      <div class="grid g2">
        <div class="card role-card" data-action="go-pl-login"><h2>I'm a Project Leader</h2><p class="muted">Set up your team or log in with your team PIN to update your dashboard.</p><span class="btn primary">Continue</span></div>
        <div class="card role-card" data-action="go-admin-login"><h2>I'm a Consulting Director</h2><p class="muted">Review all 8 project teams and 2 Discovery Consultant teams.</p><span class="btn">CD login</span></div>
      </div>
    </div>`;
  }

  function plLoginView() {
    const teams = state.boot.teams;
    const sel = state.loginTeamId;
    const t = teams.find((x) => x.id === sel);
    const list = teams.map((x) => ({ value: x.id, label: `${slotOf(x.id).slot}${x.profile && x.profile.teamName ? " — " + x.profile.teamName : ""}${x.claimed ? "" : " (not set up)"}` }));
    let form = "";
    if (t && !t.claimed) {
      const disc = slotOf(t.id).discovery;
      form = `<form data-form="claim">
        <p class="muted small">This team hasn't been set up yet. You'll create a PIN that you and any co-PL use to log in.</p>
        <div class="grid g2">
          <div class="field"><label>Your name</label><input type="text" name="by" required autocomplete="name"></div>
          <div class="field"><label>Co-project leader <span class="muted">(optional)</span></label><input type="text" name="copl"></div>
          <div class="field"><label>Team name</label><input type="text" name="teamName" required placeholder="${disc ? "e.g. Discovery Team Alpha" : "e.g. Team SolarPack"}"></div>
          <div class="field"><label>Client</label><input type="text" name="client" placeholder="${disc ? "e.g. DCP practice case" : "e.g. SolarPack"}"></div>
          <div class="field"><label>Create a team PIN</label><input type="password" name="pin" inputmode="numeric" pattern="\\d{4,8}" required placeholder="4–8 digits"><div class="hint">Share it only with your co-PL. CDs can reset it.</div></div>
          <div class="field"><label>Confirm PIN</label><input type="password" name="pin2" inputmode="numeric" pattern="\\d{4,8}" required></div>
        </div>
        <div class="field"><label>Team members <span class="muted">(one per line, optional now)</span></label><textarea name="members" placeholder="Jane Doe&#10;John Smith"></textarea><div class="hint">${disc ? "Members of Discovery teams are added as DCPs." : "Add DCPs later from the Team tab and set their role to DCP."}</div></div>
        <button class="btn primary" type="submit">Create team dashboard</button>
      </form>`;
    } else if (t) {
      form = `<form data-form="pl-login">
        <div class="grid g2">
          <div class="field"><label>Your name</label><input type="text" name="by" required autocomplete="name" value="${esc((t.profile.pls || [])[0] || "")}"></div>
          <div class="field"><label>Team PIN</label><input type="password" name="pin" inputmode="numeric" required></div>
        </div>
        <button class="btn primary" type="submit">Open dashboard</button>
        <p class="hint">Forgot the PIN? Ask a Consulting Director to reset it.</p>
      </form>`;
    }
    return `<div class="landing"><div class="card">
      <div class="row between"><h2>Project Leader login</h2><button class="btn ghost sm" data-action="home">Back</button></div>
      <div class="field"><label>Team</label><select data-action="login-team">${options(list, sel, "Choose your team…")}</select></div>
      ${form}
    </div></div>`;
  }

  function adminLoginView() {
    return `<div class="landing"><div class="card">
      <div class="row between"><h2>Consulting Director login</h2><button class="btn ghost sm" data-action="home">Back</button></div>
      <form data-form="admin-login">
        <div class="grid g2">
          <div class="field"><label>Your name</label><input type="text" name="name" required autocomplete="name"></div>
          <div class="field"><label>CD passcode</label><input type="password" name="passcode" required></div>
        </div>
        ${Store.mode === "local" ? `<p class="hint">Demo mode passcode: <code>${esc(Store.DEMO_ADMIN_PASSCODE)}</code></p>` : ""}
        <button class="btn primary" type="submit">Log in</button>
      </form>
    </div></div>`;
  }

  // ---------- team view ----------
  const TEAM_TABS = [
    ["overview", "Overview"], ["team", "Team & Deliverables"], ["sprints", "Sprint Goals"], ["checkins", "Weekly Check-ins"],
    ["attendance", "Attendance"], ["midcycle", "Mid-Cycle"], ["final", "Final Presentation"], ["cdnotes", "CD Feedback"],
  ];

  function teamView() {
    const c = ctx();
    const p = profileOf(c.sections);
    const slot = slotOf(c.id);
    const wk = weeksSoFar();
    const body = {
      overview: tabOverview, team: tabTeam, sprints: tabSprints, checkins: tabCheckins,
      attendance: tabAttendance, midcycle: tabMidcycle, final: tabFinal, cdnotes: tabCdNotes,
    }[state.tab] || tabOverview;
    return `
      ${c.admin ? `<button class="btn sm" data-action="admin-back">← All teams</button>` : ""}
      <div class="row between" style="margin-top:.6rem">
        <div>
          <div class="slot-label">${esc(slot.slot)}${slot.discovery ? " · Discovery Consultant Program" : ""}</div>
          <h1>${esc(teamTitle(c.id, p))}</h1>
          <div class="muted">${p.client ? "Client: " + esc(p.client) + " · " : ""}PL${(p.pls || []).length > 1 ? "s" : ""}: ${esc((p.pls || []).join(", ") || "—")}</div>
        </div>
        <div class="row">${wk ? `<span class="pill brand">Week ${wk}</span>` : ""}<span class="pill">${esc(state.boot.settings.cycleName || "")}</span></div>
      </div>
      <nav class="tabs">${TEAM_TABS.map(([k, l]) => `<button class="tab ${state.tab === k ? "active" : ""}" data-action="tab" data-tab="${k}">${l}</button>`).join("")}</nav>
      ${body(c)}`;
  }

  // ----- overview -----
  function tabOverview(c) {
    const h = health(c.id, c.sections);
    const meta = c.sections.meta || {};
    const lastEdit = Object.values(meta).sort((a, b) => (b.at || "").localeCompare(a.at || ""))[0];
    const stat = (v, l, bar) => `<div class="card stat"><div class="v">${v}</div><div class="l">${l}</div>${bar != null ? `<div class="bar"><span style="width:${Math.round(bar * 100)}%"></span></div>` : ""}</div>`;
    const todo = [];
    if (!h.people.length) todo.push(["team", "Add your consultants on the Team tab"]);
    if (!h.deliv) todo.push(["team", "List your client deliverables"]);
    if (!h.goals) todo.push(["sprints", "Set goals for your first sprint"]);
    if (h.wk && (!h.last || weekOf(h.last.date) < h.wk)) todo.push(["checkins", `Submit your week ${h.wk} check-in`]);
    if (!h.att.sessions) todo.push(["attendance", "Start taking attendance at team meetings"]);
    if (!h.mcSubmitted) todo.push(["midcycle", "Complete mid-cycle evaluations when the CDs open them"]);
    if (!h.final.date) todo.push(["final", "Schedule your final presentation"]);
    return `<div class="stack">
      <div class="grid g4">
        ${stat(h.last ? statusPill(h.last.status) : `<span class="pill">None yet</span>`, h.last ? `Latest check-in · ${fmtDate(h.last.date)}` : "Latest check-in")}
        ${stat(`${h.checkins.length}${h.wk ? ` <span class="muted small">/ ${h.wk} wks</span>` : ""}`, "Weekly check-ins", h.wk ? Math.min(1, h.weeksWithCheckin / Math.max(1, h.wk)) : null)}
        ${stat(h.goals ? `${h.goalsDone}/${h.goals}` : "—", "Sprint goals done", h.goals ? h.goalsDone / h.goals : null)}
        ${stat(h.deliv ? `${h.delivDone}/${h.deliv}` : "—", "Deliverables done", h.deliv ? h.delivDone / h.deliv : null)}
        ${stat(pct(h.att.rate), `Attendance · ${h.att.sessions} session${h.att.sessions === 1 ? "" : "s"}`, h.att.rate)}
        ${stat(h.people.length ? `${h.mcDone}/${h.people.length}` : "—", `Mid-cycle evals${h.mcSubmitted ? " · submitted" : ""}`, h.people.length ? h.mcDone / h.people.length : null)}
        ${stat(statusPill(h.final.status || "Not started"), h.final.date ? `Final · ${fmtDate(h.final.date)}` : "Final presentation")}
        ${stat(h.people.length, "Team members")}
      </div>
      <div class="grid g2">
        <div class="card"><h3>Next steps</h3>${todo.length ? `<ul>${todo.map(([t, l]) => `<li><a href="#" data-action="tab" data-tab="${t}">${esc(l)}</a></li>`).join("")}</ul>` : `<p class="muted">You're all caught up.</p>`}</div>
        <div class="card"><h3>Flags</h3>${h.flags.length ? `<ul>${h.flags.map((f) => `<li class="flag">${esc(f)}</li>`).join("")}</ul>` : `<p class="muted">No flags.</p>`}
          ${lastEdit ? `<p class="hint">Last updated ${esc(fmtWhen(lastEdit.at))}${lastEdit.by ? " by " + esc(lastEdit.by) : ""}</p>` : ""}</div>
      </div>
      ${h.last ? `<div class="card"><div class="row between"><h3>Latest check-in</h3><a href="#" data-action="tab" data-tab="checkins">All check-ins</a></div>${checkinBody(c, h.last)}</div>` : ""}
    </div>`;
  }

  // ----- team & deliverables -----
  function tabTeam(c) {
    const p = profileOf(c.sections);
    const disc = slotOf(c.id).discovery;
    const people = p.consultants || [];
    const deliv = p.deliverables || [];
    const nameOpts = [{ value: "", label: "Unassigned" }].concat(people.map((x) => ({ value: x.name, label: x.name })), [{ value: "Whole team", label: "Whole team" }]);
    return `<div class="stack">
      <form class="card" data-form="profile">
        <h3>Team details</h3>
        <div class="grid g3">
          <div class="field"><label>Team name</label><input type="text" name="teamName" value="${esc(p.teamName)}" required></div>
          <div class="field"><label>Client</label><input type="text" name="client" value="${esc(p.client)}"></div>
          <div class="field"><label>Project leader(s)</label><input type="text" name="pls" value="${esc((p.pls || []).join(", "))}"><div class="hint">Separate names with commas.</div></div>
          <div class="field"><label>Weekly team meeting</label><input type="text" name="teamMeeting" value="${esc(p.teamMeeting || "")}" placeholder="e.g. Tuesdays 6:45 PM"></div>
          <div class="field"><label>Weekly client meeting</label><input type="text" name="clientMeeting" value="${esc(p.clientMeeting || "")}" placeholder="e.g. Wednesdays 6:00 PM"></div>
          <div class="field"><label>Client contact</label><input type="text" name="clientContact" value="${esc(p.clientContact || "")}" placeholder="Name, email"></div>
          <div class="field"><label>Shared drive link</label><input type="url" name="driveLink" value="${esc(p.driveLink || "")}" placeholder="https://"></div>
          <div class="field"><label>Slack channel</label><input type="text" name="slack" value="${esc(p.slack || "")}" placeholder="#team-channel"></div>
        </div>
        <button class="btn primary" type="submit">Save details</button>
      </form>

      <div class="card">
        <div class="row between"><h3>Team members (${people.length})</h3></div>
        ${people.length ? `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Email</th><th></th></tr></thead><tbody>
          ${people.map((x) => `<tr>
            <td><input type="text" value="${esc(x.name)}" data-action="person-edit" data-id="${x.id}" data-field="name"></td>
            <td><select data-action="person-edit" data-id="${x.id}" data-field="role">${options(ROLES, x.role)}</select></td>
            <td><input type="email" value="${esc(x.email || "")}" data-action="person-edit" data-id="${x.id}" data-field="email"></td>
            <td><button class="btn sm danger" data-action="person-del" data-id="${x.id}">Remove</button></td></tr>`).join("")}
        </tbody></table></div>` : `<div class="empty">No team members yet.</div>`}
        <form class="row" data-form="person-add" style="margin-top:.8rem">
          <input type="text" name="name" placeholder="Full name" required style="max-width:240px">
          <select name="role" style="max-width:160px">${options(ROLES, disc ? "DCP" : "Consultant")}</select>
          <input type="email" name="email" placeholder="Email (optional)" style="max-width:240px">
          <button class="btn primary" type="submit">Add member</button>
        </form>
        <p class="hint">DCP = Discovery Consultant Program member.</p>
      </div>

      <div class="card">
        <h3>Client deliverables (${deliv.length})</h3>
        ${deliv.length ? `<div class="table-wrap"><table><thead><tr><th>Deliverable</th><th>Owner(s)</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>
          ${deliv.map((d) => `<tr>
            <td><input type="text" value="${esc(d.title)}" data-action="deliv-edit" data-id="${d.id}" data-field="title"></td>
            <td><input type="text" value="${esc(d.owners || "")}" data-action="deliv-edit" data-id="${d.id}" data-field="owners" placeholder="Names"></td>
            <td><input type="date" value="${esc(d.due || "")}" data-action="deliv-edit" data-id="${d.id}" data-field="due"></td>
            <td><select data-action="deliv-edit" data-id="${d.id}" data-field="status">${options(DELIV_STATUS, d.status || "Not started")}</select></td>
            <td><button class="btn sm danger" data-action="deliv-del" data-id="${d.id}">Remove</button></td></tr>`).join("")}
        </tbody></table></div>` : `<div class="empty">No deliverables yet.</div>`}
        <form class="row" data-form="deliv-add" style="margin-top:.8rem">
          <input type="text" name="title" placeholder="Deliverable" required style="max-width:320px">
          <select name="owners" style="max-width:200px">${options(nameOpts, "")}</select>
          <input type="date" name="due" style="max-width:170px">
          <button class="btn primary" type="submit">Add deliverable</button>
        </form>
      </div>
      ${c.admin ? adminTeamTools(c) : ""}
    </div>`;
  }

  function adminTeamTools(c) {
    const t = state.boot.teams.find((x) => x.id === c.id) || {};
    return `<div class="card"><h3>CD tools</h3>
      <p class="muted small">Team is ${t.claimed ? "set up with a PIN" : "not set up yet"}.</p>
      <form class="row" data-form="reset-pin"><input type="password" name="pin" inputmode="numeric" placeholder="New PIN (4–8 digits)" style="max-width:220px"><button class="btn" type="submit">Set new PIN</button>
      <button class="btn" type="button" data-action="unclaim">Remove PIN (let a PL set up again)</button>
      <button class="btn danger" type="button" data-action="clear-team">Erase all team data</button></form>
    </div>`;
  }

  // ----- sprints -----
  function tabSprints(c) {
    const sprints = sec(c, "sprints", []);
    const people = roster(c);
    const ownerOpts = [{ value: "", label: "Owner…" }].concat(people.map((x) => ({ value: x.name, label: x.name })), [{ value: "Whole team", label: "Whole team" }]);
    const sorted = sprints.slice().sort((a, b) => (b.start || "").localeCompare(a.start || ""));
    return `<div class="stack">
      <form class="card" data-form="sprint-add">
        <h3>New sprint</h3>
        <div class="grid g4">
          <div class="field"><label>Name</label><input type="text" name="name" value="Sprint ${sprints.length + 1}" required></div>
          <div class="field"><label>Start</label><input type="date" name="start" value="${todayISO()}" required></div>
          <div class="field"><label>End</label><input type="date" name="end"></div>
          <div class="field"><label>Sprint focus</label><input type="text" name="focus" placeholder="e.g. Research & client discovery"></div>
        </div>
        <button class="btn primary" type="submit">Create sprint</button>
      </form>
      ${sorted.length ? sorted.map((s) => {
        const goals = s.goals || [];
        const done = goals.filter((g) => g.status === "Done").length;
        return `<div class="card">
          <div class="row between">
            <div><h3>${esc(s.name)} <span class="muted small">${fmtDate(s.start)} – ${fmtDate(s.end)}</span></h3>${s.focus ? `<div class="muted">${esc(s.focus)}</div>` : ""}</div>
            <div class="row"><span class="pill ${goals.length && done === goals.length ? "good" : ""}">${done}/${goals.length} done</span><button class="btn sm danger" data-action="sprint-del" data-id="${s.id}">Delete sprint</button></div>
          </div>
          <div class="bar"><span style="width:${goals.length ? Math.round((done / goals.length) * 100) : 0}%"></span></div>
          ${goals.length ? `<div class="table-wrap" style="margin-top:.6rem"><table><thead><tr><th>Goal</th><th>Owner</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>
            ${goals.map((g) => `<tr>
              <td>${esc(g.text)}</td><td>${esc(g.owner || "—")}</td><td>${fmtDate(g.due)}</td>
              <td><select data-action="goal-status" data-sprint="${s.id}" data-id="${g.id}">${options(GOAL_STATUS, g.status || "Not started")}</select></td>
              <td><button class="btn sm ghost danger" data-action="goal-del" data-sprint="${s.id}" data-id="${g.id}">✕</button></td></tr>`).join("")}
          </tbody></table></div>` : `<p class="muted">No goals yet.</p>`}
          <form class="row" data-form="goal-add" data-sprint="${s.id}" style="margin-top:.6rem">
            <input type="text" name="text" placeholder="Add a goal" required style="max-width:360px">
            <select name="owner" style="max-width:180px">${options(ownerOpts, "")}</select>
            <input type="date" name="due" value="${esc(s.end || "")}" style="max-width:170px">
            <button class="btn" type="submit">Add goal</button>
          </form>
          <form data-form="sprint-retro" data-sprint="${s.id}" style="margin-top:.8rem">
            <label>Sprint retro (what went well, what to change)</label>
            <textarea name="retro">${esc(s.retro || "")}</textarea>
            <button class="btn sm" type="submit" style="margin-top:.4rem">Save retro</button>
          </form>
        </div>`;
      }).join("") : `<div class="empty">No sprints yet. Create your first one above.</div>`}
    </div>`;
  }

  // ----- weekly check-ins -----
  function checkinForm(c, existing) {
    const people = roster(c);
    const e = existing || { date: todayISO(), ratings: {} };
    const date = e.date || todayISO();
    return `<form class="card" data-form="checkin" data-id="${esc(e.id || "")}">
      <div class="row between"><h3>${existing ? "Edit check-in" : "New weekly check-in"}</h3><button class="btn ghost sm" type="button" data-action="checkin-cancel">Cancel</button></div>
      <div class="grid g4">
        <div class="field"><label>Date</label><input type="date" name="date" value="${esc(date)}" required data-action="checkin-date"></div>
        <div class="field"><label>Week #</label><input type="number" min="1" max="20" name="week" value="${esc(e.week || weekOf(date) || "")}"></div>
        <div class="field"><label>Overall status</label><select name="status" required>${options(STATUS, e.status, "Choose…")}</select></div>
        <div class="field"><label>Met with CD</label><input type="text" name="cd" value="${esc(e.cd || "")}" placeholder="Which CD?"></div>
        <div class="field"><label>Team meeting held?</label><select name="teamMet">${options(["Yes", "No", "Rescheduled"], e.teamMet || "Yes")}</select></div>
        <div class="field"><label>Client meeting held?</label><select name="clientMet">${options(["Yes", "No", "Not scheduled this week"], e.clientMet || "Yes")}</select></div>
      </div>
      <div class="grid g3">
        <div class="field"><label>Consultants</label><textarea name="consultants" placeholder="Engagement, who's doing well, who needs support">${esc(e.consultants || "")}</textarea></div>
        <div class="field"><label>Client</label><textarea name="client" placeholder="Meetings, responsiveness, feedback">${esc(e.client || "")}</textarea></div>
        <div class="field"><label>Deliverables</label><textarea name="deliverables" placeholder="Progress against timeline">${esc(e.deliverables || "")}</textarea></div>
      </div>
      <div class="grid g2">
        <div class="field"><label>Blockers / help needed from CDs</label><textarea name="blockers">${esc(e.blockers || "")}</textarea></div>
        <div class="field"><label>Goals for next week</label><textarea name="nextWeek">${esc(e.nextWeek || "")}</textarea></div>
      </div>
      ${people.length ? `<h4>Consultant ratings this week <span class="muted small">(5 = outstanding, 3 = misses expectations, 1 = serious issue)</span></h4>
      <div class="table-wrap"><table><thead><tr><th>Consultant</th>${WEEKLY_RATINGS.map(([, l]) => `<th>${l}</th>`).join("")}<th>Note</th></tr></thead><tbody>
        ${people.map((x) => { const r = (e.ratings || {})[x.id] || {}; return `<tr><td><b>${esc(x.name)}</b><div class="muted small">${esc(x.role)}</div></td>
          ${WEEKLY_RATINGS.map(([k]) => `<td>${choice(`r.${x.id}.${k}`, r[k])}</td>`).join("")}
          <td><input type="text" name="r.${x.id}.note" value="${esc(r.note || "")}" placeholder="2–3 sentences"></td></tr>`; }).join("")}
      </tbody></table></div>` : `<p class="hint">Add team members on the Team tab to rate them here.</p>`}
      <div class="field" style="margin-top:.8rem"><label>Other notes</label><textarea name="notes">${esc(e.notes || "")}</textarea></div>
      <button class="btn primary" type="submit">${existing ? "Save changes" : "Submit check-in"}</button>
    </form>`;
  }

  function checkinBody(c, ck) {
    const people = roster(c);
    const ratings = Object.entries(ck.ratings || {}).filter(([, r]) => r && (r.wq || r.comm || r.part || r.note));
    const nameOf = (id) => (people.find((x) => x.id === id) || {}).name || "Former member";
    return `<dl class="qa">
        ${[["Consultants", ck.consultants], ["Client", ck.client], ["Deliverables", ck.deliverables], ["Blockers / help needed", ck.blockers], ["Goals for next week", ck.nextWeek], ["Notes", ck.notes]]
          .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}
      </dl>
      ${ratings.length ? `<div class="table-wrap" style="margin-top:.6rem"><table><thead><tr><th>Consultant</th>${WEEKLY_RATINGS.map(([, l]) => `<th class="num">${l}</th>`).join("")}<th>Note</th></tr></thead><tbody>
        ${ratings.map(([id, r]) => `<tr><td>${esc(nameOf(id))}</td>${WEEKLY_RATINGS.map(([k]) => `<td class="num">${r[k] ? ratePill(+r[k]) : "—"}</td>`).join("")}<td>${esc(r.note || "")}</td></tr>`).join("")}
      </tbody></table></div>` : ""}`;
  }

  function tabCheckins(c) {
    const list = sec(c, "checkins", []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const editing = state.ui.checkinEdit;
    const formOpen = state.ui.checkinNew || editing;
    return `<div class="stack">
      ${formOpen ? checkinForm(c, editing ? list.find((x) => x.id === editing) : null) : `<div class="row"><button class="btn primary" data-action="checkin-new">+ New weekly check-in</button>${weeksSoFar() ? `<span class="muted small">This is week ${weeksSoFar()} of the cycle.</span>` : ""}</div>`}
      ${list.length ? list.map((ck) => `<div class="card">
        <div class="row between">
          <div class="row"><h3 style="margin:0">Week ${esc(ck.week || weekOf(ck.date) || "?")}</h3><span class="muted">${fmtDate(ck.date)}</span>${statusPill(ck.status)}
            <span class="pill">Team mtg: ${esc(ck.teamMet || "—")}</span><span class="pill">Client mtg: ${esc(ck.clientMet || "—")}</span>${ck.cd ? `<span class="pill brand">CD: ${esc(ck.cd)}</span>` : ""}</div>
          <div class="row"><button class="btn sm" data-action="checkin-edit" data-id="${ck.id}">Edit</button><button class="btn sm danger" data-action="checkin-del" data-id="${ck.id}">Delete</button></div>
        </div>
        ${checkinBody(c, ck)}
        <div class="entry" style="margin-top:.7rem">
          <div class="slot-label">CD note</div>
          ${c.admin ? `<form data-form="cdnote" data-id="${ck.id}"><textarea name="cdNote" placeholder="Feedback or follow-ups for the PL (visible to them)">${esc(ck.cdNote || "")}</textarea><button class="btn sm" type="submit" style="margin-top:.4rem">Save CD note</button></form>`
            : `<div class="body">${ck.cdNote ? esc(ck.cdNote) : `<span class="muted">No note from the CDs yet.</span>`}</div>`}
        </div>
      </div>`).join("") : `<div class="empty">No check-ins yet.</div>`}
    </div>`;
  }

  // ----- attendance -----
  function tabAttendance(c) {
    const sessions = sec(c, "attendance", []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const people = roster(c);
    const st = attendanceStats(sessions, people);
    return `<div class="stack">
      <form class="card" data-form="session-add">
        <h3>Add a session</h3>
        <div class="grid g4">
          <div class="field"><label>Date</label><input type="date" name="date" value="${todayISO()}" required></div>
          <div class="field"><label>Type</label><select name="type">${options(SESSION_TYPES, "Team meeting")}</select></div>
          <div class="field"><label>Title <span class="muted">(optional)</span></label><input type="text" name="title" placeholder="e.g. Week 3 team meeting"></div>
          <div class="field"><label>&nbsp;</label><label class="small" style="font-weight:500"><input type="checkbox" name="allPresent" checked> Mark everyone present to start</label></div>
        </div>
        <button class="btn primary" type="submit">Add session</button>
      </form>
      <div class="card">
        <div class="row between"><h3>Attendance</h3><div class="row small">${Object.entries(MARK_LABEL).map(([k, l]) => `<span><button class="mark ${k}" tabindex="-1" type="button">${k}</button> ${l}</span>`).join("")}</div></div>
        <p class="hint">Click a cell to cycle Present → Late → Excused → Absent → blank. Changes save automatically. Excused absences don't count against the rate.</p>
        ${!people.length ? `<div class="empty">Add team members on the Team tab first.</div>` : !sessions.length ? `<div class="empty">No sessions yet.</div>` :
        `<div class="table-wrap"><table><thead><tr><th>Member</th><th class="num">Rate</th>${sessions.map((s) => `<th class="num" title="${esc(s.title || s.type)}">${fmtDate(s.date).replace(/, \d{4}$/, "")}<div class="small" style="text-transform:none;font-weight:500">${esc(s.type.replace(" meeting", ""))}</div><button class="btn sm ghost danger" data-action="session-del" data-id="${s.id}" title="Delete session">✕</button></th>`).join("")}</tr></thead><tbody>
          ${st.people.map((x) => `<tr><td><b>${esc(x.name)}</b><div class="muted small">${esc(x.role)} · P${x.counts.P} L${x.counts.L} E${x.counts.E} A${x.counts.A}</div></td><td class="num">${pctPill(x.rate)}</td>
            ${sessions.map((s) => { const m = (s.marks || {})[x.id] || ""; return `<td class="num"><button class="mark ${m}" data-action="mark" data-session="${s.id}" data-person="${x.id}" title="${esc(MARK_LABEL[m] || "Not marked")}">${m || "·"}</button></td>`; }).join("")}</tr>`).join("")}
        </tbody></table></div>`}
        <p style="margin-top:.6rem"><b>Team attendance rate:</b> ${pctPill(st.rate)}</p>
      </div>
    </div>`;
  }

  // ----- mid-cycle -----
  function tabMidcycle(c) {
    const mc = sec(c, "midcycle", { people: {}, team: {} });
    const people = roster(c);
    return `<form class="stack" data-form="midcycle">
      <div class="card">
        <div class="row between"><h3>Mid-cycle consultant benchmarks</h3>${mc.submittedAt ? `<span class="pill good">Submitted ${esc(fmtWhen(mc.submittedAt))}</span>` : `<span class="pill warn">Not submitted</span>`}</div>
        <p class="muted small">Scale: 1 = no invitation back, 3 = bare minimum, 5 = outstanding consultant. "Contributes to deliverables" and "Timely assignment completion" are N/A for DCPs.</p>
      </div>
      ${people.length ? people.map((x) => {
        const r = (mc.people || {})[x.id] || {};
        const isDcp = x.role === "DCP";
        return `<div class="card"><div class="row between"><h3>${esc(x.name)}</h3><span class="pill">${esc(x.role)}</span></div>
          <div class="table-wrap"><table><tbody>
            ${MID_CRITERIA.map(([k, l, g]) => `<tr><td style="width:45%"><b>${l}</b><div class="muted small">${g}</div></td><td>${isDcp && DCP_NA.includes(k) ? `<span class="pill">N/A</span>` : choice(`m.${x.id}.${k}`, r[k])}</td></tr>`).join("")}
          </tbody></table></div>
          <div class="field" style="margin-top:.6rem"><label>Comments</label><textarea name="m.${x.id}.comments">${esc(r.comments || "")}</textarea></div>
        </div>`;
      }).join("") : `<div class="empty">Add team members on the Team tab first.</div>`}
      <div class="card"><h3>Team pulse</h3>
        ${MID_TEAM.map(([k, l]) => `<div class="row between" style="margin-bottom:.6rem"><span>${l}</span>${choice(`t.${k}`, (mc.team || {})[k])}</div>`).join("")}
        <div class="grid g3">
          <div class="field"><label>Wins so far</label><textarea name="t.wins">${esc((mc.team || {}).wins || "")}</textarea></div>
          <div class="field"><label>Concerns</label><textarea name="t.concerns">${esc((mc.team || {}).concerns || "")}</textarea></div>
          <div class="field"><label>Support needed from CDs</label><textarea name="t.support">${esc((mc.team || {}).support || "")}</textarea></div>
        </div>
      </div>
      <div class="row"><button class="btn" type="submit" name="_mode" value="draft">Save draft</button><button class="btn primary" type="submit" name="_mode" value="submit">${mc.submittedAt ? "Re-submit" : "Submit mid-cycle"}</button></div>
    </form>`;
  }

  // ----- final presentation -----
  function tabFinal(c) {
    const f = sec(c, "final", {});
    const p = profileOf(c.sections);
    const people = p.consultants || [];
    const deliv = p.deliverables || [];
    const scores = f.scores || {};
    const myScore = c.admin ? scores[state.admin.name] || {} : null;
    const finalDate = state.boot.settings.finalDate;
    return `<div class="stack">
      <form class="card" data-form="final">
        <div class="row between"><h3>Final presentation</h3>${statusPill(f.status || "Not started")}</div>
        ${finalDate ? `<p class="muted small">Final presentations are scheduled for ${fmtDate(finalDate)}.</p>` : ""}
        <div class="grid g4">
          <div class="field"><label>Status</label><select name="status">${options(FINAL_STATUS, f.status || "Not started")}</select></div>
          <div class="field"><label>Date</label><input type="date" name="date" value="${esc(f.date || finalDate || "")}"></div>
          <div class="field"><label>Time</label><input type="time" name="time" value="${esc(f.time || "")}"></div>
          <div class="field"><label>Location / link</label><input type="text" name="location" value="${esc(f.location || "")}"></div>
          <div class="field"><label>Dry-run date</label><input type="date" name="rehearsal" value="${esc(f.rehearsal || "")}"></div>
          <div class="field"><label>Client attending?</label><select name="clientAttending">${options(["Unknown", "Yes", "No"], f.clientAttending || "Unknown")}</select></div>
          <div class="field" style="grid-column: span 2"><label>Deck link</label><input type="url" name="deckLink" value="${esc(f.deckLink || "")}" placeholder="https://"></div>
        </div>
        <div class="grid g2">
          <div class="field"><label>Presenters</label>${people.length ? people.map((x) => `<label class="small" style="font-weight:500"><input type="checkbox" name="presenters[]" value="${x.id}" ${(f.presenters || []).includes(x.id) ? "checked" : ""}> ${esc(x.name)}</label>`).join("") : `<div class="hint">Add team members first.</div>`}</div>
          <div class="field"><label>Deliverables covered</label>${deliv.length ? deliv.map((d) => `<label class="small" style="font-weight:500"><input type="checkbox" name="covered[]" value="${d.id}" ${(f.covered || []).includes(d.id) ? "checked" : ""}> ${esc(d.title)} ${statusPill(d.status || "Not started")}</label>`).join("") : `<div class="hint">List deliverables on the Team tab.</div>`}</div>
        </div>
        <div class="grid g2">
          <div class="field"><label>Client feedback</label><textarea name="clientFeedback">${esc(f.clientFeedback || "")}</textarea></div>
          <div class="field"><label>PL reflection</label><textarea name="reflection" placeholder="What went well, what you'd change next cycle">${esc(f.reflection || "")}</textarea></div>
        </div>
        <button class="btn primary" type="submit">Save</button>
      </form>
      <div class="card">
        <h3>CD scores</h3>
        ${Object.keys(scores).length ? `<div class="table-wrap"><table><thead><tr><th>CD</th>${FINAL_RUBRIC.map(([, l]) => `<th class="num">${l}</th>`).join("")}<th class="num">Avg</th><th>Comments</th></tr></thead><tbody>
          ${Object.entries(scores).map(([cd, s]) => `<tr><td>${esc(cd)}</td>${FINAL_RUBRIC.map(([k]) => `<td class="num">${s[k] ? esc(s[k]) : "—"}</td>`).join("")}<td class="num">${ratePill(avg(FINAL_RUBRIC.map(([k]) => s[k])))}</td><td>${esc(s.comments || "")}</td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">No CD scores yet.</p>`}
        ${c.admin ? `<form data-form="final-score" style="margin-top:1rem"><h4>Your score (${esc(state.admin.name)})</h4>
          ${FINAL_RUBRIC.map(([k, l]) => `<div class="row between" style="margin-bottom:.5rem"><span>${l}</span>${choice(`s.${k}`, myScore[k])}</div>`).join("")}
          <div class="field"><label>Comments</label><textarea name="s.comments">${esc(myScore.comments || "")}</textarea></div>
          <button class="btn primary" type="submit">Save my score</button></form>` : ""}
      </div>
    </div>`;
  }

  // ----- CD feedback -----
  function tabCdNotes(c) {
    const notes = sec(c, "cdNotes", []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    return `<div class="stack">
      ${c.admin ? `<form class="card" data-form="cdnote-add"><h3>Add feedback for this team</h3>
        <div class="grid g4"><div class="field"><label>Date</label><input type="date" name="date" value="${todayISO()}"></div></div>
        <div class="field"><label>Feedback / action items</label><textarea name="text" required></textarea></div>
        <label class="small" style="font-weight:500"><input type="checkbox" name="followUp"> Needs follow-up</label>
        <button class="btn primary" type="submit" style="margin-top:.5rem">Add</button></form>` : `<p class="muted">Feedback and action items from the Consulting Directors.</p>`}
      ${notes.length ? notes.map((n) => `<div class="card"><div class="row between"><div class="row"><b>${esc(n.by || "CD")}</b><span class="muted">${fmtDate(n.date)}</span>${n.followUp ? (n.resolved ? `<span class="pill good">Resolved</span>` : `<span class="pill warn">Follow-up</span>`) : ""}</div>
        ${c.admin ? `<div class="row">${n.followUp ? `<button class="btn sm" data-action="cdnote-toggle" data-id="${n.id}">${n.resolved ? "Reopen" : "Mark resolved"}</button>` : ""}<button class="btn sm danger" data-action="cdnote-del" data-id="${n.id}">Delete</button></div>` : ""}</div>
        <div class="body" style="white-space:pre-wrap;margin-top:.4rem">${esc(n.text)}</div></div>`).join("") : `<div class="empty">No feedback yet.</div>`}
    </div>`;
  }

  // ---------- admin views ----------
  const ADMIN_TABS = [["teams", "All teams"], ["checkins", "Check-ins"], ["attendance", "Attendance"], ["midcycle", "Mid-cycle"], ["finals", "Final presentations"], ["settings", "Settings & export"]];

  function adminView() {
    const teams = state.admin.data.teams;
    const H = teams.map((t) => ({ t, h: health(t.id, t.sections) }));
    const body = { teams: adminTeams, checkins: adminCheckins, attendance: adminAttendance, midcycle: adminMidcycle, finals: adminFinals, settings: adminSettings }[state.adminTab] || adminTeams;
    const setUp = teams.filter((t) => t.claimed).length;
    const flagged = H.filter((x) => x.t.claimed && x.h.flags.length).length;
    const wk = weeksSoFar();
    const thisWeek = wk ? H.filter((x) => x.h.last && weekOf(x.h.last.date) >= wk).length : null;
    return `<div class="row between"><div><h1>CD overview</h1><div class="muted">${esc(state.boot.settings.cycleName || "")}${wk ? ` · Week ${wk}` : ""}</div></div></div>
      <div class="grid g4" style="margin-top:1rem">
        <div class="card stat"><div class="v">${setUp}/10</div><div class="l">Teams set up</div></div>
        <div class="card stat"><div class="v">${thisWeek == null ? "—" : thisWeek + "/10"}</div><div class="l">${wk ? `Checked in for week ${wk}` : "Set the cycle start date in Settings to track weeks"}</div></div>
        <div class="card stat"><div class="v">${pct(avg(H.map((x) => x.h.att.rate).filter((r) => r != null)))}</div><div class="l">Avg team attendance</div></div>
        <div class="card stat"><div class="v ${flagged ? "flag" : ""}">${flagged}</div><div class="l">Teams with flags</div></div>
      </div>
      <nav class="tabs">${ADMIN_TABS.map(([k, l]) => `<button class="tab ${state.adminTab === k ? "active" : ""}" data-action="admin-tab" data-tab="${k}">${l}</button>`).join("")}</nav>
      ${body(H)}`;
  }

  function adminTeams(H) {
    const group = (disc) => H.filter((x) => slotOf(x.t.id).discovery === disc).map(({ t, h }) => `
      <div class="card team-card" data-action="open-team" data-id="${t.id}">
        <div class="row between"><span class="slot-label">${esc(slotOf(t.id).slot)}</span>${t.claimed ? (h.last ? statusPill(h.last.status) : `<span class="pill">No check-ins</span>`) : `<span class="pill">Not set up</span>`}</div>
        <h3 style="margin-top:.3rem">${esc(teamTitle(t.id, h.p))}</h3>
        <div class="muted small">${h.p.client ? esc(h.p.client) + " · " : ""}PL: ${esc((h.p.pls || []).join(", ") || "—")}</div>
        <div class="kv">
          <span>Last check-in</span><span>${h.last ? fmtDate(h.last.date) : "—"}</span>
          <span>Sprint goals</span><span>${h.goals ? `${h.goalsDone}/${h.goals}` : "—"}</span>
          <span>Deliverables</span><span>${h.deliv ? `${h.delivDone}/${h.deliv}` : "—"}</span>
          <span>Attendance</span><span>${pctPill(h.att.rate)}</span>
          <span>Mid-cycle</span><span>${h.mcSubmitted ? `<span class="pill good">Submitted</span>` : h.people.length ? `${h.mcDone}/${h.people.length}` : "—"}</span>
          <span>Final</span><span>${statusPill(h.final.status || "Not started")}</span>
        </div>
        ${t.claimed && h.flags.length ? `<ul class="small" style="margin:.6rem 0 0;padding-left:1.1rem">${h.flags.slice(0, 3).map((f) => `<li class="flag">${esc(f)}</li>`).join("")}${h.flags.length > 3 ? `<li class="muted">+${h.flags.length - 3} more</li>` : ""}</ul>` : ""}
      </div>`).join("");
    return `<h3>Project teams</h3><div class="grid gauto">${group(false)}</div>
      <h3 style="margin-top:1.4rem">Discovery Consultant teams</h3><div class="grid gauto">${group(true)}</div>`;
  }

  function adminCheckins(H) {
    const all = H.flatMap(({ t, h }) => h.checkins.map((ck) => ({ t, h, ck, wk: +(ck.week || weekOf(ck.date)) || 0 })));
    const maxWk = Math.max(weeksSoFar() || 0, ...all.map((x) => x.wk), 1);
    const weeks = Array.from({ length: maxWk }, (_, i) => i + 1);
    const feed = all.slice().sort((a, b) => (b.ck.date || "").localeCompare(a.ck.date || "")).slice(0, 30);
    return `<div class="stack">
      <div class="card"><h3>Check-in grid</h3><p class="hint">Each cell is a team's status for that week. Click a team to open it.</p>
        <div class="table-wrap"><table><thead><tr><th>Team</th>${weeks.map((w) => `<th class="num">W${w}</th>`).join("")}</tr></thead><tbody>
          ${H.map(({ t, h }) => `<tr><td><a href="#" data-action="open-team" data-id="${t.id}" data-tab="checkins">${esc(teamTitle(t.id, h.p))}</a></td>
            ${weeks.map((w) => { const ck = all.find((x) => x.t.id === t.id && x.wk === w); return `<td class="num">${ck ? `<span class="pill ${{ "On track": "good", "At risk": "warn", "Off track": "bad" }[ck.ck.status] || ""}" title="${esc(ck.ck.status || "Submitted")}">${{ "On track": "✓", "At risk": "!", "Off track": "✕" }[ck.ck.status] || "•"}</span>` : `<span class="muted">·</span>`}</td>`; }).join("")}</tr>`).join("")}
        </tbody></table></div><p class="hint"><span class="pill good">✓</span> on track &nbsp; <span class="pill warn">!</span> at risk &nbsp; <span class="pill bad">✕</span> off track &nbsp; · no check-in</p></div>
      <div class="card"><h3>Latest check-ins</h3>
        ${feed.length ? feed.map(({ t, h, ck, wk }) => `<div class="entry"><div class="row between"><div class="row"><b><a href="#" data-action="open-team" data-id="${t.id}" data-tab="checkins">${esc(teamTitle(t.id, h.p))}</a></b><span class="muted">Week ${wk || "?"} · ${fmtDate(ck.date)}</span>${statusPill(ck.status)}</div></div>
          ${checkinBody({ sections: t.sections }, ck)}${ck.cdNote ? `<div class="hint"><b>CD note:</b> ${esc(ck.cdNote)}</div>` : ""}</div>`).join("") : `<div class="empty">No check-ins submitted yet.</div>`}
      </div></div>`;
  }

  function adminAttendance(H) {
    const low = H.flatMap(({ t, h }) => h.att.people.filter((x) => x.rate != null && x.rate < 0.8).map((x) => ({ t, h, x }))).sort((a, b) => a.x.rate - b.x.rate);
    return `<div class="stack">
      <div class="card"><h3>By team</h3><div class="table-wrap"><table><thead><tr><th>Team</th><th class="num">Sessions</th><th class="num">Members</th><th class="num">Rate</th><th class="num">Absences</th><th class="num">Lates</th></tr></thead><tbody>
        ${H.map(({ t, h }) => `<tr><td><a href="#" data-action="open-team" data-id="${t.id}" data-tab="attendance">${esc(teamTitle(t.id, h.p))}</a></td><td class="num">${h.att.sessions}</td><td class="num">${h.people.length}</td><td class="num">${pctPill(h.att.rate)}</td>
          <td class="num">${h.att.people.reduce((a, x) => a + x.counts.A, 0)}</td><td class="num">${h.att.people.reduce((a, x) => a + x.counts.L, 0)}</td></tr>`).join("")}
      </tbody></table></div></div>
      <div class="card"><h3>Members below 80%</h3>${low.length ? `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Team</th><th class="num">Rate</th><th class="num">P</th><th class="num">L</th><th class="num">E</th><th class="num">A</th></tr></thead><tbody>
        ${low.map(({ t, h, x }) => `<tr><td>${esc(x.name)} <span class="muted small">${esc(x.role)}</span></td><td>${esc(teamTitle(t.id, h.p))}</td><td class="num">${pctPill(x.rate)}</td><td class="num">${x.counts.P}</td><td class="num">${x.counts.L}</td><td class="num">${x.counts.E}</td><td class="num">${x.counts.A}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Nobody below 80%.</p>`}</div></div>`;
  }

  function adminMidcycle(H) {
    const rows = H.flatMap(({ t, h }) => h.people.map((x) => {
      const r = ((t.sections.midcycle || {}).people || {})[x.id] || {};
      const keys = MID_CRITERIA.map(([k]) => k).filter((k) => !(x.role === "DCP" && DCP_NA.includes(k)));
      return { t, h, x, r, a: avg(keys.map((k) => r[k])) };
    }));
    return `<div class="stack">
      <div class="card"><h3>Team pulse</h3><div class="table-wrap"><table><thead><tr><th>Team</th><th>Status</th>${["On track", "Client comms", "Team comms"].map((l) => `<th class="num">${l}</th>`).join("")}<th>Concerns</th><th>Support needed</th></tr></thead><tbody>
        ${H.map(({ t, h }) => { const m = t.sections.midcycle || {}; const tm = m.team || {}; return `<tr><td><a href="#" data-action="open-team" data-id="${t.id}" data-tab="midcycle">${esc(teamTitle(t.id, h.p))}</a></td><td>${m.submittedAt ? `<span class="pill good">Submitted</span>` : `<span class="pill warn">Pending</span>`}</td>
          ${MID_TEAM.map(([k]) => `<td class="num">${tm[k] ? ratePill(+tm[k]) : "—"}</td>`).join("")}<td class="small">${esc(tm.concerns || "")}</td><td class="small">${esc(tm.support || "")}</td></tr>`; }).join("")}
      </tbody></table></div></div>
      <div class="card"><h3>All consultants</h3><p class="hint">Sorted lowest average first so you can see who needs attention.</p>
        <div class="table-wrap"><table><thead><tr><th>Name</th><th>Team</th>${MID_CRITERIA.map(([k, l]) => `<th class="num" title="${esc(l)}">${esc({ overall: "Overall", slack: "Slack", speaks: "Speaks up", contributes: "Contributes", insights: "Insights", timely: "Timely", reliable: "Reliable" }[k])}</th>`).join("")}<th class="num">Avg</th><th>Comments</th></tr></thead><tbody>
          ${rows.sort((a, b) => (a.a == null ? 99 : a.a) - (b.a == null ? 99 : b.a)).map(({ t, h, x, r, a }) => `<tr><td>${esc(x.name)} <span class="muted small">${esc(x.role)}</span></td><td>${esc(teamTitle(t.id, h.p))}</td>
            ${MID_CRITERIA.map(([k]) => `<td class="num">${x.role === "DCP" && DCP_NA.includes(k) ? `<span class="muted">N/A</span>` : r[k] ? esc(r[k]) : "—"}</td>`).join("")}<td class="num">${ratePill(a)}</td><td class="small">${esc(r.comments || "")}</td></tr>`).join("") || `<tr><td colspan="11" class="muted">No consultants added yet.</td></tr>`}
        </tbody></table></div></div></div>`;
  }

  function adminFinals(H) {
    const rows = H.slice().sort((a, b) => ((a.h.final.date || "9") + (a.h.final.time || "")).localeCompare((b.h.final.date || "9") + (b.h.final.time || "")));
    return `<div class="card"><h3>Final presentation schedule</h3><div class="table-wrap"><table><thead><tr><th>Team</th><th>Date</th><th>Time</th><th>Location</th><th>Status</th><th>Dry run</th><th>Deck</th><th class="num">CD avg</th><th class="num">My score</th></tr></thead><tbody>
      ${rows.map(({ t, h }) => { const f = h.final; const mine = (f.scores || {})[state.admin.name]; return `<tr><td><a href="#" data-action="open-team" data-id="${t.id}" data-tab="final">${esc(teamTitle(t.id, h.p))}</a></td><td>${fmtDate(f.date)}</td><td>${esc(f.time || "—")}</td><td>${esc(f.location || "—")}</td><td>${statusPill(f.status || "Not started")}</td><td>${fmtDate(f.rehearsal)}</td>
        <td>${f.deckLink && /^https?:\/\//i.test(f.deckLink) ? `<a href="${esc(f.deckLink)}" target="_blank" rel="noopener">Open</a>` : "—"}</td><td class="num">${ratePill(h.finalAvg)} <span class="muted small">${h.finalScores.length ? `(${h.finalScores.length})` : ""}</span></td><td class="num">${mine ? "✓" : `<a href="#" data-action="open-team" data-id="${t.id}" data-tab="final">Score</a>`}</td></tr>`; }).join("")}
    </tbody></table></div></div>`;
  }

  function adminSettings() {
    const s = state.boot.settings;
    return `<div class="stack">
      <form class="card" data-form="settings"><h3>Cycle settings</h3>
        <div class="grid g3">
          <div class="field"><label>Cycle name</label><input type="text" name="cycleName" value="${esc(s.cycleName || "")}"></div>
          <div class="field"><label>Cycle start (week 1)</label><input type="date" name="cycleStart" value="${esc(s.cycleStart || "")}"><div class="hint">Used to number weeks and flag missing check-ins.</div></div>
          <div class="field"><label>Final presentations date</label><input type="date" name="finalDate" value="${esc(s.finalDate || "")}"></div>
        </div>
        <button class="btn primary" type="submit">Save settings</button>
      </form>
      <div class="card"><h3>Export</h3><p class="muted">Download everything for records or to archive the cycle before starting a new one.</p>
        <div class="row"><button class="btn" data-action="export-csv" data-kind="checkins">Check-ins CSV</button><button class="btn" data-action="export-csv" data-kind="attendance">Attendance CSV</button>
        <button class="btn" data-action="export-csv" data-kind="midcycle">Mid-cycle CSV</button><button class="btn" data-action="export-csv" data-kind="sprints">Sprint goals CSV</button>
        <button class="btn" data-action="export-csv" data-kind="finals">Finals CSV</button><button class="btn" data-action="export-json">Full backup (JSON)</button></div></div>
      <div class="card"><h3>Team access</h3><p class="muted small">Open a team and use CD tools on its Team & Deliverables tab to reset a PIN or clear its data for a new cycle.</p>
        <table><tbody>${state.admin.data.teams.map((t) => `<tr><td>${esc(slotOf(t.id).slot)}</td><td>${esc(teamTitle(t.id, profileOf(t.sections)))}</td><td>${t.claimed ? `<span class="pill good">Set up</span>` : `<span class="pill">Not set up</span>`}</td><td><a href="#" data-action="open-team" data-id="${t.id}" data-tab="team">Manage</a></td></tr>`).join("")}</tbody></table></div>
    </div>`;
  }

  // ---------- export ----------
  function download(name, text, type) {
    const blob = new Blob([text], { type: type || "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const csvCell = (v) => { let s = String(v == null ? "" : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\n");
  function exportCsv(kind) {
    const teams = state.admin.data.teams;
    const rows = [];
    const nm = (t) => teamTitle(t.id, profileOf(t.sections));
    const people = (t) => Object.fromEntries((profileOf(t.sections).consultants || []).map((x) => [x.id, x]));
    if (kind === "checkins") {
      rows.push(["Team", "Client", "Week", "Date", "Status", "Met with CD", "Team meeting", "Client meeting", "Consultants", "Client update", "Deliverables", "Blockers", "Next week", "Notes", "CD note", "Ratings"]);
      teams.forEach((t) => (t.sections.checkins || []).forEach((c) => rows.push([nm(t), profileOf(t.sections).client, c.week || weekOf(c.date), c.date, c.status, c.cd, c.teamMet, c.clientMet, c.consultants, c.client, c.deliverables, c.blockers, c.nextWeek, c.notes, c.cdNote,
        Object.entries(c.ratings || {}).map(([id, r]) => `${(people(t)[id] || {}).name || id}: WQ ${r.wq || "-"} / C ${r.comm || "-"} / P ${r.part || "-"}${r.note ? " (" + r.note + ")" : ""}`).join("; ")])));
    } else if (kind === "attendance") {
      rows.push(["Team", "Date", "Type", "Title", "Member", "Role", "Mark"]);
      teams.forEach((t) => (t.sections.attendance || []).forEach((s) => Object.entries(s.marks || {}).forEach(([id, m]) => { const p = people(t)[id] || {}; rows.push([nm(t), s.date, s.type, s.title, p.name || id, p.role || "", MARK_LABEL[m] || m]); })));
    } else if (kind === "midcycle") {
      rows.push(["Team", "Member", "Role"].concat(MID_CRITERIA.map(([, l]) => l), ["Comments", "Submitted"]));
      teams.forEach((t) => { const mc = t.sections.midcycle || {}; (profileOf(t.sections).consultants || []).forEach((x) => { const r = (mc.people || {})[x.id] || {}; rows.push([nm(t), x.name, x.role].concat(MID_CRITERIA.map(([k]) => (x.role === "DCP" && DCP_NA.includes(k) ? "N/A" : r[k] || "")), [r.comments || "", mc.submittedAt || ""])); }); });
    } else if (kind === "sprints") {
      rows.push(["Team", "Sprint", "Start", "End", "Focus", "Goal", "Owner", "Due", "Status", "Retro"]);
      teams.forEach((t) => (t.sections.sprints || []).forEach((s) => (s.goals || []).forEach((g) => rows.push([nm(t), s.name, s.start, s.end, s.focus, g.text, g.owner, g.due, g.status, s.retro]))));
    } else if (kind === "finals") {
      rows.push(["Team", "Status", "Date", "Time", "Location", "Dry run", "Deck", "Client attending", "CD", ...FINAL_RUBRIC.map(([, l]) => l), "CD comments", "Client feedback", "PL reflection"]);
      teams.forEach((t) => { const f = t.sections.final || {}; const sc = Object.entries(f.scores || {}); (sc.length ? sc : [["", {}]]).forEach(([cd, s]) => rows.push([nm(t), f.status, f.date, f.time, f.location, f.rehearsal, f.deckLink, f.clientAttending, cd, ...FINAL_RUBRIC.map(([k]) => s[k] || ""), s.comments || "", f.clientFeedback, f.reflection])); });
    }
    download(`180dc-${kind}-${todayISO()}.csv`, toCsv(rows));
  }

  // ---------- actions ----------
  async function loadAdmin() {
    const data = await Store.call("adminAll", { passcode: state.admin.passcode });
    state.admin.data = data;
    state.boot.settings = data.settings;
    state.boot.teams = data.teams.map((t) => ({ id: t.id, claimed: t.claimed, profile: t.profile }));
  }

  function mutateList(section, id, fn, fallback) {
    const c = ctx();
    const list = clone(sec(c, section, fallback || []));
    return { c, list, idx: list.findIndex((x) => x.id === id) };
  }

  const clickActions = {
    home() { if (!state.role) { state.ui = {}; render(); } },
    "go-pl-login"() { state.ui.screen = "pl-login"; render(); },
    "go-admin-login"() { state.ui.screen = "admin-login"; render(); },
    logout() { state.role = null; state.team = null; state.admin = null; state.adminTeamId = null; state.ui = {}; state.tab = "overview"; clearSession(); boot(); },
    async refresh() { await guard(loadAdmin); render(); toast("Refreshed"); },
    tab(el) { state.tab = el.dataset.tab; state.ui = {}; render(); window.scrollTo(0, 0); },
    "admin-tab"(el) { state.adminTab = el.dataset.tab; render(); },
    "open-team"(el) { state.adminTeamId = el.dataset.id; state.tab = el.dataset.tab || "overview"; state.ui = {}; render(); window.scrollTo(0, 0); },
    "admin-back"() { state.adminTeamId = null; state.ui = {}; render(); },
    pick(el) {
      const wrap = el.closest("[data-choice]");
      const input = wrap.querySelector("input[type=hidden]");
      const same = input.value === el.dataset.val;
      input.value = same ? "" : el.dataset.val;
      $$("button", wrap).forEach((b) => b.classList.toggle("on", !same && b === el));
    },
    async "person-del"(el) {
      const c = ctx(); const p = clone(profileOf(c.sections));
      const x = p.consultants.find((y) => y.id === el.dataset.id);
      if (!confirm(`Remove ${x ? x.name : "this member"} from the team? Their past ratings and attendance stay in the records.`)) return;
      p.consultants = p.consultants.filter((y) => y.id !== el.dataset.id);
      await save("profile", p);
    },
    async "deliv-del"(el) {
      const c = ctx(); const p = clone(profileOf(c.sections));
      p.deliverables = p.deliverables.filter((y) => y.id !== el.dataset.id);
      await save("profile", p);
    },
    async "sprint-del"(el) {
      if (!confirm("Delete this sprint and its goals?")) return;
      const { list } = mutateList("sprints", el.dataset.id);
      await save("sprints", list.filter((s) => s.id !== el.dataset.id));
    },
    async "goal-del"(el) {
      const { list, idx } = mutateList("sprints", el.dataset.sprint);
      list[idx].goals = (list[idx].goals || []).filter((g) => g.id !== el.dataset.id);
      await save("sprints", list, true);
    },
    "checkin-new"() { state.ui.checkinNew = true; state.ui.checkinEdit = null; render(); },
    "checkin-edit"(el) { state.ui.checkinEdit = el.dataset.id; state.ui.checkinNew = false; render(); window.scrollTo(0, 0); },
    "checkin-cancel"() { state.ui.checkinEdit = null; state.ui.checkinNew = false; render(); },
    async "checkin-del"(el) {
      if (!confirm("Delete this check-in?")) return;
      const { list } = mutateList("checkins", el.dataset.id);
      await save("checkins", list.filter((x) => x.id !== el.dataset.id));
    },
    async mark(el) {
      const { list, idx } = mutateList("attendance", el.dataset.session);
      const s = list[idx]; s.marks = s.marks || {};
      const cur = s.marks[el.dataset.person] || "";
      const next = MARKS[(MARKS.indexOf(cur) + 1) % MARKS.length];
      if (next) s.marks[el.dataset.person] = next; else delete s.marks[el.dataset.person];
      // Optimistic update so rapid clicks feel instant.
      ctx().sections.attendance = list;
      render();
      clearTimeout(clickActions.mark._t);
      clickActions.mark._t = setTimeout(() => save("attendance", ctx().sections.attendance, true), 500);
    },
    async "session-del"(el) {
      if (!confirm("Delete this attendance session?")) return;
      const { list } = mutateList("attendance", el.dataset.id);
      await save("attendance", list.filter((x) => x.id !== el.dataset.id));
    },
    async "cdnote-toggle"(el) {
      const { list, idx } = mutateList("cdNotes", el.dataset.id);
      list[idx].resolved = !list[idx].resolved;
      await save("cdNotes", list);
    },
    async "cdnote-del"(el) {
      if (!confirm("Delete this feedback?")) return;
      const { list } = mutateList("cdNotes", el.dataset.id);
      await save("cdNotes", list.filter((x) => x.id !== el.dataset.id));
    },
    async unclaim() {
      if (!confirm("Remove this team's PIN? The next project leader to open it can set it up again. Data is kept.")) return;
      await guard(async () => { await Store.call("adminResetPin", { passcode: state.admin.passcode, teamId: state.adminTeamId }); await loadAdmin(); toast("PIN removed"); render(); });
    },
    async "clear-team"() {
      if (!confirm("Erase ALL data for this team (check-ins, attendance, evaluations, finals, PIN)? Export a backup first. This cannot be undone.")) return;
      if (prompt('Type ERASE to confirm') !== "ERASE") return;
      await guard(async () => { await Store.call("adminClearTeam", { passcode: state.admin.passcode, teamId: state.adminTeamId }); await loadAdmin(); toast("Team data erased"); render(); });
    },
    "export-csv"(el) { exportCsv(el.dataset.kind); },
    "export-json"() { download(`180dc-backup-${todayISO()}.json`, JSON.stringify(state.admin.data, null, 2), "application/json"); },
  };

  const changeActions = {
    "login-team"(el) { state.loginTeamId = el.value; render(); },
    async "person-edit"(el) {
      const c = ctx(); const p = clone(profileOf(c.sections));
      const x = p.consultants.find((y) => y.id === el.dataset.id); if (!x) return;
      x[el.dataset.field] = el.value.trim();
      await save("profile", p, true); toast("Saved");
    },
    async "deliv-edit"(el) {
      const c = ctx(); const p = clone(profileOf(c.sections));
      const d = p.deliverables.find((y) => y.id === el.dataset.id); if (!d) return;
      d[el.dataset.field] = el.value.trim();
      await save("profile", p, true); toast("Saved");
    },
    async "goal-status"(el) {
      const { list, idx } = mutateList("sprints", el.dataset.sprint);
      const g = (list[idx].goals || []).find((x) => x.id === el.dataset.id); g.status = el.value;
      await save("sprints", list, true); toast("Saved");
    },
    "checkin-date"(el) { const w = weekOf(el.value); const wkInput = el.form.querySelector("[name=week]"); if (w && wkInput) wkInput.value = w; },
  };

  const formActions = {
    async claim(f, d) {
      if (d.pin !== d.pin2) return toast("PINs don't match.", true);
      const disc = slotOf(state.loginTeamId).discovery;
      const consultants = (d.members || "").split("\n").map((s) => s.trim()).filter(Boolean).map((name) => ({ id: uid(), name, role: disc ? "DCP" : "Consultant", email: "" }));
      const profile = { teamName: d.teamName, client: d.client, pls: [d.by, d.copl].filter(Boolean), consultants, deliverables: [] };
      const res = await guard(() => Store.call("claimTeam", { teamId: state.loginTeamId, pin: d.pin, profile, by: d.by }));
      if (!res) return;
      state.role = "pl"; state.team = { id: state.loginTeamId, pin: d.pin, by: d.by, sections: res.sections }; state.tab = "overview"; state.ui = {};
      const t = state.boot.teams.find((x) => x.id === state.loginTeamId); t.claimed = true; t.profile = profile;
      saveSession(); render(); toast("Team created");
    },
    async "pl-login"(f, d) {
      const res = await guard(() => Store.call("teamLogin", { teamId: state.loginTeamId, pin: d.pin }));
      if (!res) return;
      state.role = "pl"; state.team = { id: state.loginTeamId, pin: d.pin, by: d.by, sections: res.sections }; state.tab = "overview"; state.ui = {};
      saveSession(); render();
    },
    async "admin-login"(f, d) {
      state.admin = { passcode: d.passcode, name: d.name };
      try { await loadAdmin(); } catch (err) { state.admin = null; toast(err.message || String(err), true); return; }
      state.role = "admin"; state.adminTab = "teams"; state.ui = {};
      saveSession(); render();
    },
    async profile(f, d) {
      const c = ctx(); const p = clone(profileOf(c.sections));
      Object.assign(p, { teamName: d.teamName, client: d.client, pls: d.pls.split(",").map((s) => s.trim()).filter(Boolean), teamMeeting: d.teamMeeting, clientMeeting: d.clientMeeting, clientContact: d.clientContact, driveLink: d.driveLink, slack: d.slack });
      await save("profile", p);
    },
    async "person-add"(f, d) {
      const c = ctx(); const p = clone(profileOf(c.sections));
      p.consultants = (p.consultants || []).concat([{ id: uid(), name: d.name, role: d.role, email: d.email }]);
      await save("profile", p);
    },
    async "deliv-add"(f, d) {
      const c = ctx(); const p = clone(profileOf(c.sections));
      p.deliverables = (p.deliverables || []).concat([{ id: uid(), title: d.title, owners: d.owners, due: d.due, status: "Not started" }]);
      await save("profile", p);
    },
    async "sprint-add"(f, d) {
      const list = clone(sec(ctx(), "sprints", []));
      list.push({ id: uid(), name: d.name, start: d.start, end: d.end, focus: d.focus, goals: [], retro: "" });
      await save("sprints", list);
    },
    async "goal-add"(f, d) {
      const { list, idx } = mutateList("sprints", f.dataset.sprint);
      list[idx].goals = (list[idx].goals || []).concat([{ id: uid(), text: d.text, owner: d.owner, due: d.due, status: "Not started" }]);
      await save("sprints", list, true);
    },
    async "sprint-retro"(f, d) {
      const { list, idx } = mutateList("sprints", f.dataset.sprint);
      list[idx].retro = d.retro;
      await save("sprints", list);
    },
    async checkin(f, d) {
      const list = clone(sec(ctx(), "checkins", []));
      const ratings = {};
      Object.keys(d).filter((k) => k.startsWith("r.")).forEach((k) => {
        const [, pid, field] = k.split(".");
        if (!d[k]) return;
        (ratings[pid] = ratings[pid] || {})[field] = field === "note" ? d[k] : +d[k];
      });
      const entry = { date: d.date, week: d.week ? +d.week : weekOf(d.date), status: d.status, cd: d.cd, teamMet: d.teamMet, clientMet: d.clientMet, consultants: d.consultants, client: d.client, deliverables: d.deliverables, blockers: d.blockers, nextWeek: d.nextWeek, notes: d.notes, ratings };
      const id = f.dataset.id;
      if (id) { const i = list.findIndex((x) => x.id === id); list[i] = Object.assign({}, list[i], entry); }
      else list.push(Object.assign({ id: uid(), createdAt: new Date().toISOString(), by: state.role === "pl" ? state.team.by : state.admin.name, cdNote: "" }, entry));
      state.ui.checkinNew = false; state.ui.checkinEdit = null;
      await save("checkins", list);
    },
    async cdnote(f, d) {
      const { list, idx } = mutateList("checkins", f.dataset.id);
      list[idx].cdNote = d.cdNote;
      await save("checkins", list);
    },
    async "session-add"(f, d) {
      const list = clone(sec(ctx(), "attendance", []));
      const marks = {};
      if (d.allPresent) roster(ctx()).forEach((x) => { marks[x.id] = "P"; });
      list.push({ id: uid(), date: d.date, type: d.type, title: d.title, marks });
      await save("attendance", list);
    },
    async midcycle(f, d, submitter) {
      const mc = clone(sec(ctx(), "midcycle", { people: {}, team: {} }));
      mc.people = mc.people || {}; mc.team = mc.team || {};
      Object.keys(d).forEach((k) => {
        const parts = k.split(".");
        if (parts[0] === "m") { const [, pid, field] = parts; (mc.people[pid] = mc.people[pid] || {})[field] = field === "comments" ? d[k] : d[k] ? +d[k] : ""; }
        if (parts[0] === "t") mc.team[parts[1]] = ["wins", "concerns", "support"].includes(parts[1]) ? d[k] : d[k] ? +d[k] : "";
      });
      if (submitter && submitter.value === "submit") {
        const missing = roster(ctx()).filter((x) => !(mc.people[x.id] || {}).overall).map((x) => x.name);
        if (missing.length && !confirm(`No overall rating yet for: ${missing.join(", ")}. Submit anyway?`)) return;
        mc.submittedAt = new Date().toISOString(); mc.submittedBy = state.role === "pl" ? state.team.by : state.admin.name;
      }
      await save("midcycle", mc);
    },
    async final(f, d) {
      const cur = clone(sec(ctx(), "final", {}));
      Object.assign(cur, { status: d.status, date: d.date, time: d.time, location: d.location, rehearsal: d.rehearsal, clientAttending: d.clientAttending, deckLink: d.deckLink, presenters: d.presenters || [], covered: d.covered || [], clientFeedback: d.clientFeedback, reflection: d.reflection });
      await save("final", cur);
    },
    async "final-score"(f, d) {
      const cur = clone(sec(ctx(), "final", {}));
      cur.scores = cur.scores || {};
      const s = { comments: d["s.comments"] || "", at: new Date().toISOString() };
      FINAL_RUBRIC.forEach(([k]) => { s[k] = d["s." + k] ? +d["s." + k] : ""; });
      cur.scores[state.admin.name] = s;
      await save("final", cur);
    },
    async "cdnote-add"(f, d) {
      const list = clone(sec(ctx(), "cdNotes", []));
      list.push({ id: uid(), date: d.date, by: state.admin.name, text: d.text, followUp: !!d.followUp, resolved: false });
      await save("cdNotes", list);
    },
    async "reset-pin"(f, d) {
      if (!/^\d{4,8}$/.test(d.pin || "")) return toast("PIN must be 4–8 digits.", true);
      await guard(async () => { await Store.call("adminResetPin", { passcode: state.admin.passcode, teamId: state.adminTeamId, pin: d.pin }); await loadAdmin(); toast("New PIN set. Share it with the PL."); render(); });
    },
    async settings(f, d) {
      const res = await guard(() => Store.call("adminSaveSettings", { passcode: state.admin.passcode, settings: d, by: state.admin.name }));
      if (!res) return;
      state.boot.settings = res.settings; state.admin.data.settings = res.settings;
      toast("Settings saved"); render();
    },
  };

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el || el.tagName === "SELECT" || el.tagName === "INPUT") return;
    const fn = clickActions[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    fn(el);
  });
  document.addEventListener("change", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const fn = changeActions[el.dataset.action];
    if (fn) fn(el);
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("form[data-form]");
    if (!f) return;
    e.preventDefault();
    const fn = formActions[f.dataset.form];
    if (!fn) return;
    const btns = $$("button[type=submit]", f);
    btns.forEach((b) => (b.disabled = true));
    try { await fn(f, formData(f), e.submitter); } finally { btns.forEach((b) => (b.disabled = false)); }
  });

  // ---------- boot ----------
  async function boot() {
    $("#org-name").textContent = (window.CD_CONFIG && window.CD_CONFIG.ORG_NAME) || "";
    if (Store.mode === "local") $("#banner").innerHTML = `<div class="demo">Demo mode: data is saved only in this browser. Connect the Google Sheet backend (see README) before sharing with project leaders.</div>`;
    render();
    const b = await guard(() => Store.call("bootstrap"));
    if (!b) { $("#app").innerHTML = `<div class="card"><h2>Couldn't reach the dashboard server</h2><p class="muted">Check the API_URL in config.js and that the Apps Script web app is deployed with access set to "Anyone".</p><button class="btn" onclick="location.reload()">Try again</button></div>`; return; }
    state.boot = b;
    // Restore a session after a page refresh.
    let s = {};
    try { s = JSON.parse(sessionStorage.getItem("cd180-session") || "{}"); } catch (e) { s = {}; }
    if (s.pl && !state.role) {
      const res = await Store.call("teamLogin", { teamId: s.pl.id, pin: s.pl.pin }).catch(() => null);
      if (res) { state.role = "pl"; state.team = { id: s.pl.id, pin: s.pl.pin, by: s.pl.by, sections: res.sections }; state.loginTeamId = s.pl.id; }
    } else if (s.admin && !state.role) {
      state.admin = { passcode: s.admin.passcode, name: s.admin.name };
      try { await loadAdmin(); state.role = "admin"; } catch (e) { state.admin = null; }
    }
    render();
  }
  boot();
})();
