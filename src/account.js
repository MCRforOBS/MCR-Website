// MCR | Website: online accounts for studio Owners, Administrators and the
// people they invite (MCR-Manager docs/LICENSING.md §10a and DESIGN.md
// §10.5; owner 2026-12-20 and 2026-12-23). Students never have one.
//
// - Optional: MCR works without one. Crew accounts stay in each studio.
// - Kept in the D1 database bound as ACCOUNTS_DB, apart from beta sign-ups.
// - Passwords are stored only as salted PBKDF2 hashes; sessions only as a
//   hash of the cookie's random token. Nothing here is ever logged.
// - Deleting an account deletes everything we hold about it at once.
// - No marketing email. Product-update email is a choice (off by default).
// - Email (src/email.js, Resend): confirming the address and resetting a
//   password, by single-use links whose tokens are kept only as hashes.
//
// - Linking a studio's Primary Core and getting back in through it:
//   src/studio.js.
// - Organizations, invitations and signing in to Manager: src/org.js.
//
// Not yet: changing the email address, Google / Microsoft / GitHub sign-in.

import { emailReady, resetEmail, sendEmail, verifyEmail } from "./email.js";
import { forgetOrgs, handleOrgAccount, inviteByToken, newNumber, orgList, orgsInTheWay, stopManaging } from "./org.js";
import { managerDownload } from "./download.js";
import { forgetStudios, handleStudioAccount, studioList } from "./studio.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    org TEXT,
    school INTEGER NOT NULL DEFAULT 0,
    updates INTEGER NOT NULL DEFAULT 0,
    password TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account_id)`,
  `CREATE TABLE IF NOT EXISTS attempts (
    email TEXT PRIMARY KEY COLLATE NOCASE,
    failures INTEGER NOT NULL,
    locked_until INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tokens (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS tokens_account ON tokens (account_id, kind)`,
  // Wrong invite codes lately, by a hash of the address trying (salted by
  // the day, gone within the hour).
  `CREATE TABLE IF NOT EXISTS signup_tries (who TEXT NOT NULL, at INTEGER NOT NULL)`,
];
/** Columns added after the first version; adding one that is there fails harmlessly. */
const ADDED = [
  "ALTER TABLE accounts ADD COLUMN verified INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE accounts ADD COLUMN number TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS accounts_number ON accounts (number)",
];

const ROLES = ["owner", "admin"];
/** The role of an account made from an invitation. */
const INVITED = "member";
const LIMITS = { name: 100, email: 254, org: 150 };
const PASSWORD_MIN = 10;
const PASSWORD_MAX = 200;
/** Workers allows PBKDF2 up to 100,000 rounds. */
const ROUNDS = 100_000;
const SESSION_DAYS = 30;
const COOKIE = "mcr_session";
/** How long emailed links work, and how many of each kind an hour. */
const VERIFY_SECONDS = 2 * 86400;
const RESET_SECONDS = 3600;
const EMAILS_PER_HOUR = 3;
/** Wrong passwords before an account waits, and for how long. */
const MAX_FAILURES = 5;
const LOCK_SECONDS = 15 * 60;

let ready = false;

export async function handleAccount(request, env, url) {
  if (!env.ACCOUNTS_DB) return reply(503, { error: "Accounts aren't set up on this site yet." });
  if (request.method !== "GET" && request.method !== "POST") return reply(405, { error: "Not allowed." });
  // Only this site's own page may change anything (with the Strict cookie,
  // this keeps other sites from acting for someone who is signed in).
  if (request.method === "POST") {
    const origin = request.headers.get("Origin");
    if (origin !== url.origin) return reply(403, { error: "Use the form on this site." });
    if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) {
      return reply(415, { error: "Use the form on this site." });
    }
  }
  try {
    if (!ready) {
      for (const sql of SCHEMA) await env.ACCOUNTS_DB.prepare(sql).run();
      for (const sql of ADDED) await env.ACCOUNTS_DB.prepare(sql).run().catch(() => {});
      ready = true;
    }
    const action = url.pathname.slice("/api/account/".length);
    const db = env.ACCOUNTS_DB;
    if (request.method === "GET") {
      if (action === "studios") return handleStudioAccount(action, request, db, {});
      if (action === "orgs") return handleOrgAccount(action, request, db, env, {}, url);
      if (action === "me") return me(request, db);
      if (action === "download") {
        if (!(await signedIn(request, db))) return reply(401, { error: "Sign in first." });
        return managerDownload(env);
      }
      if (action === "export") return exportAll(request, db);
      return reply(404, { error: "Not found." });
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return reply(400, { error: "Use the form on this site." });
    const studioReply = await handleStudioAccount(action, request, db, body);
    if (studioReply) return studioReply;
    const orgReply = await handleOrgAccount(action, request, db, env, body, url);
    if (orgReply) return orgReply;
    switch (action) {
      case "signup":
        return signUp(request, db, env, body, url);
      case "verify":
        return verify(db, body);
      case "invite-look":
        return lookAtInvite(db, body);
      case "resend":
        return resend(request, db, env, url);
      case "forgot":
        return forgot(db, env, body, url);
      case "reset":
        return resetPassword(db, body, url);
      case "signin":
        return signIn(db, body, url);
      case "signout":
        return signOut(request, db, url);
      case "update":
        return update(request, db, body);
      case "password":
        return changePassword(request, db, body, url);
      case "delete":
        return deleteAccount(request, db, body, url);
      default:
        return reply(404, { error: "Not found." });
    }
  } catch {
    return reply(500, { error: "Something went wrong on our side. Try again in a minute." });
  }
}

// ---- Actions ----

/** Anyone may sign up only where SIGNUP is "open"; otherwise it takes the
 * invite code (the Cloudflare secret SIGNUP_CODE) or an emailed invitation. */
export const signupOpen = (env) => env.SIGNUP === "open";
const CODE_MIN = 10;
const TRIES_PER_HOUR = 10;

/** What's wrong with the invite code, if anything. */
async function codeProblem(request, db, env, typed) {
  const code = (env.SIGNUP_CODE ?? "").trim().toLowerCase();
  if (code.length < CODE_MIN) return reply(403, { error: "New accounts are by invitation only right now. Open the link in your invitation email." });
  const t = Math.floor(Date.now() / 1000);
  const who = await sha256(`${Math.floor(t / 86400)}|${request.headers.get("CF-Connecting-IP") ?? ""}`);
  await db.prepare("DELETE FROM signup_tries WHERE at < ?1").bind(t - 3600).run();
  const recent = await db.prepare("SELECT COUNT(*) AS n FROM signup_tries WHERE who = ?1").bind(who).first();
  if ((recent?.n ?? 0) >= TRIES_PER_HOUR) return reply(429, { error: "Too many wrong codes. Try again in an hour." });
  const given = text(typed, 100).toLowerCase();
  if (given && (await sha256(given)) === (await sha256(code))) return null;
  if (given) await db.prepare("INSERT INTO signup_tries (who, at) VALUES (?1, ?2)").bind(who, t).run();
  return reply(403, { error: given ? "That invite code isn't right." : "Type your invite code." });
}

async function signUp(request, db, env, body, url) {
  const name = text(body.name, LIMITS.name);
  const email = text(body.email, LIMITS.email).toLowerCase();
  const org = text(body.org, LIMITS.org) || null;
  // Opened from an invitation sent to this address: that proves the address,
  // and it's the only way in for people who aren't Owners or Administrators.
  const invited = await inviteByToken(db, body.invite);
  const proven = !!invited && invited.email.toLowerCase() === email;
  if (invited && !proven) return reply(400, { error: "Use the email address the invitation was sent to." });
  if (!proven && !signupOpen(env)) {
    const problem = await codeProblem(request, db, env, body.signup_code);
    if (problem) return problem;
  }
  if (proven && body.not_student !== true) {
    return reply(400, { error: "Online accounts aren't for students yet. Tick the box to say you aren't one." });
  }
  const role = proven ? INVITED : ROLES.includes(body.role) ? body.role : null;
  const password = typeof body.password === "string" ? body.password : "";
  if (!name) return reply(400, { error: "Type your name." });
  if (!validEmail(email)) return reply(400, { error: "Type a valid email address." });
  if (!role) return reply(400, { error: "Choose Owner or Administrator." });
  const weak = passwordProblem(password);
  if (weak) return reply(400, { error: weak });
  if (body.agree !== true) return reply(400, { error: "Tick the box to agree to how we keep your account." });

  const taken = await db.prepare("SELECT 1 FROM accounts WHERE email = ?1").bind(email).first();
  if (taken) return reply(409, { error: "There's already an account with that email. Sign in instead." });

  const id = crypto.randomUUID();
  const number = await newNumber(db, "accounts");
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO accounts (id, email, name, role, org, school, updates, password, created_at, updated_at, number, verified)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10, ?11)`,
    )
    .bind(id, email, name, role, org, body.school === true ? 1 : 0, body.updates === true ? 1 : 0, await hashPassword(password), now, number, proven ? 1 : 0)
    .run();
  if (proven) return startSession(db, id, url, 201);
  // The account works either way; the page says whether the email went.
  const sent = await sendLink(db, env, url, { id, email, name }, "verify");
  return startSession(db, id, url, 201, { email_sent: sent === "sent", email_ready: emailReady(env) });
}

/** Who an invitation is for, before signing in: only for whoever holds the
 *  emailed link. */
async function lookAtInvite(db, body) {
  const inv = await inviteByToken(db, body.token);
  if (!inv) return reply(404, { error: "That invitation has expired or was taken back. Ask for a new one." });
  return reply(200, { org: inv.org, email: inv.email });
}

async function verify(db, body) {
  const row = await useToken(db, body.token, "verify");
  if (!row) return reply(400, { error: "That confirmation link has expired or was already used. Sign in to get a new one." });
  await db.prepare("UPDATE accounts SET verified = 1 WHERE id = ?1").bind(row.account_id).run();
  return reply(200, { verified: true });
}

async function resend(request, db, env, url) {
  const account = await signedIn(request, db);
  if (!account) return reply(401, { error: "Sign in first." });
  if (account.verified) return reply(200, { verified: true });
  const sent = await sendLink(db, env, url, account, "verify");
  if (sent === "busy") return reply(429, { error: "We've sent a few already. Check your spam folder, or try again in an hour." });
  if (sent !== "sent") return reply(503, { error: noEmail(env) });
  return reply(200, { sent: true });
}

async function forgot(db, env, body, url) {
  if (!emailReady(env)) return reply(503, { error: noEmail(env) });
  const email = text(body.email, LIMITS.email).toLowerCase();
  if (!validEmail(email)) return reply(400, { error: "Type a valid email address." });
  const account = await db.prepare("SELECT id, email, name FROM accounts WHERE email = ?1").bind(email).first();
  // The same answer whether or not there's an account, so this can't be
  // used to find out who has one.
  if (account) await sendLink(db, env, url, account, "reset");
  return reply(200, { sent: true });
}

async function resetPassword(db, body, url) {
  const password = typeof body.password === "string" ? body.password : "";
  const weak = passwordProblem(password);
  if (weak) return reply(400, { error: weak });
  const row = await useToken(db, body.token, "reset");
  if (!row) return reply(400, { error: "That reset link has expired or was already used. Ask for a new one." });
  // Opening the emailed link also proves the address is theirs.
  await db.batch([
    db.prepare("UPDATE accounts SET password = ?2, verified = 1, updated_at = ?3 WHERE id = ?1")
      .bind(row.account_id, await hashPassword(password), new Date().toISOString()),
    db.prepare("DELETE FROM sessions WHERE account_id = ?1").bind(row.account_id),
    ...(await stopManaging(db, row.account_id)),
    db.prepare("DELETE FROM tokens WHERE account_id = ?1 AND kind = 'reset'").bind(row.account_id),
  ]);
  const account = await db.prepare("SELECT email FROM accounts WHERE id = ?1").bind(row.account_id).first();
  if (account) await db.prepare("DELETE FROM attempts WHERE email = ?1").bind(account.email).run();
  return startSession(db, row.account_id, url, 200);
}

async function signIn(db, body, url) {
  const email = text(body.email, LIMITS.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password.slice(0, PASSWORD_MAX) : "";
  const wrong = { error: "That email and password don't match." };
  if (!validEmail(email) || !password) return reply(400, wrong);

  const now = Math.floor(Date.now() / 1000);
  const attempt = await db.prepare("SELECT failures, locked_until FROM attempts WHERE email = ?1").bind(email).first();
  if (attempt && attempt.locked_until > now) {
    const minutes = Math.ceil((attempt.locked_until - now) / 60);
    return reply(429, { error: `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` });
  }
  const account = await db.prepare("SELECT id, password FROM accounts WHERE email = ?1").bind(email).first();
  // Check a password even when there's no account, so the answer takes
  // the same time either way.
  const ok = await checkPassword(password, account ? account.password : DUMMY_HASH);
  if (!account || !ok) {
    // Count on from earlier misses, or start again once a wait has ended.
    const failures = (attempt && attempt.locked_until === 0 ? attempt.failures : 0) + 1;
    const lockedUntil = failures >= MAX_FAILURES ? now + LOCK_SECONDS : 0;
    await db
      .prepare(
        `INSERT INTO attempts (email, failures, locked_until) VALUES (?1, ?2, ?3)
         ON CONFLICT(email) DO UPDATE SET failures = ?2, locked_until = ?3`,
      )
      .bind(email, failures, lockedUntil)
      .run();
    return reply(401, wrong);
  }
  await db.prepare("DELETE FROM attempts WHERE email = ?1").bind(email).run();
  return startSession(db, account.id, url, 200);
}

async function signOut(request, db, url) {
  const token = cookie(request);
  if (token) await db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await sha256(token)).run();
  return reply(200, { ok: true }, clearCookie(url));
}

async function me(request, db) {
  const account = await signedIn(request, db);
  // Not signed in is an ordinary answer here, not an error.
  if (!account) return reply(200, { signed_in: false });
  return reply(200, view(account));
}

async function update(request, db, body) {
  const account = await signedIn(request, db);
  if (!account) return reply(401, { error: "Sign in first." });
  const name = body.name === undefined ? account.name : text(body.name, LIMITS.name);
  if (!name) return reply(400, { error: "Type your name." });
  const org = body.org === undefined ? account.org : text(body.org, LIMITS.org) || null;
  const role = account.role === INVITED || body.role === undefined ? account.role : ROLES.includes(body.role) ? body.role : null;
  if (!role) return reply(400, { error: "Choose Owner or Administrator." });
  const school = body.school === undefined ? account.school : body.school === true ? 1 : 0;
  const updates = body.updates === undefined ? account.updates : body.updates === true ? 1 : 0;
  await db
    .prepare("UPDATE accounts SET name = ?2, org = ?3, role = ?4, school = ?5, updates = ?6, updated_at = ?7 WHERE id = ?1")
    .bind(account.id, name, org, role, school, updates, new Date().toISOString())
    .run();
  return reply(200, view({ ...account, name, org, role, school, updates }));
}

async function changePassword(request, db, body, url) {
  const account = await signedIn(request, db);
  if (!account) return reply(401, { error: "Sign in first." });
  if (!(await checkPassword(String(body.current ?? "").slice(0, PASSWORD_MAX), account.password))) {
    return reply(401, { error: "Your current password isn't right." });
  }
  const next = typeof body.next === "string" ? body.next : "";
  const weak = passwordProblem(next);
  if (weak) return reply(400, { error: weak });
  await db
    .prepare("UPDATE accounts SET password = ?2, updated_at = ?3 WHERE id = ?1")
    .bind(account.id, await hashPassword(next), new Date().toISOString())
    .run();
  // Every other sign-in ends; this one starts fresh.
  await db.batch([db.prepare("DELETE FROM sessions WHERE account_id = ?1").bind(account.id), ...(await stopManaging(db, account.id))]);
  return startSession(db, account.id, url, 200);
}

async function deleteAccount(request, db, body, url) {
  const account = await signedIn(request, db);
  if (!account) return reply(401, { error: "Sign in first." });
  if (!(await checkPassword(String(body.password ?? "").slice(0, PASSWORD_MAX), account.password))) {
    return reply(401, { error: "That password isn't right." });
  }
  const stuck = await orgsInTheWay(db, account.id);
  if (stuck) return reply(409, { error: stuck });
  // Everything we hold about the account goes, at once.
  await db.batch([
    ...(await forgetOrgs(db, account)),
    ...(await forgetStudios(db, account.id)),
    db.prepare("DELETE FROM sessions WHERE account_id = ?1").bind(account.id),
    db.prepare("DELETE FROM tokens WHERE account_id = ?1").bind(account.id),
    db.prepare("DELETE FROM attempts WHERE email = ?1").bind(account.email),
    db.prepare("DELETE FROM accounts WHERE id = ?1").bind(account.id),
  ]);
  return reply(200, { deleted: true }, clearCookie(url));
}

async function exportAll(request, db) {
  const account = await signedIn(request, db);
  if (!account) return reply(401, { error: "Sign in first." });
  const sessions = await db
    .prepare("SELECT expires_at FROM sessions WHERE account_id = ?1")
    .bind(account.id)
    .all();
  const data = {
    about: "Everything MCR | Master Control Room Suite keeps about your online account.",
    account: view(account),
    organizations: (await orgList(db, account)).map((o) => ({ name: o.name, number: o.number, roles: o.roles })),
    linked_studios: await studioList(db, account.id),
    signed_in_sessions: (sessions.results ?? []).map((s) => ({ expires: new Date(s.expires_at * 1000).toISOString() })),
    password: "Kept only as a salted hash; nobody can read it back.",
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="mcr-account.json"',
      "Cache-Control": "no-store",
    },
  });
}

// ---- Sessions ----

// ---- Emailed links ----

/** Makes a single-use link and emails it: "sent", "busy" (too many lately) or "off". */
async function sendLink(db, env, url, account, kind) {
  if (!emailReady(env)) return "off";
  const now = Math.floor(Date.now() / 1000);
  const recent = await db
    .prepare("SELECT COUNT(*) AS n FROM tokens WHERE account_id = ?1 AND kind = ?2 AND created_at > ?3")
    .bind(account.id, kind, now - 3600)
    .first();
  if ((recent?.n ?? 0) >= EMAILS_PER_HOUR) return "busy";
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const life = kind === "reset" ? RESET_SECONDS : VERIFY_SECONDS;
  await db.batch([
    db.prepare("DELETE FROM tokens WHERE expires_at < ?1").bind(now),
    db.prepare("INSERT INTO tokens (token_hash, account_id, kind, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(await sha256(token), account.id, kind, now, now + life),
  ]);
  const link = `${url.origin}/account/?${kind}=${token}`;
  const mail = kind === "reset" ? resetEmail(account.name, link) : verifyEmail(account.name, link);
  // The link's own hash names the email, so a retry never sends it twice.
  const key = `${kind}-${(await sha256(token)).slice(0, 32)}`;
  return (await sendEmail(env, { to: account.email, ...mail, key })) ? "sent" : "off";
}

/** Checks a link's token and uses it up. */
async function useToken(db, token, kind) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const hash = await sha256(token);
  const row = await db
    .prepare("SELECT account_id FROM tokens WHERE token_hash = ?1 AND kind = ?2 AND expires_at > ?3")
    .bind(hash, kind, Math.floor(Date.now() / 1000))
    .first();
  if (row) await db.prepare("DELETE FROM tokens WHERE token_hash = ?1").bind(hash).run();
  return row ?? null;
}

function noEmail(env) {
  return emailReady(env)
    ? "We couldn't send the email just now. Try again in a few minutes."
    : "Email isn't set up on this site yet.";
}

async function startSession(db, accountId, url, status, extra = {}) {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < ?1").bind(Math.floor(Date.now() / 1000)),
    db.prepare("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?1, ?2, ?3)").bind(await sha256(token), accountId, expires),
  ]);
  const account = await db.prepare("SELECT * FROM accounts WHERE id = ?1").bind(accountId).first();
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return reply(status, { ...view(account), ...extra }, {
    "Set-Cookie": `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure}`,
  });
}

export async function signedIn(request, db) {
  const token = cookie(request);
  if (!token) return null;
  const row = await db
    .prepare(
      `SELECT a.* FROM sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ?1 AND s.expires_at > ?2`,
    )
    .bind(await sha256(token), Math.floor(Date.now() / 1000))
    .first();
  // Accounts from before numbers get theirs the next time they're used.
  if (row && !row.number) {
    row.number = await newNumber(db, "accounts");
    await db.prepare("UPDATE accounts SET number = ?2 WHERE id = ?1 AND number IS NULL").bind(row.id, row.number).run();
  }
  return row ?? null;
}

function cookie(request) {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=") || null;
  }
  return null;
}

function clearCookie(url) {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}` };
}

// ---- Passwords ----

function passwordProblem(p) {
  if (p.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters for your password.`;
  if (p.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters for your password.`;
  return null;
}

async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16)), rounds = ROUNDS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256);
  return `pbkdf2-sha256$${rounds}$${base64url(salt)}$${base64url(new Uint8Array(bits))}`;
}

export async function checkPassword(password, stored) {
  const [kind, rounds, salt, hash] = String(stored).split("$");
  if (kind !== "pbkdf2-sha256" || !rounds || !salt || !hash) return false;
  const again = await hashPassword(password, fromBase64url(salt), Number(rounds));
  return sameText(again.split("$")[3], hash);
}

/** A stored hash of a random password, checked when no account matches. */
const DUMMY_HASH = "pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---- Helpers ----

function view(a) {
  return {
    signed_in: true,
    id: a.id,
    number: a.number ?? null,
    name: a.name,
    email: a.email,
    role: a.role,
    org: a.org,
    school: !!a.school,
    verified: !!a.verified,
    updates: !!a.updates,
    created: a.created_at,
  };
}

export function text(v, max) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function validEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

export async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return base64url(new Uint8Array(d));
}

export function base64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function reply(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}
