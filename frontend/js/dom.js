// Small helpers to build the page. Text always goes in as text, never as HTML.

const SVG = "http://www.w3.org/2000/svg";

function fill(element, props, children) {
  for (const [name, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (name === "style") for (const [key, setting] of Object.entries(value)) element.style.setProperty(key, setting);
    else if (name === "value") element.value = value;
    else element.setAttribute(name, value === true ? "" : value);
  }
  element.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

export function h(tag, props, ...children) {
  const element = document.createElement(tag);
  fill(element, tag === "select" ? { ...props, value: null } : props, children);
  if (tag === "select" && props?.value !== undefined) element.value = props.value ?? "";
  return element;
}

export const svg = (tag, props, ...children) => fill(document.createElementNS(SVG, tag), props, children);

const ICONS = {
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  journal: "M6 3h14v18H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM3 18a3 3 0 0 1 3-3h14M8 7h7M8 10h4",
  calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 14h.1m4 0h.1m4 0h.1M8 17h.1m4 0h.1",
  analytics: "M3 3v17h18M8 15V9m5 6V5m5 10v-4",
  strategies: "M12 3l8 3v6c0 5-3.4 7.8-8 9-4.6-1.2-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5",
  review: "M9 3h6v4H9z M9 5H6q-2 0-2 2v12q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-3M8 14l3 3 5-6",
  sync: "M3 10a9 9 0 0 1 15-4l3 3M21 3v6h-6M21 14a9 9 0 0 1-15 4l-3-3M3 21v-6h6",
  data: "M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5",
  settings: "M3 7h9m6 0h3M3 17h3m6 0h9M12 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0M6 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  plus: "M5 12h14M12 5v14",
  down: "m6 9 6 6 6-6",
  next: "m9 6 6 6-6 6",
  back: "m15 6-6 6 6 6",
  right: "M4 12h16m-6-6 6 6-6 6",
  close: "M6 6l12 12M6 18 18 6",
  menu: "M3 6h18M3 12h18M3 18h18",
  wallet: "M20 7H5a2 2 0 0 1 0-4h12v4M3 5v14q0 2 2 2h15V7m1 5h-5a2 2 0 0 0 0 4h5z",
  win: "M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5M12 12l9-9m-4 0v4h4",
  trend: "M2 18l7-7 4 4 9-10M15 5h7v7",
  trades: "M3 7h17l-4-4M21 17H4l4 4",
  up: "M5 19 19 5H7m12 0v12",
  short: "M5 5l14 14H7m12 0V7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
};
export const icon = (name, size = 18) =>
  svg("svg", { width: size, height: size, viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" }, svg("path", { d: ICONS[name] }));

export const button = (label, props = {}, iconName) =>
  h("button", { type: "button", ...props, class: props.class || "outline" }, iconName && icon(iconName, 16), label);

export const iconButton = (label, name, props) =>
  h("button", { type: "button", class: "iconButton", "aria-label": label, ...props }, icon(name, 16));

export const field = (label, control, hint, className = "") =>
  h("label", { class: `field ${className}` }, h("span", {}, label), control, hint && h("small", {}, hint));

/** A drop-down list with an arrow, and an optional icon in front. */
export const select = (options, props, iconName) => h("span", { class: "select" },
  iconName && icon(iconName, 16), h("select", props, options.map(([value, label]) => h("option", { value }, label))), icon("down", 14));

export function toast(message, failed = false) {
  const note = h("div", { class: failed ? "toast failed" : "toast" }, message);
  document.getElementById("toasts").append(note);
  setTimeout(() => note.remove(), failed ? 8000 : 4500);
}

/** Runs a server action from a button. Shows what went wrong and never runs twice at once. */
export async function busy(control, action) {
  if (control.disabled) return;
  control.disabled = true;
  // A notice at the edge of the page would be hidden behind an open dialog, so show it inside.
  const actions = control.closest("dialog .actions");
  actions?.querySelector(".error")?.remove();
  try {
    await action();
  } catch (error) {
    if (actions) actions.prepend(h("p", { class: "error", role: "alert" }, error.message));
    else toast(error.message, true);
  } finally {
    control.disabled = false;
  }
}

export function openDialog(title, content, size = "") {
  const dialog = h("dialog", { class: size, "aria-label": title, onclose: () => dialog.remove() },
    h("div", { class: "sectionHead" }, h("h2", {}, title), iconButton("Close", "close", { onclick: () => dialog.close() })),
    content);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** Asks before something that can't be undone. extra is an optional field shown above the buttons. */
export function confirmAction({ title, text, action, run, extra }) {
  const confirm = button(action, { class: "danger primary", type: "submit" });
  const dialog = openDialog(title, h("form", {
    onsubmit: (event) => {
      event.preventDefault();
      busy(confirm, async () => { await run(); dialog.close(); });
    },
  }, h("p", {}, text), extra, h("div", { class: "actions" }, button("Cancel", { onclick: () => dialog.close() }), confirm)), "small");
}

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
