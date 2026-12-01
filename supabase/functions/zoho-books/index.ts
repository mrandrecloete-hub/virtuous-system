// Two-way sync between Zoho Books time entries and the app's time_entries, for all staff (matched by e-mail address).
// Rules: Zoho wins when both sides changed; deletions are never copied; app entries that existed before syncing started
// are never created in Zoho; anything that cannot be matched exactly is held and listed, not guessed.
// Secrets: ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, optional ZOHO_DC. Redirect URI: <SUPABASE_URL>/functions/v1/zoho-books
// Deploy: supabase functions deploy zoho-books --no-verify-jwt   (callers are checked inside)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const SCOPES = "ZohoBooks.projects.READ,ZohoBooks.projects.CREATE,ZohoBooks.projects.UPDATE,ZohoBooks.settings.READ";
const MAX_WRITES = 60; // new or changed Zoho entries per run (Zoho limits calls per minute and per day)
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) ?? "";
const DCS = ["com", "eu", "in", "com.au", "jp", "ca", "sa"];
const cfg = () => {
  const dc = DCS.includes(env("ZOHO_DC")) ? env("ZOHO_DC") : "com", host = dc === "ca" ? "zohocloud.ca" : "zoho." + dc;
  return { id: env("ZOHO_CLIENT_ID"), secret: env("ZOHO_CLIENT_SECRET"), accounts: "https://accounts." + host,
    api: (dc === "ca" ? "https://www.zohoapis.ca" : "https://www.zohoapis." + dc) + "/books/v3",
    redirect: env("SUPABASE_URL").replace(/\/+$/, "") + "/functions/v1/zoho-books" };
};
const service = () => createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { autoRefreshToken: false, persistSession: false } });
const must = (r: any) => { if (r.error) throw new Error("Database: " + r.error.message); return r.data; };

const norm = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const minsOfHHMM = (s: unknown) => { const m = /^(\d{1,3}):(\d{2})/.exec(String(s ?? "")); return m ? +m[1] * 60 + +m[2] : 0; };
const hhmm = (min: number) => String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
const appSig = (a: any, clientName: string) => JSON.stringify([a.user_id, a.work_date, Math.round(Number(a.hours) * 60), norm(clientName), norm(a.project), norm(a.task), String(a.notes ?? "").trim()]);
const zohoSig = (z: any) => JSON.stringify([z.user_id, z.log_date, minsOfHHMM(z.log_time), z.project_id, z.task_id, String(z.notes ?? "").trim(), z.billed_status ?? ""]);

async function all(db: any, table: string, cols: string, from?: [string, string]) {
  const out: any[] = [];
  for (let i = 0; ; i += 1000) {
    let q = db.from(table).select(cols).order("id").range(i, i + 999);
    if (from) q = q.gte(from[0], from[1]);
    const d = must(await q); out.push(...d); if (d.length < 1000) return out;
  }
}

async function token(db: any, row: any) {
  if (row.access_token && row.access_expires_at && Date.parse(row.access_expires_at) - Date.now() > 120_000) return row.access_token;
  const c = cfg();
  const r = await fetch(c.accounts + "/oauth/v2/token", { method: "POST", body: new URLSearchParams({ refresh_token: row.refresh_token, client_id: c.id, client_secret: c.secret, grant_type: "refresh_token" }) });
  const b = await r.json().catch(() => ({}));
  if (!b.access_token) throw new Error("Zoho did not give an access token (" + (b.error || r.status) + "). Connect Zoho Books again.");
  must(await db.from("zoho_books").update({ access_token: b.access_token, access_expires_at: new Date(Date.now() + (Number(b.expires_in) || 3600) * 1000).toISOString() }).eq("id", 1));
  return b.access_token as string;
}
async function zcall(tok: string, method: string, path: string, query: Record<string, string>, body?: unknown) {
  const r = await fetch(cfg().api + path + "?" + new URLSearchParams(query), { method, headers: { Authorization: "Zoho-oauthtoken " + tok, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const b: any = await r.json().catch(() => ({}));
  if (!r.ok || (b.code !== undefined && b.code !== 0)) { const e: any = new Error(b.message || "Zoho error " + r.status); e.stop = r.status === 429 || r.status === 401; throw e; }
  return b;
}
async function zlist(tok: string, path: string, key: string, query: Record<string, string>) {
  const out: any[] = [];
  for (let page = 1; page <= 100; page++) {
    const b = await zcall(tok, "GET", path, { ...query, page: String(page), per_page: "200" });
    if (!Array.isArray(b[key])) throw new Error("Unexpected answer from Zoho for " + path);
    out.push(...b[key]); if (!b.page_context?.has_more_page) return out;
  }
  throw new Error("Too many pages from Zoho. Choose a later start date.");
}

export async function sync(db: any, preview: boolean) {
  const row = must(await db.from("zoho_books").select("*").eq("id", 1).single());
  if (!row.refresh_token || !row.org_id || !row.from_date) throw new Error("Zoho Books is not connected yet.");
  const tok = await token(db, row), org = { organization_id: row.org_id };
  const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10); // Windhoek
  // read everything first; any failure here stops the run before a single change
  const zUsers = await zlist(tok, "/users", "users", org);
  const zEntries = (await zlist(tok, "/projects/timeentries", "time_entries", { ...org, from_date: row.from_date, to_date: today }))
    .filter((z) => z.log_date >= row.from_date && !z.timer_started_at);
  const profiles = await all(db, "profiles", "id,email,name,access_enabled");
  const clients = await all(db, "clients", "id,name,billable");
  const entries = await all(db, "time_entries", "id,user_id,client_id,work_date,task,hours,notes,project,status,billed", ["work_date", row.from_date]);
  const links = await all(db, "zoho_books_links", "*");
  const first = !row.last_sync_at;

  const pById = new Map(profiles.map((p) => [p.id, p])), pByMail = new Map(profiles.map((p) => [norm(p.email), p]));
  const zuByMail = new Map(zUsers.map((u) => [norm(u.email), u])), zuById = new Map(zUsers.map((u) => [u.user_id, u]));
  const cById = new Map(clients.map((c) => [c.id, c])), cByName = new Map(clients.map((c) => [norm(c.name), c]));
  const eById = new Map(entries.map((e) => [e.id, e])), zById = new Map(zEntries.map((z) => [z.time_entry_id, z]));
  const linkE = new Set(links.map((l) => l.entry_id).filter(Boolean)), linkZ = new Set(links.map((l) => l.zoho_id).filter(Boolean));
  const profileOf = (z: any) => pByMail.get(norm(zuById.get(z.user_id)?.email || "-"));
  const cname = (e: any) => cById.get(e.client_id)?.name ?? "";
  const res: any = { intoApp: 0, intoZoho: 0, updatedApp: 0, updatedZoho: 0, matched: 0, olderNotSent: 0, held: [] as string[], waiting: 0, preview };
  const label = (date: string, who: string, what: string, why: string) => res.held.push(`${date} ${who}: ${what} - ${why}`);
  let writes = 0;

  const saveLink = async (l: any) => { if (preview) return; l.updated_at = new Date().toISOString();
    must(l.id ? await db.from("zoho_books_links").update(l).eq("id", l.id) : await db.from("zoho_books_links").insert(l)); };
  async function clientId(z: any) {
    const name = String(z.customer_name ?? "").trim(); if (!name) return null;
    let c = cByName.get(norm(name));
    if (!c) { if (preview) return null; c = must(await db.from("clients").insert({ name, hourly_rate: 0, billable: !!z.is_billable }).select("id,name,billable").single()); cByName.set(norm(name), c); cById.set(c.id, c); }
    return c.id;
  }
  async function fromZoho(z: any, userId: string) {
    const o: any = { user_id: userId, client_id: await clientId(z), work_date: z.log_date, hours: Math.round(minsOfHHMM(z.log_time) / 60 * 100) / 100,
      project: String(z.project_name ?? "").slice(0, 120) || null, task: String(z.task_name ?? "").slice(0, 200) || "(no task)", notes: String(z.notes ?? "").slice(0, 1000) || null };
    if (z.billed_status === "invoiced") o.billed = true; else if (z.billed_status === "unbilled") o.billed = false;
    return o;
  }

  // ---- Zoho project and task lookup (only what is needed) ----
  let projects: any[] | null = null; const tasks = new Map<string, any[]>();
  async function target(e: any): Promise<{ why?: string; body?: any }> {
    const p = pById.get(e.user_id), zu = p && zuByMail.get(norm(p.email));
    if (!zu) return { why: "no Zoho Books user with this person's e-mail address" };
    const min = Math.round(Number(e.hours) * 60); if (min <= 0) return { why: "no hours" };
    if (!norm(e.project)) return { why: "no project on the entry" };
    projects ??= await zlist(tok, "/projects", "projects", org);
    let m = projects.filter((x) => norm(x.project_name) === norm(e.project));
    if (m.length > 1 || (cname(e) && m.length)) m = m.filter((x) => norm(x.customer_name) === norm(cname(e)));
    if (m.length !== 1) return { why: m.length ? "more than one Zoho project matches" : `no Zoho project "${e.project}" for this customer` };
    const pid = m[0].project_id;
    if (!tasks.has(pid)) tasks.set(pid, await zlist(tok, `/projects/${pid}/tasks`, "task", org));
    const t = tasks.get(pid)!.filter((x) => norm(x.task_name) === norm(e.task));
    if (t.length !== 1) return { why: `no single Zoho task "${e.task}" in that project` };
    return { body: { project_id: pid, task_id: t[0].task_id, user_id: zu.user_id, log_date: e.work_date, log_time: hhmm(min), notes: String(e.notes ?? "").slice(0, 500), is_billable: cById.get(e.client_id)?.billable ?? false } };
  }

  // ---- 1. entries already linked ----
  for (const l of links) {
    if (!l.entry_id || !l.zoho_id) continue;
    const e = eById.get(l.entry_id), z = zById.get(l.zoho_id);
    if (!e || !z) {
      const why = !e && !z ? "gone from both sides or older than the start date" : !e ? "not in the app (deleted?); Zoho kept" : "not in Zoho (deleted?); app kept";
      if (e) label(e.work_date, pById.get(e.user_id)?.name ?? "?", e.task, why); else if (z) label(z.log_date, z.user_name ?? "?", z.task_name, why);
      continue;
    }
    const zs = zohoSig(z), as = appSig(e, cname(e));
    try {
      if (zs !== l.zoho_sig) {
        const p = profileOf(z); if (!p) { label(z.log_date, z.user_name, z.task_name, "this Zoho user is not in the app"); continue; }
        const o = await fromZoho(z, p.id);
        // a note longer than Zoho allows is kept when Zoho only holds its first 500 characters
        if (String(e.notes ?? "").slice(0, 500).trim() === String(z.notes ?? "").trim()) o.notes = e.notes;
        res.updatedApp++;
        if (!preview) { must(await db.from("time_entries").update(o).eq("id", e.id)); await saveLink({ ...l, zoho_sig: zs, app_sig: appSig({ ...e, ...o }, cById.get(o.client_id)?.name ?? ""), problem: null }); }
      } else if (as !== l.app_sig) {
        if (e.status === "Rejected") continue;
        if (z.billed_status === "invoiced") { label(e.work_date, pById.get(e.user_id)?.name ?? "?", e.task, "already invoiced in Zoho; change not sent"); continue; }
        // keep Zoho's project and task unless the app's own project, task or customer changed
        const was = JSON.parse(l.app_sig), now = JSON.parse(as), moved = [3, 4, 5].some((i) => was[i] !== now[i]);
        let body: any;
        if (moved) { const t = await target(e); if (t.why) { label(e.work_date, pById.get(e.user_id)?.name ?? "?", e.task, t.why); continue; } body = t.body; }
        else { const p = pById.get(e.user_id), zu = p && zuByMail.get(norm(p.email)); if (!zu) continue;
          body = { project_id: z.project_id, task_id: z.task_id, user_id: zu.user_id, log_date: e.work_date, log_time: hhmm(Math.round(Number(e.hours) * 60)), notes: String(e.notes ?? "").slice(0, 500) }; }
        body.is_billable = z.is_billable;
        if (writes >= MAX_WRITES) { res.waiting++; continue; }
        writes++; res.updatedZoho++;
        if (!preview) { const b = await zcall(tok, "PUT", "/projects/timeentries/" + z.time_entry_id, org, body); await saveLink({ ...l, app_sig: as, zoho_sig: zohoSig(b.time_entry), problem: null }); }
      }
    } catch (x: any) { if (x.stop) throw x; label(e.work_date, pById.get(e.user_id)?.name ?? "?", e.task, x.message); }
  }

  // ---- 2. Zoho entries not seen before: link to the same app entry, otherwise copy into the app ----
  const free = entries.filter((e) => !linkE.has(e.id) || links.some((l) => l.entry_id === e.id && !l.zoho_id));
  const taken = new Set<string>();
  const fresh = zEntries.filter((z) => !linkZ.has(z.time_entry_id));
  const sameCore = (e: any, z: any, p: any) => !taken.has(e.id) && e.user_id === p.id && e.work_date === z.log_date && Math.round(Number(e.hours) * 60) === minsOfHHMM(z.log_time);
  const exact = (e: any, z: any) => norm(e.task) === norm(z.task_name) && (norm(e.project) === norm(z.project_name) || norm(cname(e)) === norm(z.customer_name));
  const pairs = new Map<string, any>();
  for (const strict of [true, false]) for (const z of fresh) { // exact matches first, then same person, day, hours and customer or project
    const p = profileOf(z); if (!p || pairs.has(z.time_entry_id)) continue;
    const hit = free.find((e) => sameCore(e, z, p) && (strict ? exact(e, z) : norm(cname(e)) === norm(z.customer_name) || norm(e.project) === norm(z.project_name)));
    if (hit) { taken.add(hit.id); pairs.set(z.time_entry_id, hit); }
  }
  for (const z of fresh) {
    const p = profileOf(z); if (!p) { label(z.log_date, z.user_name, z.task_name, "this Zoho user is not in the app"); continue; }
    const hit = pairs.get(z.time_entry_id), min = minsOfHHMM(z.log_time);
    if (!hit && (min <= 0 || min > 1440)) { label(z.log_date, p.name, z.task_name, "hours are empty or over 24"); continue; }
    if (hit) {
      res.matched++;
      const old = links.find((l) => l.entry_id === hit.id);
      await saveLink({ ...(old ?? {}), entry_id: hit.id, zoho_id: z.time_entry_id, app_sig: appSig(hit, cname(hit)), zoho_sig: zohoSig(z), problem: null });
      if (!preview && z.billed_status === "invoiced" && !hit.billed) must(await db.from("time_entries").update({ billed: true }).eq("id", hit.id));
      continue;
    }
    res.intoApp++;
    if (preview) continue;
    const o = { ...(await fromZoho(z, p.id)), status: "Approved" };
    const made = must(await db.from("time_entries").insert(o).select("id").single());
    await saveLink({ entry_id: made.id, zoho_id: z.time_entry_id, app_sig: appSig(o, cById.get(o.client_id)?.name ?? ""), zoho_sig: zohoSig(z), problem: null });
  }

  // ---- 3. app entries with no Zoho entry ----
  for (const e of free) {
    if (taken.has(e.id)) continue;
    const old = links.find((l) => l.entry_id === e.id);
    if (old?.problem === "before") continue;
    if (first) { res.olderNotSent++; await saveLink({ entry_id: e.id, problem: "before" }); continue; }
    if (e.status === "Rejected") continue;
    const who = pById.get(e.user_id)?.name ?? "?";
    try {
      if (fresh.some((z) => profileOf(z)?.id === e.user_id && sameCore(e, z, profileOf(z)))) { label(e.work_date, who, e.task, "Zoho has an entry with the same day and hours; check for a duplicate"); continue; }
      const t = await target(e); if (t.why) { label(e.work_date, who, e.task, t.why); continue; }
      if (writes >= MAX_WRITES) { res.waiting++; continue; }
      writes++; res.intoZoho++;
      if (preview) continue;
      // claim the entry first, so an interrupted run can never create it in Zoho twice
      const claim = old ?? must(await db.from("zoho_books_links").insert({ entry_id: e.id, problem: "sending" }).select("*").single());
      if (old?.problem === "sending") { writes--; res.intoZoho--; label(e.work_date, who, e.task, "an earlier send was interrupted; check Zoho before entering it again"); continue; }
      if (old) await saveLink({ ...old, problem: "sending" });
      let b: any;
      try { b = await zcall(tok, "POST", "/projects/timeentries", org, t.body); }
      catch (x: any) { await saveLink({ ...claim, problem: null }); throw x; }
      const z = b.time_entry ?? b.time_entries?.[0];
      await saveLink({ ...claim, zoho_id: z.time_entry_id, app_sig: appSig(e, cname(e)), zoho_sig: zohoSig(z), problem: null });
    } catch (x: any) { if (x.stop) throw x; label(e.work_date, who, e.task, x.message); }
  }
  res.heldCount = res.held.length; res.held = res.held.slice(0, 200);
  return res;
}

async function run(db: any, preview: boolean) {
  const now = new Date(), until = new Date(now.getTime() + 150_000).toISOString();
  const got = must(await db.from("zoho_books").update({ lock_until: until }).eq("id", 1).or(`lock_until.is.null,lock_until.lt.${now.toISOString()}`).select("id"));
  if (!got.length) return { busy: true };
  try {
    const r = await sync(db, preview);
    if (!preview) must(await db.from("zoho_books").update({ last_sync_at: new Date().toISOString(), last_result: r }).eq("id", 1));
    return r;
  } catch (x: any) {
    if (!preview) await db.from("zoho_books").update({ last_result: { error: x.message, at: new Date().toISOString() } }).eq("id", 1);
    throw x;
  } finally { await db.from("zoho_books").update({ lock_until: null }).eq("id", 1); }
}

async function adminId(req: Request) {
  const auth = req.headers.get("Authorization"); if (!auth) return null;
  const me = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } } });
  const { data } = await me.auth.getUser(); if (!data?.user) return null;
  const { data: p } = await me.from("profiles").select("role,access_enabled").eq("id", data.user.id).single();
  return p?.role === "admin" && p.access_enabled ? data.user.id : null;
}

async function post(req: Request) {
  const b: any = await req.json().catch(() => ({})); const db = service();
  if (b.action === "poke") {
    const row = must(await db.from("zoho_books").select("poke_key,enabled").eq("id", 1).single());
    if (b.key !== row.poke_key) return json({ error: "not allowed" }, 403);
    if (!row.enabled) return json({ off: true });
    const job = run(db, false).catch((x) => console.error("zoho-books", x.message));
    const rt = (globalThis as any).EdgeRuntime; if (rt?.waitUntil) rt.waitUntil(job); else await job;
    return json({ ok: true });
  }
  const uid = await adminId(req); if (!uid) return json({ error: "Only an administrator can manage the Zoho Books sync." }, 403);
  const c = cfg();
  const status = async () => { const r = must(await db.from("zoho_books").select("*").eq("id", 1).single());
    return { configured: !!(c.id && c.secret), redirect: c.redirect, connected: !!r.refresh_token, org: r.org_name, enabled: r.enabled, from: r.from_date, lastSync: r.last_sync_at, last: r.last_result }; };
  if (b.action === "status") return json(await status());
  if (b.action === "connect") {
    if (!c.id || !c.secret) return json({ error: "Add the Zoho client ID and secret in Supabase first." }, 409);
    const state = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
    let ret = ""; try { const x = new URL(String(b.return)); if (x.protocol === "https:") ret = x.origin + x.pathname; } catch { /* none */ }
    must(await db.from("zoho_books").update({ oauth_state: state, oauth_state_at: new Date().toISOString(), oauth_user: uid, return_url: ret }).eq("id", 1));
    return json({ url: c.accounts + "/oauth/v2/auth?" + new URLSearchParams({ scope: SCOPES, client_id: c.id, response_type: "code", access_type: "offline", prompt: "consent", redirect_uri: c.redirect, state }) });
  }
  if (b.action === "preview" || b.action === "start") {
    const from = String(b.from ?? "");
    const row = must(await db.from("zoho_books").select("from_date,last_sync_at").eq("id", 1).single());
    if (!row.last_sync_at) { if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return json({ error: "Choose a start date." }, 400); must(await db.from("zoho_books").update({ from_date: from }).eq("id", 1)); }
    if (b.action === "preview") return json({ result: await run(db, true) });
    must(await db.from("zoho_books").update({ enabled: true, function_url: c.redirect }).eq("id", 1));
    return json({ result: await run(db, false) });
  }
  if (b.action === "stop") { must(await db.from("zoho_books").update({ enabled: false }).eq("id", 1)); return json(await status()); }
  return json({ error: "unknown action" }, 400);
}

async function callback(url: URL) {
  const say = (t: string, s = 200) => new Response(t, { status: s, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  const db = service(), c = cfg(), state = url.searchParams.get("state") ?? "", code = url.searchParams.get("code") ?? "";
  const row = must(await db.from("zoho_books").select("*").eq("id", 1).single());
  if (!state || state !== row.oauth_state || Date.now() - Date.parse(row.oauth_state_at) > 600_000) return say("This link is not valid or has expired. Go back to the app and press Connect again.", 400);
  must(await db.from("zoho_books").update({ oauth_state: null }).eq("id", 1));
  if (!code) return say("Zoho did not connect. Nothing was changed.", 400);
  const r = await fetch(c.accounts + "/oauth/v2/token", { method: "POST", body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: c.redirect, grant_type: "authorization_code" }) });
  const b = await r.json().catch(() => ({}));
  if (!b.refresh_token) return say("Zoho did not accept the connection (" + (b.error || r.status) + ").", 400);
  const orgs = (await zcall(b.access_token, "GET", "/organizations", {})).organizations ?? [];
  const org = orgs.find((o: any) => /virtu/i.test(o.name)) ?? (orgs.length === 1 ? orgs[0] : null);
  if (!org) return say("Could not tell which Zoho Books organisation to use. Found: " + orgs.map((o: any) => o.name).join(", "), 400);
  // a different organisation starts afresh
  if (row.org_id && row.org_id !== org.organization_id) must(await db.from("zoho_books_links").delete().not("id", "is", null));
  must(await db.from("zoho_books").update({ refresh_token: b.refresh_token, access_token: b.access_token, access_expires_at: new Date(Date.now() + 3500_000).toISOString(), org_id: org.organization_id, org_name: org.name, enabled: false, ...(row.org_id !== org.organization_id ? { last_sync_at: null, last_result: null } : {}) }).eq("id", 1));
  await db.from("audit_log").insert({ actor_id: row.oauth_user, action: "UPDATE", table_name: "zoho_books", row_id: "1", detail: { connected: org.name } });
  return say("Zoho Books is connected to " + org.name + ". Close this tab and go back to the app.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (req.method === "GET") return await callback(new URL(req.url));
    if (req.method === "POST") return await post(req);
    return json({ error: "method not allowed" }, 405);
  } catch (e) { console.error("zoho-books", (e as Error).message); return json({ error: (e as Error).message }, 500); }
});
