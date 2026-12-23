// MCR | Website: the beta sign-up and online accounts. Everything else is
// static files in public/, served by Cloudflare without reaching this code.
//
// Each part has its own switch, and answers "not found" while it isn't "on",
// so it can't be seen on the live site until the owner says go:
// - BETA_SIGNUP: /beta/ and /api/beta. Sign-ups go to the D1 database DB.
// - ACCOUNTS: /account/ and /api/account/*. Accounts go to the D1 database
//   ACCOUNTS_DB (src/account.js). MCR | Manager links studios through
//   /api/core/* and signs people in through /api/computer/* under the
//   same switch (src/studio.js, src/org.js). SIGNUP "open" lets anyone make
//   an account; anything else takes an invite code or an invitation.
// Nothing is logged.

import { handleComputer } from "./org.js";
import { handleAccount, signupOpen } from "./account.js";
import { handleCore } from "./studio.js";

const LIMITS = {
  name: 100, email: 254, org: 150, kind: 60, role: 60, computer: 30,
  crew: 30, gear: 400, plans: 2000, heard: 200,
};

const SCHEMA = `CREATE TABLE IF NOT EXISTS signups (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  name TEXT NOT NULL,
  org TEXT, kind TEXT, role TEXT, computer TEXT, crew TEXT, gear TEXT,
  plans TEXT, heard TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`;

let ready = false;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    // What this site offers, for the links in the page header.
    if (path === "/api/site") {
      return Response.json({ accounts: env.ACCOUNTS === "on", signup: signupOpen(env) ? "open" : "code" }, { headers: { "Cache-Control": "public, max-age=300" } });
    }
    if (path.startsWith("/api/core/")) {
      if (env.ACCOUNTS !== "on") return notFound();
      return handleCore(request, env, url);
    }
    if (path.startsWith("/api/computer/")) {
      if (env.ACCOUNTS !== "on") return notFound();
      return handleComputer(request, env, url);
    }
    if (path === "/account" || path.startsWith("/account/") || path.startsWith("/api/account/")) {
      if (env.ACCOUNTS !== "on") return notFound();
      if (path.startsWith("/api/")) return handleAccount(request, env, url);
      return env.ASSETS.fetch(request);
    }
    if (path === "/beta" || path.startsWith("/beta/") || path === "/api/beta") {
      if (env.BETA_SIGNUP !== "on") return notFound();
      if (path === "/api/beta") {
        if (request.method !== "POST") return new Response("Use the form.", { status: 405, headers: { Allow: "POST" } });
        return signUp(request, env, url);
      }
      return env.ASSETS.fetch(request);
    }
    if (path.startsWith("/api/")) return notFound();
    return env.ASSETS.fetch(request);
  },
};

function notFound() {
  return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

function back(url, result) {
  return Response.redirect(new URL(`/beta/?${result}`, url).toString(), 303);
}

async function signUp(request, env, url) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return back(url, "error=form");
  }
  // A field people can't see: anything in it came from a robot. Answer as
  // if it worked and keep nothing.
  if ((form.get("website") ?? "").toString().trim()) return back(url, "thanks");

  const field = (k) => {
    const v = form.getAll(k).map((x) => x.toString().trim()).filter(Boolean).join(", ");
    return v.slice(0, LIMITS[k]);
  };
  const name = field("name");
  const email = field("email").toLowerCase();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back(url, "error=missing");

  const now = new Date().toISOString();
  const optional = ["org", "kind", "role", "computer", "crew", "gear", "plans", "heard"].map((k) => field(k) || null);
  try {
    if (!ready) {
      await env.DB.exec(SCHEMA.replace(/\n/g, " "));
      ready = true;
    }
    // Signing up again with the same email updates the answers.
    await env.DB.prepare(
      `INSERT INTO signups (email, name, org, kind, role, computer, crew, gear, plans, heard, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)
       ON CONFLICT(email) DO UPDATE SET name = ?2, org = ?3, kind = ?4, role = ?5, computer = ?6,
         crew = ?7, gear = ?8, plans = ?9, heard = ?10, updated_at = ?11`,
    ).bind(email, name, ...optional, now).run();
  } catch {
    return back(url, "error=save");
  }
  return back(url, "thanks");
}
