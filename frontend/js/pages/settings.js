import { api } from "../api.js";
import { busy, button, confirmAction, field, h, select, toast } from "../dom.js";
import { CURRENCIES } from "../format.js";
import { forgetChoices, redraw, setUser, state } from "../state.js";

const signOut = async () => {
  await api("POST", "/auth/logout").catch(() => {});
  forgetChoices();
  location.hash = "";
  location.reload();
};

/** Saves some of the settings and keeps the others as they are. */
export async function saveSettings(changes) {
  const { name, currency, timezone, account_size, risk_pct } = state.user;
  setUser((await api("PUT", "/settings", { name, currency, timezone, account_size, risk_pct, ...changes })).user);
  redraw();
}

/** A card whose fields go to run(data). */
function formCard(title, text, fields, label, run) {
  const save = button(label, { type: "submit", class: "primary" });
  const form = h("form", { class: "card padded stack", onsubmit: (event) => {
    event.preventDefault();
    busy(save, () => run(Object.fromEntries(new FormData(form)), form));
  } }, h("h2", {}, title), h("p", {}, text), fields, save);
  return form;
}

export function settings() {
  const { user } = state;
  const zones = [...new Set([user.timezone, "UTC", ...Intl.supportedValuesOf("timeZone")])].map((zone) => [zone, zone.replaceAll("_", " ")]);
  const input = (name, props) => h("input", { name, id: `setting-${name}`, ...props });
  const password = (name, autocomplete) => input(name, { type: "password", autocomplete, required: true, minlength: autocomplete === "new-password" ? 8 : null });
  const save = async (data) => { await saveSettings(data); toast("Settings saved"); };

  return h("div", { class: "pair" },
    formCard("Your details", `Signed in as ${user.email}.`, [
      field("Name", input("name", { required: true, maxlength: 80, autocomplete: "name", value: user.name })),
      field("Time zone", select(zones, { name: "timezone", id: "setting-timezone", value: user.timezone }), "Used for trades you sync from now on."),
      field("Currency", select(CURRENCIES.map(([code, symbol]) => [code, `${symbol} ${code}`]), { name: "currency", id: "setting-currency", value: user.currency }),
        "Only changes the symbol. Delta Exchange reports results in US dollars."),
    ], "Save details", save),
    formCard("Risk limit", "The most you want to lose on one trade. Strategies & risk lists the trades above it.", [
      field("Account size", input("account_size", { type: "number", min: 0, step: "any", inputmode: "decimal", value: user.account_size ?? "" })),
      field("Risk per trade, %", input("risk_pct", { type: "number", min: 0, max: 100, step: "any", inputmode: "decimal", value: user.risk_pct ?? "" })),
    ], "Save limit", save),
    formCard("Password", "Changing it signs you out on every other device.", [
      field("Current password", password("current", "current-password")),
      field("New password", password("new", "new-password"), "At least 8 characters"),
    ], "Change password", async (data, form) => { await api("PUT", "/auth/password", data); form.reset(); toast("Password changed"); }),
    h("section", { class: "card padded stack" }, h("h2", {}, "Account"),
      h("p", {}, "Deleting your account also deletes your trades, strategies and saved API key."),
      button("Sign out", { onclick: signOut }),
      button("Delete account", { class: "danger", onclick: () => {
        const check = password("confirm", "current-password");
        confirmAction({
          title: "Delete your account?", text: "Your account, trades, strategies and saved API key will all be deleted. This can't be undone.", action: "Delete account", extra: field("Your password", check),
          run: async () => { await api("DELETE", "/auth/account", { password: check.value }); forgetChoices(); location.reload(); },
        });
      } })));
}
