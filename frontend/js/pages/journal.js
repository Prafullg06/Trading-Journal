import { button, download, h, icon, select, toast } from "../dom.js";
import { writeTrades } from "../csv.js";
import { count, gain } from "../format.js";
import { chosenTrades, now, state, strategyName } from "../state.js";
import { GOOD_TAG, summarise, tagsOf } from "../stats.js";
import { tradeTable } from "../trades.js";
import { nothing } from "./parts.js";

const chosen = { text: "", side: "", outcome: "", strategy: "", tag: "" };

const outcome = (result) => (result === null ? "open" : result > 0 ? "win" : result < 0 ? "loss" : "flat");
const matches = (trade) => {
  const text = chosen.text.trim().toLowerCase();
  return (!text || [trade.asset, strategyName(trade.strategy_id), trade.notes, trade.review, trade.mistakes].join(" ").toLowerCase().includes(text)) &&
    (!chosen.side || trade.direction === chosen.side) &&
    (!chosen.outcome || outcome(trade.realized_pnl) === chosen.outcome) &&
    (!chosen.strategy || String(trade.strategy_id ?? "none") === chosen.strategy) &&
    (!chosen.tag || (chosen.tag === "clean" ? !tagsOf(trade).some((tag) => tag !== GOOD_TAG) : tagsOf(trade).includes(chosen.tag)));
};

export const saveCsv = (trades) =>
  download(`trades-${now()}.csv`, writeTrades(trades.map((trade) => ({ ...trade, strategy: state.strategies.concat(state.own.strategies).find((s) => s.id === trade.strategy_id)?.name || "" }))), "text/csv");

export function journal() {
  const list = h("div", {});
  let found = [];
  const draw = () => {
    found = chosenTrades().filter(matches);
    list.replaceChildren(found.length ? tradeTable(found, { details: true, summary: `${count(found.length, "trade")} · ${gain(summarise(found).net)}` })
      : nothing("No matching trades. Try another period or clear a filter."));
  };
  const pick = (name, label, options) => select(options, {
    id: `journal-${name}`, "aria-label": label, value: chosen[name], onchange: (event) => { chosen[name] = event.target.value; draw(); },
  });
  const tags = [...new Set(state.trades.flatMap(tagsOf))].sort();
  if (chosen.tag && chosen.tag !== "clean" && !tags.includes(chosen.tag)) chosen.tag = "";
  if (!["", "none"].includes(chosen.strategy) && !state.strategies.some((s) => String(s.id) === chosen.strategy)) chosen.strategy = "";
  draw();
  return h("section", { class: "card tableCard" },
    h("div", { class: "filters" },
      h("label", { class: "search" }, icon("search"), h("input", {
        type: "search", id: "journal-search", placeholder: "Search asset, notes or mistakes", "aria-label": "Search asset, notes or mistakes", value: chosen.text,
        oninput: (event) => { chosen.text = event.target.value; draw(); },
      })),
      pick("side", "Direction", [["", "Both sides"], ["LONG", "Long"], ["SHORT", "Short"]]),
      pick("outcome", "Outcome", [["", "All results"], ["win", "Win"], ["loss", "Loss"], ["flat", "Flat"], ["open", "Open"]]),
      pick("strategy", "Strategy", [["", "All strategies"], ...state.strategies.map((s) => [String(s.id), s.name]), ["none", "No strategy"]]),
      pick("tag", "Tag", [["", "All tags"], ["clean", "No mistakes"], ...tags.map((tag) => [tag, tag])]),
      button("Export CSV", { onclick: () => (found.length ? saveCsv(found) : toast("No matching trades to export")) })),
    list);
}
