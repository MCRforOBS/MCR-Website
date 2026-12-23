// MCR | Website: linking a studio (its Primary Core) to an online account,
// and getting back into a studio through that account (MCR-Manager
// docs/LICENSING.md §10a, owner 2026-12-20).
//
// MCR | Manager asks for a short code (like signing in to a TV app); the
// Owner approves it here while signed in; Manager collects the answer.
// - Link: Manager sends the Core ID, the studio's name and a random link
//   secret only it and this site know. Nothing else about the studio comes
//   online: no crew, no students, no shows.
// - Recover: Manager proves it holds the link secret; once the linked
//   account approves, it gets a one-time grant (HMAC with the link secret)
//   that lets it reset an Owner password. A reset file is the same grant
//   for studios without internet, downloaded here.
// Nothing here is logged.

import { base64url, checkPassword, reply, sha256, signedIn, text } from "./account.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS studios (
    core_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    studio TEXT NOT NULL,
    secret TEXT NOT NULL,
    linked_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS studios_account ON studios (account_id)`,
  `CREATE TABLE IF NOT EXISTS studio_requests (
    device_hash TEXT PRIMARY KEY,
    user_code TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL,
    core_id TEXT NOT NULL,
    studio TEXT NOT NULL,
    secret TEXT,
    status TEXT NOT NULL,
    account_id TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
];

const CODE_SECONDS = 600;
const GRANT_SECONDS = 900;
const FILE_DAYS = 7;
const PROOF_WINDOW = 300;
const REQUESTS_PER_HOUR = 10;
/** No 0/O, 1/I: easy to read off a screen and type. */
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

let ready = false;

async function ensure(db) {
  if (ready) return;
  for (const sql of SCHEMA) await db.prepare(sql).run();
  ready = true;
}

const now = () => Math.floor(Date.now() / 1000);

// ---- Manager's side: /api/core/* ----

export async function handleCore(request, env, url) {
  const db = env.ACCOUNTS_DB;
  if (!db) return reply(503, { error: "Online accounts aren't set up on this site yet." });
  if (request.method !== "POST") return reply(405, { error: "Not allowed." });
  // Manager isn't a web page and sends no Origin; another website may not
  // start requests on someone's behalf.
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return reply(403, { error: "Not allowed." });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply(400, { error: "Bad request." });
  try {
    await ensure(db);
    switch (url.pathname.slice("/api/core/".length)) {
      case "start":
        return start(db, body, url);
      case "poll":
        return poll(db, body);
      case "status":
        return status(db, body);
      case "unlink":
        return unlinkFromStudio(db, body);
      default:
        return reply(404, { error: "Not found." });
    }
  } catch {
    return reply(500, { error: "Something went wrong on our side. Try again in a minute." });
  }
}

async function start(db, body, url) {
  const purpose = body.purpose === "recover" ? "recover" : body.purpose === "link" ? "link" : null;
  const coreId = coreIdOf(body.core_id);
  if (!purpose || !coreId) return reply(400, { error: "Bad request." });
  let studio;
  let secret = null;
  if (purpose === "link") {
    studio = text(body.studio, 80) || "My studio";
    if (typeof body.secret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.secret)) {
      return reply(400, { error: "Bad request." });
    }
    secret = body.secret;
  } else {
    const linked = await provenStudio(db, body, "recover", coreId);
    if (!linked) return reply(403, { error: "This studio isn't linked to an online account, or its link has changed." });
    studio = linked.studio;
  }
  const t = now();
  const recent = await db
    .prepare("SELECT COUNT(*) AS n FROM studio_requests WHERE core_id = ?1 AND created_at > ?2")
    .bind(coreId, t - 3600)
    .first();
  if ((recent?.n ?? 0) >= REQUESTS_PER_HOUR) {
    return reply(429, { error: "Too many codes for this studio. Try again in an hour." });
  }
  const device = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const userCode = newUserCode();
  await db.batch([
    db.prepare("DELETE FROM studio_requests WHERE expires_at < ?1").bind(t),
    db.prepare(
      `INSERT INTO studio_requests (device_hash, user_code, purpose, core_id, studio, secret, status, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7, ?8)`,
    ).bind(await sha256(device), userCode, purpose, coreId, studio, secret, t, t + CODE_SECONDS),
  ]);
  return reply(200, {
    device_code: device,
    user_code: userCode,
    verify_url: `${url.origin}/account/?code=${userCode}`,
    expires_in: CODE_SECONDS,
    interval: 3,
  });
}

async function poll(db, body) {
  if (typeof body.device_code !== "string" || body.device_code.length > 100) return reply(400, { error: "Bad request." });
  const hash = await sha256(body.device_code);
  const req = await db.prepare("SELECT * FROM studio_requests WHERE device_hash = ?1").bind(hash).first();
  if (!req || req.expires_at < now()) {
    if (req) await db.prepare("DELETE FROM studio_requests WHERE device_hash = ?1").bind(hash).run();
    return reply(200, { status: "expired" });
  }
  if (req.status === "pending") return reply(200, { status: "pending" });
  // An answer is collected once.
  await db.prepare("DELETE FROM studio_requests WHERE device_hash = ?1").bind(hash).run();
  if (req.status !== "approved") return reply(200, { status: "denied" });
  const account = await db.prepare("SELECT email FROM accounts WHERE id = ?1").bind(req.account_id).first();
  if (!account) return reply(200, { status: "denied" });
  if (req.purpose === "link") {
    await db
      .prepare(
        `INSERT INTO studios (core_id, account_id, studio, secret, linked_at) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(core_id) DO UPDATE SET account_id = ?2, studio = ?3, secret = ?4, linked_at = ?5`,
      )
      .bind(req.core_id, req.account_id, req.studio, req.secret, new Date().toISOString())
      .run();
    return reply(200, { status: "approved", account: maskEmail(account.email) });
  }
  const linked = await db
    .prepare("SELECT secret FROM studios WHERE core_id = ?1 AND account_id = ?2")
    .bind(req.core_id, req.account_id)
    .first();
  if (!linked) return reply(200, { status: "denied" });
  const grant = await makeGrant(linked.secret, req.core_id, GRANT_SECONDS);
  return reply(200, { status: "approved", account: maskEmail(account.email), grant });
}

async function status(db, body) {
  const coreId = coreIdOf(body.core_id);
  if (!coreId) return reply(400, { error: "Bad request." });
  const linked = await provenStudio(db, body, "status", coreId);
  if (!linked) return reply(200, { linked: false });
  const account = await db.prepare("SELECT email FROM accounts WHERE id = ?1").bind(linked.account_id).first();
  return reply(200, { linked: !!account, account: account ? maskEmail(account.email) : null });
}

async function unlinkFromStudio(db, body) {
  const coreId = coreIdOf(body.core_id);
  if (!coreId) return reply(400, { error: "Bad request." });
  const linked = await provenStudio(db, body, "unlink", coreId);
  if (linked) await db.prepare("DELETE FROM studios WHERE core_id = ?1").bind(coreId).run();
  return reply(200, { unlinked: true });
}

/** The studio's link, if the request proves it holds the link secret. */
async function provenStudio(db, body, action, coreId) {
  const ts = Number(body.ts);
  if (!Number.isInteger(ts) || Math.abs(now() - ts) > PROOF_WINDOW || typeof body.proof !== "string") return null;
  const linked = await db.prepare("SELECT * FROM studios WHERE core_id = ?1").bind(coreId).first();
  if (!linked) return null;
  const expected = await hmac(linked.secret, `mcr-proof-v1|${action}|${coreId}|${ts}`);
  return sameText(expected, body.proof) ? linked : null;
}

// ---- The account page's side: /api/account/studio-* ----

/** Returns a reply for the studio actions of the account page, or null. */
export async function handleStudioAccount(action, request, db, body) {
  if (!["studios", "studio-request", "studio-answer", "studio-unlink", "studio-reset-file"].includes(action)) return null;
  await ensure(db);
  const account = await signedIn(request, db);
  if (!account) return reply(401, { error: "Sign in first." });
  if (action === "studios") return studios(db, account);
  if (action === "studio-request") return lookUp(db, account, body);
  if (action === "studio-answer") return answer(db, account, body);
  if (action === "studio-unlink") return unlinkHere(db, account, body);
  return resetFile(db, account, body);
}

export async function forgetStudios(db, accountId) {
  await ensure(db);
  return [
    db.prepare("DELETE FROM studios WHERE account_id = ?1").bind(accountId),
    db.prepare("DELETE FROM studio_requests WHERE account_id = ?1").bind(accountId),
  ];
}

export async function studioList(db, accountId) {
  await ensure(db);
  const rows = await db
    .prepare("SELECT core_id, studio, linked_at FROM studios WHERE account_id = ?1 ORDER BY linked_at")
    .bind(accountId)
    .all();
  return rows.results ?? [];
}

async function studios(db, account) {
  return reply(200, { studios: await studioList(db, account.id) });
}

async function findCode(db, code) {
  const c = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (c.length !== 8) return null;
  const req = await db
    .prepare("SELECT * FROM studio_requests WHERE user_code = ?1 AND status = 'pending' AND expires_at > ?2")
    .bind(`${c.slice(0, 4)}-${c.slice(4)}`, now())
    .first();
  return req ?? null;
}

async function lookUp(db, account, body) {
  const req = await findCode(db, body.code);
  if (!req) return reply(404, { error: "That code has expired or was already used. Start again in MCR | Manager." });
  const problem = await refuse(db, account, req);
  return reply(200, {
    purpose: req.purpose,
    studio: req.studio,
    core_id: req.core_id,
    expires_in: Math.max(0, req.expires_at - now()),
    problem,
  });
}

/** Why this account can't approve the request, if it can't. */
async function refuse(db, account, req) {
  if (!account.verified) return "Confirm your email first (use the link we sent), then come back to this page.";
  if (req.purpose === "recover") {
    const linked = await db.prepare("SELECT account_id FROM studios WHERE core_id = ?1").bind(req.core_id).first();
    if (!linked || linked.account_id !== account.id) return "This studio is linked to a different online account. Sign in with that one.";
  }
  return null;
}

async function answer(db, account, body) {
  const req = await findCode(db, body.code);
  if (!req) return reply(404, { error: "That code has expired or was already used. Start again in MCR | Manager." });
  if (body.approve !== true) {
    await db.prepare("UPDATE studio_requests SET status = 'denied', account_id = ?2 WHERE device_hash = ?1").bind(req.device_hash, account.id).run();
    return reply(200, { denied: true });
  }
  const problem = await refuse(db, account, req);
  if (problem) return reply(403, { error: problem });
  await db.prepare("UPDATE studio_requests SET status = 'approved', account_id = ?2 WHERE device_hash = ?1").bind(req.device_hash, account.id).run();
  return reply(200, { approved: true, purpose: req.purpose, studio: req.studio });
}

async function unlinkHere(db, account, body) {
  const coreId = coreIdOf(body.core_id);
  if (!coreId) return reply(400, { error: "Bad request." });
  await db.prepare("DELETE FROM studios WHERE core_id = ?1 AND account_id = ?2").bind(coreId, account.id).run();
  return reply(200, { studios: await studioList(db, account.id) });
}

async function resetFile(db, account, body) {
  const coreId = coreIdOf(body.core_id);
  if (!coreId) return reply(400, { error: "Bad request." });
  if (!account.verified) return reply(403, { error: "Confirm your email first (use the link we sent)." });
  if (!(await checkPassword(String(body.password ?? "").slice(0, 200), account.password))) {
    return reply(401, { error: "That password isn't right." });
  }
  const linked = await db
    .prepare("SELECT * FROM studios WHERE core_id = ?1 AND account_id = ?2")
    .bind(coreId, account.id)
    .first();
  if (!linked) return reply(404, { error: "That studio isn't linked to this account." });
  const grant = await makeGrant(linked.secret, coreId, FILE_DAYS * 86400);
  return reply(200, {
    kind: "mcr-studio-reset",
    version: 1,
    about: "Lets MCR | Manager on this studio's Primary Core set a new Owner password once. Keep it private; it stops working after 7 days.",
    studio: linked.studio,
    ...grant,
  });
}

// ---- Helpers ----

async function makeGrant(secret, coreId, life) {
  const nonce = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const expires = now() + life;
  const mac = await hmac(secret, `mcr-grant-v1|reset-owner|${coreId}|${nonce}|${expires}`);
  return { core_id: coreId, nonce, expires, mac };
}

async function hmac(secret, message) {
  const raw = Uint8Array.from(atob(secret.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return base64url(new Uint8Array(sig));
}

function coreIdOf(v) {
  return typeof v === "string" && /^[0-9a-fA-F-]{36}$/.test(v) ? v.toLowerCase() : null;
}

function newUserCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const s = Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

function maskEmail(email) {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 1)}${"•".repeat(Math.max(1, Math.min(6, name.length - 1)))}@${domain}`;
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
