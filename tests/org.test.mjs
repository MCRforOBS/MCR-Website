import assert from "node:assert/strict";
import test from "node:test";
import { env, feed, handle, tokenFor } from "./site.mjs";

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

test("managing from Manager needs its own approval, and follows the person's role", async () => {
  const boss = await owner("m@x.test");
  const org = (await boss("org-create", { name: "Field" })).orgs[0];
  const other = (await boss("org-create", { name: "Other" })).orgs.find((o) => o.name === "Other");
  const admin = await member(boss, org.id, "madm@x.test", ["administrator"]);
  const s = await manager("start", { name: "Booth" });
  await boss("computer-answer", { code: code(s), approve: true, org: org.id });
  const { token, person, manage: none } = await manager("poll", { device_code: s.device_code });
  assert.equal(none, null, "signing in alone never lets anyone manage");
  assert.equal((await manager("manage", { token, manage: token, action: "look" })).managing, false);
  assert.equal((await manager("start", { name: "x", manage: person.id })).http, 400, "only from a computer that's in");

  const ask = async (b, id) => {
    const r = await manager("start", { name: "Booth", token, manage: id });
    const look = await b("computer-request", { code: code(r) });
    const said = await b("computer-answer", { code: code(r), approve: true });
    return { look, said, poll: await manager("poll", { device_code: r.device_code }) };
  };
  const adminId = (await admin("orgs")).orgs[0].people.find((p) => p.me).id;
  // Approved by someone other than the person signed in there: refused.
  const wrong = await ask(admin, person.id);
  assert.match(wrong.look.problem, /Someone else/);
  assert.deepEqual([wrong.said.status, wrong.poll.status], [403, "pending"]);

  const mine = await ask(boss, person.id);
  assert.equal(mine.look.manage, true);
  const go = (action, body = {}, manage = mine.poll.manage) => manager("manage", { token, manage, action, ...body });
  let r = await go("look");
  assert.deepEqual([r.org.name, r.org.people.length, r.org.computers[0].here], ["Field", 2, true]);
  // Only this computer's organization, whatever is asked for.
  assert.equal((await go("rename", { org: other.id, name: "Field 2" })).org.name, "Field 2");
  assert.equal((await boss("orgs")).orgs.find((o) => o.id === other.id).name, "Other");
  assert.equal((await go("delete", { name: "Field 2" })).http, 404);
  assert.equal((await go("remove", { id: person.id })).http, 400);
  assert.equal((await go("invite", { email: "kid@x.test", roles: ["viewer"] })).http, 400, "student tick");
  r = await go("invite", { email: "new@x.test", roles: ["viewer"], not_student: true });
  assert.equal(r.org.invites[0].email, "new@x.test");

  // Someone new is waiting: allowed from here.
  const crew = await member(boss, org.id, "mcrew@x.test", ["director"]);
  const s2 = await manager("start", { name: "Crew PC" });
  await crew("computer-answer", { code: code(s2), approve: true, org: org.id });
  const w = (await go("look")).org.waiting[0];
  await go("allow", { code: w.code, allow: true });
  const crewPc = await manager("poll", { device_code: s2.device_code });
  assert.equal(crewPc.status, "approved");
  // The grant only works together with the computer it was made for.
  assert.equal((await manager("manage", { token: crewPc.token, manage: mine.poll.manage, action: "look" })).managing, false);
  // Crew can't manage, even if they approve it themselves.
  const s3 = await manager("start", { name: "Crew PC", token: crewPc.token, manage: crewPc.person.id });
  assert.match((await crew("computer-request", { code: code(s3) })).problem, /Only Owners/);
  assert.equal((await crew("computer-answer", { code: code(s3), approve: true })).status, 403);

  // An Administrator: no touching Owners; losing the role ends it.
  const adm = (await ask(admin, adminId)).poll.manage;
  assert.equal((await go("roles", { id: person.id, roles: ["viewer"] }, adm)).http, 403);
  await go("roles", { id: adminId, roles: ["viewer"] });
  assert.equal((await go("look", {}, adm)).managing, false);
  await go("roles", { id: adminId, roles: ["administrator"] });
  assert.equal((await go("look", {}, adm)).managing, false, "coming back needs a new approval");

  // A new MCR password ends it everywhere; so does stopping.
  await boss("password", { current: PASSWORD, next: PASSWORD + "2" });
  assert.equal((await go("look")).managing, false);
  const again = (await ask(boss, person.id)).poll.manage;
  assert.equal((await go("look", {}, again)).managing, true);
  await go("stop", {}, again);
  assert.equal((await go("look", {}, again)).managing, false);
});

test("the newest Manager, once signed in, and only from our releases", async () => {
  const ours = "https://github.com/MCRforOBS/MCR-Releases/releases/download/manager-v1.0.0/setup.exe";
  assert.equal((await browser()("download")).status, 401);
  const b = await owner("dl@x.test");
  feed.body = { version: "1.0.0", platforms: { "windows-x86_64": { url: "https://evil.test/setup.exe" } } };
  assert.equal((await b("download")).status, 503);
  feed.body = { version: "1.0.0", pub_date: "2026-12-23T20:00:00Z", platforms: { "windows-x86_64": { url: ours }, "linux-x86_64": { url: "https://evil.test/x" } } };
  const got = await b("download");
  assert.deepEqual([got.version, got.channel, got.files], ["1.0.0", "dev", { windows: ours }]);
});

test("Manager's address refuses web pages and floods", async () => {
  assert.equal((await manager("start", { name: "x" }, { Origin: SITE })).http, 403);
  let last;
  for (let i = 0; i < 21; i++) last = await manager("start", { name: "x" }, { "CF-Connecting-IP": "9.9.9.9" });
  assert.equal(last.http, 429);
});

test("closed sign-up takes the invite code or an invitation", async () => {
  const boss = await owner("closed@x.test");
  const org = (await boss("org-create", { name: "Closed" })).orgs[0].id;
  await boss("org-invite", { org, email: "closed-asked@x.test", roles: ["viewer"], not_student: true });
  const form = { name: "New Person", role: "owner", password: PASSWORD, agree: true };
  const join = (email, signup_code, more) => browser()("signup", { ...form, email, signup_code, ...more });
  try {
    delete env.SIGNUP;
    assert.equal((await join("closed-a@x.test", "")).status, 403, "no code set up: nobody");
    env.SIGNUP_CODE = "short";
    assert.equal((await join("closed-a@x.test", "short")).status, 403, "too short to trust");
    env.SIGNUP_CODE = "Friday-Night-Lights";
    assert.equal((await join("closed-a@x.test")).status, 403);
    assert.equal((await join("closed-a@x.test", undefined, { invite: "A".repeat(43) })).status, 403, "a made-up invitation");
    assert.equal((await join("closed-a@x.test", " friday-night-lights ")).status, 201);
    const invite = tokenFor("closed-asked@x.test", "invite");
    assert.equal((await join("closed-other@x.test", undefined, { invite, not_student: true })).status, 400);
    assert.equal((await join("closed-asked@x.test", undefined, { invite, not_student: true })).status, 201);
    for (let i = 0; i < 10; i++) assert.equal((await join("closed-b@x.test", "wrong-code-" + i)).status, 403);
    assert.equal((await join("closed-b@x.test", "Friday-Night-Lights")).status, 429);
  } finally {
    env.SIGNUP = "open"; delete env.SIGNUP_CODE;
  }
});

test("signing in to a studio from another computer of the organization", async () => {
  const boss = await owner("studio@x.test");
  const org = (await boss("org-create", { name: "Arena" })).orgs[0];
  const join = async (who, name, extra = {}) => {
    const s = await manager("start", { name });
    await who("computer-answer", { code: code(s), approve: true, org: org.id });
    return manager("poll", { device_code: s.device_code, ...extra });
  };
  const studio = await join(boss, "Studio");
  assert.equal(studio.studio_key, null, "only when asked for");
  const crew = await member(boss, org.id, "remote@x.test", ["director"]);
  const s = await manager("start", { name: "Laptop" });
  await crew("computer-answer", { code: code(s), approve: true, org: org.id });
  await boss("org-allow", { org: org.id, code: (await boss("orgs")).orgs[0].waiting[0].code, allow: true });
  const laptop = await manager("poll", { device_code: s.device_code, studio: true });
  assert.equal(laptop.studio_key.length, 43);

  const nonce = "abcdefghijklmnop1234";
  const ask = (more = {}) => manager("studio", { token: laptop.token, key: laptop.studio_key, studio: studio.computer.id, nonce, ...more });
  assert.deepEqual((await manager("check", { token: studio.token })).people.map((p) => p.studio), [undefined], "nobody new yet");
  const yes = await ask();
  assert.deepEqual([yes.signed_in, yes.account], [true, laptop.person.id]);
  // The studio computer works the proof out from its own token.
  const { createHash, createHmac } = await import("node:crypto");
  const mine = createHash("sha256").update(studio.token).digest("base64url");
  assert.equal(yes.proof, createHmac("sha256", mine).update(`mcr-studio-sign-in|1|${studio.computer.id}|${yes.account}|${nonce}`).digest("base64url"));
  assert.notEqual((await ask({ nonce: "another-nonce-12345" })).proof, yes.proof);
  // Its Manager hears who to add, with their roles.
  const added = (await manager("check", { token: studio.token })).people.find((p) => p.id === yes.account);
  assert.deepEqual([added.studio, added.active, added.roles], [true, true, ["director"]]);

  // Another organization's studio, another computer's key, nonsense.
  const rival = await owner("rival@x.test");
  const other = (await rival("org-create", { name: "Rival" })).orgs[0];
  const r = await manager("start", { name: "Rival studio" });
  await rival("computer-answer", { code: code(r), approve: true, org: other.id });
  const theirs = await manager("poll", { device_code: r.device_code });
  assert.equal((await ask({ studio: theirs.computer.id })).http, 404);
  assert.equal((await ask({ token: theirs.token })).signed_in, false);
  assert.equal((await ask({ key: studio.token })).signed_in, false);
  assert.equal((await ask({ nonce: "short" })).http, 400);

  // Taken out of the organization: no more proofs, and the key is gone.
  await boss("org-remove", { org: org.id, id: laptop.person.id });
  assert.equal((await ask()).signed_in, false);
});
