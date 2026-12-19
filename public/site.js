// Draws the app tiles from apps.js and runs the details window.
import { APPS as ALL, GROUPS } from "./apps.js";
import { GUIDES } from "./help/guides.js";

// Each app's "Guides and tips" lists the Help guides that name it.
for (const a of ALL) {
  a.guides = [...a.guides, ...GUIDES.filter((g) => g.apps?.includes(a.id)).map((g) => ({ title: g.title, href: `help/#${g.id}` }))];
}

// In page order: by group, as the tiles appear (previous/next follow it).
const APPS = GROUPS.flatMap((g) => ALL.filter((a) => a.group === g.id));

const $ = (id) => document.getElementById(id);
const byId = Object.fromEntries(APPS.map((a) => [a.id, a]));
const icon = (a) => `img/apps/${a.icon ?? a.id}.png`;
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

// Tiles, grouped by job.
const groupsEl = $("groups");
for (const g of GROUPS) {
  const apps = APPS.filter((a) => a.group === g.id);
  const sec = el("section", { className: "group" });
  sec.dataset.group = g.id;
  sec.setAttribute("aria-label", g.name);
  sec.append(
    el("div", { className: "group-head" },
      el("h3", { className: "mono" }, g.name),
      el("span", { className: "mono count" }, String(apps.length).padStart(2, "0")),
      el("i"),
      el("p", {}, g.line)),
  );
  const grid = el("ul", { className: "tiles" });
  for (const a of apps) {
    const img = el("img", { src: icon(a), alt: "", width: 56, height: 56, loading: "lazy" });
    const btn = el("button", { type: "button", className: "tile bevel" },
      el("span", { className: "tile-head" }, img,
        el("span", {}, el("b", {}, a.name), el("span", { className: "mono runs" }, a.runs))),
      el("span", { className: "tile-desc" }, a.tile));
    btn.setAttribute("aria-label", `MCR | ${a.name}: more about it`);
    btn.addEventListener("click", () => open(a.id));
    grid.append(el("li", {}, btn));
  }
  sec.append(grid);
  groupsEl.append(sec);
}
$("apps-count").textContent = `${APPS.length} APPS / ${GROUPS.length} GROUPS`;

// Group chips.
const chips = document.querySelector(".chips");
for (const g of [{ id: "all", name: "All" }, ...GROUPS]) {
  const c = el("button", { type: "button", className: "chip" }, g.name);
  c.setAttribute("aria-pressed", String(g.id === "all"));
  c.addEventListener("click", () => {
    for (const x of chips.children) x.setAttribute("aria-pressed", String(x === c));
    for (const s of groupsEl.children) s.hidden = g.id !== "all" && s.dataset.group !== g.id;
  });
  chips.append(c);
}

// "What's your crew working on?": each app named opens its details.
for (const b of document.querySelectorAll("[data-app]")) {
  const a = byId[b.dataset.app];
  b.prepend(el("img", { src: icon(a), alt: "", width: 28, height: 28 }));
  b.addEventListener("click", () => open(a.id));
}

// Details window.
const dlg = $("app");
let current = 0;

function fill(i) {
  current = (i + APPS.length) % APPS.length;
  const a = APPS[current];
  $("app-icon").src = icon(a);
  $("app-group").textContent = GROUPS.find((g) => g.id === a.group).name.toUpperCase();
  $("app-name").textContent = `MCR | ${a.name}`;
  $("app-line").textContent = a.tile;
  $("app-lead").textContent = a.lead;
  $("app-story").textContent = a.story;
  $("app-does").replaceChildren(...a.does.map((d) => el("li", {}, d)));
  $("app-kind").textContent = a.kind;
  $("app-platforms").textContent = a.platforms;
  $("app-needs").replaceChildren(...a.needs.map((d) => el("li", {}, d)));
  $("app-works").replaceChildren(
    ...a.works.filter((w) => byId[w]).map((w) => {
      const b = el("button", { type: "button", className: "link" },
        el("img", { src: icon(byId[w]), alt: "", width: 24, height: 24 }), byId[w].name);
      b.addEventListener("click", () => show(APPS.indexOf(byId[w])));
      return el("li", {}, b);
    }),
  );
  $("app-shots-wrap").hidden = !a.shots.length;
  $("app-shots").replaceChildren(
    ...a.shots.map((s) => el("a", { href: s.src, target: "_blank", rel: "noopener" },
      el("img", { src: s.src, alt: s.alt ?? "", loading: "lazy" }))),
  );
  // Guides and tips show once an app has some (none yet).
  $("app-guides-wrap").hidden = !a.guides.length;
  $("app-guides").replaceChildren(
    ...a.guides.map((g) => el("li", {}, el("a", { href: g.href }, g.title))),
  );
  const prev = APPS[(current - 1 + APPS.length) % APPS.length];
  const next = APPS[(current + 1) % APPS.length];
  dlg.querySelector('[data-step="-1"]').textContent = `← ${prev.name}`;
  dlg.querySelector('[data-step="1"]').textContent = `${next.name} →`;
  $("app-pos").textContent = `${current + 1} OF ${APPS.length}`;
  dlg.querySelector(".dlg-body").scrollTop = 0;
}

function show(i) {
  fill(i);
  history.replaceState(null, "", `#app-${APPS[current].id}`);
}

function open(id) {
  show(APPS.findIndex((a) => a.id === id));
  if (!dlg.open) dlg.showModal();
}

dlg.addEventListener("close", () => {
  if (location.hash.startsWith("#app-")) history.replaceState(null, "", "#apps");
});
dlg.addEventListener("click", (e) => {
  if (e.target === dlg || e.target.closest("[data-close]")) dlg.close();
  const step = e.target.closest("[data-step]");
  if (step) show(current + Number(step.dataset.step));
});
dlg.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") show(current + 1);
  if (e.key === "ArrowLeft") show(current - 1);
});

// A link to #app-<id> opens that app's window.
const fromHash = () => {
  const id = location.hash.replace(/^#app-/, "");
  if (location.hash.startsWith("#app-") && byId[id]) open(id);
};
addEventListener("hashchange", fromHash);
fromHash();
