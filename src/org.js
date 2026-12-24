// MCR | Website: organizations, their people, and signing in to MCR |
// Manager with an online account (MCR-Manager docs/DESIGN.md §10.5, owner
// 2026-12-23).
//
// - An organization has members with roles. Roles are set once per
//   organization and stay the same at every one of its computers until an
//   Owner or Administrator changes them. An invitation's end date only
//   limits accepting it, never the membership it led to.
// - Online accounts are for Owners, Administrators and the people they
//   invite. Students are never invited (each invitation says so).
// - Signing in: Manager shows a code, the person approves it here, Manager
//   collects who they are and their roles. An Owner's or Administrator's
//   new computer joins at once; anyone else's waits for Allow.
// - Managing an organization from inside Manager needs its own approval,
//   for one person on one computer. It's kept apart from the computer's own
//   token, and what they may do is looked up again on every request.
// - Signing in to a studio from another computer of the same organization
//   needs no second password: that computer holds a key for each person who
//   signed in there, and this site answers with a proof for one connection
//   to one studio. The studio's Core checks it by itself (`studio` below).
// - Studios keep running without this site: Manager keeps its own copy and
//   checks back when it can. Shows, scripts and settings never come here.
// Nothing here is logged.

import { base64url, reply, sha256, signedIn, text } from "./account.js";
import { emailReady, inviteEmail, sendEmail } from "./email.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS orgs (
    id TEXT PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS members (
    org_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    roles TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (org_id, account_id)
  )`,
  `CREATE INDEX IF NOT EXISTS members_account ON members (account_id)`,
  `CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    org_id TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE,
    roles TEXT NOT NULL,
    invited_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS invites_org ON invites (org_id)`,
  `CREATE TABLE IF NOT EXISTS invite_log (org_id TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS computers (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    added_at TEXT NOT NULL,
    seen_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS computers_org ON computers (org_id)`,
  `CREATE TABLE IF NOT EXISTS computer_people (
    computer_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    PRIMARY KEY (computer_id, account_id)
  )`,
  `CREATE TABLE IF NOT EXISTS computer_requests (
    device_hash TEXT PRIMARY KEY,
    user_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    computer_id TEXT,
    status TEXT NOT NULL,
    account_id TEXT,
    org_id TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  // A code that asks to manage the organization from a computer, and who
  // Manager says is asking.
  `CREATE TABLE IF NOT EXISTS manage_requests (
    device_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS computer_managers (
    computer_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    used_at INTEGER NOT NULL,
    PRIMARY KEY (computer_id, account_id)
  )`,
  // What one person on one computer signs in to the organization's studios
  // with, and who may be added to a studio's computer because they did.
  `CREATE TABLE IF NOT EXISTS studio_keys (
    token_hash TEXT PRIMARY KEY,
    computer_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    used_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS studio_keys_whose ON studio_keys (computer_id, account_id)`,
  `CREATE TABLE IF NOT EXISTS studio_people (
    computer_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    PRIMARY KEY (computer_id, account_id)
  )`,
  // How many codes were asked for lately, by a hash of the address asking
  // (salted by the day, gone within the hour).
  `CREATE TABLE IF NOT EXISTS computer_starts (who TEXT NOT NULL, at INTEGER NOT NULL)`,
];

/** The stock roles, as Manager and Core know them (MCR-Common mcr-accounts). */
const ROLES = [
  "owner", "administrator", "engineer", "technical_director", "director", "producer", "graphics_operator",
  "replay_operator", "audio_operator", "presenter_operator", "stage_manager", "operator", "captioner", "viewer",
];
const CODE_SECONDS = 600;
/** How long an approved sign-in waits for Allow. */
const WAIT_SECONDS = 3600;
const INVITE_DAYS = 14;
const INVITES_PER_DAY = 50;
const STARTS_PER_HOUR = 20;
/** Managing from a computer ends after this long without being used. */
const MANAGE_IDLE = 90 * 86400;
/** So does signing in to studios, and this many keys are kept for one person
 *  on one computer (each sign-in by code makes a new one). */
const STUDIO_IDLE = 90 * 86400;
const STUDIO_KEYS = 5;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

let ready = false;

async function ensure(db) {
  if (ready) return;
  for (const sql of SCHEMA) await db.prepare(sql).run();
  ready = true;
}

const now = () => Math.floor(Date.now() / 1000);
const manages = (roles) => roles.includes("owner") || roles.includes("administrator");

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---- Manager's side: /api/computer/* ----

export async function handleComputer(request, env, url) {
  const db = env.ACCOUNTS_DB;
  if (!db) return reply(503, { error: "Online accounts aren't set up on this site yet." });
  if (request.method !== "POST") return reply(405, { error: "Not allowed." });
  // Manager isn't a web page and sends no Origin.
  if (request.headers.get("Origin")) return reply(403, { error: "Not allowed." });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply(400, { error: "Bad request." });
  try {
    await ensure(db);
    switch (url.pathname.slice("/api/computer/".length)) {
      case "start":
        return await start(db, body, url, request);
      case "poll":
        return await poll(db, body);
      case "check":
        return await check(db, body);
      case "leave":
        return await leave(db, body);
      case "manage":
        return await manage(db, body, env, url);
      case "studio":
        return await studio(db, body);
      default:
        return reply(404, { error: "Not found." });
    }
  } catch (e) {
    return refusal(e);
  }
}

function refusal(e) {
  if (e instanceof Refused) return reply(e.status, { error: e.message });
  return reply(500, { error: "Something went wrong on our side. Try again in a minute." });
}

/** The computer a token belongs to, or null. */
async function computerOf(db, token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return db.prepare("SELECT * FROM computers WHERE token_hash = ?1").bind(await sha256(token)).first();
}

/** Someone wants to sign in on a computer: a code to approve. `token`: the
 *  computer is already in an organization. */
async function start(db, body, url, request) {
  const name = text(body.name, 60) || "A computer";
  let computer = null;
  if (body.token !== undefined) {
    computer = await computerOf(db, body.token);
    if (!computer) return reply(410, { error: "This computer was taken out of its organization." });
  }
  const managing = body.manage === undefined ? null : text(body.manage, 60);
  if (managing !== null && (!computer || !managing)) return reply(400, { error: "Bad request." });
  const t = now();
  const day = Math.floor(t / 86400);
  const who = await sha256(`${day}|${request.headers.get("CF-Connecting-IP") ?? ""}`);
  await db.prepare("DELETE FROM computer_starts WHERE at < ?1").bind(t - 3600).run();
  const recent = await db.prepare("SELECT COUNT(*) AS n FROM computer_starts WHERE who = ?1").bind(who).first();
  if ((recent?.n ?? 0) >= STARTS_PER_HOUR) return reply(429, { error: "Too many sign-in codes from here. Try again in an hour." });
  const device = secret();
  const userCode = newUserCode();
  await db.batch([
    db.prepare("INSERT INTO computer_starts (who, at) VALUES (?1, ?2)").bind(who, t),
    db.prepare("DELETE FROM computer_requests WHERE expires_at < ?1").bind(t),
    db.prepare(
      `INSERT INTO computer_requests (device_hash, user_code, name, computer_id, org_id, status, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7)`,
    ).bind(await sha256(device), userCode, name, computer?.id ?? null, computer?.org_id ?? null, t, t + CODE_SECONDS),
    db.prepare("DELETE FROM manage_requests WHERE expires_at < ?1").bind(t),
    ...(managing
      ? [db.prepare("INSERT INTO manage_requests (device_hash, account_id, expires_at) VALUES (?1, ?2, ?3)").bind(await sha256(device), managing, t + CODE_SECONDS)]
      : []),
  ]);
  return reply(200, {
    device_code: device,
    user_code: userCode,
    verify_url: `${url.origin}/account/?computer=${userCode}`,
    expires_in: CODE_SECONDS,
    interval: 3,
  });
}

async function poll(db, body) {
  if (typeof body.device_code !== "string" || body.device_code.length > 100) return reply(400, { error: "Bad request." });
  const hash = await sha256(body.device_code);
  const req = await db.prepare("SELECT * FROM computer_requests WHERE device_hash = ?1").bind(hash).first();
  if (!req || req.expires_at < now()) return reply(200, { status: "expired" });
  if (req.status === "pending") return reply(200, { status: "pending" });
  const org = req.org_id ? await db.prepare("SELECT * FROM orgs WHERE id = ?1").bind(req.org_id).first() : null;
  if (req.status === "waiting") return reply(200, { status: "waiting", org: org?.name ?? null });
  // An answer is collected once.
  const took = await db.prepare("DELETE FROM computer_requests WHERE device_hash = ?1").bind(hash).run();
  if (took.meta?.changes === 0) return reply(200, { status: "expired" });
  // Membership is looked up again: it may have changed since Approve.
  const person = req.status === "approved" && org ? await personOf(db, org.id, req.account_id) : null;
  if (!person?.active) return reply(200, { status: "denied" });
  const asked = await db.prepare("SELECT account_id FROM manage_requests WHERE device_hash = ?1").bind(hash).first();
  if (asked && (asked.account_id !== person.id || !manages(person.roles))) return reply(200, { status: "denied" });
  let token = null;
  let computerId = req.computer_id;
  if (computerId) {
    const still = await db.prepare("SELECT 1 FROM computers WHERE id = ?1 AND org_id = ?2").bind(computerId, org.id).first();
    if (!still) return reply(200, { status: "denied" });
  } else {
    token = secret();
    computerId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO computers (id, org_id, token_hash, name, added_at, seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(computerId, org.id, await sha256(token), req.name, new Date().toISOString(), now())
      .run();
  }
  await db.prepare("INSERT OR IGNORE INTO computer_people (computer_id, account_id) VALUES (?1, ?2)").bind(computerId, req.account_id).run();
  let manage = null;
  if (asked) {
    manage = secret();
    await db.batch([
      db.prepare("DELETE FROM manage_requests WHERE device_hash = ?1").bind(hash),
      db.prepare("INSERT OR REPLACE INTO computer_managers (computer_id, account_id, token_hash, used_at) VALUES (?1, ?2, ?3, ?4)")
        .bind(computerId, person.id, await sha256(manage), now()),
    ]);
  }
  // Signing in here signs them in to the organization's studios too.
  const studioKey = !asked && body.studio === true ? await newStudioKey(db, computerId, person.id) : null;
  return reply(200, { status: "approved", person, org: { id: org.id, number: org.number, name: org.name }, token, manage, computer: { id: computerId }, studio_key: studioKey });
}

async function newStudioKey(db, computerId, accountId) {
  const key = secret();
  await db.batch([
    db.prepare("INSERT INTO studio_keys (token_hash, computer_id, account_id, used_at) VALUES (?1, ?2, ?3, ?4)").bind(await sha256(key), computerId, accountId, now()),
    db.prepare(
      `DELETE FROM studio_keys WHERE computer_id = ?1 AND account_id = ?2 AND token_hash NOT IN
       (SELECT token_hash FROM studio_keys WHERE computer_id = ?1 AND account_id = ?2 ORDER BY used_at DESC, rowid DESC LIMIT ${STUDIO_KEYS})`,
    ).bind(computerId, accountId),
  ]);
  return key;
}

/** Someone signing in to a studio from another computer of the same
 *  organization. The answer is a proof for that studio computer, that person
 *  and that one connection (the studio's Core made `nonce`), signed with what
 *  only this site and the studio computer know: the hash of its token. Core
 *  works out the same and never has to ask us. */
async function studio(db, body) {
  const ended = () => reply(200, { signed_in: false });
  const computer = await computerOf(db, body.token);
  if (!computer || typeof body.key !== "string" || body.key.length !== 43) return ended();
  if (typeof body.nonce !== "string" || !/^[A-Za-z0-9_+/=-]{16,100}$/.test(body.nonce)) return reply(400, { error: "Bad request." });
  const hash = await sha256(body.key);
  const key = await db.prepare("SELECT * FROM studio_keys WHERE token_hash = ?1 AND computer_id = ?2").bind(hash, computer.id).first();
  if (!key) return ended();
  const t = now();
  const person = key.used_at < t - STUDIO_IDLE ? null : await personOf(db, computer.org_id, key.account_id);
  if (!person?.active) {
    await db.prepare("DELETE FROM studio_keys WHERE token_hash = ?1").bind(hash).run();
    return ended();
  }
  const target = await db.prepare("SELECT * FROM computers WHERE id = ?1 AND org_id = ?2").bind(text(body.studio, 60), computer.org_id).first();
  if (!target) throw new Refused(404, "That studio isn't in the same organization as this computer.");
  await db.batch([
    db.prepare("UPDATE studio_keys SET used_at = ?2 WHERE token_hash = ?1").bind(hash, t),
    // The studio's Manager gives them an account there if they have none.
    db.prepare("INSERT OR IGNORE INTO computer_people (computer_id, account_id) VALUES (?1, ?2)").bind(target.id, person.id),
    db.prepare("INSERT OR IGNORE INTO studio_people (computer_id, account_id) VALUES (?1, ?2)").bind(target.id, person.id),
  ]);
  const proof = await hmac(target.token_hash, `mcr-studio-sign-in|1|${target.id}|${person.id}|${body.nonce}`);
  return reply(200, { signed_in: true, account: person.id, proof });
}

async function hmac(key, message) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message))));
}

/** A person as Manager sees them. Not a member (any more): not active, and
 *  nothing else about them is said. */
async function personOf(db, orgId, accountId) {
  const row = await db
    .prepare(
      `SELECT a.id, a.number, a.name, a.email, m.roles FROM members m JOIN accounts a ON a.id = m.account_id
       WHERE m.org_id = ?1 AND m.account_id = ?2`,
    )
    .bind(orgId, accountId)
    .first();
  if (!row) return { id: accountId, active: false };
  return { id: row.id, number: row.number, name: row.name, email: row.email, roles: rolesIn(row.roles), active: true };
}

/** Manager checks back: who may still use this computer, with which roles. */
async function check(db, body) {
  const computer = await computerOf(db, body.token);
  if (!computer) return reply(200, { removed: true });
  const org = await db.prepare("SELECT * FROM orgs WHERE id = ?1").bind(computer.org_id).first();
  if (!org) return reply(200, { removed: true });
  const people = await db
    .prepare(
      `SELECT p.account_id, s.account_id IS NOT NULL AS studio FROM computer_people p
       LEFT JOIN studio_people s ON s.computer_id = p.computer_id AND s.account_id = p.account_id WHERE p.computer_id = ?1`,
    )
    .bind(computer.id)
    .all();
  const list = [];
  // `studio`: they signed in to this studio from another computer.
  for (const p of people.results ?? []) list.push({ ...(await personOf(db, org.id, p.account_id)), ...(p.studio ? { studio: true } : {}) });
  await db.prepare("UPDATE computers SET seen_at = ?2 WHERE id = ?1").bind(computer.id, now()).run();
  return reply(200, { removed: false, org: { id: org.id, number: org.number, name: org.name }, computer: { id: computer.id }, people: list });
}

/** What can be done from inside Manager. Making and deleting organizations
 *  and leaving one stay on the account page. */
const FROM_MANAGER = {
  look: null,
  rename,
  invite,
  uninvite,
  roles: setRoles,
  remove: removeMember,
  "computer-remove": removeComputer,
  allow,
};

/** An Owner or Administrator managing their organization from Manager. */
async function manage(db, body, env, url) {
  const ended = () => reply(200, { managing: false });
  const computer = await computerOf(db, body.token);
  if (!computer || typeof body.manage !== "string" || body.manage.length !== 43) return ended();
  const hash = await sha256(body.manage);
  const grant = await db.prepare("SELECT * FROM computer_managers WHERE token_hash = ?1 AND computer_id = ?2").bind(hash, computer.id).first();
  if (!grant) return ended();
  const t = now();
  const stop = db.prepare("DELETE FROM computer_managers WHERE token_hash = ?1").bind(hash);
  if (body.action === "stop" || grant.used_at < t - MANAGE_IDLE) {
    await stop.run();
    return ended();
  }
  const account = await db.prepare("SELECT * FROM accounts WHERE id = ?1").bind(grant.account_id).first();
  const person = account ? await personOf(db, computer.org_id, account.id) : null;
  if (!person?.active || !manages(person.roles)) {
    await stop.run();
    return ended();
  }
  if (!Object.hasOwn(FROM_MANAGER, body.action)) return reply(404, { error: "Not found." });
  if (body.action === "remove" && body.id === account.id) throw new Refused(400, "Leave the organization on your account page instead.");
  if (grant.used_at < t - 3600) await db.prepare("UPDATE computer_managers SET used_at = ?2 WHERE token_hash = ?1").bind(hash, t).run();
  // Only ever this computer's organization, whatever was asked for.
  const me = { ...account, only: computer.org_id };
  const run = FROM_MANAGER[body.action];
  const answer = run ? await (await run(db, me, { ...body, org: computer.org_id }, env, url)).json() : { orgs: await orgList(db, me) };
  const org = answer.orgs[0];
  // An Administrator who just gave the role up sees no lists any more.
  if (!org?.people) return ended();
  for (const c of org.computers) c.here = c.id === computer.id;
  return reply(200, { managing: true, org });
}

/** Ends managing, and signing in to studios, from every computer (a new password, or a deleted account). */
export async function stopManaging(db, accountId) {
  await ensure(db);
  return [
    db.prepare("DELETE FROM computer_managers WHERE account_id = ?1").bind(accountId),
    db.prepare("DELETE FROM manage_requests WHERE account_id = ?1").bind(accountId),
    db.prepare("DELETE FROM studio_keys WHERE account_id = ?1").bind(accountId),
  ];
}

/** Manager takes its computer out of the organization. */
async function leave(db, body) {
  const computer = await computerOf(db, body.token);
  if (computer) await db.batch(dropComputer(db, computer.id));
  return reply(200, { left: true });
}

function dropComputer(db, id) {
  return [
    db.prepare("DELETE FROM computer_people WHERE computer_id = ?1").bind(id),
    db.prepare("DELETE FROM computer_managers WHERE computer_id = ?1").bind(id),
    db.prepare("DELETE FROM studio_keys WHERE computer_id = ?1").bind(id),
    db.prepare("DELETE FROM studio_people WHERE computer_id = ?1").bind(id),
    db.prepare("DELETE FROM computer_requests WHERE computer_id = ?1").bind(id),
    db.prepare("DELETE FROM computers WHERE id = ?1").bind(id),
  ];
}

// ---- The account page's side: /api/account/org* and computer-* ----

const ACTIONS = {
  orgs: async (db, me) => orgsReply(db, me),
  "org-create": create,
  "org-rename": rename,
  "org-invite": invite,
  "org-uninvite": uninvite,
  "org-roles": setRoles,
  "org-remove": removeMember,
  "org-delete": deleteOrg,
  "org-computer-remove": removeComputer,
  "org-allow": allow,
  "invite-view": viewInvite,
  "invite-accept": accept,
  "computer-request": lookUp,
  "computer-answer": answer,
};

/** Returns a reply for the organization actions of the account page, or null. */
export async function handleOrgAccount(action, request, db, env, body, url) {
  const run = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : null;
  if (!run) return null;
  await ensure(db);
  const me = await signedIn(request, db);
  if (!me) return reply(401, { error: "Sign in first." });
  try {
    return await run(db, me, body, env, url);
  } catch (e) {
    return refusal(e);
  }
}

/** My membership of an organization; `manage`: only Owners and Administrators. */
async function membership(db, me, orgId, manage) {
  const row = await db
    .prepare("SELECT o.*, m.roles FROM members m JOIN orgs o ON o.id = m.org_id WHERE m.org_id = ?1 AND m.account_id = ?2")
    .bind(String(orgId ?? ""), me.id)
    .first();
  if (!row) throw new Refused(404, "You aren't in that organization.");
  const roles = rolesIn(row.roles);
  if (manage && !manages(roles)) throw new Refused(403, "Only Owners and Administrators can do that.");
  return { id: row.id, number: row.number, name: row.name, roles, owner: roles.includes("owner") };
}

async function orgsReply(db, me) {
  return reply(200, { orgs: await orgList(db, me), invites: me.only ? [] : await myInvites(db, me) });
}

/** `me.only`: just that organization. */
export async function orgList(db, me) {
  await ensure(db);
  const rows = await db
    .prepare("SELECT o.*, m.roles FROM members m JOIN orgs o ON o.id = m.org_id WHERE m.account_id = ?1 AND (?2 IS NULL OR o.id = ?2) ORDER BY o.created_at")
    .bind(me.id, me.only ?? null)
    .all();
  const list = [];
  for (const o of rows.results ?? []) {
    const roles = rolesIn(o.roles);
    const org = { id: o.id, number: o.number, name: o.name, roles };
    if (manages(roles)) {
      const t = now();
      const [people, invites, computers, waiting] = await db.batch([
        db.prepare(
          `SELECT a.id, a.number, a.name, a.email, m.roles FROM members m JOIN accounts a ON a.id = m.account_id
           WHERE m.org_id = ?1 ORDER BY m.added_at`,
        ).bind(o.id),
        db.prepare("SELECT id, email, roles, expires_at FROM invites WHERE org_id = ?1 AND expires_at > ?2 ORDER BY created_at").bind(o.id, t),
        db.prepare("SELECT id, name, added_at, seen_at FROM computers WHERE org_id = ?1 ORDER BY added_at").bind(o.id),
        db.prepare(
          `SELECT r.user_code AS code, r.name, a.name AS person FROM computer_requests r JOIN accounts a ON a.id = r.account_id
           WHERE r.org_id = ?1 AND r.status = 'waiting' AND r.expires_at > ?2 ORDER BY r.created_at`,
        ).bind(o.id, t),
      ]);
      org.people = (people.results ?? []).map((p) => ({ ...p, roles: rolesIn(p.roles), me: p.id === me.id }));
      org.invites = (invites.results ?? []).map((i) => ({ ...i, roles: rolesIn(i.roles) }));
      org.computers = computers.results ?? [];
      org.waiting = waiting.results ?? [];
    }
    list.push(org);
  }
  return list;
}

async function create(db, me, body) {
  if (!me.verified) throw new Refused(403, "Confirm your email first (use the link we sent), then come back to this page.");
  if (!["owner", "admin"].includes(me.role)) throw new Refused(403, "Ask an Owner to make the organization and invite you.");
  const name = text(body.name, 150);
  if (!name) throw new Refused(400, "Name your organization.");
  const mine = await db.prepare("SELECT COUNT(*) AS n FROM members WHERE account_id = ?1").bind(me.id).first();
  if ((mine?.n ?? 0) >= 20) throw new Refused(409, "That's as many organizations as one account can be in.");
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  await db.batch([
    db.prepare("INSERT INTO orgs (id, number, name, created_at) VALUES (?1, ?2, ?3, ?4)").bind(id, await newNumber(db, "orgs"), name, at),
    db.prepare("INSERT INTO members (org_id, account_id, roles, added_at) VALUES (?1, ?2, ?3, ?4)").bind(id, me.id, JSON.stringify(["owner"]), at),
  ]);
  return orgsReply(db, me);
}

async function rename(db, me, body) {
  const org = await membership(db, me, body.org, true);
  const name = text(body.name, 150);
  if (!name) throw new Refused(400, "Name your organization.");
  await db.prepare("UPDATE orgs SET name = ?2 WHERE id = ?1").bind(org.id, name).run();
  return orgsReply(db, me);
}

/** The roles asked for, if this member may hand them out. */
function rolesAsked(org, list) {
  const roles = ROLES.filter((r) => Array.isArray(list) && list.includes(r));
  if (!roles.length) throw new Refused(400, "Choose at least one role.");
  if (roles.includes("owner") && !org.owner) throw new Refused(403, "Only an Owner can make someone an Owner.");
  return roles;
}

async function invite(db, me, body, env, url) {
  const org = await membership(db, me, body.org, true);
  const roles = rolesAsked(org, body.roles);
  const email = text(body.email, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refused(400, "Type a valid email address.");
  if (body.not_student !== true) throw new Refused(400, "Online accounts aren't for students yet. Tick the box to say this person isn't one.");
  if (!emailReady(env)) throw new Refused(503, "Email isn't set up on this site yet, so invitations can't be sent.");
  const member = await db
    .prepare("SELECT 1 FROM members m JOIN accounts a ON a.id = m.account_id WHERE m.org_id = ?1 AND a.email = ?2")
    .bind(org.id, email)
    .first();
  if (member) throw new Refused(409, "They're already in this organization. Change their roles in the list instead.");
  const t = now();
  await db.prepare("DELETE FROM invite_log WHERE at < ?1").bind(t - 86400).run();
  const sent = await db.prepare("SELECT COUNT(*) AS n FROM invite_log WHERE org_id = ?1").bind(org.id).first();
  if ((sent?.n ?? 0) >= INVITES_PER_DAY) throw new Refused(429, "That's a lot of invitations for one day. Try again tomorrow.");
  const token = secret();
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO invite_log (org_id, at) VALUES (?1, ?2)").bind(org.id, t),
    db.prepare("DELETE FROM invites WHERE expires_at < ?1").bind(t),
    // Inviting someone again replaces their earlier invitation.
    db.prepare("DELETE FROM invites WHERE org_id = ?1 AND email = ?2").bind(org.id, email),
    db.prepare(
      `INSERT INTO invites (id, token_hash, org_id, email, roles, invited_by, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    ).bind(id, await sha256(token), org.id, email, JSON.stringify(roles), me.id, t, t + INVITE_DAYS * 86400),
  ]);
  const mail = inviteEmail(me.name, `${org.name} (${org.number})`, roles.map(roleName).join(", "), `${url.origin}/account/?invite=${token}`);
  if (!(await sendEmail(env, { to: email, ...mail, key: `invite-${id}` }))) {
    await db.prepare("DELETE FROM invites WHERE id = ?1").bind(id).run();
    throw new Refused(503, "We couldn't send the invitation just now. Try again in a few minutes.");
  }
  return orgsReply(db, me);
}

async function uninvite(db, me, body) {
  const org = await membership(db, me, body.org, true);
  await db.prepare("DELETE FROM invites WHERE id = ?1 AND org_id = ?2").bind(String(body.id ?? ""), org.id).run();
  return orgsReply(db, me);
}

/** Someone else in my organization, if I may change them. */
async function target(db, org, accountId) {
  const row = await db.prepare("SELECT account_id, roles FROM members WHERE org_id = ?1 AND account_id = ?2").bind(org.id, String(accountId ?? "")).first();
  if (!row) throw new Refused(404, "They aren't in this organization any more.");
  const roles = rolesIn(row.roles);
  if (roles.includes("owner") && !org.owner) throw new Refused(403, "Only an Owner can change an Owner.");
  return { id: row.account_id, roles };
}

/** Another Owner must be left; part of the change itself, so two changes
 *  at once can't both take the last one away. */
const OTHER_OWNER = `EXISTS (SELECT 1 FROM members o WHERE o.org_id = ?1 AND o.account_id <> ?2 AND o.roles LIKE '%"owner"%')`;

async function setRoles(db, me, body) {
  const org = await membership(db, me, body.org, true);
  const person = await target(db, org, body.id);
  const roles = rolesAsked(org, body.roles);
  const done = roles.includes("owner")
    ? await db.prepare("UPDATE members SET roles = ?3 WHERE org_id = ?1 AND account_id = ?2").bind(org.id, person.id, JSON.stringify(roles)).run()
    : await db
        .prepare(`UPDATE members SET roles = ?3 WHERE org_id = ?1 AND account_id = ?2 AND ${OTHER_OWNER}`)
        .bind(org.id, person.id, JSON.stringify(roles))
        .run();
  if (done.meta?.changes === 0) throw new Refused(409, "An organization needs at least one Owner. Make someone else an Owner first.");
  return orgsReply(db, me);
}

/** Takes someone out, or lets me leave. */
async function removeMember(db, me, body) {
  const self = body.id === me.id;
  const org = await membership(db, me, body.org, !self);
  const person = self ? { id: me.id } : await target(db, org, body.id);
  const done = await db.prepare(`DELETE FROM members WHERE org_id = ?1 AND account_id = ?2 AND ${OTHER_OWNER}`).bind(org.id, person.id).run();
  if (done.meta?.changes === 0) throw new Refused(409, "An organization needs at least one Owner. Make someone else an Owner first, or delete the organization.");
  await db.batch([
    db.prepare("DELETE FROM computer_requests WHERE org_id = ?1 AND account_id = ?2").bind(org.id, person.id),
    db.prepare("DELETE FROM computer_managers WHERE account_id = ?2 AND computer_id IN (SELECT id FROM computers WHERE org_id = ?1)").bind(org.id, person.id),
    db.prepare("DELETE FROM studio_keys WHERE account_id = ?2 AND computer_id IN (SELECT id FROM computers WHERE org_id = ?1)").bind(org.id, person.id),
  ]);
  return orgsReply(db, me);
}

function dropOrg(db, id) {
  return [
    ...["computer_people", "computer_managers", "studio_keys", "studio_people"].map((t) =>
      db.prepare(`DELETE FROM ${t} WHERE computer_id IN (SELECT id FROM computers WHERE org_id = ?1)`).bind(id)),
    ...["computers", "computer_requests", "invites", "invite_log", "members"].map((t) => db.prepare(`DELETE FROM ${t} WHERE org_id = ?1`).bind(id)),
    db.prepare("DELETE FROM orgs WHERE id = ?1").bind(id),
  ];
}

async function deleteOrg(db, me, body) {
  const org = await membership(db, me, body.org, true);
  if (!org.owner) throw new Refused(403, "Only an Owner can delete an organization.");
  if (text(body.name, 150) !== org.name) throw new Refused(400, "Type the organization's name exactly to delete it.");
  await db.batch(dropOrg(db, org.id));
  return orgsReply(db, me);
}

async function removeComputer(db, me, body) {
  const org = await membership(db, me, body.org, true);
  const c = await db.prepare("SELECT id FROM computers WHERE id = ?1 AND org_id = ?2").bind(String(body.id ?? ""), org.id).first();
  if (c) await db.batch(dropComputer(db, c.id));
  return orgsReply(db, me);
}

/** Lets a waiting computer in, or turns it away. */
async function allow(db, me, body) {
  const org = await membership(db, me, body.org, true);
  const done = await db
    .prepare("UPDATE computer_requests SET status = ?3 WHERE user_code = ?1 AND org_id = ?2 AND status = 'waiting' AND expires_at > ?4")
    .bind(String(body.code ?? ""), org.id, body.allow === true ? "approved" : "denied", now())
    .run();
  if (done.meta?.changes === 0) throw new Refused(404, "That computer isn't waiting any more.");
  return orgsReply(db, me);
}

// ---- Invitations, for the person invited ----

async function myInvites(db, me) {
  if (!me.verified) return [];
  const rows = await db
    .prepare(
      `SELECT i.id, i.roles, o.name AS org, o.number, a.name AS invited_by FROM invites i
       JOIN orgs o ON o.id = i.org_id LEFT JOIN accounts a ON a.id = i.invited_by
       WHERE i.email = ?1 AND i.expires_at > ?2`,
    )
    .bind(me.email, now())
    .all();
  return (rows.results ?? []).map((i) => ({ ...i, roles: rolesIn(i.roles) }));
}

/** Opening the emailed link while signed in proves the address, if it's the
 *  one invited. */
async function viewInvite(db, me, body) {
  const inv = await inviteByToken(db, body.token);
  if (!inv) throw new Refused(404, "That invitation has expired or was taken back. Ask for a new one.");
  if (inv.email.toLowerCase() !== me.email.toLowerCase()) {
    throw new Refused(403, "That invitation was sent to a different email address. Sign in with the account for that address.");
  }
  if (!me.verified) await db.prepare("UPDATE accounts SET verified = 1 WHERE id = ?1").bind(me.id).run();
  return orgsReply(db, { ...me, verified: 1 });
}

export async function inviteByToken(db, token) {
  await ensure(db);
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return db
    .prepare("SELECT i.*, o.name AS org FROM invites i JOIN orgs o ON o.id = i.org_id WHERE i.token_hash = ?1 AND i.expires_at > ?2")
    .bind(await sha256(token), now())
    .first();
}

async function accept(db, me, body) {
  if (!me.verified) throw new Refused(403, "Confirm your email first (use the link we sent), then come back to this page.");
  const inv = await db
    .prepare("SELECT * FROM invites WHERE id = ?1 AND email = ?2 AND expires_at > ?3")
    .bind(String(body.id ?? ""), me.email, now())
    .first();
  if (!inv) throw new Refused(404, "That invitation has expired or was taken back. Ask for a new one.");
  const drop = db.prepare("DELETE FROM invites WHERE id = ?1").bind(inv.id);
  if (body.accept !== true) {
    await drop.run();
    return orgsReply(db, me);
  }
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO members (org_id, account_id, roles, added_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(inv.org_id, me.id, inv.roles, new Date().toISOString()),
    drop,
  ]);
  return orgsReply(db, me);
}

// ---- Approving a computer ----

async function findCode(db, code) {
  const c = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const req = c.length === 8
    ? await db
        .prepare("SELECT * FROM computer_requests WHERE user_code = ?1 AND status = 'pending' AND expires_at > ?2")
        .bind(`${c.slice(0, 4)}-${c.slice(4)}`, now())
        .first()
    : null;
  if (!req) throw new Refused(404, "That code has expired or was already used. Start again in MCR | Manager.");
  const asked = await db.prepare("SELECT account_id FROM manage_requests WHERE device_hash = ?1").bind(req.device_hash).first();
  return { ...req, manage_for: asked?.account_id ?? null };
}

/** Why this account can't approve managing from a computer, or null. */
function manageProblem(req, me, org) {
  if (!req.manage_for) return null;
  if (req.manage_for !== me.id) return "Someone else is signed in to MCR | Manager on that computer. Sign in here with the MCR account that's connected there.";
  if (!org || !manages(org.roles)) return "Only Owners and Administrators can manage an organization.";
  return null;
}

async function lookUp(db, me, body) {
  const req = await findCode(db, body.code);
  const mine = (await orgList(db, me)).filter((o) => !req.org_id || o.id === req.org_id);
  let problem = null;
  if (!me.verified) problem = "Confirm your email first (use the link we sent), then come back to this page.";
  else if (req.org_id && !mine.length) problem = "This computer belongs to an organization you aren't in. Ask one of its Owners to invite you.";
  else problem = manageProblem(req, me, mine[0]);
  return reply(200, {
    name: req.name,
    known: !!req.computer_id,
    manage: !!req.manage_for,
    orgs: mine.map((o) => ({ id: o.id, name: o.name, number: o.number, right_away: !!req.computer_id || manages(o.roles) })),
    can_create: !req.org_id && ["owner", "admin"].includes(me.role),
    problem,
  });
}

async function answer(db, me, body) {
  const req = await findCode(db, body.code);
  if (body.approve !== true) {
    await db.prepare("UPDATE computer_requests SET status = 'denied', account_id = ?2 WHERE device_hash = ?1 AND status = 'pending'").bind(req.device_hash, me.id).run();
    return reply(200, { denied: true });
  }
  if (!me.verified) throw new Refused(403, "Confirm your email first (use the link we sent), then come back to this page.");
  const org = await membership(db, me, req.org_id ?? body.org, false);
  const problem = manageProblem(req, me, org);
  if (problem) throw new Refused(403, problem);
  const waits = !req.computer_id && !manages(org.roles);
  const t = now();
  const done = await db
    .prepare("UPDATE computer_requests SET status = ?2, account_id = ?3, org_id = ?4, expires_at = ?5 WHERE device_hash = ?1 AND status = 'pending'")
    .bind(req.device_hash, waits ? "waiting" : "approved", me.id, org.id, waits ? t + WAIT_SECONDS : req.expires_at)
    .run();
  if (done.meta?.changes === 0) throw new Refused(409, "That code was already answered.");
  return reply(200, { approved: true, waiting: waits, org: org.name, name: req.name });
}

// ---- Deleting an account ----

/** Why an account can't be deleted yet, or null: its organizations would be
 *  left with people and no Owner. */
export async function orgsInTheWay(db, accountId) {
  await ensure(db);
  const rows = await db
    .prepare(
      `SELECT o.name FROM members m JOIN orgs o ON o.id = m.org_id
       WHERE m.account_id = ?1 AND m.roles LIKE '%"owner"%'
         AND EXISTS (SELECT 1 FROM members x WHERE x.org_id = m.org_id AND x.account_id <> ?1)
         AND NOT EXISTS (SELECT 1 FROM members x WHERE x.org_id = m.org_id AND x.account_id <> ?1 AND x.roles LIKE '%"owner"%')`,
    )
    .bind(accountId)
    .all();
  const names = (rows.results ?? []).map((r) => r.name);
  if (!names.length) return null;
  return `You're the only Owner of ${names.join(" and ")}. Make someone else an Owner or delete the organization first, then delete your account.`;
}

/** Everything about an account's memberships; organizations it was alone in go too. */
export async function forgetOrgs(db, account) {
  await ensure(db);
  const alone = await db
    .prepare("SELECT org_id FROM members m WHERE account_id = ?1 AND NOT EXISTS (SELECT 1 FROM members x WHERE x.org_id = m.org_id AND x.account_id <> ?1)")
    .bind(account.id)
    .all();
  return [
    ...(alone.results ?? []).flatMap((r) => dropOrg(db, r.org_id)),
    ...(await stopManaging(db, account.id)),
    db.prepare("DELETE FROM members WHERE account_id = ?1").bind(account.id),
    db.prepare("DELETE FROM computer_people WHERE account_id = ?1").bind(account.id),
    db.prepare("DELETE FROM studio_people WHERE account_id = ?1").bind(account.id),
    db.prepare("DELETE FROM computer_requests WHERE account_id = ?1").bind(account.id),
    db.prepare("DELETE FROM invites WHERE email = ?1 OR invited_by = ?2").bind(account.email, account.id),
  ];
}

// ---- Helpers ----

function rolesIn(json) {
  try {
    const list = JSON.parse(json);
    return ROLES.filter((r) => list.includes(r));
  } catch {
    return [];
  }
}

function roleName(id) {
  return id.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}

function secret() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

function newUserCode() {
  const s = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => LETTERS[b % LETTERS.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** A permanent nine-digit number ("284-619-053"), for people and
 *  organizations (DESIGN.md §10.5). */
export async function newNumber(db, table) {
  if (table !== "orgs" && table !== "accounts") throw new Error("Unknown table.");
  for (;;) {
    const n = String(100_000_000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900_000_000));
    const number = `${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}`;
    if (!(await db.prepare(`SELECT 1 FROM ${table} WHERE number = ?1`).bind(number).first())) return number;
  }
}
