// Your account (/account/): talks to /api/account/* (src/account.js).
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
  show("loading", false); show("in", false); show("out", true);
  $("title").textContent = "An account for studio Owners and Administrators.";
  show("intro", true);
}

function signedIn(a) {
  show("loading", false); show("out", false); show("in", true); show("intro", false);
  $("title").textContent = `Hello, ${a.name.split(" ")[0]}.`;
  $("who-name").textContent = a.name;
  const role = a.role === "owner" ? "Owner" : "Administrator";
  const since = new Date(a.created).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  $("who-meta").textContent = `${a.email} · ${role}${a.org ? ` at ${a.org}` : ""} · since ${since}`;
  const f = $("details");
  f.name.value = a.name; f.email.value = a.email; f.org.value = a.org ?? "";
  f.role.value = a.role; f.school.checked = a.school; f.updates.checked = a.updates;
}

function busy(form, on) {
  for (const b of form.querySelectorAll("button")) b.disabled = on;
}

function tab(up) {
  $("tab-in").setAttribute("aria-selected", String(!up));
  $("tab-up").setAttribute("aria-selected", String(up));
  show("signin", !up); show("signup", up);
  say(null);
}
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
  });
  if (!r.ok) return say("error", r.data.error ?? "That didn't work. Try again.");
  f.reset(); signedIn(r.data); say("done", "Your account is ready.");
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

$("signout").onclick = async () => {
  try { await call("signout", {}); } catch { /* signed out here either way */ }
  signedOut(); say(null);
};

(async () => {
  try {
    const r = await call("me");
    if (r.ok && r.data.signed_in) return signedIn(r.data);
    if (r.status === 503) {
      signedOut();
      return say("error", r.data.error ?? "Accounts aren't set up on this site yet.");
    }
    signedOut();
  } catch {
    signedOut();
    say("error", "We couldn't reach the website just now. Check your connection and try again.");
  }
})();
