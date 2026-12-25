// Charts drawn as SVG at their real size, so text stays sharp and readable on a phone.
import { h, svg } from "./dom.js";
import { addDays } from "./stats.js";

const TOP = 14, BOTTOM = 31, RIGHT = 14;
let fills = 0; // Each gradient needs its own id

function fade(strength) {
  const id = `fade-${++fills}`;
  return [`url(#${id})`, svg("defs", {}, svg("linearGradient", { id, x1: 0, x2: 0, y1: 0, y2: 1 },
    svg("stop", { "stop-color": "currentColor", "stop-opacity": strength }), svg("stop", { offset: 1, "stop-color": "currentColor", "stop-opacity": 0.012 })))];
}

/** The small line on a number card. The number itself says what matters, so it has no axis. */
export function spark(values) {
  const high = Math.max(...values), low = Math.min(...values);
  if (values.length < 2 || high === low) return null;
  const points = values.map((value, index) => `${(index * 100) / (values.length - 1)},${34 - ((value - low) * 30) / (high - low)}`).join(" ");
  const [paint, defs] = fade(0.27);
  return svg("svg", { class: "spark", viewBox: "0 0 100 40", preserveAspectRatio: "none", "aria-hidden": "true" }, defs,
    svg("polygon", { points: `0,40 ${points} 100,40`, fill: paint }),
    svg("polyline", { points, fill: "none", stroke: "currentColor", "stroke-width": 2, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }));
}

function niceTicks(low, high, wanted = 4) {
  if (low === high) high = low + 1;
  const rough = (high - low) / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough);
  const ticks = [];
  for (let tick = Math.floor(low / step) * step; tick < high + step * 0.999; tick += step) ticks.push(Math.round(tick / step) * step);
  return ticks;
}

/** Fills its card and redraws when the space changes. draw(width, height) returns the marks and what to do as the pointer moves. */
function drawing({ label, draw, table }) {
  const tip = h("div", { class: "tip", hidden: true });
  const plot = h("div", { class: "plot" });
  let size = "";
  new ResizeObserver(() => {
    const width = plot.clientWidth, height = plot.clientHeight;
    if (!width || !height || size === `${width} ${height}`) return;
    size = `${width} ${height}`;
    const { marks, points, select } = draw(width, height);
    const surface = svg("svg", { width, height, role: "img", "aria-label": `${label}. Use the arrow keys to read each value.`, tabindex: "0" }, marks);
    let current = -1;
    const show = (index) => {
      current = Math.max(0, Math.min(points.length - 1, index));
      const point = points[current];
      select(current);
      tip.replaceChildren(point.title, h("b", {}, point.value), point.detail ? h("div", {}, point.detail) : "");
      tip.hidden = false;
      tip.style.left = `${Math.max(0, Math.min(width - tip.offsetWidth, point.x - tip.offsetWidth / 2))}px`;
      tip.style.top = `${point.y - tip.offsetHeight - 14 < 0 ? point.y + 14 : point.y - tip.offsetHeight - 14}px`;
    };
    const hide = () => { tip.hidden = true; current = -1; select(-1); };
    surface.addEventListener("pointermove", (event) => {
      const x = event.clientX - surface.getBoundingClientRect().left;
      show(points.reduce((best, point, index) => (Math.abs(point.x - x) < Math.abs(points[best].x - x) ? index : best), 0));
    });
    surface.addEventListener("pointerleave", hide);
    surface.addEventListener("blur", hide);
    surface.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      show(current < 0 ? (step > 0 ? 0 : points.length - 1) : current + step);
    });
    plot.replaceChildren(surface, tip);
  }).observe(plot);
  return h("div", { class: "drawing" }, plot, table);
}

const dataTable = (heads, rows) =>
  h("details", { class: "data" }, h("summary", {}, "Show as table"),
    h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, heads.map((head) => h("th", {}, head)))),
      h("tbody", {}, rows.map((row) => h("tr", {}, row.map((cell) => h("td", {}, cell))))))));

const grid = (ticks, y, left, right, format) => ticks.map((tick) => [
  svg("line", { x1: left, x2: right, y1: y(tick), y2: y(tick), class: tick === 0 ? "axis" : "grid" }),
  svg("text", { x: left - 10, y: y(tick) + 4, "text-anchor": "end" }, format(tick)),
]);
const axisWidth = (ticks, format) => Math.max(...ticks.map((tick) => format(tick).length)) * 6.3 + 14;

/** items: [{ date, total, change }], one for each day with a closed trade. The line starts at zero the day before. */
export function lineChart({ label, items: days, axis, value, dateLabel }) {
  const items = [{ date: addDays(days[0].date, -1), total: 0, change: null }, ...days];
  return drawing({
    label,
    draw(width, height) {
      const totals = items.map((item) => item.total);
      const ticks = niceTicks(Math.min(0, ...totals), Math.max(0, ...totals));
      const left = axisWidth(ticks, axis), right = width - RIGHT, floor = height - BOTTOM;
      const y = (n) => floor - ((n - ticks[0]) / (ticks.at(-1) - ticks[0])) * (floor - TOP);
      const span = (Date.parse(items.at(-1).date) - Date.parse(items[0].date)) / 86400000;
      const x = (date) => left + ((Date.parse(date) - Date.parse(items[0].date)) / 86400000 / span) * (right - left);
      const points = items.map((item) => ({
        x: x(item.date), y: y(item.total), value: value(item.total), title: dateLabel(item.date),
        detail: item.change === null ? "" : `${value(item.change)} that day`,
      }));
      const line = points.map((p, index) => `${index ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
      const end = points.at(-1);
      const ring = svg("circle", { r: 5 });
      const cursor = svg("g", { class: "cursor", visibility: "hidden" }, svg("line", { y1: TOP, y2: floor }), ring);
      const steps = Math.max(1, Math.min(span, Math.floor((right - left) / 88)));
      const labels = [...new Set(Array.from({ length: steps + 1 }, (_, index) => addDays(items[0].date, Math.round((index * span) / steps))))];
      const [paint, defs] = fade(0.28);
      return {
        points,
        select(index) {
          cursor.setAttribute("visibility", index < 0 ? "hidden" : "visible");
          if (index < 0) return;
          cursor.setAttribute("transform", `translate(${points[index].x} 0)`);
          ring.setAttribute("cy", points[index].y);
        },
        marks: [
          grid(ticks, y, left, right, axis),
          svg("g", { class: `trend ${end.y > y(0) ? "loss" : ""}` }, defs,
            svg("path", { d: `${line}V${y(0)}H${left}Z`, fill: paint }), svg("path", { d: line, class: "line" }),
            svg("circle", { cx: end.x, cy: end.y, r: 9, class: "halo" }), svg("circle", { cx: end.x, cy: end.y, r: 4, class: "dot" })),
          labels.map((date, index) => svg("text", {
            x: x(date), y: height - 4, "text-anchor": index === 0 ? "start" : index === labels.length - 1 ? "end" : "middle",
          }, dateLabel(date))),
          cursor,
        ],
      };
    },
  });
}

const column = (x, width, from, to) => {
  const radius = Math.min(3, width / 2, Math.abs(to - from));
  const turn = to < from ? radius : -radius;
  return `M${x} ${from}V${to + turn}Q${x} ${to} ${x + radius} ${to}H${x + width - radius}Q${x + width} ${to} ${x + width} ${to + turn}V${from}Z`;
};

/** items: [{ label, short, amount, tone, detail }]. tone colours a column. heads adds a table under the chart. */
export function columnChart({ label, items, axis, value, heads }) {
  return drawing({
    label,
    table: heads && dataTable(heads, items.map((item) => [item.label, value(item.amount), item.detail].slice(0, heads.length))),
    draw(width, height) {
      const amounts = items.map((item) => item.amount);
      const ticks = niceTicks(Math.min(0, ...amounts), Math.max(0, ...amounts), 4);
      const left = axisWidth(ticks, axis), right = width - RIGHT, floor = height - BOTTOM;
      const y = (n) => floor - ((n - ticks[0]) / (ticks.at(-1) - ticks[0])) * (floor - TOP);
      const slot = (right - left) / items.length;
      const thick = Math.max(2, Math.min(34, slot * 0.68));
      const middle = (index) => left + slot * (index + 0.5);
      const every = Math.ceil((Math.max(...items.map((item) => (item.short || item.label).length)) * 6.3 + 10) / slot);
      const bars = items.map((item, index) =>
        item.amount ? svg("path", { d: column(middle(index) - thick / 2, thick, y(0), y(item.amount)), class: `bar ${item.tone}` }) : null);
      return {
        points: items.map((item, index) => ({
          x: middle(index), y: Math.min(y(0), y(item.amount)), value: value(item.amount), title: item.label, detail: item.detail,
        })),
        select: (chosen) => bars.forEach((bar, index) => bar?.classList.toggle("faded", chosen >= 0 && index !== chosen)),
        marks: [
          grid(ticks, y, left, right, axis), bars,
          items.map((item, index) => (index % every ? null : svg("text", { x: middle(index), y: height - 4, "text-anchor": "middle" }, item.short || item.label))),
        ],
      };
    },
  });
}
