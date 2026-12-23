// "Sign in" and "Create account" in the page header, on sites where online
// accounts are switched on (src/worker.js, ACCOUNTS). Otherwise nothing.
const get = (path) => fetch(path, { credentials: "same-origin" }).then((r) => r.json());
const link = (text, href, className) => Object.assign(document.createElement("a"), { textContent: text, href, className });

try {
  const site = await get("/api/site");
  if (site.accounts) {
    const me = await get("/api/account/me");
    const box = document.createElement("div");
    box.className = "account-links";
    if (me.signed_in === false) {
      if (site.signup === "open") box.append(link("Sign in", "/account/", "signin"), link("Create account", "/account/?new", "btn primary"));
      else box.append(link("Sign in", "/account/", "btn"));
    }
    else box.append(link("My account", "/account/", "btn"));
    document.querySelector(".top .badge")?.before(box);
  }
} catch { /* the page works without them */ }
