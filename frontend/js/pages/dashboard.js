import { h, icon } from "../dom.js";
import { columnChart, lineChart } from "../charts.js";
import { count, gain, money, shortDay, shortMoney, tone } from "../format.js";
import { chosenTrades, redraw } from "../state.js";
import { byDay, equityCurve } from "../stats.js";
import { tradeTable } from "../trades.js";
import { calendarCard } from "./calendar.js";
import { chartCard, nothing, numberCards, tableCard } from "./parts.js";

let daily = false;

function resultChart(trades) {
  const curve = equityCurve(trades);
  const tab = (label, value) => h("button", {
    type: "button", id: `chart-${label.toLowerCase()}`, "aria-pressed": String(daily === value), onclick: () => { daily = value; redraw(); },
  }, label);
  const days = [...byDay(trades)].map(([date, { net, trades: closed }]) => ({ label: shortDay(date), amount: net, tone: tone(net), detail: count(closed.length, "trade") }));
  const chart = !curve.length ? nothing("No closed trades in this period.")
    : daily ? columnChart({ label: "Net result of each day", items: days, axis: shortMoney, value: gain })
      : lineChart({ label: `Running total of profit, ending at ${money(curve.at(-1).total)}`, items: curve, axis: shortMoney, value: gain, dateLabel: shortDay });
  return chartCard(daily ? "Daily P&L" : "Equity curve", chart, h("div", { class: "tabs" }, tab("Cumulative", false), tab("Daily", true)));
}

export function dashboard() {
  const trades = chosenTrades();
  const newest = [...trades].sort((a, b) => (b.exit_time || b.entry_time).localeCompare(a.exit_time || a.entry_time)).slice(0, 5);
  return [
    numberCards(trades),
    h("div", { class: "mainGrid" }, resultChart(trades), calendarCard()),
    tableCard("Recent trades", newest.length ? tradeTable(newest) : nothing("No trades in this period. Choose a longer one above."),
      h("a", { href: "#journal" }, "View all", icon("right", 15))),
  ];
}
