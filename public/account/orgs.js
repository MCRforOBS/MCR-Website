// Organizations on the account page: invitations, people and their roles,
// computers, and approving a sign-in from MCR | Manager (src/org.js).
const $ = (id) => document.getElementById(id);
const show = (id, on) => ($(id).hidden = !on);

const ROLES = [
  ["owner", "Owner", "Full control, including licensing."],
  ["administrator", "Administrator", "Users, updates and modules."],
  ["engineer", "Engineer", "Technical systems and routing."],
  ["technical_director", "Technical Director", "Switching and running the show."],
  ["director", "Director", "Directs the show."],
  ["producer", "Producer", "Rundown and planning."],
  ["graphics_operator", "Graphics Operator", "Graphics and GAS Live."],
  ["replay_operator", "Replay Operator", "Replays."],
  ["audio_operator", "Audio Operator", "Audio."],
  ["presenter_operator", "Presenter Operator", "Presentations."],
  ["stage_manager", "Stage Manager", "Stage and cues."],
  ["operator", "Operator", "General tasks and stats."],
  ["captioner", "Captioner", "Live captions."],
  ["viewer", "Viewer", "Can look, can't change anything."],
];
const roleNames = (ids) => ROLES.filter(([id]) => ids.includes(id)).map(([, name]) => name).join(", ");

let api; // { call, say, signedOut } from account.js
let orgs = [];
let inviteToken = null;
let code = null;
/** What's open, by name, so redrawing the list doesn't close it. */
const open = new Set();

export function setUp(tools) {
  api = tools;
  $("computer-yes").onclick = () => answer(true);
  $("computer-no").onclick = () => answer(false);
  $("org-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await act("org-create", { name: f.name.value }, `${f.name.value.trim()} is ready. Invite people below.`)) {
      f.reset();
      if (code) showComputer(true);
    }
  });
}

// ---- Small helpers ----

function el(tag, props = {}, ...children) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children.filter((c) => c !== null && c !== undefined));
  return n;
}
const button = (text, onclick, className = "btn") => el("button", { type: "button", textContent: text, className, onclick });
const day = (when) => new Date(when).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

/** Sends a change; every answer carries the new lists. True when it worked. */
async function act(action, body, done) {
  api.say(null);
  let r;
  try {
    r = await api.call(action, body);
  } catch {
    api.say("error", "We couldn't reach the website just now. Check your connection and try again.");
    return false;
  }
  if (r.status === 401) { api.signedOut(); return false; }
  if (!r.ok) { api.say("error", r.data.error ?? "That didn't work. Try again."); return false; }
  draw(r.data);
  if (done) api.say("done", done);
  return true;
}

function rolePicker(chosen, mayOwner) {
  const box = el("div", { className: "check-grid roles" });
  for (const [id, name, about] of ROLES) {
    if (id === "owner" && !mayOwner) continue;
    box.append(el("label", { className: "check", title: about }, el("input", { type: "checkbox", value: id, checked: chosen.includes(id) }), ` ${name}`));
  }
  return { box, value: () => [...box.querySelectorAll("input:checked")].map((i) => i.value) };
}

/** A button that shows or hides a panel under a row. */
function folding(key, label, panel) {
  panel.hidden = !open.has(key);
  const b = button(label, () => {
    panel.hidden = !panel.hidden;
    b.setAttribute("aria-expanded", String(!panel.hidden));
    if (panel.hidden) open.delete(key); else open.add(key);
  }, "link");
  b.setAttribute("aria-expanded", String(!panel.hidden));
  return b;
}

function row(name, meta, ...actions) {
  return el("li", {}, el("div", { className: "grow" }, el("p", { className: "name", textContent: name }), el("p", { className: "meta", textContent: meta })), ...actions);
}

// ---- The lists ----

export async function loadOrgs() {
  try {
    const r = await api.call("orgs");
    if (r.ok) draw(r.data);
  } catch { /* the lists stay as they were */ }
}

/** While someone is looking, waiting computers turn up without a reload. */
setInterval(() => {
  if (!document.hidden && !$("in").hidden && orgs.some((o) => o.people) && !$("org-list").contains(document.activeElement)) loadOrgs();
}, 15000);

function draw({ orgs: list, invites }) {
  orgs = list;
  $("invites").replaceChildren(...invites.map(drawInvite));
  $("org-list").replaceChildren(...list.map(drawOrg));
  show("orgs-none", list.length === 0);
  show("next-org", list.length === 0 && api.me()?.role !== "member");
}

function drawInvite(inv) {
  return el("section", { className: "beta-form bevel approve" },
    el("p", { className: "mono legend", textContent: "Invitation" }),
    el("h2", { textContent: `Join ${inv.org}?` }),
    el("p", { textContent: `${inv.invited_by ?? "Someone"} invited you (organization ${inv.number}). Your roles there: ${roleNames(inv.roles)}. They stay the same every time you sign in, until an Owner or Administrator changes them.` }),
    el("p", { className: "actions" },
      button("Join", () => act("invite-accept", { id: inv.id, accept: true }, `You're in ${inv.org}. Sign in to MCR | Manager with this account on any computer you use there.`), "btn primary"),
      button("No thanks", () => act("invite-accept", { id: inv.id, accept: false }, "Invitation turned down."))));
}

function drawOrg(org) {
  const owner = org.roles.includes("owner");
  const card = el("section", { className: "org" },
    el("div", { className: "org-head" }, el("div", { className: "grow" },
      el("h3", { textContent: org.name }),
      el("p", { className: "meta mono", textContent: `Organization ${org.number}` })),
    el("p", { className: "meta", textContent: `You: ${roleNames(org.roles)}` })));
  const leave = button("Leave this organization", () => {
    if (confirm(`Leave ${org.name}? You won't be able to sign in on its computers until someone invites you again.`)) act("org-remove", { org: org.id, id: mine(org) }, `You left ${org.name}.`);
  }, "link");
  if (!org.people) {
    card.append(el("p", { className: "actions" }, leave));
    return card;
  }

  for (const w of org.waiting) {
    card.append(el("div", { className: "msg waiting" },
      el("span", { className: "badge warning", textContent: "Waiting" }),
      el("p", { textContent: `${w.person} wants to sign in on a new computer, ${w.name}.` }),
      button("Allow", () => act("org-allow", { org: org.id, code: w.code, allow: true }, `${w.name} is allowed in.`), "btn primary"),
      button("Turn away", () => act("org-allow", { org: org.id, code: w.code, allow: false }, `${w.name} was turned away.`))));
  }

  const people = el("ul", { className: "studio-list" });
  for (const p of org.people) {
    const mayChange = owner || !p.roles.includes("owner");
    const key = `roles-${org.id}-${p.id}`;
    const pick = rolePicker(p.roles, owner);
    const panel = el("div", { className: "panel" }, pick.box, el("p", { className: "actions" },
      button("Save roles", async () => {
        if (await act("org-roles", { org: org.id, id: p.id, roles: pick.value() }, `${p.name}'s roles are saved. Their computers pick it up the next time they're online and no show is on.`)) { open.delete(key); loadOrgs(); }
      }, "btn primary"),
      p.me ? null : button("Remove from organization", () => {
        if (confirm(`Remove ${p.name} from ${org.name}? They can't sign in on its computers any more.`)) act("org-remove", { org: org.id, id: p.id }, `${p.name} is removed.`);
      }, "btn bad")));
    const li = row(`${p.name}${p.me ? " (you)" : ""}`, `${p.email} · ${roleNames(p.roles)}`, mayChange ? folding(key, "Change", panel) : null);
    if (mayChange) li.append(panel);
    people.append(li);
  }
  for (const i of org.invites) {
    people.append(row(i.email, `Invited as ${roleNames(i.roles)} · the invitation can be accepted until ${day(i.expires_at * 1000)}`,
      button("Take back", () => act("org-uninvite", { org: org.id, id: i.id }, "Invitation taken back."), "link")));
  }
  card.append(el("h4", { textContent: "People" }), people, inviteForm(org, owner));

  const computers = el("ul", { className: "studio-list" });
  for (const c of org.computers) {
    computers.append(row(c.name, `Added ${day(c.added_at)} · last checked in ${day(c.seen_at * 1000)}`, button("Remove", () => {
      if (confirm(`Remove ${c.name}? Online accounts stop working there the next time it's online and no show is on. Accounts made on the computer itself keep working.`)) act("org-computer-remove", { org: org.id, id: c.id }, `${c.name} is removed.`);
    }, "link")));
  }
  card.append(el("h4", { textContent: "Computers" }),
    org.computers.length ? computers : el("p", { className: "privacy", textContent: "None yet. Where you already use MCR | Manager, go to Users & roles and choose Connect my MCR account. On a new computer, choose Sign in online on its first screen." }));

  const rename = el("form", { className: "panel" }, el("label", {}, "Name", el("input", { name: "name", value: org.name, required: true, maxLength: 150 })), el("p", {}, el("button", { type: "submit", className: "btn", textContent: "Save name" })));
  rename.onsubmit = (e) => { e.preventDefault(); act("org-rename", { org: org.id, name: rename.name.value }, "Name saved."); };
  const del = el("form", { className: "panel" },
    el("p", { className: "privacy", textContent: "This removes the organization, its people list, invitations and computers from here at once. Accounts made on the computers themselves keep working." }),
    el("label", {}, `Type ${org.name} to delete it`, el("input", { name: "name", required: true, maxLength: 150, autocomplete: "off" })),
    el("p", {}, el("button", { type: "submit", className: "btn bad", textContent: "Delete organization" })));
  del.onsubmit = (e) => { e.preventDefault(); act("org-delete", { org: org.id, name: del.name.value }, `${org.name} is deleted.`); };
  card.append(el("p", { className: "actions org-foot" }, folding(`name-${org.id}`, "Rename", rename), leave, owner ? folding(`del-${org.id}`, "Delete", del) : null), rename);
  if (owner) card.append(del);
  return card;
}

const mine = (org) => org.people?.find((p) => p.me)?.id ?? api.me().id;

function inviteForm(org, owner) {
  const pick = rolePicker([], owner);
  const f = el("form", { className: "panel" },
    el("label", {}, "Email", el("input", { name: "email", type: "email", required: true, maxLength: 254, autocomplete: "off" })),
    pick.box,
    el("label", { className: "check" }, el("input", { type: "checkbox", name: "not_student", required: true }), " This person isn't a student. (Students use accounts made in your studio; they're never kept online.)"),
    el("p", {}, el("button", { type: "submit", className: "btn primary", textContent: "Send invitation" })));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const send = f.querySelector("button[type=submit]");
    send.disabled = true;
    const email = f.email.value.trim();
    const key = `invite-${org.id}`;
    const ok = await act("org-invite", { org: org.id, email, roles: pick.value(), not_student: f.not_student.checked }, `Invitation sent to ${email}. It can be accepted for 14 days.`);
    send.disabled = false;
    if (ok) { open.delete(key); loadOrgs(); }
  };
  return el("div", {}, folding(`invite-${org.id}`, "Invite someone", f), f);
}

// ---- An invitation opened from its email ----

export async function openInvite(token) {
  inviteToken = token;
  const r = await api.call("invite-look", { token });
  if (!r.ok) { inviteToken = null; return { error: r.data.error }; }
  return r.data;
}
export const inviteInHand = () => inviteToken;

/** Signed in with an invitation in hand: say so if it's someone else's. */
export async function useInvite() {
  if (!inviteToken) return;
  const token = inviteToken;
  inviteToken = null;
  const r = await api.call("invite-view", { token });
  if (!r.ok) return api.say("error", r.data.error ?? "That invitation didn't work.");
  draw(r.data);
  show("unverified", false);
}

// ---- Signing in on a computer ----

const KEY = "mcr-computer-code";
// Kept for the code's 10 minutes, so it survives confirming an email in
// another tab.
export function takeCode(fromAddress) {
  if (fromAddress) {
    code = fromAddress.toUpperCase().slice(0, 9);
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
    return;
  }
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (c && Date.now() - c.at < 10 * 60 * 1000) { code = c.code; return; }
  } catch { /* nothing saved */ }
  localStorage.removeItem(KEY);
}
/** A typed code: true when it's for signing in on a computer. */
export async function typedCode(typed) {
  const r = await api.call("computer-request", { code: typed });
  if (!r.ok) return false;
  takeCode(typed.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(.{4})/, "$1-"));
  await showComputer(true);
  $("computer").scrollIntoView({ block: "start", behavior: "smooth" });
  return true;
}
function dropCode() {
  code = null;
  localStorage.removeItem(KEY);
}

export async function showComputer(signedInNow) {
  if (!code) return show("computer", false);
  show("computer", true);
  $("computer-title").textContent = "Sign in on a computer";
  $("computer-meta").textContent = `Code ${code}`;
  $("computer-text").textContent = "";
  show("computer-signin", !signedInNow);
  show("computer-buttons", false);
  show("computer-org-row", false);
  if (!signedInNow) return;
  const r = await api.call("computer-request", { code });
  if (!r.ok) {
    $("computer-text").textContent = r.data.error ?? "That code didn't work.";
    return dropCode();
  }
  const q = r.data;
  $("computer-title").textContent = q.manage ? `Manage your organization from ${q.name}?` : `Sign in on ${q.name}?`;
  if (q.problem) return ($("computer-text").textContent = q.problem);
  if (!q.orgs.length) {
    $("computer-text").textContent = q.can_create
      ? "First, make your organization below (your school, church, team or studio). Then come back up here to approve this computer."
      : "You aren't in an organization yet. Accept your invitation first, or ask an Owner to invite you.";
    return;
  }
  const sel = $("computer-org");
  sel.replaceChildren(...q.orgs.map((o) => el("option", { value: o.id, textContent: `${o.name} (${o.number})` })));
  show("computer-org-row", q.orgs.length > 1);
  const explain = () => {
    const o = q.orgs.find((x) => x.id === sel.value);
    if (q.manage) {
      $("computer-text").textContent = `Signed in to MCR | Manager there, you can invite people to ${o.name}, change roles and allow computers. It ends if you change your MCR password. Approve only if you started this just now and the code matches the one on that computer.`;
      return;
    }
    $("computer-text").textContent = o.right_away
      ? `You'll be signed in to MCR | Manager there with your roles in ${o.name}. Approve only if you started this just now and the code matches the one on that computer.`
      : `This computer is new to ${o.name}, so after you approve, one of its Owners or Administrators has to allow it. Approve only if you started this just now and the code matches the one on that computer.`;
  };
  sel.onchange = explain;
  explain();
  show("computer-buttons", true);
}

async function answer(approve) {
  $("computer-yes").disabled = $("computer-no").disabled = true;
  try {
    const r = await api.call("computer-answer", { code, approve, org: $("computer-org").value });
    if (!r.ok) return api.say("error", r.data.error ?? "That didn't work. Try again.");
    dropCode();
    show("computer", false);
    if (!approve) return api.say("done", "Turned down. Nothing changed. If someone else has your password, change it below.");
    api.say("done", r.data.waiting
      ? `Approved. Now an Owner or Administrator of ${r.data.org} has to allow ${r.data.name} on this page. Leave MCR | Manager open; it signs you in when they do.`
      : `Approved. Go back to MCR | Manager on ${r.data.name} to finish.`);
    loadOrgs();
  } catch {
    api.say("error", "We couldn't reach the website just now. Check your connection and try again.");
  } finally {
    $("computer-yes").disabled = $("computer-no").disabled = false;
  }
}
