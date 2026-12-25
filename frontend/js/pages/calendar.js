import { button, h, iconButton, openDialog } from "../dom.js";
import { count, gain, longDay, month, shortGain, tone } from "../format.js";
import { now, redraw, shownMonth, state, tradesFromSource } from "../state.js";
import { byDay, calendarWeeks, closedAt, shiftMonth } from "../stats.js";
import { openTradeForm, tradeTable } from "../trades.js";
import { nothing } from "./parts.js";

const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function openDay(date, entry) {
  const dialog = openDialog(entry ? `${longDay(date)} · ${gain(entry.net)}` : longDay(date), [
    entry ? tradeTable(entry.trades) : nothing("No trades closed on this day."),
    h("div", { class: "actions" }, button("Log trade on this day", { onclick: () => { dialog.close(); openTradeForm(null, { entry_time: `${date} 09:00:00` }); } }, "plus")),
  ], "large");
}

/** The small calendar on the dashboard, or the full one with results and week totals. */
export function calendarCard(full = false) {
  const today = now(), shown = shownMonth();
  const days = byDay(tradesFromSource().filter((trade) => closedAt(trade).startsWith(shown)));
  const total = (entries) => entries.reduce((sum, entry) => sum + entry.net, 0);
  const go = (to) => { state.month = to; redraw(); };

  const cell = (date) => {
    if (!date) return h("span", {});
    const entry = days.get(date);
    const label = `${longDay(date)}: ${entry ? `${gain(entry.net)}, ${count(entry.trades.length, "trade")}` : "no closed trades"}`;
    return h("button", {
      type: "button", class: `cell ${entry ? tone(entry.net) : ""}`, title: label, "aria-label": label, "aria-current": date === today ? "date" : null,
      disabled: !entry && date > today, onclick: () => openDay(date, entry),
    }, String(Number(date.slice(8))), full && entry && [h("b", {}, shortGain(entry.net)), h("small", {}, count(entry.trades.length, "trade"))]);
  };
  const weekTotal = (week) => {
    const entries = week.map((date) => days.get(date)).filter(Boolean);
    return h("div", { class: "week" }, entries.length ? [h("b", { class: tone(total(entries)) }, shortGain(total(entries))), h("small", {}, count(entries.length, "day"))] : null);
  };
  const entries = [...days.values()], net = total(entries);

  return h("section", { class: `card calendar ${full ? "full" : ""}` },
    h("div", { class: "sectionHead" }, h("h2", {}, full ? "Monthly P&L" : "P&L calendar"),
      h("div", { class: "monthNav" },
        full && shown !== today.slice(0, 7) && h("button", { type: "button", class: "link", onclick: () => go(today.slice(0, 7)) }, "This month"),
        iconButton("Previous month", "back", { id: "month-back", onclick: () => go(shiftMonth(shown, -1)) }), h("span", { "aria-live": "polite" }, month(shown)),
        iconButton("Next month", "next", { id: "month-next", onclick: () => go(shiftMonth(shown, 1)) }))),
    h("div", { class: "calgrid" }, NAMES.map((name) => h("small", {}, name)), full && h("small", { class: "weekName" }, "Week"),
      calendarWeeks(shown).map((week) => [week.map(cell), full && weekTotal(week)])),
    h("div", { class: "legend" }, h("span", { class: "key up" }, "Profit"), h("span", { class: "key down" }, "Loss"), h("span", { class: "key" }, "No trades"),
      h("span", { class: "total" }, full && entries.length ? `${entries.filter((entry) => entry.net > 0).length} of ${count(entries.length, "day")} in profit` : null,
        h("b", { class: tone(net) }, gain(net)))));
}

export const calendar = () => calendarCard(true);
