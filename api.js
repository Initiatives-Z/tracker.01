// =====================================================================
//  api.js · reading and writing db.json in the private repo
//  Saves are queued and batched; concurrent edits are merged, not lost.
// =====================================================================
import { GH } from "./config.js";
import { token, me } from "./auth.js";

const API = "https://api.github.com";
let cache = null, sha = null, dirty = new Map(), timer = null, listeners = {}, busy = 0;

export const db = () => cache;
export const blank = () => ({ cfg: null, engagements: {}, entries: {}, users: {}, sharedToken: "" });

async function gh(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, headers: {
    Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
    Authorization: "Bearer " + token(), ...(opt.headers || {}) } });
  if (r.status === 401) { const e = new Error("Your sign-in has expired. Sign in again."); e.status = 401; throw e; }
  if (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0") throw new Error("GitHub rate limit reached. Wait a few minutes.");
  if (r.status === 404) { const e = new Error("Not found — check config.js and that your token was approved."); e.status = 404; throw e; }
  if (!r.ok) {
    let m = "GitHub error " + r.status; try { m = (await r.json()).message || m; } catch (e) {}
    const e = new Error(m); e.status = r.status; throw e;                 // status must survive
  }
  return r.status === 204 ? null : r.json();
}

function enc(str) {
  const b = new TextEncoder().encode(str); let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
function dec(b64) {
  const bin = atob(String(b64).replace(/\s/g, "")), a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(a);
}

async function fetchDb() {
  const tree = await gh(`/repos/${GH.owner}/${GH.repo}/git/trees/${GH.branch}`);
  const node = (tree.tree || []).find(n => n.path === GH.path);
  if (!node) return { data: blank(), sha: null };
  const blob = await gh(`/repos/${GH.owner}/${GH.repo}/git/blobs/${node.sha}`);
  const text = blob.encoding === "base64" ? dec(blob.content) : blob.content;
  let d; try { d = JSON.parse(text); } catch (e) { throw new Error("db.json in the repo is not valid JSON."); }
  return { data: Object.assign(blank(), d), sha: node.sha };
}
async function currentSha() {
  const tree = await gh(`/repos/${GH.owner}/${GH.repo}/git/trees/${GH.branch}`);
  const n = (tree.tree || []).find(x => x.path === GH.path);
  return n ? n.sha : null;
}

export async function load() {
  const f = await fetchDb(); cache = f.data; sha = f.sha; return cache;
}

/* Apply, then commit. On a clash, re-read and re-apply so nothing is lost. */
async function commit(apply, message) {
  busy++;
  try {
  for (let i = 0; i < 5; i++) {
    const f = await fetchDb();
    apply(f.data);
    const body = { message, content: enc(JSON.stringify(f.data, null, 1)), branch: GH.branch };
    if (f.sha) body.sha = f.sha;
    try {
      const res = await gh(`/repos/${GH.owner}/${GH.repo}/contents/${GH.path}`, { method: "PUT", body: JSON.stringify(body) });
      cache = f.data; sha = res.content.sha; return cache;
    } catch (e) {
      const clash = e.status === 409 || e.status === 422 || /does not match|is at|conflict/i.test(e.message || "");
      if (clash) { await new Promise(r => setTimeout(r, 250 + i * 350)); continue; }
      throw e;
    }
  }
    throw new Error("Could not save — too many people editing at once. Try again.");
  } finally { busy--; }
}
export const isBusy = () => busy > 0 || dirty.size > 0;

const who = () => { const w = me(); return w ? (w.name || w.login || "user") : "user"; };

export function queue(key, fn) {
  dirty.set(key, fn);
  clearTimeout(timer);
  listeners.saving && listeners.saving("Saving…");
  timer = setTimeout(flush, 2000);
}
export async function flush() {
  if (!dirty.size) return;
  const batch = [...dirty.values()], n = dirty.size; dirty.clear();
  try {
    await commit(d => batch.forEach(f => f(d)), `${who()}: update ${n} item${n > 1 ? "s" : ""}`);
    listeners.saving && listeners.saving("");
  } catch (e) {
    batch.forEach((f, i) => dirty.set("retry" + i, f));
    listeners.saving && listeners.saving("Not saved");
    listeners.error && listeners.error(e.message);
  }
}
export async function saveNow(apply, message) {
  // Commit anything already queued first, or this write would re-read from
  // the server and discard those pending edits.
  if (dirty.size) { clearTimeout(timer); await flush(); }
  await commit(apply, `${who()}: ${message}`);
}

export function watch(handlers) {
  listeners = handlers || {};
  setInterval(async () => {
    if (dirty.size || busy || !token()) return;
    if (listeners.hold && listeners.hold()) return;      // user is mid-edit
    try {
      const s = await currentSha();
      if (s && s !== sha) { const f = await fetchDb(); cache = f.data; sha = f.sha; listeners.reload && listeners.reload(); }
    } catch (e) {}
  }, 20000);
}
window.addEventListener("beforeunload", e => { if (dirty.size) { flush(); e.preventDefault(); e.returnValue = ""; } });
