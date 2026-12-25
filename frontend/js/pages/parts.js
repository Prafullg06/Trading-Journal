// Pieces that several pages are built from.
import { button, h, icon } from "../dom.js";
import { spark } from "../charts.js";
import { count, gain, money, percent, ratio, tone } from "../format.js";
import { openJournal, state } from "../state.js";
import { breakdown, recentTrends, summarise } from "../stats.js";
import { openTradeForm } from "../trades.js";

export const card = (title, ...content) => h("section", { class: "card padded" }, h("h2", {}, title), content);
export const chartCard = (title, chart, side) => h("section", { class: "card chart" }, h("div", { class: "sectionHead" }, h("h2", {}, title), side), chart);
export const tableCard = (title, content, side) => h("section", { class: "card tableCard" }, h("div", { class: "sectionHead" }, h("h2", {}, title), side), content);
export const nothing = (text) => h("div", { class: "empty" }, text);
export const facts = (items) => h("dl", { class: "facts" }, items.map(([label, value, className]) =>
  h("div", {}, h("dt", {}, label), h("dd", { class: className }, value))));

export const emptyJournal = () => h("section", { class: "card empty" },
  h("h2", {}, "Your journal is empty"),
  h("p", {}, "Log a trade by hand, connect Delta Exchange, or import a file. Your results show up here."),
  h("div", { class: "actions" },
    button("Log trade", { class: "primary", onclick: () => openTradeForm() }, "plus"),
    h("a", { class: "outline", href: "#sync" }, "Connect Delta Exchange"), h("a", { class: "outline", href: "#data" }, "Import a file"),
    button("Look at the sample journal", { onclick: () => openJournal("sample") })));

export const sampleNotice = () => h("div", { class: "notice" },
  h("p", {}, "These are made-up trades, so you can see what the journal does."),
  h("button", { type: "button", class: "link", onclick: () => openJournal("own") }, "Open my journal"));

export const numberCard = ({ iconName, color, label, value, note, trend, className }) =>
  h("section", { class: "card metric", style: { "--accent": `var(--${color})` } },
    h("h2", {}, h("i", {}, icon(iconName, 16)), label), h("strong", { class: className }, value), h("small", {}, note), trend && spark(trend));

export function numberCards(trades) {
  const stats = summarise(trades), trends = recentTrends(trades);
  const flat = stats.closed - stats.wins - stats.losses;
  return h("div", { class: "metrics" },
    numberCard({ iconName: "wallet", color: "primary", label: "Net P&L", value: gain(stats.net), className: stats.net < 0 ? "loss" : "", trend: trends.net, note: `${money(stats.fees)} in fees` }),
    numberCard({
      iconName: "win", color: "mint", label: "Win rate", value: percent(stats.winRate), trend: trends.winRate,
      note: [h("b", { class: "gain" }, `${stats.wins}W`), " · ", h("b", { class: "loss" }, `${stats.losses}L`), flat ? ` · ${flat} flat` : ""],
    }),
    numberCard({
      iconName: "trend", color: "purple", label: "Profit factor", value: stats.profitFactor === null && stats.wins ? "∞" : ratio(stats.profitFactor),
      trend: trends.profitFactor, note: `${gain(stats.average)} avg. trade`,
    }),
    numberCard({ iconName: "trades", color: "orange", label: "Total trades", value: String(trades.length), trend: trends.count, note: `${stats.closed} closed · ${stats.open} open` }));
}

export function breakdownCard(title, trades, keysOf) {
  const groups = breakdown(trades, keysOf);
  return tableCard(title, groups.length ? h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, ["Group", "Trades", "Win rate", "Net P&L"].map((head) => h("th", {}, head)))),
    h("tbody", {}, groups.map(({ label, stats }) => h("tr", {}, h("th", { scope: "row" }, label), h("td", {}, String(stats.closed)),
      h("td", {}, percent(stats.winRate)), h("td", { class: `net ${tone(stats.net)}` }, gain(stats.net))))))) : nothing("No closed trades."));
}

export const columns = (items) => items.map((item) => ({ ...item, amount: item.net, tone: tone(item.net), detail: count(item.count, "trade") }));
