// What the page currently knows, and the journal, period and source chosen in the menus.
import { api } from "./api.js";
import { month, setCurrency, today } from "./format.js";
import { select } from "./dom.js";
import { sampleJournal } from "./sample.js";
import { inPeriod, monthsWithTrades } from "./stats.js";

/** own is the person's journal. trades and strategies are what is on screen: their own, or the samples. */
export const state = { user: null, own: { trades: [], strategies: [] }, trades: [], strategies: [], sample: false, month: null };
const filter = { period: "30", source: "all" };

const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* Not saved */ } };
const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
export const forgetChoices = () => { try { ["journal", "filter"].forEach((key) => localStorage.removeItem(key)); } catch { /* Nothing saved */ } };

const rememberFilter = () => remember("filter", JSON.stringify(filter));

let onChange = () => {};
export const whenChanged = (listener) => { onChange = listener; };
export const redraw = () => onChange();

export function setUser(user) {
  state.user = user;
  setCurrency(user.currency);
}
export const now = () => today(state.user.timezone);
export const strategyName = (id) => state.strategies.find((strategy) => strategy.id === id)?.name || "";

// --- Which journal ---

function showJournal() {
  const choice = recall("journal");
  // Someone without trades first sees the samples, until they pick or add something themselves.
  state.sample = choice ? choice === "sample" : !state.own.trades.length;
  Object.assign(state, state.sample ? sampleJournal(now(), state.user.timezone) : state.own);
  if (state.trades.length && !chosenTrades().length) showEverything();
}
const showEverything = () => Object.assign(filter, { period: "all", source: "all" });

export function openJournal(name) {
  remember("journal", name);
  Object.assign(filter, { period: "30", source: "all" });
  state.month = null;
  showJournal();
  rememberFilter();
  redraw();
}

/** Loads everything again. After a change in someone's own journal, that journal is the one to show. */
export async function reload({ changed = true, tradeId = null } = {}) {
  const { user, trades, strategies } = await api("GET", "/journal");
  setUser(user);
  state.own = { trades, strategies };
  if (changed) remember("journal", "own");
  showJournal();
  // A trade that was just saved should be visible, whatever period is chosen.
  if (tradeId && !chosenTrades().some((trade) => trade.id === tradeId)) showEverything();
  redraw();
}

// --- Period and source ---

try {
  const saved = JSON.parse(recall("filter") || "{}");
  if (/^(all|month|year|7|30|90|\d{4}-\d{2})$/.test(saved.period)) filter.period = saved.period;
  if (["all", "delta", "manual"].includes(saved.source)) filter.source = saved.source;
} catch { /* Start with the defaults */ }

export const tradesFromSource = () => state.trades.filter((trade) => filter.source === "all" || trade.source === filter.source);
export const chosenTrades = () => inPeriod(tradesFromSource(), filter.period, now());

/** The month on the calendar. Starts on this month, or on the newest one with trades. */
export function shownMonth() {
  const months = monthsWithTrades(tradesFromSource()), current = now().slice(0, 7);
  return state.month || (months.length && !months.includes(current) ? months[0] : current);
}

const choose = (name) => (event) => {
  filter[name] = event.target.value;
  if (name === "period") state.month = filter.period.includes("-") ? filter.period : null;
  rememberFilter();
  redraw();
};
export const sourcePicker = () => select([["all", "All sources"], ["delta", "Delta"], ["manual", "Manual"]],
  { id: "source", "aria-label": "Trade source", value: filter.source, onchange: choose("source") });

export function periodPicker() {
  const months = new Set(monthsWithTrades(state.trades));
  if (filter.period.includes("-")) months.add(filter.period);
  return select([
    ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["month", "This month"], ["year", "This year"], ["all", "All time"],
    ...[...months].sort().reverse().map((value) => [value, month(value)]),
  ], { id: "period", "aria-label": "Date range", value: filter.period, onchange: choose("period") }, "calendar");
}
