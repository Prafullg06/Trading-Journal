import { SignedOut } from "./api.js";
import { busy, button, h, icon, iconButton, select } from "./dom.js";
import { CURRENCIES } from "./format.js";
import { openJournal, periodPicker, redraw, reload, sourcePicker, state, whenChanged } from "./state.js";
import { openTradeForm } from "./trades.js";
import { analytics } from "./pages/analytics.js";
import { calendar } from "./pages/calendar.js";
import { dashboard } from "./pages/dashboard.js";
import { delta } from "./pages/delta.js";
import { journal } from "./pages/journal.js";
import { emptyJournal, sampleNotice } from "./pages/parts.js";
import { review } from "./pages/review.js";
import { saveSettings, settings } from "./pages/settings.js";
import { strategies } from "./pages/strategies.js";
import { transfers } from "./pages/transfers.js";
import { welcome } from "./pages/welcome.js";

// pickers: what can be chosen at the top. A page with pickers shows trades, so it says so when there are none.
const PAGES = {
  dashboard: { title: "Dashboard", content: dashboard, pickers: [sourcePicker, periodPicker] },
  journal: { title: "Trade journal", content: journal, pickers: [sourcePicker, periodPicker] },
  calendar: { title: "P&L calendar", content: calendar, pickers: [sourcePicker] },
  analytics: { title: "Analytics", content: analytics, pickers: [sourcePicker, periodPicker] },
  strategies: { title: "Strategies & risk", content: strategies, pickers: [sourcePicker, periodPicker] },
  review: { title: "Trade reviews", content: review, pickers: [sourcePicker, periodPicker] },
  sync: { title: "Delta Exchange", content: delta },
  data: { title: "Import & export", content: transfers },
  settings: { title: "Settings", content: settings },
};
const app = document.getElementById("app");
const root = document.documentElement;
const currentPage = () => { const name = location.hash.slice(1); return Object.hasOwn(PAGES, name) ? name : "dashboard"; };

function switchTheme() {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch { /* Not saved */ }
  redraw();
}

function openMenu(open) {
  document.body.classList.toggle("open", open);
  document.getElementById("cover").hidden = !open;
  document.getElementById("menu").setAttribute("aria-expanded", String(open));
  (open ? document.querySelector("#rail nav a") : document.getElementById("menu")).focus({ preventScroll: true });
}

function rail(page) {
  const { user } = state, isDark = root.dataset.theme === "dark";
  const link = (name) => h("a", { href: `#${name}`, "aria-current": name === page ? "page" : null }, icon(name, 19), PAGES[name].title);
  const initials = user.name.split(/\s+/).map((word) => [...word][0]).slice(0, 2).join("").toUpperCase();
  return h("aside", { id: "rail" },
    h("a", { class: "brand", href: "#dashboard" }, h("img", { src: "icon.svg", alt: "", width: 32, height: 32 }), "Delta", h("span", {}, "Journal")),
    h("div", { class: "workspace" }, select([["sample", "Sample journal"], ["own", "My journal"]],
      { id: "space", "aria-label": "Journal", value: state.sample ? "sample" : "own", onchange: (event) => openJournal(event.target.value) }, "wallet")),
    h("nav", { "aria-label": "Pages" },
      h("p", { class: "group" }, "Workspace"), ["dashboard", "journal", "calendar", "analytics", "strategies", "review"].map(link),
      h("p", { class: "group" }, "Connections"), ["sync", "data"].map(link)),
    h("div", { class: "railEnd" }, link("settings"),
      h("button", { type: "button", id: "theme", onclick: switchTheme }, icon(isDark ? "sun" : "moon", 19), isDark ? "Light mode" : "Dark mode"),
      h("div", { class: "profile" }, h("div", { class: "avatar", "aria-hidden": "true" }, initials),
        h("div", { class: "person" }, h("b", { title: user.name }, user.name), h("small", { class: user.delta.connected ? "on" : "" }, user.delta.connected ? "Delta connected" : "Delta not linked")),
        select(CURRENCIES, { id: "currency", "aria-label": "Currency symbol (values are not converted)", title: "Currency symbol (values are not converted)", value: user.currency,
          onchange: (event) => busy(event.target, () => saveSettings({ currency: event.target.value })) }))));
}

function draw() {
  const page = currentPage(), { title, content, pickers } = PAGES[page];
  const focused = document.activeElement?.id;
  document.title = `${title} · DeltaJournal`;
  document.body.classList.remove("open");
  app.replaceChildren(
    h("button", { type: "button", id: "cover", "aria-label": "Close menu", hidden: true, onclick: () => openMenu(false) }),
    rail(page),
    h("main", {},
      h("header", {}, h("div", { class: "title" }, iconButton("Open menu", "menu", { id: "menu", "aria-expanded": "false", onclick: () => openMenu(true) }), h("h1", {}, title)),
        h("div", { class: "controls" }, pickers?.map((picker) => picker()), button("Log trade", { class: "primary", onclick: () => openTradeForm() }, "plus"))),
      h("div", { id: "page" }, state.sample && pickers && sampleNotice(), pickers && !state.trades.length && !(page === "strategies" && state.strategies.length) ? emptyJournal() : content())));
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

async function start() {
  try {
    await reload({ changed: false });
  } catch (error) {
    if (error instanceof SignedOut) return;
    app.replaceChildren(h("main", { class: "welcome" }, h("div", { class: "card" },
      h("h1", {}, "The journal isn't available"), h("p", {}, error.message), button("Try again", { class: "primary", onclick: start }))));
  }
}

window.addEventListener("signed-out", () => {
  document.querySelectorAll("dialog").forEach((dialog) => dialog.close());
  document.body.classList.remove("open");
  state.user = null;
  app.replaceChildren(welcome(start));
});
window.addEventListener("hashchange", () => {
  if (!state.user) return;
  draw();
  window.scrollTo(0, 0);
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("open")) openMenu(false);
});
whenChanged(draw);
start();
