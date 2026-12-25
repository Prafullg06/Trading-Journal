// Turns numbers and dates into text.

const SYMBOLS = { USD: "$", INR: "₹", EUR: "€", GBP: "£" };
export const CURRENCIES = Object.entries(SYMBOLS);
let currency = "USD";
export const setCurrency = (code) => { currency = code; };

const formats = new Map();
function number(value, options = {}) {
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const key = JSON.stringify([locale, options]);
  if (!formats.has(key)) formats.set(key, new Intl.NumberFormat(locale, options));
  return formats.get(key).format(value).replace("-", "−");
}
const noMinusZero = (value) => (Math.abs(value) < 0.005 ? 0 : value);
const signed = (value, plus, text) => `${value < 0 ? "−" : plus && value > 0 ? "+" : ""}${text}`;
const cents = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

function amount(value, plus) {
  if (value === null) return "–";
  const shown = noMinusZero(value);
  return signed(shown, plus, SYMBOLS[currency] + number(Math.abs(shown), cents));
}
function short(value, plus, digits) {
  const size = Math.abs(value);
  const [unit, letter] = size >= 999500 ? [1e6, "M"] : size >= 1000 ? [1000, "k"] : [1, ""];
  const text = number(size / unit, { maximumFractionDigits: letter ? digits : size < 10 ? 2 : 0 });
  return signed(value, plus, SYMBOLS[currency] + text + letter);
}
export const money = (value) => amount(value, false);
export const gain = (value) => amount(value, true);
export const shortMoney = (value) => short(value, false, 2);
export const shortGain = (value) => short(noMinusZero(value), true, 1);
export const percent = (value) => (value === null ? "–" : `${number(value * 100, { maximumFractionDigits: 1 })}%`);
export const ratio = (value) => (value === null ? "–" : value.toFixed(2));
export const multiple = (value) => (value === null ? "–" : `${number(noMinusZero(value), { signDisplay: "exceptZero", minimumFractionDigits: 1, maximumFractionDigits: 1 })}R`);
export const quantity = (value) => (value === null ? "–" : number(value, { maximumFractionDigits: 8 }));
export const price = (value) => (value === null ? "–" : number(value, { minimumFractionDigits: 2, maximumFractionDigits: 8 }));
export const count = (value, one, many = `${one}s`) => `${number(value)} ${value === 1 ? one : many}`;
export const tone = (value) => (value > 0 ? "gain" : value < 0 ? "loss" : "flat");

// Journal times have no zone. Reading and writing them as UTC keeps them exactly as saved.
const date = (text, options) => // text starts with "YYYY-MM-DD"
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(`${text.slice(0, 10)}T00:00:00Z`));
export const day = (text) => date(text, { day: "numeric", month: "short", year: "numeric" });
export const shortDay = (text) => date(text, { day: "numeric", month: "short" });
export const longDay = (text) => date(text, { day: "numeric", month: "long", year: "numeric" });
export const month = (text) => date(`${text.slice(0, 7)}-01`, { month: "short", year: "numeric" });
export const time = (text) => text.slice(11, 16);

export const today = (timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function duration(trade) {
  const minutes = Math.round((new Date(`${trade.exit_time.replace(" ", "T")}Z`) - new Date(`${trade.entry_time.replace(" ", "T")}Z`)) / 60000);
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60);
  if (days) return `${days}d ${hours}h`;
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}
