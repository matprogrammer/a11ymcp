import { z } from "zod";
import type { Page } from "playwright";
import { describeTarget, formatShape, targetShape, VIEWPORTS, withPage } from "../browser.js";
import { plural, resolveLang, tr, type Lang } from "../i18n.js";
import { renderFindings, scoreLine, sortFindings, type Finding, type ToolResult } from "../report.js";
import { defineTool } from "../tool.js";

const CHECKS = ["reflow", "text_spacing", "motion"] as const;

export const checkVisual = defineTool({
  name: "check_visual",
  title: "Zoom, reflow, text spacing and motion",
  description:
    "Checks visual adaptability that axe-core doesn't test: (1) reflow — at 320px wide (= 400% zoom) content " +
    "must not need horizontal scrolling or get cut off (WCAG 1.4.10); (2) text spacing — with increased line, " +
    "letter and word spacing text must not be clipped (1.4.12); (3) motion — infinite or long animations, " +
    "animations that ignore prefers-reduced-motion, and autoplaying media with sound (2.2.2, 2.3.3, 1.4.2). " +
    "Use it on layouts, cards, buttons with fixed heights, carousels and hero sections.",
  shape: {
    ...targetShape,
    checks: z
      .array(z.enum(CHECKS))
      .default([...CHECKS])
      .describe("Which checks to run. Defaults to all."),
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    const findings = await withPage(args, async (page) => {
      await installHelpers(page);
      const f: Finding[] = [];
      // Orden: movimiento (estado inicial) → espaciado (viewport original) → reflow (cambia el viewport).
      if (args.checks.includes("motion")) f.push(...(await motion(page, lang)));
      if (args.checks.includes("text_spacing")) f.push(...(await textSpacing(page, lang)));
      if (args.checks.includes("reflow")) f.push(...(await reflow(page, lang, VIEWPORTS[args.viewport].height)));
      return f;
    });
    const where = describeTarget(args);
    const sorted = sortFindings(findings);
    const out = [`# ${tr(lang, "Chequeos visuales", "Visual checks")}: ${where}`, ""];
    out.push(`${tr(lang, "Chequeos", "Checks")}: ${args.checks.join(", ")}`, "");
    if (!sorted.length) out.push(tr(lang, "✅ No encontré problemas de reflow, espaciado de texto ni movimiento.", "✅ No reflow, text spacing or motion problems found."));
    else out.push(scoreLine(sorted, lang), "", renderFindings(sorted, lang, { maxNodes: 8 }));
    return { tool: "check_visual", target: where, lang, findings: sorted, markdown: out.join("\n"), data: { checks: args.checks } };
  },
});

/**
 * Helper que se instala en la página una vez y usan todos los evaluate.
 * Se instala con page.evaluate(string), que va por CDP y funciona aunque la página tenga CSP estricta.
 */
const SELECTOR_OF_SRC = `window.__a11yMcpSel = (el) => {
  if (el.id) return "#" + CSS.escape(el.id);
  const parts = [];
  let cur = el;
  while (cur && cur !== document.body && parts.length < 4) {
    if (cur.id) { parts.unshift("#" + CSS.escape(cur.id)); break; }
    const tag = cur.tagName.toLowerCase();
    const cls = [...cur.classList].filter((c) => /^[a-zA-Z][\\w-]*$/.test(c)).slice(0, 2).map((c) => "." + c).join("");
    parts.unshift(tag + cls);
    cur = cur.parentElement;
  }
  return parts.join(" > ");
}`;
const installHelpers = (page: Page) => page.evaluate(SELECTOR_OF_SRC);
type W = Window & { __a11yMcpSel: (el: Element) => string };

async function reflow(page: Page, lang: Lang, height: number): Promise<Finding[]> {
  await page.setViewportSize({ width: 320, height: Math.min(height, 640) });
  await page.waitForTimeout(400);
  await installHelpers(page);
  const r = await page.evaluate(() => {
    const selectorOf = (window as unknown as W).__a11yMcpSel;
    const vw = document.documentElement.clientWidth;
    const docW = document.documentElement.scrollWidth;
    // Excepciones de WCAG 1.4.10: contenido que necesita 2 dimensiones (tablas de datos, mapas, código, video…).
    const EXEMPT = "table, pre, code, canvas, video, iframe, svg, math, [role=grid], [role=img], img";
    const inScroller = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (["auto", "scroll"].includes(s.overflowX)) return true;
      }
      return false;
    };
    const visuallyHidden = (el: Element, r: DOMRect) => {
      const s = getComputedStyle(el);
      return r.width <= 1 || r.height <= 1 || s.visibility === "hidden" || s.opacity === "0" || s.clip === "rect(0px, 0px, 0px, 0px)" || s.clipPath === "inset(50%)";
    };
    const offenders: { selector: string; right: number; width: number }[] = [];
    const isOff = new Set<Element>();
    for (const el of document.body.querySelectorAll("*")) {
      const rect = el.getBoundingClientRect();
      if (visuallyHidden(el, rect)) continue;
      // Solo lo que cruza el borde derecho: lo que está totalmente afuera suele ser un menú off-canvas.
      if (!(rect.left < vw && rect.right > vw + 2)) continue;
      if (el.closest(EXEMPT) || inScroller(el)) continue;
      const pos = getComputedStyle(el).position;
      if (pos === "fixed" && rect.left >= vw - 1) continue;
      isOff.add(el);
    }
    // Reportamos los "culpables" más externos: el hijo que desborda, no todos sus ancestros/descendientes.
    for (const el of isOff) {
      if (el.parentElement && isOff.has(el.parentElement)) continue;
      const rect = el.getBoundingClientRect();
      offenders.push({ selector: selectorOf(el), right: Math.round(rect.right), width: Math.round(rect.width) });
    }
    const bodyHidden = ["hidden", "clip"].includes(getComputedStyle(document.body).overflowX) || ["hidden", "clip"].includes(getComputedStyle(document.documentElement).overflowX);
    return { vw, docW, offenders: offenders.sort((a, b) => b.right - a.right).slice(0, 15), total: offenders.length, bodyHidden };
  });

  const f: Finding[] = [];
  const nodes = r.offenders.map((o) => ({ selector: o.selector, detail: tr(lang, `mide ${o.width}px, llega hasta x=${o.right}px`, `${o.width}px wide, reaches x=${o.right}px`) }));
  if (r.docW > r.vw + 2) {
    f.push({
      id: "visual/reflow-horizontal-scroll",
      severity: "serious",
      title: tr(lang, `A 320px de ancho (zoom 400%) hay scroll horizontal: la página mide ${r.docW}px`, `At 320px wide (400% zoom) the page scrolls horizontally: it is ${r.docW}px wide`),
      who: tr(lang, "Personas con baja visión que hacen zoom, y usuarios de pantallas chicas.", "Low-vision people who zoom in, and small-screen users."),
      detail: tr(lang, "Tienen que scrollear en dos direcciones para leer cada línea.", "They must scroll in two directions to read each line."),
      fix: tr(lang, "Evitá anchos fijos (`width: 600px` → `max-width: 100%`), usá `flex-wrap`, `minmax()` en grids, y `overflow-wrap: anywhere` en textos largos (emails, URLs).", "Avoid fixed widths (`width: 600px` → `max-width: 100%`), use `flex-wrap`, `minmax()` in grids, and `overflow-wrap: anywhere` for long strings (emails, URLs)."),
      wcag: ["1.4.10"],
      count: r.total,
      nodes,
    });
  } else if (r.total && r.bodyHidden) {
    f.push({
      id: "visual/reflow-clipped",
      severity: "serious",
      title: tr(lang, `A 320px de ancho hay contenido cortado (${r.total} elemento(s))`, `At 320px wide some content is cut off (${r.total} element(s))`),
      who: tr(lang, "Personas con baja visión que hacen zoom.", "Low-vision people who zoom in."),
      detail: tr(lang, "`overflow-x: hidden` en body/html oculta el desborde en vez de evitarlo: ese contenido no se puede ver.", "`overflow-x: hidden` on body/html hides the overflow instead of preventing it: that content can't be seen."),
      fix: tr(lang, "Arreglá el elemento que desborda (anchos fijos, `white-space: nowrap`) en vez de ocultar el desborde.", "Fix the overflowing element (fixed widths, `white-space: nowrap`) instead of hiding the overflow."),
      wcag: ["1.4.10"],
      count: r.total,
      nodes,
    });
  }
  return f;
}

async function textSpacing(page: Page, lang: Lang): Promise<Finding[]> {
  const r = await page.evaluate(() => {
    const selectorOf = (window as unknown as W).__a11yMcpSel;
    const hasOwnText = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 1);
    const clipped = (el: HTMLElement) => {
      const s = getComputedStyle(el);
      const hides = (v: string) => v === "hidden" || v === "clip";
      const y = (hides(s.overflowY) || hides(s.overflow)) && el.scrollHeight > el.clientHeight + 2;
      const x = (hides(s.overflowX) || hides(s.overflow)) && el.scrollWidth > el.clientWidth + 2;
      const lines = s.webkitLineClamp && s.webkitLineClamp !== "none";
      return (y || x) && !lines;
    };
    const candidates = [...document.body.querySelectorAll<HTMLElement>("*")].filter((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && (hasOwnText(el) || hasOwnText(el.parentElement ?? el));
    });
    // Contenedores a vigilar: el elemento con texto y sus 2 ancestros (el que corta suele ser el padre).
    const watch = new Set<HTMLElement>();
    for (const el of candidates) {
      watch.add(el);
      if (el.parentElement) watch.add(el.parentElement);
      if (el.parentElement?.parentElement) watch.add(el.parentElement.parentElement);
    }
    const before = new Set([...watch].filter(clipped));

    const style = document.createElement("style");
    style.setAttribute("data-a11y-mcp-overlay", "");
    style.textContent =
      "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } " +
      "p { margin-bottom: 2em !important; }";
    document.head.appendChild(style);
    const after = [...watch].filter((el) => !before.has(el) && clipped(el));
    style.remove();
    // Nos quedamos con los más internos (si padre e hijo cortan, el que importa es el que tiene el texto).
    const inner = after.filter((el) => !after.some((o) => o !== el && el.contains(o)));
    return {
      total: inner.length,
      items: inner.slice(0, 15).map((el) => ({ selector: selectorOf(el), text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50) })),
    };
  });
  if (!r.total) return [];
  return [
    {
      id: "visual/text-spacing-clipped",
      severity: "serious",
      title: tr(lang, `${plural(r.total, "texto se corta", "textos se cortan")} al aumentar el espaciado`, `${plural(r.total, "text gets", "texts get")} cut off when spacing is increased`),
      who: tr(lang, "Personas con dislexia o baja visión que usan extensiones o estilos propios para espaciar el texto.", "People with dyslexia or low vision who use extensions or custom styles to space text out."),
      detail: tr(lang, "Con interlineado 1.5, letras +0.12em y palabras +0.16em, el contenido queda oculto.", "With 1.5 line height, +0.12em letters and +0.16em words, content gets hidden."),
      fix: tr(lang, "Evitá `height` fijo en contenedores de texto (usá `min-height`) y `overflow: hidden` sobre texto; dejá que el contenedor crezca.", "Avoid fixed `height` on text containers (use `min-height`) and `overflow: hidden` on text; let the container grow."),
      wcag: ["1.4.12"],
      count: r.total,
      nodes: r.items.map((i) => ({ selector: i.selector, detail: i.text ? `"${i.text}"` : undefined })),
    },
  ];
}

async function motion(page: Page, lang: Lang): Promise<Finding[]> {
  const scan = () =>
    page.evaluate(() => {
      const selectorOf = (window as unknown as W).__a11yMcpSel;
      const anims = document.getAnimations().filter((a) => a.playState === "running");
      const long = anims
        .map((a) => {
          const t = a.effect?.getComputedTiming();
          const target = (a.effect as KeyframeEffect | null)?.target as Element | null;
          const total = Number(t?.endTime ?? 0);
          return { target, infinite: total === Infinity, total };
        })
        .filter((a) => a.target && (a.infinite || a.total > 5000))
        .map((a) => selectorOf(a.target!));
      const media = [...document.querySelectorAll<HTMLMediaElement>("video, audio")].map((m) => ({
        selector: selectorOf(m),
        playing: !m.paused || m.autoplay,
        // Chrome expone cuántos bytes de audio decodificó: 0 = el video no tiene pista de audio.
        sound: !m.muted && m.volume > 0 && ((m as unknown as { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount ?? 1) > 0,
        controls: m.controls,
        long: !isFinite(m.duration) || m.duration > 5 || m.loop,
        video: m.tagName === "VIDEO",
      }));
      return { long: [...new Set(long)], media };
    });

  const normal = await scan();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const reduced = await scan();
  await page.emulateMedia({ reducedMotion: null });

  const f: Finding[] = [];
  if (reduced.long.length) {
    f.push({
      id: "visual/ignores-reduced-motion",
      severity: "moderate",
      title: tr(lang, `${plural(reduced.long.length, "animación continua ignora", "animaciones continuas ignoran")} "reducir movimiento"`, `${plural(reduced.long.length, "continuous animation ignores", "continuous animations ignore")} "reduce motion"`),
      who: tr(lang, "Personas con trastornos vestibulares (mareo, náuseas), migraña o dificultades de atención.", "People with vestibular disorders (dizziness, nausea), migraines or attention difficulties."),
      detail: tr(lang, "Siguen animándose aunque el sistema operativo pida reducir el movimiento.", "They keep animating even when the OS asks to reduce motion."),
      fix: tr(lang, "Envolvé las animaciones en `@media (prefers-reduced-motion: no-preference) { … }` o desactivalas en `@media (prefers-reduced-motion: reduce)`.", "Wrap animations in `@media (prefers-reduced-motion: no-preference) { … }` or disable them under `@media (prefers-reduced-motion: reduce)`."),
      wcag: ["2.3.3"],
      count: reduced.long.length,
      nodes: reduced.long.map((s) => ({ selector: s })),
    });
  }
  if (normal.long.length) {
    f.push({
      id: "visual/auto-moving-content",
      severity: "moderate",
      title: tr(lang, `${plural(normal.long.length, "elemento se mueve", "elementos se mueven")} solo por más de 5 segundos`, `${plural(normal.long.length, "element moves", "elements move")} on its own for more than 5 seconds`),
      who: tr(lang, "Personas con dificultades de atención o lectura, y usuarios de lector de pantalla.", "People with attention or reading difficulties, and screen reader users."),
      detail: tr(lang, "Si es contenido (carrusel, ticker, texto animado) y no solo decoración, tiene que poder pausarse.", "If it's content (carousel, ticker, animated text) rather than pure decoration, it must be pausable."),
      fix: tr(lang, "Agregá un botón de pausa, o detené la animación después de 5s. Los spinners de carga están exceptuados.", "Add a pause button, or stop the animation after 5s. Loading spinners are exempt."),
      wcag: ["2.2.2"],
      count: normal.long.length,
      nodes: normal.long.map((s) => ({ selector: s })),
    });
  }
  const loud = normal.media.filter((m) => m.playing && m.sound && m.long);
  if (loud.length) {
    f.push({
      id: "visual/autoplay-audio",
      severity: "serious",
      title: tr(lang, "Se reproduce audio automáticamente", "Audio plays automatically"),
      who: tr(lang, "Usuarios de lector de pantalla: el audio tapa la voz del lector.", "Screen reader users: the audio drowns out the screen reader."),
      fix: tr(lang, "No uses `autoplay` con sonido; si es un video de fondo, agregá `muted`.", "Don't `autoplay` with sound; for background videos, add `muted`."),
      wcag: ["1.4.2"],
      count: loud.length,
      nodes: loud.map((m) => ({ selector: m.selector })),
    });
  }
  const noControls = normal.media.filter((m) => m.video && m.playing && m.long && !m.controls && !(m.sound && loud.includes(m)));
  if (noControls.length) {
    f.push({
      id: "visual/autoplay-video-no-pause",
      severity: "moderate",
      title: tr(lang, "Video en reproducción automática sin forma de pausarlo", "Autoplaying video with no way to pause it"),
      who: tr(lang, "Personas con dificultades de atención y con trastornos vestibulares.", "People with attention difficulties and vestibular disorders."),
      fix: tr(lang, "Agregá `controls` o un botón de pausa visible, y respetá `prefers-reduced-motion` para no reproducirlo.", "Add `controls` or a visible pause button, and honor `prefers-reduced-motion` by not autoplaying."),
      wcag: ["2.2.2"],
      count: noControls.length,
      nodes: noControls.map((m) => ({ selector: m.selector })),
    });
  }
  return f;
}
