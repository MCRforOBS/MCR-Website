// Draws the Help page from guides.js: the list of guides, or one guide
// when the address ends in #<guide id>.
import { GROUPS, GUIDES } from "./guides.js";
import { APPS } from "../apps.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const appName = Object.fromEntries(APPS.map((a) => [a.id, `MCR | ${a.name}`]));

// Guide words mark button names with **bold**; everything else is text.
function rich(text) {
  const out = el("span");
  text.split(/\*\*(.+?)\*\*/g).forEach((part, i) => out.append(i % 2 ? el("b", {}, part) : part));
  return out;
}

// The list, grouped.
const ordered = GROUPS.flatMap((g) => GUIDES.filter((x) => x.group === g.id));
for (const g of GROUPS) {
  const guides = ordered.filter((x) => x.group === g.id);
  if (!guides.length) continue;
  const list = el("ul", { className: "g-list" });
  for (const x of guides) {
    list.append(el("li", {},
      el("a", { className: "g-card bevel", href: `#${x.id}` },
        el("b", {}, x.title),
        el("span", {}, x.summary),
        el("span", { className: "mono g-meta" }, [x.time, x.steps.length + " steps"].join(" / ")))));
  }
  $("groups").append(el("section", { className: "group" },
    el("div", { className: "group-head" }, el("h3", { className: "mono" }, g.name), el("i"), el("p", {}, g.line)),
    list));
}

// A screenshot, or the marked spot where one goes.
function shot(guide, n, step) {
  const file = `img/help/${guide.id}/${n}.png`;
  if (step.img) {
    return el("figure", { className: "g-shot" },
      el("img", { src: `../${file}`, alt: step.shot, loading: "lazy" }),
      el("figcaption", {}, step.shot));
  }
  return el("figure", { className: "g-shot spot" },
    el("span", { className: "mono" }, "Screenshot to come"),
    el("figcaption", {}, step.shot),
    el("code", { className: "mono" }, file));
}

function show() {
  const id = decodeURIComponent(location.hash.slice(1));
  const i = ordered.findIndex((x) => x.id === id);
  $("list").hidden = i >= 0;
  $("guide").hidden = i < 0;
  if (i < 0) {
    document.title = "Help | MCR | Master Control Room Suite";
    return;
  }
  const x = ordered[i];
  document.title = `${x.title} | MCR Help`;
  $("g-group").textContent = GROUPS.find((g) => g.id === x.group)?.name ?? "";
  $("g-title").textContent = x.title;
  $("g-summary").textContent = x.summary;
  $("g-meta").textContent = [x.time, (x.apps ?? []).map((a) => appName[a] ?? a).join(", ")].filter(Boolean).join(" / ");
  $("g-needs-wrap").hidden = !x.needs?.length;
  $("g-needs").replaceChildren(...(x.needs ?? []).map((t) => el("li", {}, rich(t))));
  $("g-steps").replaceChildren(...x.steps.map((s, k) => {
    const li = el("li", {}, el("p", {}, rich(s.text)));
    if (s.note) li.append(el("p", { className: "g-note" }, rich(s.note)));
    if (s.shot) li.append(shot(x, k + 1, s));
    return li;
  }));
  const tips = [...(x.after ?? []), ...(x.tips ?? [])];
  $("g-tips-wrap").hidden = !tips.length;
  $("g-tips").replaceChildren(...tips.map((t) => el("li", {}, rich(t))));
  const prev = ordered[i - 1], next = ordered[i + 1];
  $("g-prev").hidden = !prev;
  $("g-next").hidden = !next;
  if (prev) Object.assign($("g-prev"), { href: `#${prev.id}`, textContent: `← ${prev.title}` });
  if (next) Object.assign($("g-next"), { href: `#${next.id}`, textContent: `${next.title} →` });
  window.scrollTo(0, 0);
}

addEventListener("hashchange", show);
show();
