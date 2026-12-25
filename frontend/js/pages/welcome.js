import { api } from "../api.js";
import { busy, button, field, h, svg } from "../dom.js";

/** Sign in or create an account. onDone runs once the person is signed in. */
export function welcome(onDone, isNew = false) {
  const root = h("main", { class: "welcome" });
  const draw = () => {
    const submit = button(isNew ? "Create account" : "Sign in", { type: "submit", class: "primary" });
    const problem = h("p", { class: "error", role: "alert" });
    const input = (name, props) => h("input", { name, id: `account-${name}`, required: true, ...props });
    const form = h("form", { onsubmit: (event) => {
      event.preventDefault();
      problem.textContent = "";
      busy(submit, async () => {
        const data = { ...Object.fromEntries(new FormData(form)), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
        try {
          await api("POST", isNew ? "/auth/register" : "/auth/login", data);
        } catch (error) {
          problem.textContent = error.message;
          return;
        }
        await onDone();
      });
    } },
    isNew && field("Name", input("name", { autocomplete: "name", maxlength: 80 })),
    field("Email", input("email", { type: "email", autocomplete: "email", maxlength: 190 })),
    field("Password", input("password", { type: "password", autocomplete: isNew ? "new-password" : "current-password", minlength: isNew ? 8 : null }), isNew && "At least 8 characters"),
    problem, submit);
    root.replaceChildren(
      svg("svg", { class: "backdrop", viewBox: "0 0 1200 600", preserveAspectRatio: "none", "aria-hidden": "true" },
        svg("path", { fill: "currentColor", opacity: 0.1, d: "M0 520C90 500 130 540 210 490S330 380 400 410 520 480 600 400 720 230 800 270 930 330 1000 230 1130 90 1200 60V600H0Z" }),
        svg("path", { class: "line", "vector-effect": "non-scaling-stroke", d: "M0 520C90 500 130 540 210 490S330 380 400 410 520 480 600 400 720 230 800 270 930 330 1000 230 1130 90 1200 60" })),
      h("div", { class: "card" },
        h("div", { class: "brand" }, h("img", { src: "icon.svg", alt: "", width: 32, height: 32 }), "Delta", h("span", {}, "Journal")),
        h("h1", {}, isNew ? "Create your journal" : "Welcome back"),
        form,
        h("p", {}, isNew ? "Already have an account? " : "New here? ",
          h("button", { type: "button", class: "link", onclick: () => { isNew = !isNew; draw(); } }, isNew ? "Sign in" : "Create an account"))));
  };
  draw();
  return root;
}
