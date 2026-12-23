import assert from "node:assert/strict";
import test from "node:test";
import { handle, tokenFor } from "./site.mjs";

const SITE = "https://site.test";
/** Someone's browser. */
function browser() {
  let cookie = "";
  return async (action, body) => {
    const res = await handle(new Request(`${SITE}/api/account/${action}`, {
      method: body ? "POST" : "GET",
      headers: { Cookie: cookie, Origin: SITE, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const set = res.headers.get("Set-Cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, ...(await res.json()) };
  };
}
async function manager(action, body, headers = {}) {
  const res = await handle(new Request(`${SITE}/api/computer/${action}`, { method: "POST", headers, body: JSON.stringify(body) }));
  return { http: res.status, ...(await res.json()) };
}
const PASSWORD = "a long password 1";
async function owner(email) {
  const b = browser();
  await b("signup", { name: "Olive Owner", email, role: "owner", password: PASSWORD, agree: true });
  assert.equal((await b("org-create", { name: "Too soon" })).status, 403, "email first");
  await b("verify", { token: tokenFor(email, "verify") });
  return b;
}
/** Invites someone new and lets them in. */
async function member(boss, org, email, roles) {
  const inv = await boss("org-invite", { org, email, roles, not_student: true });
  assert.equal(inv.status, 200, inv.error);
  const b = browser();
  const token = tokenFor(email, "invite");
  assert.equal((await b("invite-look", { token })).email, email);
  const up = await b("signup", { name: `P ${email}`, email, password: PASSWORD, agree: true, invite: token, not_student: true });
  assert.equal(up.status, 201, up.error);
  assert.equal(up.role, "member");
  assert.equal(up.verified, true);
  const { invites } = await b("orgs");
  const joined = await b("invite-accept", { id: invites[0].id, accept: true });
  assert.deepEqual(joined.orgs[0].roles, roles);
  return b;
}
const code = (s) => s.verify_url.split("computer=")[1];

test("an Owner's new computer is in right away, and keeps checking back", async () => {
  const a = await owner("a@x.test");
  const org = (await a("org-create", { name: "Gym" })).orgs[0];
  assert.match(org.number, /^\d{3}-\d{3}-\d{3}$/);

  const s = await manager("start", { name: "Desktop" });
  assert.equal((await manager("poll", { device_code: s.device_code })).status, "pending");
  const look = await a("computer-request", { code: code(s) });
  assert.deepEqual([look.name, look.orgs[0].right_away, look.problem], ["Desktop", true, null]);
  assert.equal((await a("computer-answer", { code: code(s), approve: true, org: org.id })).waiting, false);
  const got = await manager("poll", { device_code: s.device_code });
  assert.equal(got.status, "approved");
  assert.deepEqual([got.person.email, got.person.roles, got.org.name], ["a@x.test", ["owner"], "Gym"]);
  assert.equal((await manager("poll", { device_code: s.device_code })).status, "expired", "collected once");

  const c = await manager("check", { token: got.token });
  assert.equal(c.people[0].active, true);

  // Someone from another organization can't use this computer.
  const z = await owner("z@x.test");
  const other = (await z("org-create", { name: "Rival" })).orgs[0];
  const s2 = await manager("start", { name: "Desktop", token: got.token });
  assert.ok((await z("computer-request", { code: code(s2) })).problem);
  assert.equal((await z("computer-answer", { code: code(s2), approve: true, org: other.id })).status, 404);
  assert.equal((await z("org-computer-remove", { org: org.id, id: a.id })).status, 404);

  // Taken out on the website: Manager hears it.
  const comp = (await a("orgs")).orgs[0].computers[0];
  await a("org-computer-remove", { org: org.id, id: comp.id });
  assert.equal((await manager("check", { token: got.token })).removed, true);
  assert.equal((await manager("start", { name: "x", token: got.token })).http, 410);
});

test("invited crew keep their roles; their new computer waits for Allow", async () => {
  const boss = await owner("b@x.test");
  const org = (await boss("org-create", { name: "Church" })).orgs[0];
  assert.equal((await boss("org-invite", { org: org.id, email: "s@x.test", roles: ["director"] })).status, 400, "student tick");
  const crew = await member(boss, org.id, "crew@x.test", ["director", "graphics_operator"]);
  assert.equal((await crew("org-create", { name: "Mine" })).status, 403);
  assert.equal((await crew("orgs")).orgs[0].people, undefined, "crew don't see the list");
  assert.equal((await crew("org-invite", { org: org.id, email: "q@x.test", roles: ["viewer"], not_student: true })).status, 403);

  const s = await manager("start", { name: "Crew laptop" });
  assert.equal((await crew("computer-answer", { code: code(s), approve: true, org: org.id })).waiting, true);
  assert.equal((await manager("poll", { device_code: s.device_code })).status, "waiting");
  assert.equal((await crew("org-allow", { org: org.id, code: code(s), allow: true })).status, 403);
  const w = (await boss("orgs")).orgs[0].waiting[0];
  assert.equal(w.name, "Crew laptop");
  await boss("org-allow", { org: org.id, code: w.code, allow: true });
  const got = await manager("poll", { device_code: s.device_code });
  assert.deepEqual(got.person.roles, ["director", "graphics_operator"]);

  // A second sign-in on the same computer doesn't wait, and roles hold.
  const s2 = await manager("start", { name: "Crew laptop", token: got.token });
  assert.equal((await crew("computer-answer", { code: code(s2), approve: true })).waiting, false);
  const again = await manager("poll", { device_code: s2.device_code });
  assert.deepEqual([again.person.roles, again.token], [["director", "graphics_operator"], null]);

  // Roles changed, then taken out.
  const id = got.person.id;
  await boss("org-roles", { org: org.id, id, roles: ["viewer"] });
  assert.deepEqual((await manager("check", { token: got.token })).people[0].roles, ["viewer"]);
  await boss("org-remove", { org: org.id, id });
  assert.deepEqual((await manager("check", { token: got.token })).people, [{ id, active: false }]);
});

test("Administrators can't make or change Owners, and one Owner always stays", async () => {
  const boss = await owner("c@x.test");
  const org = (await boss("org-create", { name: "Arena" })).orgs[0];
  const admin = await member(boss, org.id, "adm@x.test", ["administrator"]);
  const people = (await admin("orgs")).orgs[0].people;
  const [bossId, adminId] = [people[0].id, people[1].id];
  assert.equal((await admin("org-roles", { org: org.id, id: adminId, roles: ["owner"] })).status, 403);
  assert.equal((await admin("org-remove", { org: org.id, id: bossId })).status, 403);
  assert.equal((await admin("org-invite", { org: org.id, email: "o@x.test", roles: ["owner"], not_student: true })).status, 403);
  assert.equal((await admin("org-delete", { org: org.id, name: "Arena" })).status, 403);
  assert.equal((await boss("org-roles", { org: org.id, id: bossId, roles: ["viewer"] })).status, 409);
  assert.equal((await boss("org-remove", { org: org.id, id: bossId })).status, 409);
  assert.equal((await boss("delete", { password: PASSWORD })).status, 409);
  await boss("org-roles", { org: org.id, id: adminId, roles: ["owner"] });
  assert.equal((await boss("delete", { password: PASSWORD })).status, 200);
  const left = (await admin("orgs")).orgs[0];
  assert.equal(left.people.length, 1);
  assert.equal((await admin("org-delete", { org: org.id, name: "Arena" })).orgs.length, 0);
});

test("invitations only work for the address they were sent to", async () => {
  const boss = await owner("d@x.test");
  const org = (await boss("org-create", { name: "PEG" })).orgs[0];
  await boss("org-invite", { org: org.id, email: "right@x.test", roles: ["operator"], not_student: true });
  const token = tokenFor("right@x.test", "invite");
  const wrong = browser();
  assert.equal((await wrong("signup", { name: "W", email: "wrong@x.test", password: PASSWORD, agree: true, invite: token, not_student: true })).status, 400);
  assert.equal((await wrong("signup", { name: "W", email: "wrong@x.test", password: PASSWORD, agree: true })).status, 400);
  const z = await owner("dd@x.test");
  assert.equal((await z("invite-view", { token })).status, 403);
  const id = (await boss("orgs")).orgs[0].invites[0].id;
  assert.equal((await z("invite-accept", { id, accept: true })).status, 404);
  await boss("org-uninvite", { org: org.id, id });
  assert.equal((await wrong("invite-look", { token })).status, 404);
});

test("Manager's address refuses web pages and floods", async () => {
  assert.equal((await manager("start", { name: "x" }, { Origin: SITE })).http, 403);
  let last;
  for (let i = 0; i < 21; i++) last = await manager("start", { name: "x" }, { "CF-Connecting-IP": "9.9.9.9" });
  assert.equal(last.http, 429);
});
