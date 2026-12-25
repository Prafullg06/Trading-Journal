import { h } from "../dom.js";
import { columnChart } from "../charts.js";
import { gain, money, multiple, shortMoney } from "../format.js";
import { chosenTrades, state, strategyName } from "../state.js";
import { byHour, bySession, closedDay, summarise, weekdayOf } from "../stats.js";
import { breakdownCard, card, chartCard, columns, facts, nothing, numberCards } from "./parts.js";

export function analytics() {
  const trades = chosenTrades(), stats = summarise(trades);
  const chart = (label, items, heads) => (stats.closed
    ? columnChart({ label, items: columns(items), axis: shortMoney, value: gain, heads }) : nothing("No closed trades."));
  return [
    numberCards(trades),
    h("div", { class: "pair" },
      breakdownCard("By strategy", trades, (t) => [strategyName(t.strategy_id) || "No strategy"]),
      breakdownCard("By direction", trades, (t) => [t.direction === "LONG" ? "Long" : "Short"]),
      breakdownCard("By asset", trades, (t) => [t.asset]),
      breakdownCard("By weekday", trades, (t) => [weekdayOf(closedDay(t))]),
      chartCard("By entry hour", chart("Net result by hour of entry", byHour(trades).map((item) => ({ ...item, short: item.label.slice(0, 2) })), ["Hour", "Net P&L", "Trades"])),
      chartCard("By market session", chart("Net result by market session", bySession(trades), ["Session", "Net P&L", "Trades"]))),
    card("Trade statistics", facts([
      ["Average win", money(stats.averageWin)], ["Average loss", money(stats.averageLoss)], ["Average result", multiple(stats.averageR)],
      ["Maximum drawdown", money(stats.drawdown)],
    ])),
    h("p", { class: "fine" }, `Hours are in your time zone (${state.user.timezone.replaceAll("_", " ")}). Sessions split the UTC day in three: Asia from 00:00, London from 08:00, New York from 16:00.`),
  ];
}
