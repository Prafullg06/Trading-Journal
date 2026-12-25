// Calculations on trades. No page or network access, so tests can run them directly.
// Times are "YYYY-MM-DD HH:MM:SS" in the user's own time zone, so dates compare as text.

export const GOOD_TAG = "Proper Execution";
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const SESSIONS = ["Asia", "London", "New York"];

export const isClosed = (trade) => trade.realized_pnl !== null;
// Profit counts on the day a trade closed.
export const closedAt = (trade) => trade.exit_time || trade.entry_time;
export const closedDay = (trade) => closedAt(trade).slice(0, 10);

const sum = (values) => values.reduce((total, value) => total + value, 0);
const average = (values) => (values.length ? sum(values) / values.length : null);

// --- Risk ---

/** Money lost if the stop is hit, before fees. */
export function riskAmount({ entry_price, stop_loss, size }) {
  if (!entry_price || !stop_loss || !size) return null;
  return Math.abs(entry_price - stop_loss) * size || null;
}

/** Result as a multiple of the money risked: 2 means twice the risk was made. */
export function resultR(trade) {
  const risk = riskAmount(trade);
  return risk && isClosed(trade) ? trade.realized_pnl / risk : null;
}

/** Reward aimed for, as a multiple of the risk. */
export function plannedR({ entry_price, stop_loss, target_price }) {
  if (!entry_price || !stop_loss || !target_price || entry_price === stop_loss) return null;
  return Math.abs(target_price - entry_price) / Math.abs(entry_price - stop_loss);
}

export const riskLimit = ({ account_size, risk_pct }) =>
  account_size && risk_pct ? (account_size * risk_pct) / 100 : null;

/** Trades that risked more than the limit. The small margin allows for rounded sizes. */
export const overLimit = (trades, limit) =>
  limit ? trades.filter((trade) => riskAmount(trade) > limit * 1.01) : [];

const R_BUCKETS = [
  ["Under −2R", -Infinity, -2], ["−2R to −1R", -2, -1], ["−1R to 0", -1, 0], ["0 to 1R", 0, 1],
  ["1R to 2R", 1, 2], ["2R to 3R", 2, 3], ["Over 3R", 3, Infinity],
];

export function resultSpread(trades) {
  const results = trades.map(resultR).filter((r) => r !== null);
  return R_BUCKETS.map(([label, from, to]) => ({
    label, from, count: results.filter((r) => r >= from && r < to).length,
  }));
}

// --- Totals ---

export function summarise(trades) {
  const closed = trades.filter(isClosed);
  const results = closed.map((trade) => trade.realized_pnl);
  const wins = results.filter((value) => value > 0);
  const losses = results.filter((value) => value < 0);
  const lost = -sum(losses);
  const multiples = closed.map(resultR).filter((r) => r !== null);
  return {
    closed: closed.length,
    open: trades.length - closed.length,
    wins: wins.length,
    losses: losses.length,
    net: sum(results),
    fees: sum(trades.map((trade) => trade.fees || 0)),
    winRate: closed.length ? wins.length / closed.length : null,
    profitFactor: lost > 0 ? sum(wins) / lost : null,
    average: average(results),
    averageWin: average(wins),
    averageLoss: average(losses),
    averageR: average(multiples),
    withR: multiples.length,
    drawdown: drawdown(trades),
  };
}

const inOrder = (trades) =>
  trades.filter(isClosed).sort((a, b) => closedAt(a).localeCompare(closedAt(b)));

/** Largest fall from a high point of the running total. */
export function drawdown(trades) {
  let total = 0, high = 0, worst = 0;
  for (const trade of inOrder(trades)) {
    total += trade.realized_pnl;
    high = Math.max(high, total);
    worst = Math.max(worst, high - total);
  }
  return worst;
}

/** Map from "YYYY-MM-DD" to { net, trades }, oldest day first. */
export function byDay(trades) {
  const days = new Map();
  for (const trade of inOrder(trades)) {
    const day = days.get(closedDay(trade)) || { net: 0, trades: [] };
    day.net += trade.realized_pnl;
    day.trades.push(trade);
    days.set(closedDay(trade), day);
  }
  return days;
}

export function equityCurve(trades) {
  let total = 0;
  return [...byDay(trades)].map(([date, day]) => ({ date, change: day.net, total: (total += day.net) }));
}

/** Closed trades in groups. keysOf returns the group names a trade belongs to. */
export function groupTrades(trades, keysOf) {
  const groups = new Map();
  for (const trade of trades.filter(isClosed)) {
    for (const key of keysOf(trade)) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(trade);
    }
  }
  return groups;
}

/** [{ label, stats }] for each group, best result first. */
export const breakdown = (trades, keysOf) => [...groupTrades(trades, keysOf)]
  .map(([label, group]) => ({ label, stats: summarise(group) }))
  .sort((a, b) => b.stats.net - a.stats.net);

/** The running figures behind the small charts on the number cards, for the last 21 days with trades. */
export function recentTrends(trades) {
  const trends = { net: [], winRate: [], profitFactor: [], count: [] };
  let net = 0, wins = 0, closed = 0, won = 0, lost = 0;
  for (const day of byDay(trades).values()) {
    const results = day.trades.map((trade) => trade.realized_pnl);
    net += day.net;
    closed += results.length;
    wins += results.filter((value) => value > 0).length;
    won += sum(results.filter((value) => value > 0));
    lost -= sum(results.filter((value) => value < 0));
    trends.net.push(net);
    trends.winRate.push(wins / closed);
    if (lost > 0) trends.profitFactor.push(won / lost);
    trends.count.push(results.length);
  }
  return Object.fromEntries(Object.entries(trends).map(([name, values]) => [name, values.slice(-21)]));
}

const totalsFor = (labels, trades, labelOf) => {
  const groups = groupTrades(trades, (trade) => [labelOf(trade)]);
  return labels.map((label) => {
    const group = groups.get(label) || [];
    return { label, net: sum(group.map((trade) => trade.realized_pnl)), count: group.length };
  });
};

export const weekdayOf = (date) => WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];
export const byWeekday = (trades) => totalsFor(WEEKDAYS, trades, (trade) => weekdayOf(closedDay(trade)));
export const bySession = (trades) => totalsFor(SESSIONS, trades, (trade) => trade.session);
export const byHour = (trades) =>
  totalsFor(Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`), trades,
    (trade) => `${trade.entry_time.slice(11, 13)}:00`);

export const tagsOf = (trade) => (trade.mistakes || "").split(",").map((tag) => tag.trim()).filter(Boolean);

/** What each mistake tag cost, biggest loss first. */
export function mistakeCosts(trades) {
  const groups = groupTrades(trades, (trade) => tagsOf(trade).filter((tag) => tag !== GOOD_TAG));
  return [...groups]
    .map(([label, group]) => ({ label, net: sum(group.map((trade) => trade.realized_pnl)), count: group.length }))
    .sort((a, b) => a.net - b.net);
}

// --- Periods ---

export const addDays = (date, days) => {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
};

/** period: "all", "month", "year", a number of days, or one month such as "2026-12". */
export function inPeriod(trades, period, today) {
  if (period === "all") return trades;
  if (/^\d+$/.test(period)) {
    const first = addDays(today, 1 - Number(period));
    return trades.filter((trade) => closedDay(trade) >= first);
  }
  const start = { month: today.slice(0, 7), year: today.slice(0, 4) }[period] || period;
  return trades.filter((trade) => closedAt(trade).startsWith(start));
}

export const monthsWithTrades = (trades) =>
  [...new Set(trades.map((trade) => closedAt(trade).slice(0, 7)))].sort().reverse();

export function shiftMonth(month, by) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}

/** Weeks from Sunday to Saturday that cover a month. Days outside the month are null. */
export function calendarWeeks(month) {
  const first = `${month}-01`;
  const blanks = new Date(`${first}T00:00:00Z`).getUTCDay();
  const weeks = [];
  for (let date = addDays(first, -blanks); date < `${shiftMonth(month, 1)}-01`; date = addDays(date, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(date, index)).map((day) => (day.startsWith(month) ? day : null)));
  }
  return weeks;
}

// --- Review ---

const ENOUGH = 5; // Fewer trades than this say little

/** Plain observations about past trades. money and percent turn numbers into text. */
export function observations(trades, { money, percent }) {
  const found = [];
  const all = summarise(trades);
  const worst = mistakeCosts(trades)[0];
  if (worst && worst.net < 0) {
    found.push({
      title: `${worst.label} cost the most`,
      text: `${worst.count} ${worst.count === 1 ? "trade" : "trades"} with this tag ended ${money(-worst.net)} down in total.`,
    });
  }
  const [long, short] = ["LONG", "SHORT"].map((side) => summarise(trades.filter((trade) => trade.direction === side)));
  if (long.closed >= ENOUGH && short.closed >= ENOUGH && Math.abs(long.winRate - short.winRate) > 0.15) {
    const [better, worse, name, other] = long.winRate > short.winRate ? [long, short, "Longs", "shorts"] : [short, long, "Shorts", "longs"];
    found.push({
      title: `${name} won more often than ${other}`,
      text: `${percent(better.winRate)} of ${better.closed} against ${percent(worse.winRate)} of ${worse.closed}. Net results: ${money(better.net)} and ${money(worse.net)}.`,
    });
  }
  if (all.closed >= ENOUGH && all.averageWin && all.averageLoss) {
    const ratio = all.averageWin / -all.averageLoss;
    const needed = 1 / (1 + ratio);
    found.push({
      title: ratio >= 1 ? "Wins were larger than losses" : "Losses were larger than wins",
      text: `The average win was ${money(all.averageWin)} and the average loss ${money(-all.averageLoss)}. At that ratio, ${percent(needed)} of trades must win to break even. You won ${percent(all.winRate)}.`,
    });
  }
  const day = byWeekday(trades).filter((item) => item.count >= ENOUGH).sort((a, b) => a.net - b.net)[0];
  if (day && day.net < 0) {
    found.push({ title: `${day.label} was the weakest day`, text: `${day.count} trades closed on ${day.label}s, ${money(-day.net)} down in total.` });
  }
  const noStop = trades.filter((trade) => !trade.stop_loss).length;
  if (noStop && noStop < trades.length) {
    found.push({ title: "Some trades have no stop loss saved", text: `${noStop} of ${trades.length} trades are left out of the risk figures.` });
  }
  return found;
}
