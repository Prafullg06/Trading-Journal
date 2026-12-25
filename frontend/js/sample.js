// Made-up trades for the sample journal. They are never saved. Dates follow today, so the page always looks current.
import { addDays, SESSIONS } from "./stats.js";

const DAY_RESULTS = [
  180, -72, 260, 195, -92, 145, 172, -140, 240, 325, -95, -160, 155, 110, 275,
  -98, 180, -45, 265, 320, -160, 154, 260, -105, -85, 140, 250, -130, 286, 180,
];
const ASSETS = [["BTCUSD", 96450, 0.25], ["ETHUSD", 3465, 2], ["SOLUSD", 184, 40], ["BTCUSD", 95800, 0.5], ["XRPUSD", 2.3, 2000], ["ETHUSD", 3520, 1], ["SOLUSD", 179, 25]];
const STRATEGIES = [
  { id: -1, name: "Breakout", rules: "Enter on a close above the range. Stop under the range." },
  { id: -2, name: "Pullback", rules: "Wait for the trend, then take the first retest." },
  { id: -3, name: "Trend following", rules: "Trade with the 4-hour trend. Trail the stop." },
  { id: -4, name: "Range reversal", rules: "Fade the edge of a quiet range. No trades around news." },
];

const hoursFromUtc = (timeZone) => {
  const at = (zone) => new Date(new Date().toLocaleString("en-US", { timeZone: zone }));
  return Math.round((at(timeZone) - at("UTC")) / 3600000);
};
const round = (value) => Math.round(value * 10000) / 10000;
const two = (value) => String(value).padStart(2, "0");

export function sampleJournal(today, timeZone) {
  const offset = hoursFromUtc(timeZone);
  const trades = [];
  for (let back = 1; back <= 90; back++) {
    if (back % 11 === 4 || back % 9 === 7) continue;
    const day = addDays(today, -back);
    const total = DAY_RESULTS[29 - (back % 30)] + ((back * 7) % 15);
    const parts = [[total - 73, -52, 125], [total], [total - 92, 92]][back % 3];
    parts.forEach((result, part) => {
      const n = back * 3 + parts.length - 1 - part;
      const [asset, base, size] = ASSETS[n % 7];
      const entry = round(base * (1 + (n % 5) * 0.004));
      const sign = (n % 5) % 2 === 0 ? 1 : -1;
      const fees = [2.4, 1.2, 1.8][part];
      const hour = 9 + part * 3 + (n % 3) * 3;
      const risk = [105, 90, 130][n % 3] / size;
      const hasStop = n % 7 !== 3;
      trades.push({
        id: `sample_${n}`, asset, direction: sign > 0 ? "LONG" : "SHORT",
        entry_time: `${day} ${two(hour)}:15:00`, exit_time: `${day} ${two(hour + 1)}:${two(12 + (n % 42))}:00`,
        entry_price: entry, exit_price: round(entry + (sign * (result + fees)) / size), size,
        stop_loss: hasStop ? round(entry - sign * risk) : null, target_price: hasStop ? round(entry + sign * risk * 2) : null,
        realized_pnl: result, fees, strategy_id: STRATEGIES[n % 4].id,
        mistakes: result < 0 ? (n % 2 ? "Late Entry" : "FOMO") : "",
        notes: result > 0 ? "Entry on a retest of the previous level." : "Stopped out after a failed retest.",
        review: n % 3 ? "" : "Wait for the candle to close before the next entry.",
        external_ref_id: null, source: n % 3 ? "delta" : "manual",
        session: SESSIONS[Math.floor(((hour - offset + 48) % 24) / 8)],
      });
    });
  }
  return { trades: trades.sort((a, b) => b.entry_time.localeCompare(a.entry_time)), strategies: STRATEGIES };
}
