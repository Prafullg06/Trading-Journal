// Runs before the page is drawn, so the dark design never flashes the light one first.
try {
  document.documentElement.dataset.theme = localStorage.getItem("theme") === "dark" ? "dark" : "light";
} catch { /* Storage is blocked: stay light */ }
