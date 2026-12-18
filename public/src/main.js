import { html, render } from "./vendor/preact-htm.js";
import { App } from "./views/shell.js";

render(html`<${App}/>`, document.getElementById("app"));
