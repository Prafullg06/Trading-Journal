import { api } from "../api.js";
import { busy, button, confirmAction, field, h, select, toast } from "../dom.js";
import { count } from "../format.js";
import { redraw, reload, setUser, state } from "../state.js";
import { tradeTable } from "../trades.js";
import { breakdownCard, nothing, tableCard } from "./parts.js";

const REGIONS = [
  ["https://api.india.delta.exchange", "India"], ["https://api.delta.exchange", "Global"],
  ["https://cdn-ind.testnet.deltaex.org", "India testnet"], ["https://testnet-api.delta.exchange", "Global testnet"],
];

const sync = (event) => {
  const control = event.currentTarget;
  busy(control, async () => {
    control.classList.add("working");
    try {
      const { imported } = await api("POST", "/sync");
      await reload();
      toast(imported ? `${count(imported, "new trade")} from Delta Exchange` : "No new trades on Delta Exchange");
    } finally {
      control.classList.remove("working");
    }
  });
};
const disconnect = () => confirmAction({
  title: "Remove the API key?", text: "The saved key will be deleted. Trades you already synced stay.", action: "Remove key",
  run: async () => { setUser((await api("DELETE", "/delta")).user); redraw(); },
});

export function delta() {
  const { delta: saved, timezone } = state.user;
  const input = (name, props) => h("input", { name, id: `delta-${name}`, required: true, maxlength: 200, autocomplete: "off", spellcheck: "false", ...props });
  const save = button(saved.connected ? "Replace connection" : "Save connection", { type: "submit", class: "primary" });
  const form = h("form", { class: "card padded stack", onsubmit: (event) => {
    event.preventDefault();
    busy(save, async () => {
      setUser((await api("PUT", "/delta", Object.fromEntries(new FormData(form)))).user);
      toast("Delta Exchange connected");
      redraw();
    });
  } },
  h("h2", {}, "Delta connection"),
  h("p", {}, "Use an API key that can only read, not trade. The key is checked with Delta, stored encrypted and left out of exports."),
  field("Region", select(REGIONS, { name: "url", id: "delta-url", value: saved.url })),
  field("API key", input("key")), field("API secret", input("secret", { type: "password" })), save);

  const synced = state.own.trades.filter((trade) => trade.source === "delta");
  const last = saved.last_sync_at && new Date(saved.last_sync_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: timezone });
  return [
    h("div", { class: "pair" }, form,
      h("section", { class: "card padded stack" }, h("h2", {}, saved.connected ? "Connected" : "Not connected"),
        saved.connected && h("p", {}, `${saved.key_ending ? `Key ending in ${saved.key_ending}. ` : ""}${last ? `Last synced ${last}.` : "Not synced yet."}`),
        h("p", {}, "A sync pairs your fills into completed trades and adds them to My journal. Trades that are already there are skipped."),
        button("Sync trades", { disabled: !saved.connected, onclick: sync }, "sync"),
        saved.connected && button("Remove API key", { class: "danger", onclick: disconnect })),
      synced.length ? [
        breakdownCard("Delta · Entry hour", synced, (trade) => [`${trade.entry_time.slice(11, 13)}:00`]),
        breakdownCard("Delta · Entry session", synced, (trade) => [trade.session])] : null),
    tableCard("Synced trades", !synced.length ? nothing("Trades from Delta Exchange will appear here.")
      : state.sample ? nothing(`${count(synced.length, "synced trade")} in My journal. Switch to it in the menu to see them.`) : tradeTable(synced, { details: true, rows: 10 })),
  ];
}
