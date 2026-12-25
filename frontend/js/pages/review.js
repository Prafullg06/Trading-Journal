import { h } from "../dom.js";
import { count, money, percent, shortDay } from "../format.js";
import { chosenTrades } from "../state.js";
import { closedAt, GOOD_TAG, isClosed, mistakeCosts, observations, tagsOf } from "../stats.js";
import { openTradeForm, tradeTable } from "../trades.js";
import { breakdownCard, card, nothing, tableCard } from "./parts.js";

export function review() {
  const trades = chosenTrades(), closed = trades.filter(isClosed);
  const waiting = closed.filter((trade) => !trade.review), done = closed.filter((trade) => trade.review);
  const worst = mistakeCosts(trades)[0];
  const notes = observations(trades, { money, percent });
  return [
    h("div", { class: "pair" },
      card("Review progress", h("strong", { class: "figure" }, `${done.length} / ${closed.length}`),
        h("p", {}, worst?.net < 0
          ? `${count(worst.count, "trade")} tagged “${worst.label}” ended ${money(-worst.net)} down in total. Compare their entries and write down one change to test.`
          : "Open a trade and write a review to complete it.")),
      breakdownCard("Mistake tags", trades, (trade) => tagsOf(trade).filter((tag) => tag !== GOOD_TAG))),
    notes.length ? card("What stands out", h("ul", { class: "notes" }, notes.map((note) => h("li", {}, h("h3", {}, note.title), h("p", {}, note.text))))) : null,
    tableCard(`Awaiting review (${waiting.length})`, waiting.length ? tradeTable(waiting, { rows: 10 }) : nothing("No pending reviews.")),
    card("Lessons learned", done.length
      ? done.sort((a, b) => closedAt(b).localeCompare(closedAt(a))).map((trade) => h("button", { type: "button", class: "lesson", onclick: () => openTradeForm(trade) },
        h("b", {}, `${trade.asset} · ${shortDay(closedAt(trade))}`), trade.review))
      : nothing("Saved reviews will appear here.")),
  ];
}
