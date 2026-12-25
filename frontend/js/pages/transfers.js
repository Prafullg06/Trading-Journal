import { api } from "../api.js";
import { busy, button, confirmAction, download, field, h, toast } from "../dom.js";
import { count } from "../format.js";
import { readTradeFile, TEMPLATE } from "../csv.js";
import { now, reload, state } from "../state.js";
import { saveCsv } from "./journal.js";
import { card } from "./parts.js";

async function importFile(file) {
  const text = await file.text();
  let path = "/import/trades", data, headings = 0;
  if (file.name.toLowerCase().endsWith(".json")) {
    let backup;
    try { backup = JSON.parse(text); } catch { throw new Error("This isn't a journal backup file."); }
    if (!Array.isArray(backup?.trades)) throw new Error("This isn't a journal backup file.");
    data = { trades: backup.trades, strategies: backup.strategies || [] };
  } else {
    const { kind, rows } = readTradeFile(text);
    if (kind === "fills") path = "/import/fills";
    data = { [kind]: rows };
    headings = 1; // Count rows the way a spreadsheet does
  }
  const answer = await api("POST", path, data);
  await reload();
  toast(`${count(answer.imported, "new trade")} added${answer.already_there ? `, ${answer.already_there} already there` : ""}`);
  if (answer.problem_count) {
    document.getElementById("import-problems")?.replaceChildren(
      h("p", {}, `${count(answer.problem_count, "row was", "rows were")} skipped:`),
      h("ul", {}, answer.problems.map((item) => h("li", {}, `Row ${item.row + headings}: ${item.problem}`))));
  }
}

const saveBackup = (event) => busy(event.currentTarget, async () => {
  download(`journal-backup-${now()}.json`, JSON.stringify(await api("GET", "/export"), null, 2), "application/json");
});

export function transfers() {
  const total = state.own.trades.length;
  const problems = h("div", { id: "import-problems", class: "problems", role: "status" });
  const file = h("input", { type: "file", id: "import-file", accept: ".csv,.json", onchange: () => {
    const [chosen] = file.files;
    problems.replaceChildren();
    if (chosen) busy(file, () => importFile(chosen)).then(() => { file.value = ""; });
  } });
  return [
    h("div", { class: "pair" },
      h("section", { class: "card padded stack" }, h("h2", {}, "Import trades"),
        h("p", {}, "Choose a CSV file with trades, a Delta fills CSV or a JSON backup. Trades go into My journal. Importing the same file twice adds nothing."),
        field("CSV or JSON file", file), problems,
        button("Download CSV template", { onclick: () => download("trades-template.csv", TEMPLATE, "text/csv") })),
      h("section", { class: "card padded stack" }, h("h2", {}, `My journal · ${count(total, "trade")}`),
        h("p", {}, "Back up your trades, notes, reviews and strategies. The sample trades and your API key are left out."),
        button("Download JSON backup", { class: "primary", disabled: !total && !state.own.strategies.length, onclick: saveBackup }),
        button("Export CSV", { disabled: !total, onclick: () => saveCsv(state.own.trades) }))),
    card("Storage", h("p", {}, "Your trades are saved in your account in this site's database. Changing the currency only changes the symbol, not the values."),
      h("div", { class: "actions" }, button("Delete all my trades", { class: "danger left", disabled: !total, onclick: () => confirmAction({
        title: "Delete all trades?", text: `All ${count(total, "trade")} in My journal will be deleted. Your strategies and settings stay. Download a backup first: this can't be undone.`, action: "Delete all trades",
        run: async () => { const { deleted } = await api("DELETE", "/trades"); toast(`${count(deleted, "trade")} deleted`); await reload(); },
      }) }))),
  ];
}
