// Tests de punta a punta: levantan el servidor como lo haría Claude Code o Cursor
// (un proceso hijo por stdio) y llaman a las tools sobre los ejemplos.
// Los ejemplos "-ok" tienen que dar 0 problemas: así detectamos falsos positivos.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ex = (f) => pathToFileURL(path.resolve("examples", f)).href;
let client;

before(async () => {
  client = new Client({ name: "e2e", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: { ...process.env, A11YMCP_LANG: "en" } }));
});
after(() => client?.close());

/** Llama a una tool en formato JSON y devuelve el objeto. */
async function call(name, args) {
  const res = await client.callTool({ name, arguments: { format: "json", ...args } });
  assert.ok(!res.isError, res.content?.[0]?.text);
  return JSON.parse(res.content[0].text);
}
const ids = (r) => r.findings.map((f) => f.id);

describe("protocolo", () => {
  test("lista tools, prompts y resources", async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      ["audit_page", "audit_site", "check_contrast", "check_flow", "check_palette", "check_visual", "keyboard_walk", "screen_reader_transcript"],
    );
    for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
    const { prompts } = await client.listPrompts();
    assert.deepEqual(prompts.map((p) => p.name).sort(), ["a11y-fix", "a11y-review"]);
    const { resources } = await client.listResources();
    assert.deepEqual(resources.map((r) => r.uri).sort(), ["a11y://checklist", "a11y://rules"]);
    const rules = await client.readResource({ uri: "a11y://rules" });
    assert.match(rules.contents[0].text, /image-alt/);
  });

  test("error amigable si el servidor no está corriendo", async () => {
    const res = await client.callTool({ name: "audit_page", arguments: { url: "http://127.0.0.1:59173", lang: "en" } });
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /dev server running/);
  });
});

describe("checkout", () => {
  test("audit_page detecta los errores típicos", async () => {
    const r = await call("audit_page", { url: ex("checkout-roto.html") });
    for (const id of ["image-alt", "button-name", "color-contrast", "html-has-lang", "document-title"]) assert.ok(ids(r).includes(id), id);
    assert.ok(r.score < 50);
  });
  test("keyboard_walk detecta el div clickeable y el foco invisible", async () => {
    const r = await call("keyboard_walk", { url: ex("checkout-roto.html") });
    for (const id of ["keyboard/unreachable", "keyboard/focus-not-visible", "keyboard/escape-dialog"]) assert.ok(ids(r).includes(id), id);
  });
  test("screen_reader_transcript detecta controles sin nombre y links vagos", async () => {
    const r = await call("screen_reader_transcript", { url: ex("checkout-roto.html"), mode: "speech" });
    for (const id of ["sr/unnamed-control", "sr/vague-links", "sr/no-lang"]) assert.ok(ids(r).includes(id), id);
    assert.ok(r.transcript.length > 5);
  });
  for (const tool of ["audit_page", "keyboard_walk", "screen_reader_transcript", "check_visual"]) {
    test(`${tool}: la versión corregida da 0 problemas`, async () => {
      const r = await call(tool, { url: ex("checkout-ok.html") });
      assert.deepEqual(ids(r), []);
    });
  }
  test("audit_page con screenshot devuelve una imagen", async () => {
    const res = await client.callTool({ name: "audit_page", arguments: { url: ex("checkout-roto.html"), screenshot: true } });
    assert.ok(res.content.some((c) => c.type === "image" && c.data.length > 1000));
  });
  test("acepta HTML en línea y acciones previas", async () => {
    const html = `<html lang="en"><title>t</title><main><h1>x</h1><button id="b" onclick="document.getElementById('m').hidden=false">Open</button>
      <div id="m" hidden><img src="a.png"></div></main></html>`;
    const sin = await call("audit_page", { html });
    assert.ok(!ids(sin).includes("image-alt"));
    const con = await call("audit_page", { html, actions: [{ action: "click", selector: "#b" }] });
    assert.ok(ids(con).includes("image-alt"));
  });
});

describe("flujos y chequeos visuales", () => {
  const steps = [
    { action: "click", selector: "#add" },
    { action: "click", selector: "#open-cart" },
    { action: "click", selector: "#close-cart" },
    { action: "click", selector: "#checkout button[type=submit]" },
  ];
  test("check_flow detecta manejo de foco y anuncios", async () => {
    const r = await call("check_flow", { url: ex("flow-roto.html"), steps });
    for (const id of ["flow/unannounced-message", "flow/dialog-focus-not-moved", "flow/focus-lost-on-close", "flow/error-not-associated"]) assert.ok(ids(r).includes(id), id);
  });
  test("check_flow detecta un paso que no se puede hacer con teclado", async () => {
    const r = await call("check_flow", { url: ex("checkout-roto.html"), steps: [{ action: "click", selector: ".btn-falso" }] });
    assert.ok(ids(r).includes("flow/not-keyboard-operable"));
  });
  test("check_flow: la versión corregida da 0 problemas", async () => {
    const r = await call("check_flow", { url: ex("flow-ok.html"), steps });
    assert.deepEqual(ids(r), []);
  });
  test("check_visual detecta reflow, espaciado y movimiento", async () => {
    const r = await call("check_visual", { url: ex("flow-roto.html") });
    for (const id of ["visual/reflow-horizontal-scroll", "visual/text-spacing-clipped", "visual/ignores-reduced-motion"]) assert.ok(ids(r).includes(id), id);
  });
  test("keyboard_walk detecta foco tapado por un banner fijo", async () => {
    const r = await call("keyboard_walk", { url: ex("flow-roto.html") });
    assert.ok(ids(r).includes("keyboard/focus-obscured"));
  });
  for (const tool of ["check_visual", "keyboard_walk"]) {
    test(`${tool}: flow-ok da 0 problemas`, async () => {
      const r = await call(tool, { url: ex("flow-ok.html") });
      assert.deepEqual(ids(r), []);
    });
  }
});

describe("sitio y colores", () => {
  test("audit_site agrega varias páginas", async () => {
    const r = await call("audit_site", { urls: [ex("checkout-roto.html"), ex("checkout-ok.html")] });
    assert.equal(r.pages.length, 2);
    assert.ok(r.averageScore > 0 && r.averageScore < 100);
  });
  test("check_contrast sugiere un color que cumple", async () => {
    const r = await call("check_contrast", { foreground: "#aaaaaa" });
    assert.equal(r.aa, false);
    assert.ok(r.suggestions.length > 0);
  });
  test("check_palette arma la matriz", async () => {
    const r = await call("check_palette", { colors: { black: "#000", white: "#fff", gray: "#999" } });
    assert.equal(r.pairs.length, 6);
    assert.ok(r.pairs.some((p) => p.foreground === "black" && p.background === "white" && p.level === "AAA"));
  });
});

describe("CLI", () => {
  const cli = (...args) => spawnSync("node", ["dist/index.js", ...args], { encoding: "utf8" });
  test("exit 1 si hay problemas graves, 0 si no", () => {
    assert.equal(cli("audit", "examples/checkout-roto.html").status, 1);
    assert.equal(cli("audit", "examples/checkout-ok.html").status, 0);
  });
  test("--json produce JSON válido", () => {
    const r = cli("contrast", "#777", "#fff", "--json", "--fail-on", "none");
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).tool, "check_contrast");
  });
  test("comando desconocido → exit 2", () => {
    assert.equal(cli("nope").status, 2);
  });
});
