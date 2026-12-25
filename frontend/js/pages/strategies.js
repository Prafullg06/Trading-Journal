import { api } from "../api.js";
import { busy, button, confirmAction, field, h, openDialog, toast } from "../dom.js";
import { columnChart } from "../charts.js";
import { count, gain, money, multiple, percent, ratio, tone } from "../format.js";
import { chosenTrades, reload, state } from "../state.js";
import { overLimit, plannedR, resultSpread, riskLimit, summarise } from "../stats.js";
import { tradeTable } from "../trades.js";
import { chartCard, nothing, numberCard, tableCard } from "./parts.js";

function openStrategyForm(strategy = null) {
  const save = button(strategy ? "Save changes" : "Add strategy", { type: "submit", class: "primary" });
  const form = h("form", {
    onsubmit: (event) => {
      event.preventDefault();
      busy(save, async () => {
        await api(strategy ? "PUT" : "POST", strategy ? `/strategies/${strategy.id}` : "/strategies", Object.fromEntries(new FormData(form)));
        dialog.close();
        toast(strategy ? "Strategy updated" : "Strategy added to My journal");
        await reload();
      });
    },
  },
  h("div", { class: "stack" },
    field("Name", h("input", { name: "name", id: "strategy-name", required: true, maxlength: 60, autocomplete: "off", value: strategy?.name || "", placeholder: "Breakout" })),
    field("Rules", h("textarea", { name: "rules", id: "strategy-rules", rows: 5, maxlength: 5000, value: strategy?.rules || "", placeholder: "When you enter, where the stop goes, when you leave" }))),
  h("div", { class: "actions" },
    strategy && button("Delete", { class: "danger left", onclick: () => confirmAction({
      title: `Delete ${strategy.name}?`, text: "Its trades stay in your journal, without a strategy. This can't be undone.", action: "Delete strategy",
      run: async () => { await api("DELETE", `/strategies/${strategy.id}`); dialog.close(); toast("Strategy deleted"); await reload(); },
    }) }),
    button("Cancel", { onclick: () => dialog.close() }), save));
  const dialog = openDialog(strategy ? "Edit strategy" : "New strategy", form, "small");
}

function strategyTable(groups) {
  const name = (strategy) => [
    strategy.id === null || state.sample ? strategy.name : h("button", { type: "button", class: "link", onclick: () => openStrategyForm(strategy) }, strategy.name),
    strategy.rules && h("small", { class: "rules" }, strategy.rules)];
  return h("div", { class: "scroll" }, h("table", { class: "strategies" },
    h("thead", {}, h("tr", {}, h("th", {}, "Strategy"), h("th", {}, "Trades"), h("th", {}, "Win rate"),
      h("th", { class: "extra" }, "Average R"), h("th", { class: "extra" }, "Profit factor"), h("th", {}, "Net P&L"))),
    h("tbody", {}, groups.map(({ strategy, stats }) => h("tr", {}, h("th", { scope: "row" }, name(strategy)), h("td", {}, String(stats.closed)), h("td", {}, percent(stats.winRate)),
      h("td", { class: "extra" }, multiple(stats.averageR)), h("td", { class: "extra" }, ratio(stats.profitFactor)),
      h("td", { class: `net ${tone(stats.net)}` }, stats.closed ? gain(stats.net) : "–"))))));
}

export function strategies() {
  const trades = chosenTrades(), stats = summarise(trades);
  const groups = [...state.strategies, { id: null, name: "No strategy" }]
    .map((strategy) => ({ strategy, stats: summarise(trades.filter((trade) => trade.strategy_id === strategy.id)) }))
    .filter(({ strategy, stats: own }) => strategy.id !== null || own.closed)
    .sort((a, b) => b.stats.net - a.stats.net);
  const plans = trades.map(plannedR).filter((r) => r !== null);
  const limit = riskLimit(state.user), tooBig = overLimit(trades, limit);

  return [
    h("div", { class: "metrics" },
      numberCard({ iconName: "trend", color: "primary", label: "Average result", value: multiple(stats.averageR), note: "1R is the money you risked" }),
      numberCard({ iconName: "win", color: "mint", label: "Average plan", value: plans.length ? `${(plans.reduce((a, b) => a + b, 0) / plans.length).toFixed(1)}R` : "–", note: "Reward aimed for" }),
      numberCard({ iconName: "strategies", color: "purple", label: "With a stop loss", value: trades.length ? percent(trades.filter((t) => t.stop_loss).length / trades.length) : "–", note: `Of ${count(trades.length, "trade")}` }),
      numberCard({ iconName: "wallet", color: "orange", label: "Over your limit", value: limit ? String(tooBig.length) : "–", note: limit ? `More than ${money(limit)} at risk` : h("a", { href: "#settings" }, "Set a risk limit") })),
    tableCard("Strategies", groups.length ? strategyTable(groups) : nothing("Add a strategy, or type a new one when you log a trade."),
      button("New strategy", { onclick: () => openStrategyForm() }, "plus")),
    chartCard("How trades ended, in R", stats.withR ? columnChart({
      label: "Number of trades by result in R", axis: String, value: (n) => count(n, "trade"), heads: ["Result", "Trades"],
      items: resultSpread(trades).map((bucket) => ({ label: bucket.label, amount: bucket.count, tone: bucket.from >= 0 ? "gain" : "loss" })),
    }) : nothing("Save a stop loss on your trades to see results in R.")),
    tooBig.length ? tableCard("Trades over your risk limit", tradeTable(tooBig, { rows: 10 })) : null,
  ];
}
