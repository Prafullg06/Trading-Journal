// The trade form and the trade table, used on several pages.
import { api } from "./api.js";
import { busy, button, confirmAction, field, h, icon, openDialog, select, toast } from "./dom.js";
import { count, day, duration, gain, money, multiple, price, quantity, shortDay, time, tone } from "./format.js";
import { now, reload, state, strategyName } from "./state.js";
import { closedAt, GOOD_TAG, plannedR, resultR, riskAmount, riskLimit, tagsOf } from "./stats.js";

const TAGS = ["FOMO", "Overtrading", "No Stop Loss", "Late Entry", "Early Exit", "Chasing Pump", "Revenge Trading", "Over-leveraging", GOOD_TAG];
const COMMON_STRATEGIES = ["Breakout", "Pullback", "Trend following", "Range reversal"];
const unique = (values) => [...new Set(values)];

const calculated = (trade) =>
  (trade.direction === "LONG" ? 1 : -1) * (trade.exit_price - trade.entry_price) * trade.size - (trade.fees || 0);

export function openTradeForm(trade = null, defaults = {}) {
  const readOnly = Boolean(trade) && state.sample;
  const start = trade || { direction: "LONG", entry_time: `${now()} 09:00:00`, fees: 0, mistakes: "", ...defaults };
  // Only show a saved result as typed in when it differs from what the prices give.
  const typedResult = trade && trade.realized_pnl !== null &&
    (trade.exit_price === null || Math.abs(calculated(trade) - trade.realized_pnl) > 0.01) ? trade.realized_pnl : "";

  const input = (name, props) => h("input", { name, id: `trade-${name}`, autocomplete: "off", ...props });
  const number = (name, value, props) => input(name, { inputmode: "decimal", type: "number", step: "any", min: "0", value: value ?? "", ...props });
  const when = (value) => (value ? value.slice(0, 16).replace(" ", "T") : "");

  const result = h("dl", { class: "calc wide", "aria-live": "polite" });
  const save = button("Save trade", { type: "submit", class: "primary" });
  const mistakes = input("mistakes", { maxlength: 255, placeholder: "Comma-separated tags", value: tagsOf(start).join(", ") });
  const chips = unique([...TAGS, ...tagsOf(start)]).map((tag) => h("button", { type: "button", onclick: () => {
    const chosen = tagsOf({ mistakes: mistakes.value });
    mistakes.value = (chosen.includes(tag) ? chosen.filter((other) => other !== tag) : [...chosen, tag]).join(", ");
    showResult();
  } }, tag));

  const read = () => {
    const data = Object.fromEntries(new FormData(form));
    return { ...data, mistakes: tagsOf(data).join(",") };
  };

  function showResult() {
    const numbers = Object.fromEntries(["entry_price", "exit_price", "size", "stop_loss", "target_price", "fees", "realized_pnl"]
      .map((name) => [name, form.elements[name].value === "" ? null : Number(form.elements[name].value)]));
    const draft = { direction: form.elements.direction.value, ...numbers };
    if (draft.realized_pnl === null && draft.exit_price !== null && draft.entry_price && draft.size) draft.realized_pnl = calculated(draft);
    const risk = riskAmount(draft), limit = riskLimit(state.user), planned = plannedR(draft);
    const distance = draft.entry_price && draft.stop_loss ? Math.abs(draft.entry_price - draft.stop_loss) : null;
    const fact = (label, value, className) => h("div", {}, h("dt", {}, label), h("dd", { class: className }, value));
    result.replaceChildren(
      fact("Net P&L", draft.realized_pnl === null ? "Open" : gain(draft.realized_pnl), tone(draft.realized_pnl)),
      fact("Result in R", multiple(resultR(draft))),
      fact("Money at risk", risk ? `${money(risk)}${state.user.account_size ? ` (${((risk / state.user.account_size) * 100).toFixed(1)}%)` : ""}` : "–",
        limit && risk > limit * 1.01 ? "loss" : ""),
      fact("Planned reward", planned ? `${planned.toFixed(1)}R` : "–"),
      limit && distance ? fact(`Quantity at your ${state.user.risk_pct}% limit`, quantity(Number((limit / distance).toPrecision(4)))) : "",
    );
    const chosen = tagsOf({ mistakes: mistakes.value });
    chips.forEach((chip) => chip.setAttribute("aria-pressed", String(chosen.includes(chip.textContent))));
  }

  const strategies = unique([...state.own.strategies.map((strategy) => strategy.name), ...COMMON_STRATEGIES]);
  const form = h("form", {
    oninput: showResult,
    onsubmit: (event) => {
      event.preventDefault();
      busy(save, async () => {
        const { id } = await api(trade ? "PUT" : "POST", trade ? `/trades/${encodeURIComponent(trade.id)}` : "/trades", read());
        dialog.close();
        toast(trade ? "Trade updated" : "Trade saved to My journal");
        await reload({ tradeId: id });
      });
    },
  },
  readOnly && h("p", {}, "Sample trades are read-only. Log a trade to start your own journal."),
  !trade && state.sample && h("p", {}, "This trade is saved to My journal, apart from the sample trades."),
  trade && h("p", {}, [trade.source === "delta" ? "Delta Exchange" : "Added by hand", trade.exit_time && `Held for ${duration(trade)}`].filter(Boolean).join(" · ")),
  h("fieldset", { class: "formGrid", disabled: readOnly },
    field("Asset", input("asset", { required: true, autofocus: !trade, maxlength: 50, list: "known-assets", placeholder: "BTCUSD", value: start.asset || "" })),
    field("Direction", select([["LONG", "Long"], ["SHORT", "Short"]], { name: "direction", id: "trade-direction", value: start.direction })),
    field("Entry time", input("entry_time", { type: "datetime-local", required: true, value: when(start.entry_time) })),
    field("Exit time", input("exit_time", { type: "datetime-local", value: when(start.exit_time) })),
    field("Entry price", number("entry_price", start.entry_price, { required: true })),
    field("Exit price", number("exit_price", start.exit_price, { placeholder: "Leave blank if open" })),
    field("Quantity", number("size", start.size, { required: true })),
    field("Fees", number("fees", start.fees, { min: null })),
    field("Stop loss", number("stop_loss", start.stop_loss, { placeholder: "Optional" })),
    field("Target", number("target_price", start.target_price, { placeholder: "Optional" })),
    field("Strategy", input("strategy", { maxlength: 60, list: "known-strategies", placeholder: "Select or type", value: strategyName(start.strategy_id) })),
    field("Net P&L override", number("realized_pnl", typedResult, { min: null, placeholder: "Automatic" })),
    result,
    field("Mistakes & tags", mistakes, null, "wide"),
    h("div", { class: "chips wide", role: "group", "aria-label": "Common tags" }, chips),
    field("Notes", h("textarea", { name: "notes", id: "trade-notes", maxlength: 10000, value: start.notes || "", placeholder: "What led to this trade?" }), null, "wide"),
    field("Review", h("textarea", { name: "review", id: "trade-review", maxlength: 10000, value: start.review || "", placeholder: "What would you repeat or change?" }), null, "wide")),
  h("datalist", { id: "known-assets" }, unique(state.own.trades.map((t) => t.asset)).sort().map((asset) => h("option", { value: asset }))),
  h("datalist", { id: "known-strategies" }, strategies.map((name) => h("option", { value: name }))),
  h("div", { class: "actions" },
    trade && !readOnly && button("Delete trade", { class: "danger left", onclick: () => confirmAction({
      title: "Delete this trade?", text: `The ${trade.asset} trade from ${day(trade.entry_time)} will be deleted. This can't be undone.`, action: "Delete trade",
      run: async () => { await api("DELETE", `/trades/${encodeURIComponent(trade.id)}`); dialog.close(); toast("Trade deleted"); await reload(); },
    }) }),
    button(readOnly ? "Close" : "Cancel", { onclick: () => dialog.close() }), !readOnly && save));

  const dialog = openDialog(readOnly ? "Sample trade" : trade ? "Trade details" : "Log trade", form);
  showResult();
}

const GLYPHS = { BTC: "₿", ETH: "♦", SOL: "≋", XRP: "X", BNB: "◆", DOGE: "Ð" };
function coin(asset) {
  const key = Object.keys(GLYPHS).find((name) => asset.startsWith(name));
  return h("i", { class: `coin ${key || ""}`, "aria-hidden": "true" }, GLYPHS[key] || [...asset][0]);
}

const isLong = (trade) => trade.direction === "LONG";
const moment = (trade) => [shortDay(closedAt(trade)), h("span", { class: "time" }, time(closedAt(trade)))];
const openRow = (trade) => (event) => {
  event.stopPropagation();
  event.currentTarget.closest("dialog")?.close();
  openTradeForm(trade);
};

// extra columns are hidden on a phone. detail ones only show in the full journal.
const COLUMNS = [
  { head: "Asset", sort: (t) => t.asset, cell: (t) => h("button", { type: "button", class: "asset", onclick: openRow(t) }, coin(t.asset), h("span", {}, t.asset, h("small", {}, moment(t)))) },
  { head: "Direction", sort: (t) => t.direction, cell: (t) => h("span", { class: `tag ${isLong(t) ? "long" : "short"}` }, icon(isLong(t) ? "up" : "short", 13), isLong(t) ? "Long" : "Short") },
  { head: "Date & time", extra: true, sort: closedAt, cell: moment },
  { head: "Strategy", extra: true, className: "strategy", sort: (t) => strategyName(t.strategy_id), cell: (t) => strategyName(t.strategy_id) || "–" },
  { head: "Entry price", extra: true, sort: (t) => t.entry_price, cell: (t) => price(t.entry_price) },
  { head: "Exit price", extra: true, sort: (t) => t.exit_price ?? -Infinity, cell: (t) => price(t.exit_price) },
  { head: "Size", extra: true, detail: true, sort: (t) => t.size, cell: (t) => quantity(t.size) },
  { head: "Fees", extra: true, detail: true, sort: (t) => t.fees, cell: (t) => money(t.fees) },
  { head: "R", extra: true, detail: true, sort: (t) => resultR(t) ?? -Infinity, cell: (t) => multiple(resultR(t)) },
  { head: "Net P&L", className: "net", sort: (t) => t.realized_pnl ?? -Infinity, cell: (t) => h("span", { class: tone(t.realized_pnl) }, t.realized_pnl === null ? "Open" : gain(t.realized_pnl)) },
];

/** details adds every column and sorting. rows is how many to show at first. summary is a line under the table. */
export function tradeTable(trades, { details = false, rows = 30, summary = null } = {}) {
  const columns = COLUMNS.filter((column) => details || !column.detail);
  const sorting = { head: "Date & time", down: true };
  let limit = rows;
  const root = h("div", { class: "list" });
  const className = (column) => [column.className, column.extra && "extra"].filter(Boolean).join(" ") || null;

  const heading = (column) => {
    const active = sorting.head === column.head;
    return h("th", { class: className(column), "aria-sort": details && active ? (sorting.down ? "descending" : "ascending") : null },
      details ? h("button", { type: "button", onclick: () => {
        Object.assign(sorting, { head: column.head, down: active ? !sorting.down : true });
        draw();
      } }, column.head, active ? (sorting.down ? " ↓" : " ↑") : "") : column.head);
  };
  const draw = () => {
    const by = COLUMNS.find((column) => column.head === sorting.head).sort;
    const ordered = [...trades].sort((a, b) => {
      const [x, y] = [by(a), by(b)];
      return (x < y ? -1 : x > y ? 1 : 0) * (sorting.down ? -1 : 1);
    });
    const left = ordered.length - limit;
    root.replaceChildren(
      h("div", { class: "scroll" }, h("table", { class: "trades" },
        h("thead", {}, h("tr", {}, columns.map(heading), h("th", {}))),
        h("tbody", {}, ordered.slice(0, limit).map((trade) => h("tr", { onclick: openRow(trade) },
          columns.map((column) => h("td", { class: className(column) }, column.cell(trade))), h("td", {}, icon("next", 15))))))),
      summary || left > 0 ? h("div", { class: "foot" }, h("span", {}, summary || count(trades.length, "trade")),
        left > 0 && button("Show more", { onclick: () => { limit += 30; draw(); } })) : "",
    );
  };
  draw();
  return root;
}
