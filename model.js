// =====================================================================
//  model.js · dates, checklist resolution, and every derived number
//  Pure functions over the stored data. No network, no DOM.
// =====================================================================
import { TRACKS } from "./tracks.js";

/* ---------------- dates ---------------- */
export const P = s => { const [a, b, c] = String(s).split("-").map(Number); return new Date(Date.UTC(a, b - 1, c)); };
export const I = d => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = P(s); d.setUTCDate(d.getUTCDate() + n); return I(d); };
export const dow = s => (P(s).getUTCDay() + 6) % 7;                 // 0 = Monday
export const monday = s => addDays(s, -dow(s));
export const saturday = s => addDays(s, 6 - P(s).getUTCDay());
export const nextWorkday = s => { let x = s, g = 0; while (dow(x) > 4 && g++ < 7) x = addDays(x, 1); return x; };
export const workdays = (a, b) => { const o = []; for (let d = a; d <= b && o.length < 400; d = addDays(d, 1)) if (dow(d) < 5) o.push(d); return o; };
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAY = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
export const fd = s => { const d = P(s); return `${String(d.getUTCDate()).padStart(2,"0")}-${MON[d.getUTCMonth()]}`; };
export const fdl = s => `${DAY[dow(s)]} ${fd(s)}`;
export const today = () => I(new Date(Date.now() - new Date().getTimezoneOffset() * 6e4));
export const h = v => { v = Math.round((+v || 0) * 100) / 100; return v ? String(v) : ""; };

/* ---------------- kickoff time across timezones ----------------
   The team proposes 09:00 IST. Show what that is for the client.   */
export function kickoffTimes(dateISO, clientTz, istTime = "09:00") {
  const [hh, mm] = istTime.split(":").map(Number);
  const utcMs = Date.UTC(+dateISO.slice(0,4), +dateISO.slice(5,7) - 1, +dateISO.slice(8,10), hh - 5, mm - 30);
  const at = new Date(utcMs);
  let local = "—", localDay = "";
  try {
    local = new Intl.DateTimeFormat("en-GB", { timeZone: clientTz, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: clientTz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
    if (d !== dateISO) localDay = d < dateISO ? "previous day" : "next day";
  } catch (e) {}
  return { ist: istTime, local, localDay, tz: clientTz || "—" };
}

/* ---------------- checklist resolution ---------------- */
function anchorDate(a, anchor) {
  if (anchor === "projectStart") return a.pStart || a.aStart;
  if (anchor === "projectEnd")   return a.pEnd   || a.aEnd || a.aStart;
  if (anchor === "kickoff")      return a.kickoff || a.aStart;
  return a.aStart;
}

/* Every step of an assignment, with its due date, state and gate. */
export function steps(a, now) {
  const t = TRACKS[a.pkg];
  if (!t) return [];
  const nowD = now || today();
  const out = [];
  t.phases.forEach((ph, pi) => ph.items.forEach(item => {
    const base = anchorDate(a, item.anchor);
    if (!base) return;
    const due = nextWorkday(addDays(base, item.off));
    const locked = item.gate === "access" && !(a.access && a.access.granted);
    const done = !!(a.done && a.done[item.id]);
    out.push({
      ...item, phase: ph.name, phaseIndex: pi, due, locked, done,
      overdue: !done && !locked && due < nowD,
      dueToday: !done && !locked && due === nowD,
      soon: !done && !locked && due > nowD && due <= addDays(nowD, 7)
    });
  }));
  return out.sort((x, y) => x.due.localeCompare(y.due) || x.phaseIndex - y.phaseIndex);
}

export function progress(a, now) {
  const s = steps(a, now);
  const done = s.filter(x => x.done).length;
  return { done, total: s.length, pct: s.length ? Math.round(done / s.length * 100) : 0,
           overdue: s.filter(x => x.overdue).length, locked: s.filter(x => x.locked).length };
}
export function nextStep(a, now) {
  const s = steps(a, now).filter(x => !x.done && !x.locked);
  return s[0] || null;
}
export function phases(a, now) {
  const s = steps(a, now), t = TRACKS[a.pkg];
  if (!t) return [];
  return t.phases.map((ph, i) => {
    const items = s.filter(x => x.phaseIndex === i);
    return { name: ph.name, items,
      done: items.filter(x => x.done).length, total: items.length,
      allLocked: items.length > 0 && items.every(x => x.locked) };
  });
}

/* ---------------- hours ---------------- */
export const entryKey = (date, person, aid, stepId) => `${date}~${person}~${aid}~${stepId || "_"}`;

export function rows(entries, f = {}) {
  const out = [];
  for (const e of Object.values(entries || {})) {
    if (f.person && f.person !== "__all" && e.person !== f.person) continue;
    if (f.from && e.date < f.from) continue;
    if (f.to && e.date > f.to) continue;
    if (f.aid && f.aid !== "__all" && e.aid !== f.aid) continue;
    out.push(e);
  }
  return out;
}
export const sum = (a, k) => a.reduce((s, e) => s + (+e[k] || 0), 0);

/* Billable = anything booked to a client assignment. Internal is not. */
export const isBillable = (e, assignments) => {
  const a = assignments[e.aid];
  return !!(a && a.billable !== false && a.aid !== "INTERNAL");
};

export function analyse(db, from, to, person = "__all") {
  const A = db.engagements || {}, E = db.entries || {};
  const team = person === "__all" ? (db.cfg?.team || []) : [person];
  const days = workdays(from, to);
  const R = rows(E, { from, to, person });
  const per = team.map(u => {
    const r = R.filter(e => e.person === u);
    const byDay = days.map(d => sum(r.filter(e => e.date === d), "est"));
    return { person: u, est: sum(r, "est"), act: sum(r, "act"),
      bill: sum(r.filter(e => isBillable(e, A)), "act"),
      ok: byDay.filter(x => Math.abs(x - 8) < 0.01).length,
      byDay, actDay: days.map(d => sum(r.filter(e => e.date === d), "act")) };
  });
  const est = sum(R, "est"), act = sum(R, "act");
  const bill = sum(R.filter(e => isBillable(e, A)), "act");
  const issues = [];
  per.forEach(p => p.byDay.forEach((x, i) => {
    if (Math.abs(x - 8) > 0.01) issues.push({ kind: "bad", text: `${p.person} · ${fdl(days[i])}: estimated ${h(x) || 0} h, expected 8 h` });
  }));
  const noEst = R.filter(e => +e.act && !(+e.est));
  if (noEst.length) issues.push({ kind: "warn", text: `${noEst.length} rows have actual hours that were never estimated` });
  Object.values(A).forEach(a => {
    const logged = sum(rows(E, { aid: a.id }), "act"), planned = +a.plannedH || 0;
    if (planned && logged / planned >= 0.9) issues.push({ kind: logged > planned ? "bad" : "warn",
      text: `${a.client} is at ${Math.round(logged / planned * 100)}% of planned hours` });
  });
  return { days, per, est, act, bill, internal: act - bill, issues,
    cap: 8 * days.length * team.length,
    billPct: act ? Math.round(bill / act * 100) : 0 };
}

export function assignmentStatus(a, entries) {
  const logged = sum(rows(entries, { aid: a.id }), "act");
  const planned = +a.plannedH || 0;
  const pct = planned ? logged / planned : 0;
  let state = "Not started";
  if (pct > 1) state = "Over budget";
  else if (pct >= 0.9) state = "At risk";
  else if (logged > 0) state = "On track";
  return { logged, planned, pct: Math.round(pct * 100), state };
}
