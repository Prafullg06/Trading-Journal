// Run with: node --test tests/stats.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCsv, readTradeFile, TEMPLATE, writeTrades } from "../frontend/js/csv.js";
import { sampleJournal } from "../frontend/js/sample.js";
import * as stats from "../frontend/js/stats.js";

const trade = (change) => ({
  asset: "BTCUSD", direction: "LONG", entry_time: "2026-12-01 10:00:00", exit_time: "2026-12-01 12:00:00",
  entry_price: 100, exit_price: 110, size: 2, stop_loss: null, target_price: null, realized_pnl: 0, fees: 1,
  mistakes: "", session: "Asia", ...change,
});

test("risk multiples work for longs and shorts", () => {
  const long = trade({ stop_loss: 95, target_price: 115, realized_pnl: 20 });
  assert.equal(stats.riskAmount(long), 10);
  assert.equal(stats.resultR(long), 2);
  assert.equal(stats.plannedR(long), 3);
  const short = trade({ direction: "SHORT", stop_loss: 104, target_price: 90, realized_pnl: -8 });
  assert.equal(stats.resultR(short), -1);
  assert.equal(stats.plannedR(short), 2.5);
  assert.equal(stats.resultR(trade({ realized_pnl: 5 })), null);
  assert.equal(stats.resultR(trade({ stop_loss: 95, realized_pnl: null })), null);
});

test("summary leaves open trades out of the win rate", () => {
  const all = stats.summarise([
    trade({ realized_pnl: 30 }), trade({ realized_pnl: 10 }), trade({ realized_pnl: -20 }), trade({ realized_pnl: 0 }),
    trade({ realized_pnl: null, exit_time: null }),
  ]);
  assert.deepEqual([all.closed, all.open, all.wins, all.net, all.winRate, all.profitFactor], [4, 1, 2, 20, 0.5, 2]);
  assert.equal(all.average, 5);
});

test("an empty journal gives no numbers instead of wrong ones", () => {
  const none = stats.summarise([]);
  assert.deepEqual([none.net, none.winRate, none.profitFactor, none.averageR, none.drawdown], [0, null, null, null, 0]);
  assert.deepEqual(stats.equityCurve([]), []);
});

test("drawdown is the largest fall from a high, in closing order", () => {
  const results = [["03", -50], ["01", 100], ["02", -30], ["04", 200], ["05", -60]];
  assert.equal(stats.drawdown(results.map(([day, realized_pnl]) => trade({ exit_time: `2026-12-${day} 12:00:00`, realized_pnl }))), 80);
});

test("profit counts on the day a trade closed", () => {
  const overnight = trade({ entry_time: "2026-11-30 23:00:00", exit_time: "2026-12-01 01:00:00", realized_pnl: 5 });
  assert.deepEqual([...stats.byDay([overnight, trade({ realized_pnl: 7 })])].map(([day, { net }]) => [day, net]), [["2026-12-01", 12]]);
  assert.equal(stats.inPeriod([overnight], "2026-11", "2026-12-25").length, 0);
  assert.equal(stats.inPeriod([overnight], "month", "2026-12-25").length, 1);
});

test("the last 30 days include today and stop on time", () => {
  const on = (day) => trade({ exit_time: `${day} 12:00:00` });
  assert.equal(stats.inPeriod([on("2026-11-25"), on("2026-11-26"), on("2026-12-25")], "30", "2026-12-25").length, 2);
});

test("calendar weeks start on Sunday and cover the month once", () => {
  const december = stats.calendarWeeks("2026-12"); // 1 December 2026 is a Tuesday
  assert.deepEqual(december[0].slice(0, 3), [null, null, "2026-12-01"]);
  for (const month of ["2026-02", "2027-02", "2028-02", "2026-11", "2026-08"]) {
    const days = stats.calendarWeeks(month).flat().filter(Boolean);
    const [year, number] = month.split("-").map(Number);
    assert.equal(days.length, new Date(Date.UTC(year, number, 0)).getUTCDate(), month);
    assert.equal(new Set(days).size, days.length);
  }
  assert.equal(stats.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(stats.shiftMonth("2026-01", -1), "2025-12");
});

test("mistake costs ignore the good tag", () => {
  const costs = stats.mistakeCosts([
    trade({ realized_pnl: -10, mistakes: "FOMO, Late Entry" }), trade({ realized_pnl: -5, mistakes: "FOMO" }),
    trade({ realized_pnl: 50, mistakes: "Proper Execution" }),
  ]);
  assert.deepEqual(costs, [{ label: "FOMO", net: -15, count: 2 }, { label: "Late Entry", net: -10, count: 1 }]);
});

test("the risk limit flags only trades above it", () => {
  const limit = stats.riskLimit({ account_size: 1000, risk_pct: 1 });
  assert.equal(limit, 10);
  assert.equal(stats.overLimit([trade({ stop_loss: 95 }), trade({ stop_loss: 90 }), trade({})], limit).length, 1);
  assert.equal(stats.overLimit([trade({ stop_loss: 90 })], stats.riskLimit({})).length, 0);
});

test("every result lands in exactly one bucket", () => {
  const results = [-3, -2, -1, -0.5, 0, 1, 2, 3, 9].map((r) => trade({ stop_loss: 95, realized_pnl: r * 10 }));
  assert.deepEqual(stats.resultSpread(results).map((bucket) => bucket.count), [1, 1, 2, 1, 1, 1, 2]);
});

test("CSV cells may hold commas, quotes and line breaks", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"1,5","say ""hi""\nthere"\r\n\r\n'), [["a", "b"], ["1,5", 'say "hi"\nthere']]);
});

test("the template and Delta fills are recognised", () => {
  const template = readTradeFile(TEMPLATE);
  assert.equal(template.kind, "trades");
  assert.deepEqual([template.rows[0].strategy, template.rows[1].stop_loss], ["Breakout", "3540"]);
  const fills = readTradeFile("Time,Contract,Side,Filled Qty,Exec.Price,Fees Paid,Fill ID\n2026-12-01 10:00:00,BTCUSD,buy,1,100,0.5,77");
  assert.deepEqual(fills, { kind: "fills", rows: [{ symbol: "BTCUSD", price: "100", size: "1", id: "77", side: "buy", fee: "0.5", time: "2026-12-01 10:00:00" }] });
  assert.throws(() => readTradeFile("Asset,Size\nBTC,1"), /Direction, Entry Time, Entry Price/);
});

test("exported trades can be imported again, and a spreadsheet can't run them as formulas", () => {
  const saved = trade({
    id: "mt_1", external_ref_id: null, strategy: "Breakout", mistakes: "FOMO,Late Entry", realized_pnl: -8.5,
    notes: '=HYPERLINK("http://bad.example")', review: "Line one\nsaid \"wait\", twice",
  });
  const text = writeTrades([saved]);
  assert.ok(!/(^|,|")=/m.test(text), text);
  const [row] = readTradeFile(text).rows;
  for (const field of ["id", "strategy", "mistakes", "notes", "review", "asset", "entry_time"]) assert.equal(row[field], saved[field], field);
  assert.deepEqual([row.realized_pnl, row.stop_loss, row.external_ref_id], ["-8.5", "", ""]);
});

test("row numbers from another program are not taken as trade ids", () => {
  const { rows } = readTradeFile("ID,Asset,Direction,Entry Time,Entry Price,Size\n1,BTCUSD,LONG,2026-12-01 10:00,100,1");
  assert.equal(rows[0].id, undefined);
});

test("the sample journal is complete, in the past and adds up", () => {
  const { trades, strategies } = sampleJournal("2026-12-25", "Asia/Kolkata");
  assert.ok(trades.length > 100);
  assert.equal(new Set(trades.map((t) => t.id)).size, trades.length);
  for (const t of trades) {
    assert.ok(t.exit_time > t.entry_time && t.exit_time < "2026-12-25", t.id);
    assert.ok(strategies.some((s) => s.id === t.strategy_id) && stats.SESSIONS.includes(t.session));
    const sign = t.direction === "LONG" ? 1 : -1;
    assert.ok(Math.abs(sign * (t.exit_price - t.entry_price) * t.size - t.fees - t.realized_pnl) < 0.3, t.id);
    if (t.stop_loss) assert.ok(sign * (t.entry_price - t.stop_loss) > 0 && sign * (t.target_price - t.entry_price) > 0, t.id);
  }
});

test("the small card charts follow the running figures", () => {
  const on = (day, realized_pnl) => trade({ exit_time: `2026-12-${day} 12:00:00`, realized_pnl });
  assert.deepEqual(stats.recentTrends([on("02", -10), on("01", 20), on("02", 5)]), { net: [20, 15], winRate: [1, 2 / 3], profitFactor: [2.5], count: [1, 2] });
  assert.deepEqual(stats.breakdown([on("01", 20), on("02", -5)], (t) => [t.exit_time.slice(8, 10)]).map((g) => [g.label, g.stats.net]), [["01", 20], ["02", -5]]);
});
