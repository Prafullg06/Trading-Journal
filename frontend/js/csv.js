// Reads CSV files (trades from a spreadsheet, or fills exported from Delta Exchange) and writes them.

export function parseCsv(text) {
  const rows = [[]];
  let cell = "", quoted = false;
  const endCell = () => { rows.at(-1).push(cell); cell = ""; };
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") endCell();
    else if (char === "\n") { endCell(); rows.push([]); }
    else cell += char;
  }
  endCell();
  return rows.filter((row) => row.some((value) => value.trim()));
}

const TRADE_COLUMNS = {
  asset: ["asset", "symbol", "ticker"],
  direction: ["direction", "type", "side"],
  entry_time: ["entrytime", "entrydate", "date"],
  exit_time: ["exittime", "exitdate"],
  entry_price: ["entryprice", "entry"],
  exit_price: ["exitprice", "exit"],
  size: ["size", "qty", "quantity"],
  stop_loss: ["stoploss", "stop"],
  target_price: ["target", "targetprice", "takeprofit"],
  realized_pnl: ["realizedpnl", "pnl", "profit"],
  fees: ["fees", "fee"],
  strategy: ["strategy", "setup"],
  mistakes: ["mistakes", "tags"],
  notes: ["notes", "comment"],
  review: ["review"],
  id: ["id"],
  external_ref_id: ["externalrefid"],
};
const FILL_COLUMNS = {
  symbol: ["contract"], price: ["execprice"], size: ["filledqty"], id: ["fillid"],
  side: ["side"], fee: ["feespaid"], time: ["time"],
};

/** { kind: "trades" | "fills", rows } or throws an Error with a message for the user. */
export function readTradeFile(text) {
  const [head, ...body] = parseCsv(text);
  if (!body.length) throw new Error("This file has no rows under its headings.");
  const headings = head.map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const isFills = ["contract", "fillid", "execprice"].every((name) => headings.includes(name));
  const columns = Object.entries(isFills ? FILL_COLUMNS : TRADE_COLUMNS)
    .map(([field, names]) => [field, headings.findIndex((heading) => names.includes(heading))])
    .filter(([, index]) => index >= 0)
    // Other programs number their rows 1, 2, 3, so an ID only counts in a file this journal wrote.
    .filter(([field]) => isFills || field !== "id" || headings.includes("externalrefid"));
  if (!isFills) {
    const found = columns.map(([field]) => field);
    const missing = ["asset", "direction", "entry_time", "entry_price", "size"].filter((field) => !found.includes(field));
    if (missing.length) throw new Error(`This file needs a column for ${missing.map((field) => HEADINGS[field]).join(", ")}.`);
  }
  return {
    kind: isFills ? "fills" : "trades",
    rows: body.map((row) => Object.fromEntries(columns.map(([field, index]) => [field, readable(row[index] || "")]))),
  };
}

// A spreadsheet runs a cell that starts with one of these as a formula. An apostrophe in front stops it.
const readable = (text) => text.trim().replace(/^'(?=[=+\-@])/, "");
const harmless = (text) => (/^[=+\-@]/.test(text) ? `'${text}` : text);

const HEADINGS = {
  asset: "Asset", direction: "Direction", entry_time: "Entry Time", exit_time: "Exit Time", entry_price: "Entry Price",
  exit_price: "Exit Price", size: "Size", stop_loss: "Stop Loss", target_price: "Target", realized_pnl: "Realized PnL",
  fees: "Fees", strategy: "Strategy", mistakes: "Mistakes", notes: "Notes",
  review: "Review", id: "ID", external_ref_id: "External Ref ID",
};
const line = (values) => values.map((value) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)).join(",");

/** trades need their strategy as a name in `strategy`. */
export const writeTrades = (trades) => [Object.values(HEADINGS), ...trades.map((trade) => Object.keys(HEADINGS).map((field) => {
  const value = trade[field] ?? "";
  return typeof value === "number" ? String(value) : harmless(value);
}))].map(line).join("\r\n");

export const TEMPLATE = [
  Object.entries(HEADINGS).filter(([field]) => !["id", "external_ref_id"].includes(field)).map(([, name]) => name).join(","),
  "BTCUSD,LONG,2026-06-10 14:30:00,2026-06-10 16:15:00,67500,68300,0.5,67100,68700,,2.5,Breakout,Proper Execution,Clean breakout entry,Take this setup again",
  "ETHUSD,SHORT,2026-06-11 08:20:00,2026-06-11 11:00:00,3500,3550,2,3540,3400,,1.2,Range fade,FOMO,Entered too early,Wait for the candle to close",
].join("\n");
