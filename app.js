// =====================================================================
//  app.js · shell, routing and every screen
// =====================================================================
import { APP_NAME, ORG_LABEL, GH, KICKOFF_IST } from "./config.js";
import * as A from "./auth.js";
import * as DB from "./api.js";
import * as M from "./model.js";
import { TRACKS, PACKAGES, fillTemplate } from "./tracks.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const S = { profile: null, started: false };

export const DEFAULT_INTERNAL = ["Team meeting", "Training", "Self learning", "People development plan",
  "Hardware or IT issue", "Recruitment", "Internal project", "Admin", "Leave"];
const cfg = () => (DB.db() && DB.db().cfg) || { team: [], resIds: {}, internalTasks: DEFAULT_INTERNAL.slice(), bllStart: M.monday(M.today()), bllWeeks: 34 };
const engs = () => (DB.db() && DB.db().engagements) || {};
const ents = () => (DB.db() && DB.db().entries) || {};
const usersOf = () => (DB.db() && DB.db().users) || {};
const isAdmin = () => S.profile && S.profile.role === "admin";
const myName = () => (S.profile && S.profile.member) || "";
const canEdit = p => isAdmin() || (!!myName() && p === myName());

function toast(t) { const el = $("toast"); el.textContent = t; el.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 3000); }
function setSync(t) { $("sync").textContent = t || "● Live"; }

/* ===================== sign in ===================== */
let authMode = "team";
function showAuth(msg) {
  ["auth", "pending", "shell"].forEach(x => $(x).classList.add("hide"));
  $("auth").classList.remove("hide");
  const team = authMode === "team";
  $("authTitle").textContent = team ? "Sign in" : "Administrator sign-in";
  $("authSub").textContent = team ? "Use the username and passphrase your administrator gave you."
                                  : "Paste your GitHub access token.";
  $("userRow").classList.toggle("hide", !team);
  $("passRow").classList.toggle("hide", !team);
  $("tokRow").classList.toggle("hide", team);
  $("toAdmin").textContent = team ? "Administrator sign-in" : "Back to team sign-in";
  $("aErr").textContent = msg || "";
}
$("toAdmin").onclick = () => { authMode = authMode === "team" ? "admin" : "team"; showAuth(); };
$("authForm").onsubmit = async e => {
  e.preventDefault(); $("aErr").textContent = ""; $("aBtn").disabled = true;
  try {
    if (authMode === "admin") await A.signInAdmin($("aTok").value.trim());
    else await A.signInUser($("aUser").value.trim(), $("aPass").value.trim());
    await boot();
  } catch (err) { $("aErr").textContent = err.message || "Something went wrong."; }
  $("aBtn").disabled = false;
};
async function signOut() { try { await DB.flush(); } catch (e) {} A.signOut(); location.hash = ""; location.reload(); }
$("pendingOut").onclick = signOut;
$("signOut").onclick = signOut;

/* ===================== boot ===================== */
async function boot() {
  if (!A.token()) { showAuth(); return; }
  try { await DB.load(); } catch (e) { A.signOut(); showAuth(e.message); return; }
  const w = A.me();
  const d = DB.db();
  if (!d.cfg) d.cfg = { team: [], resIds: {}, internalTasks: DEFAULT_INTERNAL.slice(), bllStart: M.monday(M.today()), bllWeeks: 34 };
  if (!d.cfg.internalTasks || !d.cfg.internalTasks.length) d.cfg.internalTasks = DEFAULT_INTERNAL.slice();

  let rec = d.users[w.id];
  if (!rec && w.isAdminToken) {
    rec = { id: w.id, name: w.name, role: "admin", active: true, member: "" };
    d.users[w.id] = rec;
    try { await DB.saveNow(x => { x.users[w.id] = rec; if (!x.cfg) x.cfg = d.cfg; }, "administrator sign-in"); } catch (e) {}
  }
  if (!rec) { A.signOut(); showAuth("That sign-in is not set up yet. Ask your administrator."); return; }
  if (w.isAdminToken) { rec.role = "admin"; rec.active = true; }
  S.profile = rec;

  if (!rec.active) { ["auth", "shell"].forEach(x => $(x).classList.add("hide")); $("pending").classList.remove("hide"); return; }

  $("auth").classList.add("hide"); $("pending").classList.add("hide"); $("shell").classList.remove("hide");
  $("meName").textContent = rec.name + (rec.member && rec.member !== rec.name ? ` (${rec.member})` : "");
  $("meRole").textContent = isAdmin() ? "Admin" : "User";
  $("meRole").className = "role" + (isAdmin() ? " admin" : "");
  if (!S.started) {
    S.started = true;
    DB.watch({ saving: t => setSync(t), error: m => toast(m), reload: () => route(), hold: typing });
    window.addEventListener("hashchange", route);
  }
  setSync(); route();
}

/* ===================== routing ===================== */
const TABS = [
  ["dash",   "My Dashboard", "all"],
  ["team",   "Team Metrics", "admin"],
  ["alloc",  "Allocation",   "all"],
  ["bll",    "BLL Tracker",  "all"],
  ["sf",     "Salesforce",   "all"],
  ["prima",  "Prima",        "admin"],
  ["reports","Reports",      "admin"],
  ["setup",  "Setup",        "admin"],
  ["users",  "Users",        "admin"]
];
const tabs = () => TABS.filter(t => t[2] === "all" || isAdmin());
const U = { from: M.monday(M.today()), to: M.addDays(M.monday(M.today()), 4),
            person: "__all", week: M.saturday(M.today()), rpType: "analysis" };

const typing = () => {
  const a = document.activeElement;
  return !!(a && a.closest && a.closest("#app") && /INPUT|SELECT|TEXTAREA/.test(a.tagName));
};
let pendingRedraw = false;
document.addEventListener("focusout", () => setTimeout(() => {
  if (pendingRedraw && !typing()) { pendingRedraw = false; route(); }
}, 80));

function route() {
  if (!S.profile || !S.profile.active) return;
  if (typing()) { pendingRedraw = true; return; }      // keep what is being typed
  const parts = (location.hash || "#/dash").slice(2).split("/");
  let view = parts[0] || "dash", id = parts[1] || "";
  if (view !== "a" && view !== "new" && !tabs().some(t => t[0] === view)) view = "dash";
  const active = (view === "a" || view === "new") ? "dash" : view;
  $("nav").innerHTML = tabs().map(([k, l]) => `<button data-nav="${k}" class="${k === active ? "on" : ""}">${l}</button>`).join("");
  const fn = { dash: vDash, team: vTeam, alloc: vAlloc, bll: vBll, sf: vSf, prima: vPrima,
               reports: vReports, setup: vSetup, users: vUsers, a: () => vAssignment(id), new: vNew }[view];
  $("app").innerHTML = fn ? fn() : vDash();
  window.scrollTo(0, 0);
}
const go = h => { location.hash = h; };

/* ===================== shared bits ===================== */
const pill = (k, t) => `<span class="pill ${k}">${esc(t)}</span>`;
const stepPill = s => s.done ? pill("ok", "Done") : s.locked ? pill("info", "Locked")
  : s.overdue ? pill("bad", "Overdue") : s.dueToday ? pill("warn", "Due today")
  : s.soon ? pill("soon", "Due " + M.fdl(s.due)) : pill("", "Due " + M.fdl(s.due));
const personOpts = (sel, all) => (all ? `<option value="__all"${sel === "__all" ? " selected" : ""}>Whole team</option>` : "")
  + (cfg().team || []).map(p => `<option${p === sel ? " selected" : ""}>${esc(p)}</option>`).join("");
const myEngs = () => Object.values(engs()).filter(a => isAdmin() || a.person === myName());

function rangeControls() {
  return `<div class="controls">
    <label class="f">From<input type="date" id="cFrom" value="${U.from}"></label>
    <label class="f">To<input type="date" id="cTo" value="${U.to}"></label>
    ${isAdmin() ? `<label class="f">Person<select id="cPerson">${personOpts(U.person, true)}</select></label>` : ""}
    <button class="btn" data-act="wk" data-d="-7">← Previous</button>
    <button class="btn" data-act="wk" data-d="7">Next →</button>
    <button class="btn" data-act="thisweek">This week</button>
  </div>`;
}

/* ===================== 1 · My Dashboard ===================== */
function vDash() {
  const list = myEngs();
  const now = M.today();
  const due = list.flatMap(a => M.steps(a, now).filter(s => s.overdue || s.dueToday).map(s => ({ s, a })))
    .sort((x, y) => x.s.due.localeCompare(y.s.due)).slice(0, 8);
  const scope = isAdmin() ? U.person : myName();
  const an = M.analyse(DB.db(), U.from, U.to, isAdmin() && U.person === "__all" ? "__all" : scope);
  const overdue = list.reduce((n, a) => n + M.progress(a, now).overdue, 0);

  return `<div class="rowflex">
    <div><h1>My Dashboard</h1>
      <p class="lede">${list.length ? `${list.length} assignment${list.length > 1 ? "s" : ""}.` : "No assignments yet."} Open one to work its checklist, or go to Allocation to log hours.</p></div>
    <div style="display:flex;gap:9px">
      <button class="btn" data-act="exportDash">Export</button>
      ${isAdmin() ? `<button class="btn pri" data-act="goNew">+ New assignment</button>` : ""}
    </div></div>

  <div class="grid g4">
    <div class="card stat accent"><b>${list.length}</b><span>active assignments</span></div>
    <div class="card stat"><b>${M.h(an.act) || 0} h</b><span>actual of ${M.h(an.est) || 0} h estimated</span></div>
    <div class="card stat good"><b>${an.billPct}%</b><span>of actual hours billable</span></div>
    <div class="card stat ${overdue ? "bad" : ""}"><b>${overdue}</b><span>steps overdue</span></div>
  </div>

  ${due.length ? `<h2>Needs attention</h2>
  <div class="card attention">${due.map(({ s, a }) => `<div class="due-row">
    ${stepPill(s)}<b>${esc(s.title)}</b><span class="muted">${esc(a.client)}</span>
    <span class="when">${esc(M.fdl(s.due))}</span></div>`).join("")}</div>` : ""}

  <h2>Assignments</h2>
  <div class="card flush">${list.length ? list.map(a => {
    const pr = M.progress(a, now), nx = M.nextStep(a, now), st = M.assignmentStatus(a, ents());
    return `<button class="arow" data-open="${esc(a.id)}">
      <div><div class="client">${esc(a.client)}</div>
        <div class="meta">${esc((TRACKS[a.pkg] || {}).label || a.pkg)} &nbsp;·&nbsp; ${esc(a.id)} &nbsp;·&nbsp; ${esc(M.fd(a.aStart))} → ${esc(a.aEnd ? M.fd(a.aEnd) : "—")} &nbsp;·&nbsp; ${M.h(a.plannedH) || 0} planned h</div>
        <div class="next">${nx ? stepPill(nx) + " Next: " + esc(nx.title) : pill("ok", "All steps done")}</div></div>
      <div style="display:flex;align-items:center">
        <div class="right"><div class="pct">${pr.done} / ${pr.total} steps</div>
          <div class="meter" style="margin-top:6px"><i style="width:${pr.pct}%;background:${st.pct > 100 ? "var(--bad)" : st.pct >= 90 ? "var(--warn)" : "var(--green)"}"></i></div>
          <div class="meta" style="margin-top:5px">${M.h(st.logged) || 0} of ${M.h(st.planned) || 0} h logged</div></div>
        <span class="chev" aria-hidden="true">›</span></div></button>`;
  }).join("") : `<div class="card" style="border:0">No assignments yet.${isAdmin() ? " Create one to generate its checklist." : ""}</div>`}</div>

  <h2>Hours ${M.fd(U.from)} – ${M.fd(U.to)}</h2>
  ${rangeControls()}
  <div class="card bars">${(an.per.length ? an.per : [{ person: myName(), est: 0, act: 0, ok: 0 }]).map(p => {
    const max = Math.max(8 * an.days.length, p.est, p.act, 1);
    return `<div class="row"><span>${esc(p.person)}</span>
      <div class="track"><i style="width:${p.est / max * 100}%"></i><u style="width:${p.act / max * 100}%"></u>
        <span class="m8" style="left:${8 * an.days.length / max * 100}%"></span></div>
      <span class="num" style="text-align:right">${M.h(p.act) || 0} / ${M.h(p.est) || 0}</span></div>`;
  }).join("")}
    <div class="legend"><em><i class="dot" style="background:var(--blue)"></i>actual</em>
      <em><i class="dot" style="background:var(--blue);opacity:.3"></i>estimated</em><em>| line = 8 h × working days</em></div></div>`;
}

/* ===================== assignment page ===================== */
function vAssignment(id) {
  const a = engs()[id];
  if (!a) return `<div class="crumb"><a data-act="goDash">My Dashboard</a> › not found</div>
    <div class="card">That assignment no longer exists.</div>`;
  const now = M.today();
  const ph = M.phases(a, now), pr = M.progress(a, now), st = M.assignmentStatus(a, ents());
  const k = a.kickoff ? M.kickoffTimes(a.kickoff, a.tz, KICKOFF_IST) : null;
  const granted = !!(a.access && a.access.granted);

  return `<div class="crumb"><a data-act="goDash">My Dashboard</a> › ${esc(a.client)}</div>
  <div class="rowflex">
    <div><h1>${esc(a.client)}</h1>
      <p class="muted" style="margin:0">${esc((TRACKS[a.pkg] || {}).label || a.pkg)} &nbsp;·&nbsp; ${esc(a.id)}</p></div>
    <div style="display:flex;gap:9px">
      ${isAdmin() ? `<button class="btn" data-act="editAsg" data-id="${esc(a.id)}">Edit</button>` : ""}
      <button class="btn pri" data-act="goAlloc">Log hours</button></div></div>

  <div class="grid g3" style="margin-top:18px">
    <div class="card"><h3>Assignment</h3><dl class="kv">
      <dt>Window</dt><dd>${esc(M.fd(a.aStart))} → ${esc(a.aEnd ? M.fd(a.aEnd) : "—")}</dd>
      <dt>Package</dt><dd>${esc(a.pkg)}</dd>
      <dt>Planned</dt><dd>${M.h(a.plannedH) || 0} h${a.weeklyH ? ` <span class="faint">(${M.h(a.weeklyH)} h / week)</span>` : ""}</dd>
      <dt>Owner</dt><dd>${esc(a.person || "—")}</dd></dl></div>
    <div class="card"><h3>Project</h3><dl class="kv">
      <dt>Window</dt><dd>${esc(a.pStart ? M.fd(a.pStart) : "—")} → ${esc(a.pEnd ? M.fd(a.pEnd) : "—")}</dd>
      <dt>Type</dt><dd>${esc(a.type || "—")}</dd>
      <dt>Salesforce</dt><dd>${a.sfLink ? `<a href="${esc(a.sfLink)}" target="_blank" rel="noopener">Open assignment</a>` : "—"}</dd>
      <dt>Logged</dt><dd>${M.h(st.logged) || 0} h of ${M.h(st.planned) || 0} h &nbsp;${pill(st.pct > 100 ? "bad" : st.pct >= 90 ? "warn" : "ok", st.state)}</dd></dl></div>
    <div class="card"><h3>Account</h3><div class="acct">
      <div class="logo">${esc((a.client || "?").slice(0, 2).toUpperCase())}</div>
      <dl class="kv" style="margin:0">
        <dt>Owner</dt><dd>${esc(a.accountOwner || "—")}</dd>
        <dt>Timezone</dt><dd>${esc(a.tz || "—")}</dd>
        <dt>Links</dt><dd>${a.website ? `<a href="${esc(a.website)}" target="_blank" rel="noopener">Website</a>` : ""}${a.website && a.linkedin ? " · " : ""}${a.linkedin ? `<a href="${esc(a.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>` : ""}${!a.website && !a.linkedin ? "—" : ""}</dd></dl></div></div>
  </div>

  ${k ? `<h2>Kickoff meeting</h2>
  <div class="card" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
    <div><b>${esc(M.fdl(a.kickoff))} · ${esc(k.ist)} IST</b>
      <div class="note" style="margin-top:3px">${esc(k.local)} ${esc(k.tz)}${k.localDay ? " (" + esc(k.localDay) + ")" : ""} for the client</div></div>
    <div style="margin-left:auto;display:flex;gap:9px;align-items:center">
      <button class="btn" data-act="ics" data-id="${esc(a.id)}">Download .ics</button>
      <button class="btn future" disabled>Book in calendar</button><span class="badge-soon">soon</span></div></div>` : ""}

  <h2>Tenant access ${granted ? pill("ok", "Granted") : pill("warn", "Not granted")}</h2>
  <div class="card">
    <div class="fgrid">
      <label class="f">Tenant name<input data-ac="tenant" data-id="${esc(a.id)}" value="${esc((a.access || {}).tenant || "")}"${canEdit(a.person) ? "" : " disabled"}></label>
      <label class="f">Validation status<select data-ac="validation" data-id="${esc(a.id)}"${canEdit(a.person) ? "" : " disabled"}>
        ${["Non-validated", "Validated"].map(v => `<option${(a.access || {}).validation === v ? " selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="f">Project end date<input type="date" data-ac="endDate" data-id="${esc(a.id)}" value="${esc((a.access || {}).endDate || a.pEnd || "")}"${canEdit(a.person) ? "" : " disabled"}></label>
      <label class="f">Access granted<select data-ac="granted" data-id="${esc(a.id)}"${canEdit(a.person) ? "" : " disabled"}>
        <option value="no"${granted ? "" : " selected"}>No</option><option value="yes"${granted ? " selected" : ""}>Yes</option></select></label>
    </div>
    <p style="margin:13px 0 0;display:flex;gap:9px;align-items:center;flex-wrap:wrap">
      <button class="btn" data-act="mail" data-id="${esc(a.id)}" data-tpl="accessRequest">Copy access request</button>
      <button class="btn future" disabled>Send request email</button><span class="badge-soon">soon</span></p>
    ${granted ? "" : `<p class="note">${pr.locked} later step${pr.locked === 1 ? "" : "s"} stay locked until this is granted.</p>`}
  </div>

  ${ph.map((p, i) => `<h2>Phase ${i + 1} · ${esc(p.name)}</h2>
  <div class="card flush">
    <div class="phase-head"><span>${p.allLocked ? "Gated — unlocks when tenant access is granted" : esc(p.name)}</span>
      ${p.allLocked ? pill("info", "Locked") : pill(p.done === p.total ? "ok" : "warn", `${p.done} of ${p.total} done`)}</div>
    ${p.items.map(s => `<div class="step${s.done ? " done" : ""}${s.locked ? " locked" : ""}">
      <button class="tick" data-tick="${esc(s.id)}" data-id="${esc(a.id)}"${s.locked || !canEdit(a.person) ? " disabled" : ""}
        aria-label="${s.done ? "Mark not done" : "Mark done"}: ${esc(s.title)}">✓</button>
      <div><div class="title">${esc(s.title)}</div>
        <div class="sub">${esc(M.fdl(s.due))}${s.est ? " · " + M.h(s.est) + " h planned" : ""}${s.overdue ? ' · <span style="color:var(--bad)">overdue</span>' : ""}</div></div>
      <div style="display:flex;gap:6px;align-items:center">
        ${s.tpl ? `<button class="btn sm" data-act="mail" data-id="${esc(a.id)}" data-tpl="${esc(s.tpl)}">Copy email</button>` : ""}
        ${s.ics ? `<button class="btn sm" data-act="ics" data-id="${esc(a.id)}">.ics</button>` : ""}
        ${s.ms ? `<button class="btn sm future" disabled>${s.ms === "drive" ? "Copy" : "Book"}</button><span class="badge-soon">soon</span>` : ""}
        ${s.locked ? `<span class="ro">gated</span>` : ""}</div></div>`).join("")}
  </div>`).join("")}

  <h2>Microsoft 365 <span class="badge-soon">future enhancement</span></h2>
  <div class="card"><p class="muted" style="margin:0 0 11px">Not connected. Each action has a working offline alternative today and will automate once tenant access is available.</p>
    <div style="display:flex;gap:9px;flex-wrap:wrap">
      ${["Book calendar event", "Send email from Outlook", "Add to Microsoft To Do", "Reminder notifications", "Copy slides to Drive"]
        .map(t => `<button class="btn future" disabled>${t}</button>`).join("")}</div></div>`;
}

/* ===================== new / edit assignment ===================== */
function vNew(edit) {
  const a = edit || {};
  const tzs = ["Asia/Kolkata", "Europe/London", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/Zurich", "Australia/Sydney", "Asia/Singapore"];
  return `<div class="crumb"><a data-act="goDash">My Dashboard</a> › ${edit ? "Edit assignment" : "New assignment"}</div>
  <h1>${edit ? "Edit assignment" : "New assignment"}</h1>
  <p class="lede">Taken from the Salesforce assignment. The service package decides which checklist is generated and how many weeks of phases are laid out.</p>
  <form id="asgForm">
  <input type="hidden" id="fId" value="${esc(a.id || "")}">
  <fieldset><legend>Assignment</legend><div class="fgrid">
    <label class="f">Start date<input type="date" id="fAStart" value="${esc(a.aStart || M.today())}" required></label>
    <label class="f">End date<input type="date" id="fAEnd" value="${esc(a.aEnd || "")}"></label>
    <label class="f">Assigned to<select id="fPerson">${personOpts(a.person || (cfg().team || [])[0])}</select></label>
    <label class="f">Type<select id="fType">${["BFS", "BES"].map(t => `<option${a.type === t ? " selected" : ""}>${t}</option>`).join("")}</select></label>
    <label class="f">Service package<select id="fPkg">${PACKAGES.map(p => `<option value="${p.id}"${a.pkg === p.id ? " selected" : ""}>${esc(p.label)}</option>`).join("")}</select></label>
    <label class="f">Planned hours (total)<input class="n" id="fPlanned" value="${esc(a.plannedH ?? "")}"></label>
    <label class="f">Weekly TMI hours<input class="n" id="fWeekly" value="${esc(a.weeklyH ?? "")}"></label>
    <label class="f">Kickoff date<input type="date" id="fKickoff" value="${esc(a.kickoff || "")}"></label>
    <label class="f wide">Salesforce assignment link<input id="fSf" value="${esc(a.sfLink || "")}" placeholder="https://…"></label>
  </div></fieldset>
  <fieldset><legend>Project</legend><div class="fgrid">
    <label class="f">Start date<input type="date" id="fPStart" value="${esc(a.pStart || "")}"></label>
    <label class="f">End date<input type="date" id="fPEnd" value="${esc(a.pEnd || "")}"></label>
    <label class="f wide">Project name<input id="fProject" value="${esc(a.project || "")}" placeholder="Client — implementation"></label>
  </div></fieldset>
  <fieldset><legend>Account</legend><div class="fgrid">
    <label class="f">Client name<input id="fClient" value="${esc(a.client || "")}" required></label>
    <label class="f">Account owner<input id="fOwner" value="${esc(a.accountOwner || "")}"></label>
    <label class="f">Timezone (billing address)<select id="fTz">${tzs.map(t => `<option${(a.tz || "America/Chicago") === t ? " selected" : ""}>${t}</option>`).join("")}</select></label>
    <label class="f">Website<input id="fWeb" value="${esc(a.website || "")}" placeholder="https://…"></label>
    <label class="f">LinkedIn<input id="fLi" value="${esc(a.linkedin || "")}" placeholder="https://linkedin.com/company/…"></label>
  </div></fieldset>
  <div class="card" style="background:var(--lime-100);border-color:var(--lime);margin-bottom:18px">
    <b>What happens when you save</b>
    <p class="muted" style="margin:5px 0 0;font-size:13px">The checklist for the chosen package is laid out from the dates above, the kickoff is shown at 09:00 IST and in the client's timezone, and post-access steps stay locked until tenant access is granted.</p></div>
  <div style="display:flex;gap:10px;flex-wrap:wrap">
    <button class="btn pri" type="submit">${edit ? "Save changes" : "Create assignment"}</button>
    <button class="btn" type="button" data-act="goDash">Cancel</button>
    ${edit ? `<button class="btn" type="button" data-act="delAsg" data-id="${esc(a.id)}" style="margin-left:auto;color:var(--bad)">Delete</button>` : ""}
  </div></form>`;
}

/* ===================== 2 · Team Metrics ===================== */
function vTeam() {
  const an = M.analyse(DB.db(), U.from, U.to, U.person);
  const bill = an.bill, internal = an.internal, tot = bill + internal || 1;
  return `<h1>Team Metrics</h1>
  <p class="lede">Project effort against internal effort for the whole team, with the 8-hour daily check. Everything is calculated from Allocation entries.</p>
  ${rangeControls()}
  <div class="grid g4">
    <div class="card stat"><b>${M.h(an.act) || 0} h</b><span>actual of ${M.h(an.est) || 0} h estimated</span></div>
    <div class="card stat accent"><b>${an.cap ? Math.round(an.est / an.cap * 100) : 0}%</b><span>of capacity planned (${an.cap} h)</span></div>
    <div class="card stat good"><b>${an.billPct}%</b><span>billable (${M.h(bill) || 0} h)</span></div>
    <div class="card stat"><b>${an.per.reduce((s, p) => s + p.ok, 0)} / ${an.per.length * an.days.length}</b><span>person-days meeting 8 h</span></div>
  </div>
  <h2>Project effort against internal</h2>
  <div class="card bars">
    <div class="row"><span>Client project</span><div class="track"><i style="width:${bill / tot * 100}%;opacity:1;background:var(--green)"></i></div>
      <span class="num" style="text-align:right">${M.h(bill) || 0} h · ${Math.round(bill / tot * 100)}%</span></div>
    <div class="row"><span>Internal</span><div class="track"><i style="width:${internal / tot * 100}%;opacity:1;background:var(--blue)"></i></div>
      <span class="num" style="text-align:right">${M.h(internal) || 0} h · ${Math.round(internal / tot * 100)}%</span></div>
  </div>
  <h2>By person</h2>
  <div class="scroll"><table><thead><tr><th>Person</th><th class="n">Estimated</th><th class="n">Actual</th><th class="n">Variance</th><th class="n">Billable</th><th class="n">Billable %</th><th class="n">Days at 8 h</th></tr></thead><tbody>
    ${an.per.map(p => { const v = p.act - p.est; return `<tr><td style="font-weight:600">${esc(p.person)}</td>
      <td class="n num">${M.h(p.est) || 0}</td><td class="n num">${M.h(p.act) || 0}</td>
      <td class="n num" style="color:${v > 0 ? "var(--ok)" : v < -2 ? "var(--bad)" : v < 0 ? "var(--warn)" : "inherit"}">${v > 0 ? "+" : ""}${M.h(v) || 0}</td>
      <td class="n num">${M.h(p.bill) || 0}</td><td class="n num">${p.act ? Math.round(p.bill / p.act * 100) : 0}%</td>
      <td class="n num">${p.ok} / ${an.days.length}</td></tr>`; }).join("") || `<tr><td colspan="7" class="muted">No team members set up yet.</td></tr>`}
    <tr class="tot"><td>Team</td><td class="n num">${M.h(an.est) || 0}</td><td class="n num">${M.h(an.act) || 0}</td>
      <td class="n num">${M.h(an.act - an.est) || 0}</td><td class="n num">${M.h(bill) || 0}</td><td class="n num">${an.billPct}%</td>
      <td class="n num">${an.per.reduce((s, p) => s + p.ok, 0)} / ${an.per.length * an.days.length}</td></tr>
  </tbody></table></div>
  <h2>Needs attention</h2>
  <div class="card">${an.issues.length ? `<ul style="margin:0;padding-left:20px;font-size:13px">
    ${an.issues.slice(0, 40).map(i => `<li style="margin:5px 0">${pill(i.kind, i.kind === "bad" ? "8 h" : "check")} ${esc(i.text)}</li>`).join("")}
    </ul>${an.issues.length > 40 ? `<p class="note">…and ${an.issues.length - 40} more.</p>` : ""}`
    : `<span class="muted">Nothing to fix — every day adds up.</span>`}</div>`;
}

/* ===================== 3 · Allocation ===================== */
function vAlloc() {
  if (!isAdmin() && !myName()) return `<h1>Allocation</h1><div class="card">Your account is not linked to a team name yet. Ask an administrator to link it in Users.</div>`;
  const person = isAdmin() ? (U.person === "__all" ? (cfg().team || [])[0] || "" : U.person) : myName();
  const days = M.workdays(U.from, U.to).slice(0, 14);
  const mine = Object.values(engs()).filter(a => a.person === person);
  const internal = engs()["INTERNAL"] ? [engs()["INTERNAL"]] : [];
  const avail = [...mine, ...internal];

  const dayCard = d => {
    const r = M.rows(ents(), { person, from: d, to: d });
    const est = M.sum(r, "est"), act = M.sum(r, "act");
    const lines = [];
    avail.forEach(a => {
      const sts = a.id === "INTERNAL"
        ? (cfg().internalTasks || DEFAULT_INTERNAL).map(t => ({ id: "i-" + t.toLowerCase().replace(/[^a-z0-9]+/g, "-"), title: t }))
        : M.steps(a, M.today());
      const used = r.filter(e => e.aid === a.id);
      const ids = new Set(sts.map(s => s.id));
      used.forEach(e => { if (!ids.has(e.stepId)) { ids.add(e.stepId); sts.push({ id: e.stepId, title: e.task || "Other" }); } });
      sts.forEach((s, i) => lines.push({ a, s, first: i === 0 }));
    });
    return `<div class="card flush" style="margin-bottom:16px;border-left:6px solid var(--green-100)">
      <div class="phase-head" style="background:var(--green-100)">
        <h3>${esc(person)} · ${esc(M.fdl(d))}</h3>
        <span>Estimated ${pill(Math.abs(est - 8) < .01 ? "ok" : "bad", (M.h(est) || 0) + " h")}
          &nbsp;Actual ${pill("warn", (M.h(act) || 0) + " h")}
          ${canEdit(person) ? `<button class="btn sm" data-act="copyEA" data-d="${d}" data-p="${esc(person)}" style="margin-left:8px">Actual = Estimate</button>` : ""}</span></div>
      <div class="scroll" style="border:0;border-radius:0"><table><thead><tr>
        <th style="min-width:150px">Assignment</th><th style="min-width:200px">Task</th><th class="n">Estimated</th><th class="n">Actual</th><th style="min-width:200px">Comments</th>
      </tr></thead><tbody>${lines.map(({ a, s, first }) => {
        const key = M.entryKey(d, person, a.id, s.id);
        const e = ents()[key] || {};
        const at = `data-e="${esc(key)}" data-d="${d}" data-p="${esc(person)}" data-aid="${esc(a.id)}" data-sid="${esc(s.id)}" data-task="${esc(s.title)}"`;
        const dis = canEdit(person) ? "" : " disabled";
        return `<tr><td style="font-weight:${first ? 650 : 400}">${first ? esc(a.client) : ""}</td>
          <td>${esc(s.title)}</td>
          <td class="n"><input class="n" inputmode="decimal" ${at} data-f="est" value="${M.h(e.est)}" style="width:66px;text-align:right"${dis}></td>
          <td class="n"><input class="n" inputmode="decimal" ${at} data-f="act" value="${M.h(e.act)}" style="width:66px;text-align:right"${dis}></td>
          <td><input ${at} data-f="comment" value="${esc(e.comment || "")}" style="width:100%"${dis}></td></tr>`;
      }).join("") || `<tr><td colspan="5" class="muted">Nothing assigned. ${isAdmin() ? "Create an assignment first." : "Ask an administrator."}</td></tr>`}</tbody></table></div></div>`;
  };

  return `<h1>Allocation</h1>
  <p class="lede">${isAdmin() ? "Pick a person and the dates." : `Your allocation, ${esc(myName())}.`} Hours save as you type and feed BLL, Salesforce, Prima and the metrics.</p>
  ${rangeControls()}
  ${days.length ? days.map(dayCard).join("") : `<div class="card">No working days in that range.</div>`}`;
}

/* ===================== 4 · BLL Tracker ===================== */
function vBll() {
  const c = cfg();
  const weeks = Array.from({ length: +c.bllWeeks || 34 }, (_, i) => M.addDays(M.monday(c.bllStart || M.today()), 7 * i));
  const person = isAdmin() ? U.person : myName();
  const list = Object.values(engs());
  const cell = {};
  M.rows(ents(), { person }).forEach(e => {
    const k = e.aid + "|" + M.monday(e.date);
    cell[k] = (cell[k] || 0) + (+e.act || 0);
  });
  const cw = M.monday(M.today());
  const colT = weeks.map(w => list.reduce((s, a) => s + (cell[a.id + "|" + w] || 0), 0));
  return `<h1>BLL tracker ${isAdmin() ? "" : `<span class="ro">view only</span>`}</h1>
  <p class="lede">Built from actual hours. Logged counts every hour; billable counts client assignments only. Weeks start on Monday.</p>
  <div class="controls">
    ${isAdmin() ? `<label class="f">Person<select id="cPerson">${personOpts(U.person, true)}</select></label>` : ""}
    <button class="btn" data-act="xlsxBll">Download BLL Excel</button></div>
  <div class="scroll"><table><thead><tr><th>Assignment</th><th>Package</th>
    ${weeks.map(w => `<th class="n"${w === cw ? ' style="outline:2px solid var(--blue);outline-offset:-2px"' : ""}>${M.fd(w)}</th>`).join("")}
    <th class="n">Total</th></tr></thead><tbody>
    ${list.map(a => { const v = weeks.map(w => cell[a.id + "|" + w] || 0); const t = v.reduce((x, y) => x + y, 0);
      return `<tr><td>${esc(a.client)}</td><td class="muted">${esc(a.pkg || "")}</td>
        ${v.map(x => `<td class="n num${x ? "" : " zero"}">${x ? M.h(x) : "·"}</td>`).join("")}
        <td class="n num"><b>${M.h(t) || 0}</b></td></tr>`; }).join("") || `<tr><td colspan="3" class="muted">No assignments yet.</td></tr>`}
    <tr class="tot"><td>Total weekly hours</td><td></td>${colT.map(v => `<td class="n num">${M.h(v) || 0}</td>`).join("")}
      <td class="n num">${M.h(colT.reduce((x, y) => x + y, 0)) || 0}</td></tr>
  </tbody></table></div>
  <h2>Project details</h2>
  <div class="scroll"><table><thead><tr><th>Client</th><th>Package</th><th class="n">Planned h</th><th class="n">Logged h</th><th class="n">Remaining</th><th class="n">% complete</th><th>Status</th></tr></thead><tbody>
    ${list.map(a => { const st = M.assignmentStatus(a, ents());
      return `<tr><td>${esc(a.client)}</td><td class="muted">${esc(a.pkg || "")}</td>
        <td class="n num">${M.h(st.planned) || 0}</td><td class="n num">${M.h(st.logged) || 0}</td>
        <td class="n num">${st.planned ? M.h(st.planned - st.logged) || 0 : ""}</td>
        <td class="n num">${st.planned ? st.pct + "%" : ""}</td>
        <td>${pill(st.pct > 100 ? "bad" : st.pct >= 90 ? "warn" : st.logged ? "ok" : "", st.state)}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}

/* ===================== 5 · Salesforce ===================== */
const SF_HEAD = ["Resource", "pse__Resource__c", "Project", "pse__Assignment__c", "pse__Start_Date__c", "pse__End_Date__c",
  "pse__Sunday_Hours__c", "pse__Monday_Hours__c", "pse__Tuesday_Hours__c", "pse__Wednesday_Hours__c",
  "pse__Thursday_Hours__c", "pse__Friday_Hours__c", "pse__Saturday_Hours__c", "pse__Billable__c", "pse__Status__c", "Notes"];
function sfData(person, end) {
  const start = M.addDays(end, -6);
  const days = Array.from({ length: 7 }, (_, i) => M.addDays(start, i));
  const by = {}, notes = {};
  M.rows(ents(), { person, from: start, to: end }).forEach(e => {
    if (!M.isBillable(e, engs())) return;
    (by[e.aid] ??= Array(7).fill(0))[days.indexOf(e.date)] += +e.act || 0;
    if (e.comment) (notes[e.aid] ??= []).push(e.comment);
  });
  return { start, end, days, by, notes };
}
function sfRows(person, end) {
  const { start, by, notes } = sfData(person, end);
  return Object.entries(by).map(([aid, v]) => {
    const a = engs()[aid] || {};
    return [person, (cfg().resIds || {})[person] || "", a.client || aid, a.sfId || "", start, end,
      ...v.map(x => +x.toFixed(2)), "TRUE", "Saved", (notes[aid] || []).join("; ")];
  });
}
function vSf() {
  const person = isAdmin() ? (U.person === "__all" ? (cfg().team || [])[0] || "" : U.person) : myName();
  const { start, end, days, by, notes } = sfData(person, U.week);
  const ids = Object.keys(by);
  const col = days.map((_, i) => ids.reduce((s, k) => s + by[k][i], 0));
  return `<h1>Salesforce time entry</h1>
  <p class="lede">Laid out like the PSA Time Entry page: week ending Saturday, Sunday to Saturday, billable assignments only.</p>
  <div class="controls">
    ${isAdmin() ? `<label class="f">Resource<select id="cPerson">${personOpts(U.person, true)}</select></label>` : ""}
    <label class="f">Week ending (Saturday)<input type="date" id="cWeek" value="${U.week}"></label>
    <button class="btn" data-act="sfWk" data-d="-7">←</button><button class="btn" data-act="sfWk" data-d="7">→</button>
    <button class="btn pri" data-act="sfCopy"${ids.length ? "" : " disabled"}>Copy hours</button>
    <button class="btn" data-act="sfCsv"${ids.length ? "" : " disabled"}>Timecard CSV</button></div>
  <div class="scroll"><table><thead><tr><th>Project / Assignment</th><th>Assignment ID</th>
    ${days.map(d => `<th class="n">${M.fdl(d)}</th>`).join("")}<th class="n">Sum</th><th>Notes</th></tr></thead><tbody>
    ${ids.map(k => { const a = engs()[k] || {};
      return `<tr><td>${esc(a.client || k)}</td><td class="muted">${esc(a.sfId || "–")}</td>
        ${by[k].map(v => `<td class="n num${v ? "" : " zero"}">${v.toFixed(2)}</td>`).join("")}
        <td class="n num"><b>${M.h(by[k].reduce((x, y) => x + y, 0))}</b></td>
        <td class="muted" style="white-space:normal;min-width:200px">${esc((notes[k] || []).join("; "))}</td></tr>`; }).join("")
      || `<tr><td colspan="11" class="muted">No billable hours for ${esc(person || "—")} between ${M.fd(start)} and ${M.fd(end)}.</td></tr>`}
    ${ids.length ? `<tr class="tot"><td>Total</td><td></td>${col.map(v => `<td class="n num">${v.toFixed(2)}</td>`).join("")}
      <td class="n num">${col.reduce((x, y) => x + y, 0).toFixed(2)}</td><td></td></tr>` : ""}
  </tbody></table></div>`;
}

/* ===================== 6 · Prima ===================== */
function vPrima() {
  const start = M.monday(U.from);
  const days = Array.from({ length: 7 }, (_, i) => M.addDays(start, i));
  const by = {};
  M.rows(ents(), { from: start, to: M.addDays(start, 6), person: U.person }).forEach(e => {
    const k = e.person + "|" + e.aid;
    (by[k] ??= Array(7).fill(0))[M.dow(e.date)] += +e.act || 0;
  });
  const list = Object.entries(by);
  return `<h1>Prima log</h1>
  <p class="lede">All actual hours for the week — billable and internal — by person and assignment.</p>
  ${rangeControls()}
  <div class="scroll"><table><thead><tr><th>Person</th><th>Assignment</th>
    ${days.map(d => `<th class="n">${M.fdl(d)}</th>`).join("")}<th class="n">Total</th></tr></thead><tbody>
    ${list.map(([k, v]) => { const [p, aid] = k.split("|"); const a = engs()[aid] || {};
      return `<tr><td>${esc(p)}</td><td>${esc(a.client || aid)}</td>
        ${v.map(x => `<td class="n num${x ? "" : " zero"}">${x ? M.h(x) : "·"}</td>`).join("")}
        <td class="n num"><b>${M.h(v.reduce((x, y) => x + y, 0))}</b></td></tr>`; }).join("")
      || `<tr><td colspan="10" class="muted">No hours logged this week.</td></tr>`}
  </tbody></table></div>`;
}

/* ===================== 7 · Reports ===================== */
const REPORTS = {
  analysis:  "Analysis pack (summary, people, 8-hour check, issues)",
  log:       "Allocation log (every entry)",
  person:    "Person summary",
  project:   "Assignment status & accrual",
  checklist: "Checklist status (every step, every assignment)",
  sf:        "Salesforce timecard import",
  prima:     "Prima weekly hours"
};
function buildReport(type) {
  const an = M.analyse(DB.db(), U.from, U.to, U.person);
  const sheets = [];
  const people = () => [["Person", "Estimated h", "Actual h", "Variance h", "Billable h", "Billable %", "Days at 8 h", "Working days"],
    ...an.per.map(p => [p.person, +p.est.toFixed(2), +p.act.toFixed(2), +(p.act - p.est).toFixed(2), +p.bill.toFixed(2),
      p.act ? +(p.bill / p.act * 100).toFixed(1) : 0, p.ok, an.days.length])];
  if (type === "analysis") {
    sheets.push(["Summary", [[`${APP_NAME} — ${U.from} to ${U.to}`], [],
      ["Estimated h", +an.est.toFixed(2)], ["Actual h", +an.act.toFixed(2)], ["Billable h", +an.bill.toFixed(2)],
      ["Internal h", +an.internal.toFixed(2)], ["Billable % of actual", an.billPct],
      ["Capacity h", an.cap], ["Generated", new Date().toLocaleString()], ["Generated by", S.profile.name]]]);
    sheets.push(["People", people()]);
    sheets.push(["8-hour check", [["Person", ...an.days.flatMap(d => [M.fd(d) + " est", M.fd(d) + " act"]), "Days OK"],
      ...an.per.map(p => [p.person, ...p.byDay.flatMap((x, i) => [+x.toFixed(2), +p.actDay[i].toFixed(2)]), p.ok])]]);
    sheets.push(["Issues", [["Type", "Detail"], ...an.issues.map(i => [i.kind === "bad" ? "8-hour rule" : "Check", i.text])]]);
  }
  if (type === "person") sheets.push(["Person summary", people()]);
  if (type === "log") sheets.push(["Allocation log", [["Date", "Week start", "Person", "Assignment", "Task", "Estimated h", "Actual h", "Billable", "Comments"],
    ...M.rows(ents(), { from: U.from, to: U.to, person: U.person })
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(e => [e.date, M.monday(e.date), e.person, (engs()[e.aid] || {}).client || e.aid, e.task || "",
        e.est ?? "", e.act ?? "", M.isBillable(e, engs()) ? "Yes" : "No", e.comment || ""])]]);
  if (type === "project") sheets.push(["Assignment status", [["Client", "Assignment", "Package", "Owner", "Planned h", "Logged h", "Remaining", "% complete", "Status", "Steps done", "Steps total", "Overdue"],
    ...Object.values(engs()).map(a => { const st = M.assignmentStatus(a, ents()), pr = M.progress(a, M.today());
      return [a.client, a.id, a.pkg, a.person, st.planned, +st.logged.toFixed(2),
        st.planned ? +(st.planned - st.logged).toFixed(2) : "", st.planned ? st.pct : "", st.state, pr.done, pr.total, pr.overdue]; })]]);
  if (type === "checklist") sheets.push(["Checklist", [["Client", "Assignment", "Phase", "Step", "Due", "State", "Planned h"],
    ...Object.values(engs()).flatMap(a => M.steps(a, M.today()).map(s =>
      [a.client, a.id, s.phase, s.title, s.due, s.done ? "Done" : s.locked ? "Locked" : s.overdue ? "Overdue" : "Open", s.est || ""]))]]);
  if (type === "sf") sheets.push(["Timecards", [SF_HEAD, ...(cfg().team || []).flatMap(p => sfRows(p, U.week))]]);
  if (type === "prima") sheets.push(["Prima", [["Person", "Assignment", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Total"],
    ...(() => { const start = M.monday(U.from), by = {};
      M.rows(ents(), { from: start, to: M.addDays(start, 6), person: U.person }).forEach(e => {
        (by[e.person + "|" + e.aid] ??= Array(7).fill(0))[M.dow(e.date)] += +e.act || 0; });
      return Object.entries(by).map(([k, v]) => { const [p, aid] = k.split("|");
        return [p, (engs()[aid] || {}).client || aid, ...v.map(x => +x.toFixed(2)), +v.reduce((x, y) => x + y, 0).toFixed(2)]; });
    })()]]);
  return sheets;
}
function vReports() {
  const sheets = buildReport(U.rpType), first = (sheets[0] || [])[1] || [];
  return `<h1>Reports</h1>
  <p class="lede">Choose a report and the dates, preview the first sheet, then download as Excel (all sheets) or CSV (first sheet).</p>
  <div class="controls">
    <label class="f">Report<select id="cRpType">${Object.entries(REPORTS).map(([k, l]) => `<option value="${k}"${k === U.rpType ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
    <label class="f">From<input type="date" id="cFrom" value="${U.from}"></label>
    <label class="f">To<input type="date" id="cTo" value="${U.to}"></label>
    <label class="f">Person<select id="cPerson">${personOpts(U.person, true)}</select></label>
    <button class="btn pri" data-act="rpXlsx">Download Excel</button>
    <button class="btn" data-act="rpCsv">Download CSV</button></div>
  <p class="muted">Sheets: ${sheets.map(s => esc(s[0])).join(", ") || "none"}</p>
  <div class="scroll"><table><tbody>${first.slice(0, 26).map((r, i) => `<tr>${(r || []).map(c =>
    i === 0 && first.length > 1 ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`).join("")}</tr>`).join("")
    || `<tr><td class="muted">No data for these filters.</td></tr>`}</tbody></table></div>
  ${first.length > 26 ? `<p class="note">Showing 25 of ${first.length - 1} rows.</p>` : ""}`;
}

/* ===================== 8 · Setup ===================== */
function vSetup() {
  const c = cfg();
  return `<h1>Setup</h1>
  <p class="lede">The team, their Salesforce resource IDs, and the BLL week window.</p>
  <h2>Team</h2>
  <div class="card">
    <div class="scroll" style="border:0"><table><thead><tr><th>Name</th><th>Salesforce resource ID</th><th></th></tr></thead><tbody>
      ${(c.team || []).map((p, i) => `<tr>
        <td><input data-team="${i}" value="${esc(p)}" style="width:160px"></td>
        <td><input data-rid="${esc(p)}" value="${esc((c.resIds || {})[p] || "")}" placeholder="a0X…" style="width:200px"></td>
        <td><button class="btn sm" data-act="delTeam" data-i="${i}">Remove</button></td></tr>`).join("")
        || `<tr><td colspan="3" class="muted">No team members yet.</td></tr>`}
    </tbody></table></div>
    <p style="margin:12px 0 0"><button class="btn" data-act="addTeam">+ Add person</button></p>
  </div>
  <h2>Internal activities</h2>
  <div class="card">
    <p class="muted" style="margin:0 0 10px">Where out-of-project hours go — meetings, training, self learning, hardware issues,
      development plans and so on. These are non-billable and show as a separate slice in Team Metrics.</p>
    ${engs()["INTERNAL"] ? pill("ok", "Internal time is set up")
      : `<button class="btn go" data-act="mkInternal">Turn on internal time</button>`}
    ${engs()["INTERNAL"] ? `
    <div class="scroll" style="border:0;margin-top:12px"><table><thead><tr><th>Activity</th><th></th></tr></thead><tbody>
      ${(c.internalTasks || []).map((t, i) => `<tr>
        <td><input data-itask="${i}" value="${esc(t)}" style="width:280px"></td>
        <td><button class="btn sm" data-act="delITask" data-i="${i}">Remove</button></td></tr>`).join("")
        || `<tr><td colspan="2" class="muted">No activities yet.</td></tr>`}
    </tbody></table></div>
    <p style="margin:12px 0 0"><button class="btn" data-act="addITask">+ Add activity</button></p>
    <p class="note">Each activity becomes a row on everyone's Allocation under Internal.</p>` : ""}
  </div>
  <h2>BLL weeks</h2>
  <div class="controls">
    <label class="f">First week (Monday)<input type="date" id="cBllStart" value="${esc(c.bllStart || M.monday(M.today()))}"></label>
    <label class="f">Number of weeks<input type="number" id="cBllWeeks" min="1" max="104" value="${esc(c.bllWeeks || 34)}"></label>
  </div>
  <h2>Service packages</h2>
  <div class="scroll"><table><thead><tr><th>Package</th><th>Type</th><th class="n">Weeks</th><th class="n">Steps</th><th>Phases</th></tr></thead><tbody>
    ${PACKAGES.map(p => { const t = TRACKS[p.id];
      return `<tr><td>${esc(p.label)}</td><td>${esc(p.type)}</td><td class="n num">${t.weeks || "open"}</td>
        <td class="n num">${t.phases.reduce((s, x) => s + x.items.length, 0)}</td>
        <td class="muted">${t.phases.map(x => esc(x.name)).join(" → ")}</td></tr>`; }).join("")}
  </tbody></table></div>
  <p class="note">Packages and their steps live in <code>tracks.js</code>. Edit that file to change the delivery process.</p>`;
}

/* ===================== 9 · Users ===================== */
function vUsers() {
  const list = Object.values(usersOf()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const tokSet = !!(DB.db() || {}).sharedToken;
  return `<h1>Users &amp; sign-ins</h1>
  <p class="lede">Create a username for each person, then give them the passphrase. They sign in from any phone or laptop — no GitHub account needed.</p>
  <h2>Shared team token</h2>
  <div class="card">
    <p style="margin-top:0">${tokSet ? pill("ok", "Set") + " Team sign-ins are working."
      : pill("bad", "Not set") + ` Paste the shared team token — the one limited to <code>${esc(GH.repo)}</code>. Until this is set you cannot create team logins.`}</p>
    <label class="f">Shared team token<input id="shTok" type="password" placeholder="github_pat_…" style="width:100%;max-width:460px"></label>
    <p style="margin:11px 0 0"><button class="btn pri" data-act="saveShared">Save shared token</button></p>
    <p class="note">Stored in your private data repo. Replace it if anyone leaves, then reset every passphrase.</p>
  </div>
  <h2>Team sign-ins</h2>
  <div class="card">
    <label class="f">Add a person — username<input id="newUser" placeholder="anjali" style="width:220px"></label>
    <p style="margin:11px 0 0"><button class="btn pri" data-act="addUser"${tokSet ? "" : " disabled"}>Create sign-in</button></p>
  </div>
  <div class="scroll" style="margin-top:14px"><table><thead><tr><th>Name</th><th>Team name</th><th>Role</th><th>Active</th><th>Sign-in</th></tr></thead><tbody>
    ${list.map(u => `<tr><td style="font-weight:600">${esc(u.name)}</td>
      <td><select data-uid="${esc(u.id)}" data-uf="member"><option value="">– not linked –</option>
        ${(cfg().team || []).map(t => `<option${t === u.member ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></td>
      <td><select data-uid="${esc(u.id)}" data-uf="role"${u.id === S.profile.id ? " disabled" : ""}>
        <option value="user"${u.role !== "admin" ? " selected" : ""}>User</option>
        <option value="admin"${u.role === "admin" ? " selected" : ""}>Admin</option></select></td>
      <td>${u.id === S.profile.id ? pill("ok", "You")
        : `<button class="btn sm" data-act="toggleUser" data-uid="${esc(u.id)}">${u.active ? "Deactivate" : "Activate"}</button>`}</td>
      <td>${String(u.id).startsWith("gh:") ? `<span class="muted">GitHub admin</span>`
        : `<button class="btn sm" data-act="resetPass" data-uid="${esc(u.id)}">New passphrase</button>
           <button class="btn sm" data-act="delUser" data-uid="${esc(u.id)}">Remove</button>`}</td></tr>`).join("")
      || `<tr><td colspan="5" class="muted">No users yet.</td></tr>`}
  </tbody></table></div>
  <div class="card" style="margin-top:16px"><b>What each role can do</b>
    <p style="margin:8px 0 0"><span class="role admin">Admin</span> everything, including Setup, Users, Team Metrics, Prima and Reports.</p>
    <p style="margin:6px 0 0"><span class="role">User</span> their own Dashboard and Allocation, plus BLL and Salesforce to view.</p></div>`;
}

/* ===================== files ===================== */
const csvCell = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
function download(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast("Downloaded " + name);
}
const downloadCsv = (name, aoa) => download(name, new Blob(["\ufeff" + aoa.map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
function xlsx(name, sheets) {
  if (!window.XLSX) { downloadCsv(name.replace(/\.xlsx$/, ".csv"), (sheets[0] || [])[1] || [["No data"]]); return; }
  const wb = XLSX.utils.book_new();
  sheets.forEach(([n, aoa]) => {
    const ws = XLSX.utils.aoa_to_sheet(aoa.length ? aoa : [["No data"]]);
    const w = []; aoa.forEach(r => (r || []).forEach((v, i) => { w[i] = Math.min(46, Math.max(w[i] || 8, String(v ?? "").length + 2)); }));
    ws["!cols"] = w.map(x => ({ wch: x }));
    XLSX.utils.book_append_sheet(wb, ws, String(n).replace(/[\\\/?*\[\]:]/g, "").slice(0, 31));
  });
  XLSX.writeFile(wb, name); toast("Downloaded " + name);
}
function icsFor(a) {
  if (!a.kickoff) { toast("Set a kickoff date first"); return; }
  const [hh, mm] = KICKOFF_IST.split(":").map(Number);
  const st = new Date(Date.UTC(+a.kickoff.slice(0, 4), +a.kickoff.slice(5, 7) - 1, +a.kickoff.slice(8, 10), hh - 5, mm - 30));
  const en = new Date(st.getTime() + 60 * 60 * 1000);
  const z = d => d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Initiatives-Z//Tracker//EN", "BEGIN:VEVENT",
    `UID:${a.id}-kickoff@initiatives-z`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(st)}`, `DTEND:${z(en)}`,
    `SUMMARY:${a.client} | ${a.pkg} | Kickoff`,
    `DESCRIPTION:Kickoff for ${a.client}. Assignment ${a.id}.`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  download(`kickoff-${a.id}.ics`, new Blob([ics], { type: "text/calendar;charset=utf-8" }));
}
function mailFor(a, which) {
  const k = a.kickoff ? M.kickoffTimes(a.kickoff, a.tz, KICKOFF_IST) : { ist: "—", local: "—", tz: a.tz || "—" };
  const v = { client: a.client, package: (TRACKS[a.pkg] || {}).label || a.pkg, owner: a.accountOwner || "there",
    aStart: a.aStart ? M.fd(a.aStart) : "—", aEnd: a.aEnd ? M.fd(a.aEnd) : "—", pEnd: a.pEnd ? M.fd(a.pEnd) : "—",
    kickoffIst: k.ist, kickoffLocal: k.local, tz: k.tz, me: S.profile.name,
    tenant: (a.access || {}).tenant || "[tenant name]", validation: (a.access || {}).validation || "Non-validated",
    sfLink: a.sfLink || "[assignment link]" };
  const t = fillTemplate(which, v);
  const text = `Subject: ${t.subject}\n\n${t.body}`;
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast("Email copied — paste into Outlook"),
    () => download("email.txt", new Blob([text], { type: "text/plain" })));
  else download("email.txt", new Blob([text], { type: "text/plain" }));
}

/* ===================== events ===================== */
$("nav").addEventListener("click", e => { const v = e.target.closest("[data-nav]"); if (v) go("#/" + v.dataset.nav); });

$("app").addEventListener("input", e => {
  const t = e.target, d = t.dataset;
  if (d.e) {
    let v = t.value;
    if (d.f !== "comment") {
      v = v.replace(",", ".");
      if ((v !== "" && isNaN(+v)) || +v < 0 || +v > 24) { t.style.outline = "2px solid var(--bad)"; return; }
      t.style.outline = ""; v = v === "" ? null : +v;
    }
    const key = d.e, cur = ents()[key] || { date: d.d, person: d.p, aid: d.aid, stepId: d.sid, task: d.task, est: null, act: null, comment: "" };
    const nx = { ...cur, [d.f]: v, task: d.task };
    const empty = !(+nx.est) && !(+nx.act) && !String(nx.comment || "").trim();
    if (empty) delete DB.db().entries[key]; else DB.db().entries[key] = nx;
    DB.queue(key, x => { if (empty) delete x.entries[key]; else x.entries[key] = nx; });
    return;
  }
  if (!isAdmin()) return;
  if (d.team !== undefined) { const c = cfg(), old = c.team[+d.team], nw = t.value.trim();
    if (!nw) return; c.team[+d.team] = nw;
    if (c.resIds && c.resIds[old] !== undefined && nw !== old) { c.resIds[nw] = c.resIds[old]; delete c.resIds[old]; }
    DB.queue("cfg", x => { x.cfg = c; }); return; }
  if (d.rid !== undefined) { const c = cfg(); (c.resIds ??= {})[d.rid] = t.value.trim(); DB.queue("cfg", x => { x.cfg = c; }); return; }
  if (d.itask !== undefined) { const c = cfg(); (c.internalTasks ??= [])[+d.itask] = t.value;
    const i = +d.itask, v = t.value;
    DB.queue("itask" + i, x => { (x.cfg.internalTasks ??= [])[i] = v; }); return; }
  if (d.ac !== undefined) {
    const a = engs()[d.id]; if (!a) return;
    (a.access ??= {})[d.ac] = t.value;
    const id = d.id, k = d.ac, v = t.value;
    DB.queue("ac" + id + k, x => { const y = x.engagements[id]; if (y) (y.access ??= {})[k] = v; });
    return; }
});

$("app").addEventListener("change", async e => {
  const t = e.target, d = t.dataset, id = t.id;
  if (id === "cFrom") { U.from = t.value || U.from; return route(); }
  if (id === "cTo") { U.to = t.value || U.to; return route(); }
  if (id === "cPerson") { U.person = t.value; return route(); }
  if (id === "cWeek") { U.week = M.saturday(t.value || U.week); return route(); }
  if (id === "cRpType") { U.rpType = t.value; return route(); }
  if (id === "cBllStart") { const c = cfg(); c.bllStart = M.monday(t.value); DB.queue("cfg", x => { x.cfg = c; }); return route(); }
  if (id === "cBllWeeks") { const c = cfg(); c.bllWeeks = Math.max(1, Math.min(104, +t.value || 34)); DB.queue("cfg", x => { x.cfg = c; }); return route(); }
  if (d.ac === "granted" || d.ac === "validation") {
    const a = engs()[d.id]; if (!a) return;
    (a.access ??= {}).granted = d.ac === "granted" ? t.value === "yes" : a.access.granted;
    if (d.ac === "validation") a.access.validation = t.value;
    await DB.saveNow(x => { x.engagements[d.id] = a; }, "tenant access updated");
    toast(d.ac === "granted" ? (a.access.granted ? "Access granted — later steps unlocked" : "Access marked not granted") : "Saved");
    return route();
  }
  if (d.uid && isAdmin()) {
    const u = usersOf()[d.uid]; if (!u) return;
    u[d.uf] = t.value;
    await DB.saveNow(x => { x.users[d.uid] = u; }, "user updated");
    toast("Saved"); return route();
  }
});

$("app").addEventListener("submit", async e => {
  if (e.target.id !== "asgForm") return;
  e.preventDefault();
  const v = i => ($(i) ? $(i).value.trim() : "");
  const id = v("fId") || "ASG-" + String(Date.now()).slice(-6);
  const a = {
    id, client: v("fClient"), accountOwner: v("fOwner"), website: v("fWeb"), linkedin: v("fLi"),
    tz: v("fTz"), person: v("fPerson"), type: v("fType"), pkg: v("fPkg"), project: v("fProject"),
    aStart: v("fAStart"), aEnd: v("fAEnd"), pStart: v("fPStart"), pEnd: v("fPEnd"), kickoff: v("fKickoff"),
    plannedH: +v("fPlanned") || 0, weeklyH: +v("fWeekly") || 0, sfLink: v("fSf"), billable: true,
    access: (engs()[id] || {}).access || { granted: false, tenant: "", validation: "Non-validated", endDate: v("fPEnd") },
    done: (engs()[id] || {}).done || {}
  };
  if (!a.client || !a.aStart) { toast("Client name and assignment start date are required"); return; }
  try {
    await DB.saveNow(x => { x.engagements[id] = a; }, (engs()[id] ? "update" : "create") + " assignment " + id);
    const n = M.steps(a, M.today()).length;
    toast(`Saved — ${n} checklist step${n === 1 ? "" : "s"} laid out`);
    go("#/a/" + id);
  } catch (err) { toast(err.message); }
});

$("app").addEventListener("click", async e => {
  const open = e.target.closest("[data-open]");
  if (open) return go("#/a/" + open.dataset.open);
  const tick = e.target.closest("[data-tick]");
  if (tick) {
    const a = engs()[tick.dataset.id]; if (!a) return;
    const sid = tick.dataset.tick;
    (a.done ??= {});
    if (a.done[sid]) delete a.done[sid]; else a.done[sid] = { at: Date.now(), by: S.profile.name };
    route();                                   // reflect it at once
    tick.disabled = true;
    try { await DB.saveNow(x => { x.engagements[a.id] = a; }, "checklist step on " + a.id); }
    catch (err) { toast("Could not save: " + err.message); }
    return route();
  }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act, a = engs()[b.dataset.id];
  if (act === "goDash") return go("#/dash");
  if (act === "goNew") return go("#/new");
  if (act === "goAlloc") return go("#/alloc");
  if (act === "editAsg") { $("app").innerHTML = vNew(engs()[b.dataset.id]); return; }
  if (act === "wk") { U.from = M.addDays(U.from, +b.dataset.d); U.to = M.addDays(U.to, +b.dataset.d); return route(); }
  if (act === "thisweek") { U.from = M.monday(M.today()); U.to = M.addDays(U.from, 4); return route(); }
  if (act === "sfWk") { U.week = M.addDays(U.week, +b.dataset.d); return route(); }
  if (act === "ics") return icsFor(a);
  if (act === "mail") return mailFor(a, b.dataset.tpl);
  if (act === "copyEA") {
    M.rows(ents(), { person: b.dataset.p, from: b.dataset.d, to: b.dataset.d }).forEach(x => {
      if (+x.est) { const k = M.entryKey(x.date, x.person, x.aid, x.stepId); const nx = { ...x, act: +x.est };
        DB.db().entries[k] = nx; DB.queue(k, y => { y.entries[k] = nx; }); } });
    toast("Actuals set from estimates"); return route();
  }
  if (act === "sfCopy") {
    const person = isAdmin() ? (U.person === "__all" ? (cfg().team || [])[0] : U.person) : myName();
    const { by } = sfData(person, U.week);
    const text = Object.entries(by).map(([k, v]) => [(engs()[k] || {}).client || k, ...v.map(x => x.toFixed(2))].join("\t")).join("\n");
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast("Copied — paste into the first hours cell"), () => toast("Copy blocked — use Timecard CSV"));
    return;
  }
  if (act === "sfCsv") {
    const person = isAdmin() ? (U.person === "__all" ? (cfg().team || [])[0] : U.person) : myName();
    return downloadCsv(`Timecard_${person}_${U.week}.csv`, [SF_HEAD, ...sfRows(person, U.week)]);
  }
  if (act === "xlsxBll") return xlsx("BLL_Tracker.xlsx", buildReport("project"));
  if (act === "exportDash") return xlsx(`Dashboard_${U.from}_${U.to}.xlsx`, buildReport("analysis"));
  if (act === "rpXlsx") return xlsx(`${U.rpType}_${U.from}_${U.to}.xlsx`, buildReport(U.rpType));
  if (act === "rpCsv") { const s = buildReport(U.rpType)[0]; if (s) downloadCsv(`${U.rpType}_${U.from}_${U.to}.csv`, s[1]); return; }

  if (!isAdmin()) return;
  if (act === "addTeam") { const c = cfg(); (c.team ??= []).push("New person"); await DB.saveNow(x => { x.cfg = c; }, "add team member"); return route(); }
  if (act === "delTeam") { const c = cfg(); const n = c.team[+b.dataset.i];
    if (!confirm(`Remove ${n}? Their recorded hours stay.`)) return;
    c.team.splice(+b.dataset.i, 1); await DB.saveNow(x => { x.cfg = c; }, "remove team member"); return route(); }
  if (act === "addITask") { const c = cfg(); (c.internalTasks ??= []).push("New activity");
    await DB.saveNow(x => { x.cfg.internalTasks = c.internalTasks; }, "add internal activity"); return route(); }
  if (act === "delITask") { const c = cfg(); const n = (c.internalTasks || [])[+b.dataset.i];
    if (!confirm(`Remove "${n}"? Hours already booked to it stay.`)) return;
    c.internalTasks.splice(+b.dataset.i, 1);
    await DB.saveNow(x => { x.cfg.internalTasks = c.internalTasks; }, "remove internal activity"); return route(); }
  if (act === "mkInternal") {
    const a2 = { id: "INTERNAL", aid: "INTERNAL", client: "Internal", pkg: "", person: "", billable: false, plannedH: 0, aStart: M.today(), done: {} };
    await DB.saveNow(x => { x.engagements.INTERNAL = a2;
      if (!x.cfg.internalTasks || !x.cfg.internalTasks.length) x.cfg.internalTasks = DEFAULT_INTERNAL.slice(); },
      "turn on internal time");
    toast("Internal time is on — everyone can now book these activities"); return route();
  }
  if (act === "delAsg") {
    const id = b.dataset.id;
    if (!confirm("Delete this assignment? Recorded hours stay but are no longer grouped under it.")) return;
    await DB.saveNow(x => { delete x.engagements[id]; }, "delete assignment " + id);
    toast("Deleted"); return go("#/dash");
  }
  if (act === "saveShared") {
    const t2 = $("shTok").value.trim(); if (!t2) { toast("Paste the shared token first"); return; }
    await DB.saveNow(x => { x.sharedToken = t2; }, "set shared team token");
    toast("Shared token saved"); return route();
  }
  if (act === "addUser") {
    const name = $("newUser").value.trim(); if (!name) { toast("Enter a username"); return; }
    try {
      const pass = await A.addLogin(name, (DB.db() || {}).sharedToken, A.token());
      const rec = { id: name.toLowerCase(), name, role: "user", active: true, member: "" };
      await DB.saveNow(x => { x.users[rec.id] = rec; }, "add user " + name);
      route();
      prompt(`Sign-in created for ${name}.\n\nSend them the username and this passphrase.\nIt cannot be shown again — copy it now:`, pass);
    } catch (err) { toast(err.message); }
    return;
  }
  if (act === "resetPass") {
    const u = usersOf()[b.dataset.uid]; if (!u) return;
    if (!confirm(`Give ${u.name} a new passphrase? Their current one stops working.`)) return;
    try { const pass = await A.addLogin(u.name, (DB.db() || {}).sharedToken, A.token());
      prompt(`New passphrase for ${u.name} — copy it now:`, pass); } catch (err) { toast(err.message); }
    return;
  }
  if (act === "delUser") {
    const u = usersOf()[b.dataset.uid]; if (!u) return;
    if (!confirm(`Remove ${u.name}? Their recorded hours stay.`)) return;
    try { await A.removeLogin(u.name, A.token()); } catch (err) {}
    await DB.saveNow(x => { delete x.users[u.id]; }, "remove user " + u.name);
    toast("Removed"); return route();
  }
  if (act === "toggleUser") {
    const u = usersOf()[b.dataset.uid]; if (!u) return;
    u.active = !u.active;
    await DB.saveNow(x => { x.users[u.id] = u; }, "update user " + u.name);
    toast(u.active ? "Activated — remember to link a team name" : "Deactivated"); return route();
  }
});

/* ===================== start ===================== */
document.title = APP_NAME + " · " + ORG_LABEL;
A.restore();
boot();
