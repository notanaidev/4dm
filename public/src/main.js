import { html, render } from "./vendor/preact-htm.js";
import { store } from "./store.js";
import { App } from "./views/shell.js";

try {
  store.restore();
} catch (e) {
  console.error(e); // a damaged save shouldn't stop the app from opening
}
render(html`<${App}/>`, document.getElementById("app"));
