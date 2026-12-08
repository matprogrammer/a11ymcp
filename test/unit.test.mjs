// Tests sin navegador: cálculos de contraste, puntaje, idioma y catálogo de reglas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { contrastRatio, nearestPassing, parseColor, toHex } from "../dist/contrast.js";
import { failsThreshold, score } from "../dist/report.js";
import { resolveLang } from "../dist/i18n.js";
import { RULES } from "../dist/rules.js";

test("parseColor acepta hex, rgb, hsl y nombres", () => {
  assert.deepEqual(parseColor("#fff"), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor("#00000080").a.toFixed(2), "0.50");
  assert.equal(toHex(parseColor("rgb(26 86 219)")), "#1a56db");
  assert.equal(toHex(parseColor("rgba(26, 86, 219, 0.5)")), "#1a56db");
  assert.equal(toHex(parseColor("hsl(0 100% 50%)")), "#ff0000");
  assert.equal(toHex(parseColor("navy")), "#000080");
  assert.throws(() => parseColor("nope"));
});

test("contrastRatio coincide con los valores de referencia de WCAG", () => {
  assert.equal(contrastRatio(parseColor("#000"), parseColor("#fff")).toFixed(1), "21.0");
  assert.equal(contrastRatio(parseColor("#fff"), parseColor("#fff")).toFixed(1), "1.0");
  // #767676 es el gris más claro que cumple 4.5:1 sobre blanco.
  assert.ok(contrastRatio(parseColor("#767676"), parseColor("#fff")) >= 4.5);
  assert.ok(contrastRatio(parseColor("#777777"), parseColor("#fff")) < 4.5);
});

test("nearestPassing sugiere un color que realmente cumple", () => {
  const bg = parseColor("#ffffff");
  const fix = nearestPassing(parseColor("#aaaaaa"), bg, 4.5);
  assert.ok(fix);
  assert.ok(contrastRatio(parseColor(fix.hex), bg) >= 4.5);
});

test("score y umbral de CI", () => {
  assert.equal(score([]), 100);
  const f = [{ id: "x", severity: "serious", title: "", fix: "" }];
  assert.ok(score(f) < 100);
  assert.equal(failsThreshold(f, "critical"), false);
  assert.equal(failsThreshold(f, "serious"), true);
  assert.equal(failsThreshold(f, "minor"), true);
  assert.equal(failsThreshold(f, "none"), false);
});

test("resolveLang respeta el parámetro y A11YMCP_LANG", () => {
  assert.equal(resolveLang("es"), "es");
  assert.equal(resolveLang("en"), "en");
  process.env.A11YMCP_LANG = "es";
  assert.equal(resolveLang(undefined), "es");
  process.env.A11YMCP_LANG = "en";
  assert.equal(resolveLang(undefined), "en");
  delete process.env.A11YMCP_LANG;
});

test("cada regla tiene texto completo en ambos idiomas", () => {
  for (const [id, e] of Object.entries(RULES)) {
    for (const lang of ["es", "en"]) {
      for (const k of ["impact", "who", "fix"]) assert.ok(e[lang][k]?.length > 5, `${id}.${lang}.${k}`);
    }
  }
  assert.ok(Object.keys(RULES).length >= 80);
});
