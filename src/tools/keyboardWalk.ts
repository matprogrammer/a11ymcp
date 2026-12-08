import { z } from "zod";
import type { Page } from "playwright";
import { annotatedScreenshot } from "../annotate.js";
import { describeTarget, formatShape, targetShape, withPage } from "../browser.js";
import { plural, resolveLang, tr, type Lang } from "../i18n.js";
import { renderFindings, scoreLine, sortFindings, type Finding, type ToolResult } from "../report.js";
import { defineTool } from "../tool.js";

type Stop = {
  idx: number;
  selector: string;
  label: string; // ej: button "Cerrar"
  hasName: boolean;
  focusVisible: boolean;
  visible: boolean;
  /** "none" | "partial" | "full": cuánto del elemento enfocado tapa otro elemento (header sticky, banner de cookies). */
  obscured: "none" | "partial" | "full";
  obscuredBy: string;
  top: number;
  inDialog: boolean;
  inMain: boolean;
  isSkipLink: boolean;
};

const IDX = "data-a11y-mcp-idx";

export const keyboardWalk = defineTool({
  name: "keyboard_walk",
  title: "Walk the page with the keyboard only",
  description:
    "Tabs through the page like someone who doesn't use a mouse and reports what axe-core can't see: clickable " +
    "elements unreachable by keyboard, invisible focus, focus hidden behind sticky headers or cookie banners " +
    "(WCAG 2.2), controls without an accessible name, focus traps, tab-order jumps, positive tabindex, missing " +
    "skip link and modals that don't close with Escape. Also returns the tab order as a screen reader would " +
    "announce it. Use it on forms, menus, modals and critical flows; `screenshot: true` draws the focus order.",
  shape: {
    ...targetShape,
    max_steps: z.number().int().min(5).max(300).default(80).describe("Maximum number of Tab presses."),
    screenshot: z
      .boolean()
      .default(false)
      .describe("Also return a screenshot with the tab order numbered on the page."),
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    const { report, image } = await withPage(args, async (page) => {
      const report = await walk(page, args.max_steps);
      let image: string | undefined;
      if (args.screenshot && report.stops.length) {
        // Volvemos arriba para que la captura muestre la página desde el inicio.
        await page.evaluate(() => window.scrollTo(0, 0));
        image = await annotatedScreenshot(
          page,
          report.stops.map((s, i) => ({
            selector: `[${IDX}="${s.idx}"]`,
            label: String(i + 1),
            color: !s.hasName || (s.visible && !s.focusVisible) || s.obscured === "full" ? "#d70022" : "#1a56db",
          })),
        );
      }
      return { report, image };
    });
    const where = describeTarget(args);
    const findings = sortFindings(analyze(report, lang));
    return {
      tool: "keyboard_walk",
      target: where,
      lang,
      findings,
      markdown: format(where, report, findings, lang),
      data: {
        tabStops: report.stops.map((s) => ({
          selector: s.selector,
          announced: s.label,
          focusVisible: s.focusVisible,
          obscured: s.obscured,
        })),
        reachedEnd: report.reachedEnd,
        escapeClosesDialog: report.escape,
      },
      images: image ? [{ data: image, mimeType: "image/jpeg" }] : undefined,
    };
  },
});

/**
 * ¿Al elemento enfocado lo tapa otro (header sticky, banner de cookies)? Muestrea 5 puntos de su rectángulo.
 * Se instala en la página como string (Function.toString), así la usan los dos recorridos.
 */
function obscuredOf(el: Element) {
  const r = el.getBoundingClientRect();
  let obscured: "none" | "partial" | "full" = "none";
  let obscuredBy = "";
  const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, innerWidth);
  const y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, innerHeight);
  if (x1 > x0 && y1 > y0) {
    const pts = [[(x0 + x1) / 2, (y0 + y1) / 2], [x0 + 2, y0 + 2], [x1 - 2, y0 + 2], [x0 + 2, y1 - 2], [x1 - 2, y1 - 2]];
    let covered = 0;
    for (const [x, y] of pts) {
      const hit = document.elementFromPoint(x, y);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !hit.closest("[data-a11y-mcp-overlay]")) {
        covered++;
        if (!obscuredBy) {
          const c = hit.closest("header, nav, [role=banner], [role=dialog], aside, footer, section, div") ?? hit;
          obscuredBy = c.tagName.toLowerCase() + (c.id ? "#" + c.id : c.classList[0] ? "." + c.classList[0] : "");
        }
      }
    }
    obscured = covered === pts.length ? "full" : covered >= 2 ? "partial" : "none";
  }
  return { obscured, obscuredBy };
}

async function walk(page: Page, maxSteps: number) {
  await page.evaluate(`window.__a11yMcpObscured = ${obscuredOf.toString()}`);
  // 1) Antes de tocar nada: marcamos los elementos, guardamos su estilo "sin foco"
  //    y buscamos cosas que parecen clickeables pero no son enfocables.
  const pre = await page.evaluate((IDX) => {
    const FOCUSABLE =
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, [tabindex], [contenteditable="true"], audio[controls], video[controls]';

    const isVisible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const isFocusable = (el: Element) =>
      el.matches(FOCUSABLE) && !(el as HTMLElement).hasAttribute("disabled") && (el as HTMLElement).tabIndex >= 0;

    const selectorOf = (el: Element): string => {
      if (el.id) return `#${CSS.escape(el.id)}`;
      const parts: string[] = [];
      let cur: Element | null = el;
      while (cur && cur !== document.body && parts.length < 4) {
        if (cur.id) {
          parts.unshift(`#${CSS.escape(cur.id)}`);
          break;
        }
        const tag = cur.tagName.toLowerCase();
        const sibs = cur.parentElement ? [...cur.parentElement.children].filter((c) => c.tagName === cur!.tagName) : [];
        parts.unshift(sibs.length > 1 ? `${tag}:nth-of-type(${sibs.indexOf(cur) + 1})` : tag);
        cur = cur.parentElement;
      }
      return parts.join(" > ");
    };

    const styleKey = (el: Element) => {
      const s = getComputedStyle(el);
      return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor, s.borderColor, s.color, s.textDecorationLine].join("|");
    };

    const all = [...document.querySelectorAll("*")];
    const baseline: Record<string, string> = {};
    const selectors: Record<string, string> = {};
    // Separamos visibles de ocultos: menús cerrados, modales sin abrir, etc. no cuentan como "faltantes".
    const visibleIdx: number[] = [];
    const positiveTabindex: string[] = [];
    let hiddenCount = 0;
    all.forEach((el, i) => {
      if (isFocusable(el)) {
        el.setAttribute(IDX, String(i));
        baseline[i] = styleKey(el);
        selectors[i] = selectorOf(el);
        if ((el as HTMLElement).tabIndex > 0) positiveTabindex.push(selectorOf(el));
        const s = getComputedStyle(el);
        const hidden = !isVisible(el) || s.opacity === "0" || !!el.closest('[aria-hidden="true"], [inert]');
        if (hidden) hiddenCount++;
        // Los radios de un grupo comparten una sola parada de Tab (se navegan con flechas).
        else if (!(el as HTMLInputElement).matches('input[type="radio"]')) visibleIdx.push(i);
      }
    });

    // "Parece clickeable": cursor pointer u onclick, sin ser enfocable ni estar dentro de algo enfocable.
    const unreachable: { selector: string; text: string }[] = [];
    for (const el of all) {
      if (!isVisible(el) || el.closest(FOCUSABLE) || el.closest("label")) continue;
      const pointer = getComputedStyle(el).cursor === "pointer";
      const parentPointer = el.parentElement && getComputedStyle(el.parentElement).cursor === "pointer";
      if ((pointer && !parentPointer) || el.hasAttribute("onclick")) {
        if (el.querySelector(FOCUSABLE)) continue; // el contenedor tiene algo enfocable adentro
        unreachable.push({ selector: selectorOf(el), text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60) });
      }
    }
    const hasMain = !!document.querySelector('main, [role="main"]');
    return { baseline, selectors, unreachable, visibleIdx, hiddenCount, positiveTabindex, hasMain };
  }, IDX);

  // 2) Recorrido con Tab.
  const stops: Stop[] = [];
  let trap: Stop[] | null = null;
  let reachedEnd = false;

  for (let step = 0; step < maxSteps; step++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(
      ({ IDX, baseline }) => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body || el === document.documentElement) return null;
        const idx = Number(el.getAttribute(IDX) ?? -1);
        const s = getComputedStyle(el);
        const key = [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor, s.borderColor, s.color, s.textDecorationLine].join("|");
        const hasOutline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
        const r = el.getBoundingClientRect();
        const visible =
          r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.opacity !== "0" &&
          r.right > 0 && r.bottom > -window.scrollY && r.left < window.innerWidth + 1;

        const { obscured, obscuredBy } = visible
          ? (window as unknown as { __a11yMcpObscured: (el: Element) => { obscured: "none" | "partial" | "full"; obscuredBy: string } }).__a11yMcpObscured(el)
          : { obscured: "none" as const, obscuredBy: "" };
        const href = el.getAttribute("href") ?? "";
        return {
          idx,
          focusVisible: hasOutline || (idx >= 0 && baseline[idx] !== undefined && baseline[idx] !== key),
          visible,
          obscured,
          obscuredBy,
          top: r.top + window.scrollY,
          inDialog: !!el.closest('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'),
          inMain: !!el.closest('main, [role="main"]'),
          isSkipLink: el.tagName === "A" && href.startsWith("#") && href.length > 1,
        };
      },
      { IDX, baseline: pre.baseline },
    );

    if (!info) {
      reachedEnd = true;
      break;
    }

    // Nombre accesible tal como lo calcula el navegador (lo mismo que leería un lector de pantalla).
    const snap = await page.locator(":focus").first().ariaSnapshot().catch(() => "");
    const label = (snap.split("\n")[0] ?? "").replace(/^-\s*/, "").replace(/:$/, "").trim() || "(no role)";
    const hasName = /"[^"]+"/.test(label);

    const seenAt = stops.findIndex((s) => s.idx === info.idx && info.idx >= 0);
    const stop: Stop = { ...info, selector: pre.selectors[info.idx] ?? "(dynamic element)", label, hasName };
    if (seenAt >= 0) {
      // Volvimos a un elemento ya visitado sin pasar por el final del documento.
      trap = stops.slice(seenAt);
      break;
    }
    stops.push(stop);
  }

  // 3) Vuelta hacia atrás con Shift+Tab. Al subir, el navegador deja el elemento justo en el borde
  //    superior, que es donde un header sticky lo tapa (WCAG 2.4.11). Hacia adelante casi nunca pasa.
  if (reachedEnd && !trap && stops.length > 1) {
    const byIdx = new Map(stops.map((s) => [s.idx, s]));
    const rank = { none: 0, partial: 1, full: 2 } as const;
    for (let i = 0; i < stops.length + 1; i++) {
      await page.keyboard.press("Shift+Tab");
      const back = await page.evaluate((IDX) => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        return { idx: Number(el.getAttribute(IDX) ?? -1), ...(window as unknown as { __a11yMcpObscured: (el: Element) => { obscured: "none" | "partial" | "full"; obscuredBy: string } }).__a11yMcpObscured(el) };
      }, IDX);
      if (!back) break;
      const s = byIdx.get(back.idx);
      if (s && rank[back.obscured] > rank[s.obscured]) {
        s.obscured = back.obscured;
        s.obscuredBy = back.obscuredBy;
      }
    }
  }

  // 4) Si hay un modal abierto, ¿se cierra con Escape?
  let escape: "no-dialog" | "closes" | "stays" = "no-dialog";
  const dialog = page.locator('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]').first();
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.focus().catch(() => {});
    const focusable = dialog.locator("button, a[href], input, select, textarea, [tabindex]").first();
    if (await focusable.count()) await focusable.focus().catch(() => {});
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    escape = (await dialog.isVisible().catch(() => false)) ? "stays" : "closes";
  }

  return { pre, stops, trap, reachedEnd, escape, maxSteps };
}

type Report = Awaited<ReturnType<typeof walk>>;
const code = (s: string) => `\`${s}\``;

function analyze(r: Report, lang: Lang): Finding[] {
  const f: Finding[] = [];

  if (r.pre.unreachable.length) {
    f.push({
      id: "keyboard/unreachable",
      severity: "critical",
      title: tr(lang, `${plural(r.pre.unreachable.length, "elemento clickeable", "elementos clickeables")} que no se pueden usar con teclado`, `${plural(r.pre.unreachable.length, "clickable element", "clickable elements")} can't be used with a keyboard`),
      who: tr(lang, "Personas que no usan mouse: teclado, switch, control por voz, lectores de pantalla.", "People who don't use a mouse: keyboard, switch, voice control, screen reader users."),
      detail: tr(lang, "Parecen clickeables (cursor pointer u onclick) pero no reciben foco con Tab.", "They look clickable (pointer cursor or onclick) but never receive focus with Tab."),
      fix: tr(lang, 'Usá `<button>` (o `<a href>` si navega). Si tiene que ser un div: `role="button" tabindex="0"` y manejar Enter y Espacio.', 'Use `<button>` (or `<a href>` if it navigates). If it must be a div: `role="button" tabindex="0"` and handle Enter and Space.'),
      wcag: ["2.1.1"],
      count: r.pre.unreachable.length,
      nodes: r.pre.unreachable.slice(0, 15).map((u) => ({ selector: u.selector, detail: u.text ? `"${u.text}"` : undefined })),
    });
  }

  if (r.trap) {
    const allDialog = r.trap.every((s) => s.inDialog);
    f.push({
      id: allDialog ? "keyboard/dialog-focus-loop" : "keyboard/focus-trap",
      severity: allDialog ? "minor" : "critical",
      title: allDialog ? tr(lang, "El foco circula dentro de un modal", "Focus cycles inside a modal") : tr(lang, "Trampa de foco", "Focus trap"),
      detail:
        tr(lang, `Tab vuelve a ${code(r.trap[0].selector)} después de ${r.trap.length} elemento(s), sin llegar al resto de la página. `, `Tab returns to ${code(r.trap[0].selector)} after ${r.trap.length} element(s), never reaching the rest of the page. `) +
        (allDialog
          ? tr(lang, "En un modal abierto es lo esperado, siempre que se pueda cerrar con Escape.", "In an open modal this is expected, as long as Escape closes it.")
          : tr(lang, "La persona queda atrapada y no puede llegar al resto del contenido.", "The person is stuck and can't reach the rest of the content.")),
      fix: allDialog
        ? tr(lang, "Verificá que Escape cierre el modal y que el foco vuelva al botón que lo abrió.", "Check that Escape closes the modal and focus returns to the button that opened it.")
        : tr(lang, "Revisá los handlers de keydown/focus que fuerzan el foco, o los `tabindex` positivos.", "Review keydown/focus handlers that force focus, or positive `tabindex` values."),
      wcag: ["2.1.2"],
    });
  }

  if (r.escape === "stays") {
    f.push({
      id: "keyboard/escape-dialog",
      severity: "critical",
      title: tr(lang, "El modal no se cierra con Escape", "The modal doesn't close with Escape"),
      detail: tr(lang, "Hay un diálogo abierto y presionar Escape no lo cierra.", "A dialog is open and pressing Escape doesn't close it."),
      fix: tr(lang, "Usá `<dialog>` nativo con `showModal()` (Escape funciona solo) o escuchá `keydown` con Escape para cerrarlo.", "Use a native `<dialog>` with `showModal()` (Escape works out of the box) or listen for Escape on `keydown`."),
      wcag: ["2.1.2"],
    });
  }

  const noName = r.stops.filter((s) => !s.hasName);
  if (noName.length) {
    f.push({
      id: "keyboard/no-name",
      severity: "critical",
      title: tr(lang, `${plural(noName.length, "elemento enfocable", "elementos enfocables")} sin nombre accesible`, `${plural(noName.length, "focusable element", "focusable elements")} without an accessible name`),
      fix: tr(lang, "Agregá texto visible o `aria-label` (ej: botones que son solo un ícono).", "Add visible text or an `aria-label` (e.g. icon-only buttons)."),
      wcag: ["4.1.2"],
      count: noName.length,
      nodes: noName.map((s) => ({ selector: s.selector, detail: tr(lang, `se anuncia como "${s.label}"`, `announced as "${s.label}"`) })),
    });
  }

  const noRing = r.stops.filter((s) => s.visible && !s.focusVisible);
  if (noRing.length) {
    f.push({
      id: "keyboard/focus-not-visible",
      severity: "serious",
      title: tr(lang, `${plural(noRing.length, "elemento", "elementos")} sin indicador de foco visible`, `${plural(noRing.length, "element", "elements")} with no visible focus indicator`),
      who: tr(lang, "Usuarios de teclado con visión: no saben dónde están.", "Sighted keyboard users: they don't know where they are."),
      detail: tr(lang, "Cuando reciben foco no cambia nada visualmente.", "Nothing changes visually when they receive focus."),
      fix: tr(lang, "No uses `outline: none` sin reemplazo. Agregá por ejemplo `:focus-visible { outline: 2px solid; outline-offset: 2px }`.", "Don't use `outline: none` without a replacement. Add e.g. `:focus-visible { outline: 2px solid; outline-offset: 2px }`."),
      wcag: ["2.4.7"],
      count: noRing.length,
      nodes: noRing.map((s) => ({ selector: s.selector })),
    });
  }

  const covered = r.stops.filter((s) => s.obscured === "full" && !s.inDialog);
  if (covered.length) {
    f.push({
      id: "keyboard/focus-obscured",
      severity: "serious",
      title: tr(lang, `${plural(covered.length, "elemento queda tapado", "elementos quedan tapados")} al recibir foco`, `${plural(covered.length, "element is", "elements are")} hidden behind other content when focused`),
      who: tr(lang, "Usuarios de teclado con visión.", "Sighted keyboard users."),
      detail: tr(lang, "El elemento enfocado queda completamente detrás de otro (header sticky, banner de cookies, chat).", "The focused element ends up completely behind something else (sticky header, cookie banner, chat widget)."),
      fix: tr(lang, "Agregá `scroll-padding-top` (y `-bottom`) del alto del header sticky en `html`, o evitá que banners fijos tapen contenido.", "Add `scroll-padding-top` (and `-bottom`) equal to the sticky header height on `html`, or keep fixed banners from covering content."),
      wcag: ["2.4.11"],
      count: covered.length,
      nodes: covered.map((s) => ({ selector: s.selector, detail: s.obscuredBy ? tr(lang, `tapado por ${code(s.obscuredBy)}`, `covered by ${code(s.obscuredBy)}`) : undefined })),
    });
  }
  const partly = r.stops.filter((s) => s.obscured === "partial" && !s.inDialog);
  if (partly.length) {
    f.push({
      id: "keyboard/focus-partly-obscured",
      severity: "minor",
      title: tr(lang, `${plural(partly.length, "elemento queda", "elementos quedan")} parcialmente tapado(s) al recibir foco`, `${plural(partly.length, "element is", "elements are")} partly covered when focused`),
      fix: tr(lang, "Usá `scroll-padding` para que el foco no quede debajo de elementos fijos.", "Use `scroll-padding` so focus doesn't land under fixed elements."),
      wcag: ["2.4.12"],
      count: partly.length,
      nodes: partly.map((s) => ({ selector: s.selector, detail: s.obscuredBy ? `${code(s.obscuredBy)}` : undefined })),
    });
  }

  const hidden = r.stops.filter((s) => !s.visible);
  if (hidden.length) {
    f.push({
      id: "keyboard/invisible-focus-target",
      severity: "serious",
      title: tr(lang, `${plural(hidden.length, "elemento invisible recibe", "elementos invisibles reciben")} foco`, `${plural(hidden.length, "invisible element receives", "invisible elements receive")} focus`),
      detail: tr(lang, 'El foco "desaparece" de la pantalla.', 'Focus "disappears" from the screen.'),
      fix: tr(lang, 'Si está oculto, que no sea enfocable (`display:none`, `hidden`, `inert` o `tabindex="-1"`). Los skip links tienen que mostrarse al recibir foco.', 'If it is hidden, make it unfocusable (`display:none`, `hidden`, `inert` or `tabindex="-1"`). Skip links must become visible on focus.'),
      wcag: ["2.4.7"],
      count: hidden.length,
      nodes: hidden.map((s) => ({ selector: s.selector })),
    });
  }

  if (r.pre.positiveTabindex.length) {
    f.push({
      id: "keyboard/positive-tabindex",
      severity: "moderate",
      title: tr(lang, `${plural(r.pre.positiveTabindex.length, "elemento con", "elementos con")} \`tabindex\` positivo`, `${plural(r.pre.positiveTabindex.length, "element with", "elements with")} positive \`tabindex\``),
      detail: tr(lang, "Saltan al principio del orden de Tab, sin importar dónde estén en la página.", "They jump to the start of the tab order regardless of where they are on the page."),
      fix: tr(lang, 'Usá `tabindex="0"` y ordená el foco con el orden del DOM.', 'Use `tabindex="0"` and control focus order through DOM order.'),
      wcag: ["2.4.3"],
      count: r.pre.positiveTabindex.length,
      nodes: r.pre.positiveTabindex.map((s) => ({ selector: s })),
    });
  }

  const jumps: string[] = [];
  for (let i = 1; i < r.stops.length; i++) {
    const a = r.stops[i - 1], b = r.stops[i];
    if (b.top < a.top - 80 && !b.inDialog && !a.isSkipLink) jumps.push(`${code(a.selector)} → ${code(b.selector)}`);
  }
  if (jumps.length) {
    f.push({
      id: "keyboard/order-jump",
      severity: "moderate",
      title: tr(lang, "El orden de foco salta hacia arriba", "Focus order jumps back up"),
      detail: tr(lang, `El foco vuelve a una zona anterior de la página: ${jumps.slice(0, 5).join("; ")}.`, `Focus goes back to an earlier part of the page: ${jumps.slice(0, 5).join("; ")}.`),
      fix: tr(lang, "Hacé que el orden del DOM coincida con el orden visual. Evitá `tabindex` positivos y reordenar con CSS (`order`, `flex-direction: row-reverse`).", "Make DOM order match visual order. Avoid positive `tabindex` and CSS reordering (`order`, `flex-direction: row-reverse`)."),
      wcag: ["2.4.3"],
    });
  }

  // Skip link: si hay muchos Tabs antes de llegar al contenido principal y ninguno es un skip link.
  const firstMain = r.stops.findIndex((s) => s.inMain);
  const hasSkip = r.stops.slice(0, 3).some((s) => s.isSkipLink);
  if (r.pre.hasMain && firstMain > 8 && !hasSkip) {
    f.push({
      id: "keyboard/no-skip-link",
      severity: "moderate",
      title: tr(lang, `Hacen falta ${firstMain} Tabs para llegar al contenido principal`, `It takes ${firstMain} Tabs to reach the main content`),
      who: tr(lang, "Usuarios de teclado y switch: repiten esto en cada página.", "Keyboard and switch users: they repeat this on every page."),
      fix: tr(lang, 'Agregá como primer elemento un skip link: `<a href="#main" class="skip">Saltar al contenido</a>` (visible al recibir foco) y `id="main"` en `<main>`.', 'Add a skip link as the first element: `<a href="#main" class="skip">Skip to content</a>` (visible on focus) and `id="main"` on `<main>`.'),
      wcag: ["2.4.1"],
    });
  }

  // Enfocables visibles que Tab nunca alcanzó (solo tiene sentido si el recorrido terminó normalmente).
  if (r.reachedEnd && !r.trap) {
    const reached = new Set(r.stops.map((s) => s.idx));
    const missed = r.pre.visibleIdx.filter((i) => !reached.has(i));
    if (missed.length) {
      f.push({
        id: "keyboard/not-reached",
        severity: "moderate",
        title: tr(lang, `${plural(missed.length, "elemento visible", "elementos visibles")} que Tab no alcanzó`, `${plural(missed.length, "visible element", "visible elements")} Tab never reached`),
        detail: tr(lang, "Están en pantalla y parecen enfocables, pero el recorrido terminó sin pasar por ellos. Puede ser un iframe, un `tabindex` mal puesto o JavaScript que mueve el foco.", "They're on screen and look focusable, but the walk ended without reaching them. Could be an iframe, a wrong `tabindex` or JavaScript moving focus."),
        fix: tr(lang, "Revisá si alguien que usa solo teclado necesita llegar ahí. Si no, que no sea enfocable.", "Check whether a keyboard-only user needs to reach it. If not, make it unfocusable."),
        wcag: ["2.1.1"],
        count: missed.length,
        nodes: missed.map((i) => ({ selector: r.pre.selectors[i] })),
      });
    }
  }

  if (!r.reachedEnd && !r.trap) {
    f.push({
      id: "keyboard/walk-truncated",
      severity: "minor",
      title: tr(lang, `Se cortó el recorrido después de ${r.maxSteps} Tabs`, `The walk stopped after ${r.maxSteps} Tabs`),
      detail: tr(lang, "La página tiene muchos elementos enfocables o el análisis no terminó.", "The page has many focusable elements or the analysis didn't finish."),
      fix: tr(lang, "Si es una página larga, subí `max_steps`. Considerá un skip link.", "For long pages, raise `max_steps`. Consider a skip link."),
    });
  }
  return f;
}

function format(where: string, r: Report, findings: Finding[], lang: Lang) {
  const out: string[] = [`# ${tr(lang, "Recorrido con teclado", "Keyboard walk")}: ${where}`, ""];
  out.push(
    tr(lang, `Presioné Tab ${r.stops.length} ${r.stops.length === 1 ? "vez" : "veces"}. `, `Pressed Tab ${r.stops.length} time(s). `) +
      tr(lang, `Hay ${r.pre.visibleIdx.length} elemento(s) enfocable(s) visible(s)`, `There are ${r.pre.visibleIdx.length} visible focusable element(s)`) +
      (r.pre.hiddenCount
        ? tr(lang, ` y ${r.pre.hiddenCount} oculto(s) (menús cerrados, modales sin abrir, etc.), que no cuentan como problema.`, ` and ${r.pre.hiddenCount} hidden (closed menus, unopened modals, etc.), which don't count as problems.`)
        : ".") +
      (r.escape === "closes" ? tr(lang, " El modal abierto se cierra correctamente con Escape ✅.", " The open modal closes with Escape ✅.") : ""),
    "",
  );
  if (!findings.length) {
    out.push(tr(lang, "✅ No encontré problemas de navegación con teclado.", "✅ No keyboard navigation problems found."), "");
  } else {
    out.push(scoreLine(findings, lang), "", `## ${tr(lang, "Problemas", "Problems")} (${findings.length})`, "");
    out.push(renderFindings(findings, lang, { maxNodes: 8 }));
  }
  out.push(`## ${tr(lang, "Orden de tabulación", "Tab order")}`);
  out.push(tr(lang, "Esto es lo que va escuchando una persona que recorre la página con Tab y lector de pantalla:", "This is what someone hears tabbing through the page with a screen reader:"));
  r.stops.forEach((s, i) => {
    const flags = [
      !s.hasName && tr(lang, "sin nombre", "no name"),
      s.visible && !s.focusVisible && tr(lang, "foco invisible", "invisible focus"),
      !s.visible && tr(lang, "oculto", "hidden"),
      s.obscured === "full" && tr(lang, "tapado", "covered"),
    ]
      .filter(Boolean)
      .join(", ");
    out.push(`${i + 1}. ${s.label}: ${code(s.selector)}${flags ? ` ⚠️ ${flags}` : ""}`);
  });
  return out.join("\n");
}
