// Your account (/account/): talks to /api/account/* (src/account.js).
import { inviteInHand, loadOrgs, openInvite, setUp, showComputer, takeCode, typedCode, useInvite } from "./orgs.js";

const $ = (id) => document.getElementById(id);
const show = (id, on) => ($(id).hidden = !on);

function say(kind, text) {
  show("error", kind === "error");
  show("done", kind === "done");
  if (kind) $(kind === "error" ? "error-text" : "done-text").textContent = text;
  if (kind) $(kind).scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function call(path, body) {
  const res = await fetch(`/api/account/${path}`, body === undefined
    ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data = {};
  try { data = await res.json(); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, data };
}

function signedOut() {
  show("loading", false); show("in", false); show("reset", false); show("out", true);
  showApproval(false);
  showComputer(false);
  $("title").textContent = "Your MCR account.";
  show("intro", !inviteInHand());
}

// ---- Studios linked through MCR | Manager ----

// Kept for the code's 10 minutes, so it survives confirming the email in
// another tab.
function savedCode() {
  try {
    const c = JSON.parse(localStorage.getItem("mcr-link-code"));
    if (c && Date.now() - c.at < 10 * 60 * 1000) return c.code;
  } catch { /* nothing saved */ }
  localStorage.removeItem("mcr-link-code");
  return null;
}
let linkCode = savedCode();
let resetFor = null;

function shortId(id) {
  return `Core ID ${id.slice(0, 8)}…${id.slice(-4)}`;
}

function drawStudios(list) {
  const ul = $("studio-list");
  ul.replaceChildren();
  show("studios-none", list.length === 0);
  for (const st of list) {
    const li = document.createElement("li");
    const info = document.createElement("div");
    info.className = "grow";
    const name = document.createElement("p");
    name.className = "name";
    name.textContent = st.studio;
    const meta = document.createElement("p");
    meta.className = "meta mono";
    const since = new Date(st.linked_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    meta.textContent = `${shortId(st.core_id)} · linked ${since}`;
    meta.title = st.core_id;
    info.append(name, meta);
    const file = document.createElement("button");
    file.className = "btn";
    file.type = "button";
    file.textContent = "Reset file";
    file.onclick = () => {
      resetFor = st;
      $("resetfile-name").textContent = st.studio;
      show("resetfile", true);
      $("resetfile").password.focus();
    };
    const unlink = document.createElement("button");
    unlink.className = "link";
    unlink.type = "button";
    unlink.textContent = "Unlink";
    unlink.onclick = async () => {
      if (!confirm(`Unlink ${st.studio}? The studio keeps working; you just can't get back into it from here until an Owner links it again.`)) return;
      const r = await call("studio-unlink", { core_id: st.core_id });
      if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
      drawStudios(r.data.studios); say("done", `${st.studio} is unlinked.`);
    };
    li.append(info, file, unlink);
    ul.append(li);
  }
}

async function loadStudios() {
  try {
    const r = await call("studios");
    if (r.ok) drawStudios(r.data.studios);
  } catch { /* the list stays as it was */ }
}

async function showApproval(signedInNow) {
  if (!linkCode) return;
  show("approve", true);
  $("approve-title").textContent = `Code ${linkCode}`;
  $("approve-meta").textContent = "";
  $("approve-text").textContent = "";
  show("approve-signin", !signedInNow);
  show("approve-buttons", false);
  if (!signedInNow) {
    $("approve-kind").textContent = "A code from MCR | Manager";
    return;
  }
  const r = await call("studio-request", { code: linkCode });
  if (!r.ok) {
    $("approve-text").textContent = r.data.error ?? "That code didn't work.";
    forgetCode();
    return;
  }
  const q = r.data;
  const recover = q.purpose === "recover";
  $("approve-kind").textContent = recover ? "Get back into a studio" : "Link a studio";
  $("approve-title").textContent = recover ? `Reset an Owner password at ${q.studio}?` : `Link ${q.studio} to your account?`;
  $("approve-meta").textContent = `${shortId(q.core_id)} · code ${linkCode}`;
  $("approve-meta").title = q.core_id;
  $("approve-text").textContent = q.problem ?? (recover
    ? "MCR | Manager on this studio's Primary Core asked to set a new Owner password. Approve only if you asked for it just now."
    : "You'll be able to get back into this studio from here if its Owner password is lost. Only its name and Core ID are kept online. Approve only if you started this in MCR | Manager just now.");
  show("approve-buttons", !q.problem);
}

function forgetCode() {
  linkCode = null;
  localStorage.removeItem("mcr-link-code");
}

async function answerCode(approve) {
  $("approve-yes").disabled = $("approve-no").disabled = true;
  try {
    const r = await call("studio-answer", { code: linkCode, approve });
    if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
    forgetCode(); show("approve", false);
    if (!approve) return say("done", "Turned down. Nothing changed. If someone else has your password, change it below.");
    say("done", r.data.purpose === "recover"
      ? "Approved. Go back to MCR | Manager to choose the new Owner password."
      : `Approved. Go back to MCR | Manager to finish linking ${r.data.studio}.`);
    loadStudios();
  } catch {
    say("error", "We couldn't reach the website just now. Check your connection and try again.");
  } finally {
    $("approve-yes").disabled = $("approve-no").disabled = false;
  }
}
$("approve-yes").onclick = () => answerCode(true);
$("approve-no").onclick = () => answerCode(false);

$("resetfile-cancel").onclick = () => { show("resetfile", false); resetFor = null; };

// ---- Getting Manager ----

const SYSTEMS = { windows: "Windows", linux: "Linux" };

async function loadDownload() {
  const ua = navigator.userAgent;
  const here = /Windows/.test(ua) ? "windows" : /Linux/.test(ua) && !/Android/.test(ua) ? "linux" : null;
  let r = null;
  try { r = await call("download"); } catch { /* said below */ }
  if (!r?.ok) {
    $("download-meta").textContent = r?.data.error ?? "We couldn't find the newest version just now. Try again in a minute.";
    return;
  }
  const d = r.data;
  const order = Object.keys(SYSTEMS).filter((s) => d.files[s]).sort((a, b) => (b === here) - (a === here));
  $("download-links").replaceChildren(...order.map((s, i) => {
    const a = document.createElement("a");
    a.href = d.files[s];
    a.className = i === 0 ? "btn primary" : "link";
    a.textContent = `Download for ${SYSTEMS[s]}`;
    return a;
  }));
  const date = d.date && new Date(d.date).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  $("download-meta").textContent = [
    `Version ${d.version}${date ? `, ${date}` : ""}.`,
    d.channel === "dev" ? "This is a test version: not for live shows." : d.channel === "beta" ? "This is a beta version." : null,
    here ? null : /Mac/.test(ua) && !/iPhone|iPad/.test(ua) ? "Not on Mac yet." : "Open this page on the computer you want to install it on.",
    here === "linux" ? null : "If Windows says it protected your PC, choose More info, then Run anyway.",
  ].filter(Boolean).join(" ");
}

let account = null;
setUp({ call, say, signedOut, me: () => account });

async function signedIn(a) {
  account = a;
  show("loading", false); show("out", false); show("reset", false); show("in", true); show("intro", false);
  show("unverified", !a.verified);
  show("studios", a.role !== "member");
  show("org-new", a.role !== "member");
  show("details-role", a.role !== "member");
  show("invited", false);
  loadStudios();
  loadDownload();
  showApproval(true);
  $("title").textContent = `Hello, ${a.name.split(" ")[0]}.`;
  $("who-name").textContent = a.name;
  const role = { owner: "Owner", admin: "Administrator" }[a.role];
  const since = new Date(a.created).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  $("who-meta").textContent = [a.email, a.number && `User ID ${a.number}`, role && `${role}${a.org ? ` at ${a.org}` : ""}`, `since ${since}`].filter(Boolean).join(" · ");
  const f = $("details");
  f.name.value = a.name; f.email.value = a.email; f.org.value = a.org ?? "";
  f.role.value = a.role; f.school.checked = a.school; f.updates.checked = a.updates;
  await loadOrgs();
  await useInvite();
  showComputer(true);
}

/** Opened from an invitation: the sign-up form asks only what's needed. */
function invitedForm(inv) {
  $("invited-title").textContent = `You're invited to ${inv.org}.`;
  show("invited", true);
  const f = $("signup");
  f.email.value = inv.email;
  f.email.readOnly = true;
  $("signin").email.value = inv.email;
  show("signup-role", false);
  for (const r of f.querySelectorAll('[name="role"]')) r.required = false;
  show("signup-student", true);
  f.not_student.required = true;
}

/** Where sign-up isn't open to everyone, the form asks for the invite code. */
async function askForCode() {
  let site = {};
  try { site = await (await fetch("/api/site")).json(); } catch { /* the website says so if a code is needed */ }
  if (site.signup === "open") return;
  show("signup-code", true);
  $("signup").signup_code.required = true;
}

function busy(form, on) {
  for (const b of form.querySelectorAll("button")) b.disabled = on;
}

function tab(up) {
  $("tab-in").setAttribute("aria-selected", String(!up));
  $("tab-up").setAttribute("aria-selected", String(up));
  show("signin", !up); show("signup", up); show("forgot", false);
  say(null);
}
$("to-forgot").onclick = () => {
  $("forgot").email.value = $("signin").email.value;
  show("signin", false); show("forgot", true); say(null);
  $("forgot").email.focus();
};
$("back-signin").onclick = () => tab(false);
$("tab-in").onclick = () => tab(false);
$("tab-up").onclick = () => tab(true);

function on(id, fn) {
  const form = $(id);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    say(null);
    busy(form, true);
    try { await fn(form); }
    catch { say("error", "We couldn't reach the website just now. Check your connection and try again."); }
    finally { busy(form, false); }
  });
}

on("signin", async (f) => {
  const r = await call("signin", { email: f.email.value, password: f.password.value });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  f.reset(); signedIn(r.data);
});

on("signup", async (f) => {
  if (f.password.value !== f.again.value) return say("error", "The two passwords don't match.");
  const r = await call("signup", {
    name: f.name.value, email: f.email.value, role: f.role.value, org: f.org.value,
    school: f.school.checked, updates: f.updates.checked, password: f.password.value, agree: f.agree.checked,
    invite: inviteInHand() ?? undefined, not_student: f.not_student.checked,
    signup_code: f.signup_code.value || undefined,
  });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  f.reset(); signedIn(r.data);
  if (r.data.email_sent) say("done", `Your account is ready. We sent a link to ${r.data.email} to confirm your email.`);
  else if (r.data.email_ready) say("error", "Your account is ready, but we couldn't send the confirmation email just now. Use Send it again below in a minute.");
  else say("done", "Your account is ready.");
});

on("typed", async (f) => {
  const typed = f.code.value;
  if (!(await typedCode(typed))) {
    const r = await call("studio-request", { code: typed });
    if (!r.ok) return say("error", r.data.error ?? "That code didn't work.");
    linkCode = typed.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(.{4})/, "$1-");
    await showApproval(true);
    $("approve").scrollIntoView({ block: "start", behavior: "smooth" });
  }
  f.reset();
});

on("details", async (f) => {
  const r = await call("update", {
    name: f.name.value, role: f.role.value, org: f.org.value, school: f.school.checked, updates: f.updates.checked,
  });
  if (!r.ok) return r.status === 401 ? signedOut() : say("error", r.data.error ?? "That didn't save. Try again.");
  signedIn(r.data); say("done", "Your details are saved.");
});

on("password", async (f) => {
  if (f.next.value !== f.again.value) return say("error", "The two new passwords don't match.");
  const r = await call("password", { current: f.current.value, next: f.next.value });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  f.reset(); say("done", "Your password is changed. You're signed out everywhere else.");
});

on("delete", async (f) => {
  const r = await call("delete", { password: f.password.value });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  f.reset(); signedOut(); tab(false); say("done", "Your account and everything in it are deleted.");
});

on("resetfile", async (f) => {
  const r = await call("studio-reset-file", { core_id: resetFor.core_id, password: f.password.value });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `mcr-reset-${resetFor.studio.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "studio"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  f.reset(); show("resetfile", false);
  say("done", "Your reset file is downloaded. It works once, for 7 days.");
});

on("forgot", async (f) => {
  const r = await call("forgot", { email: f.email.value });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  say("done", `If there's an account for ${f.email.value.trim()}, a link to choose a new password is on its way. It works for 1 hour. Check your spam folder too.`);
});

let resetToken = null;
on("reset", async (f) => {
  if (f.password.value !== f.again.value) return say("error", "The two passwords don't match.");
  const r = await call("reset", { token: resetToken, password: f.password.value });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  f.reset(); resetToken = null; signedIn(r.data); say("done", "Your new password is saved, and you're signed in.");
});

$("resend").onclick = async () => {
  $("resend").disabled = true;
  try {
    const r = await call("resend", {});
    if (r.ok && r.data.verified) { show("unverified", false); return; }
    if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
    say("done", "We sent another confirmation link. Check your spam folder too.");
  } catch {
    say("error", "We couldn't reach the website just now. Check your connection and try again.");
  } finally {
    $("resend").disabled = false;
  }
};

$("signout").onclick = async () => {
  try { await call("signout", {}); } catch { /* signed out here either way */ }
  signedOut(); say(null);
};

(async () => {
  // Links from our emails: take the token out of the address straight away.
  const q = new URLSearchParams(location.search);
  if (q.has("new")) tab(true);
  const verifyToken = q.get("verify");
  resetToken = q.get("reset");
  if (q.get("code")) {
    linkCode = q.get("code").toUpperCase().slice(0, 9);
    localStorage.setItem("mcr-link-code", JSON.stringify({ code: linkCode, at: Date.now() }));
  }
  takeCode(q.get("computer"));
  const inviteToken = q.get("invite");
  if (verifyToken || resetToken || inviteToken || q.get("code") || q.get("computer")) history.replaceState(null, "", "/account/");
  if (resetToken) {
    show("loading", false); show("intro", false);
    $("title").textContent = "Choose a new password.";
    show("reset", true);
    return;
  }
  let note = null;
  let invited = null;
  if (inviteToken) {
    try {
      const inv = await openInvite(inviteToken);
      if (inv.error) note = ["error", inv.error];
      else invited = inv;
    } catch { /* the check below says the site can't be reached */ }
  }
  if (verifyToken) {
    try {
      const v = await call("verify", { token: verifyToken });
      note = v.ok ? ["done", "Thanks! Your email is confirmed."] : ["error", v.data.error ?? "That link didn't work."];
    } catch { /* the check below says the site can't be reached */ }
  }
  try {
    const r = await call("me");
    if (r.ok && r.data.signed_in) { signedIn(r.data); if (note) say(...note); return; }
    if (r.status === 503) {
      signedOut();
      return say("error", r.data.error ?? "Accounts aren't set up on this site yet.");
    }
    signedOut();
    if (invited) { invitedForm(invited); tab(true); }
    else await askForCode();
    if (note) say(...note);
  } catch {
    signedOut();
    say("error", "We couldn't reach the website just now. Check your connection and try again.");
  }
})();
