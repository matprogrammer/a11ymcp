import { z } from "zod";
import type { Locator, Page } from "playwright";
import { axeFindings, axeShape, runAxe } from "../axe.js";
import { describeStep, describeTarget, formatShape, runStep, stepSchema, targetShape, UserError, withPage, type Step } from "../browser.js";
import { resolveLang, tr, type Lang } from "../i18n.js";
import { renderFindings, scoreLine, sortFindings, type Finding, type ToolResult } from "../report.js";
import { defineTool } from "../tool.js";

/**
 * check_flow: recorre un flujo paso a paso (abrir carrito → completar → pagar) y en cada paso verifica
 * lo que solo se ve con interacción:
 *  - ¿Se puede hacer el paso con teclado? (los clics se hacen con foco + Enter/Espacio)
 *  - Manejo de foco: al abrir un modal el foco entra; al cerrarlo vuelve; no se pierde en <body>.
 *  - Anuncios: mensajes nuevos (errores, "agregado al carrito") que el lector no anunciaría.
 *  - Errores de formulario no asociados al campo.
 *  - Problemas nuevos de axe en el estado que dejó el paso.
 */

const DIALOG_SEL = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
const LIVE_SEL = '[aria-live]:not([aria-live="off"]), [role="alert"], [role="status"], [role="log"], output';

type State = {
  url: string;
  hash: string;
  dialogs: string[];
  focus: { selector: string; isBody: boolean; inDialog: boolean };
};

type StepReport = {
  index: number;
  description: string;
  findings: Finding[];
  focusAfter: string;
  how: "keyboard" | "mouse" | "direct";
  error?: string;
};

export const checkFlow = defineTool({
  name: "check_flow",
  title: "Check a whole user flow (keyboard, focus, announcements)",
  description:
    "Runs a user flow step by step (e.g. add to cart → open cart → fill form → pay) and checks what only shows " +
    "up with interaction: whether each click can be done with the KEYBOARD (it focuses the element and presses " +
    "Enter/Space; a div with onclick fails), focus management (focus moves into modals when they open, returns " +
    "when they close, is never lost to <body>), status and error messages a screen reader wouldn't announce " +
    "(missing aria-live / role=alert), form errors not linked to their field, and new axe violations in each " +
    "state. Use it for critical flows: checkout, login, signup, search, modals, menus.",
  shape: {
    ...targetShape,
    steps: z
      .array(stepSchema)
      .min(1)
      .max(40)
      .describe(
        "The flow, in order. Example: [{action:'click', selector:'text=Add to cart'}, {action:'click', " +
          "selector:'role=button[name=\"Cart\"]'}, {action:'fill', selector:'#email', value:'a@b.com'}, " +
          "{action:'press', value:'Escape'}].",
      ),
    keyboard: z
      .boolean()
      .default(true)
      .describe("Perform clicks with the keyboard (focus + Enter/Space) to verify keyboard operability."),
    audit_each_step: z.boolean().default(true).describe("Run axe after each step and report only NEW violations."),
    ...axeShape,
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    const where = describeTarget(args);
    const steps = await withPage(args, (page) => runFlow(page, args, lang));
    const all = steps.flatMap((s) => s.findings);

    const out: string[] = [`# ${tr(lang, "Flujo", "Flow")}: ${where}`, ""];
    out.push(
      tr(lang, `${args.steps.length} paso(s)`, `${args.steps.length} step(s)`) +
        (args.keyboard ? tr(lang, ", clics hechos con teclado", ", clicks performed with the keyboard") : "") +
        (args.audit_each_step ? tr(lang, ", axe en cada paso", ", axe on every step") : ""),
      "",
    );
    out.push(all.length ? scoreLine(all, lang) : tr(lang, "✅ El flujo se completó sin problemas detectados.", "✅ The flow completed with no problems detected."), "");
    for (const s of steps) {
      const icon = s.error ? "⛔" : s.findings.length ? "⚠️" : "✅";
      const how = s.how === "keyboard" ? " ⌨️" : s.how === "mouse" ? " 🖱️" : "";
      out.push(`## ${icon} ${s.index === 0 ? "" : `${s.index}. `}${s.description}${how}`);
      if (s.focusAfter) out.push(`_${tr(lang, "Foco después del paso", "Focus after step")}: ${s.focusAfter}_`);
      if (s.error) out.push("", `**${tr(lang, "El flujo se detuvo", "Flow stopped")}:** ${s.error}`);
      out.push("");
      if (s.findings.length) out.push(renderFindings(sortFindings(s.findings), lang, { maxNodes: 4, heading: "###" }));
    }
    out.push(`_⌨️ = ${tr(lang, "hecho con teclado", "done with keyboard")} · 🖱️ = ${tr(lang, "requirió mouse", "required a mouse")}_`);

    return {
      tool: "check_flow",
      target: where,
      lang,
      findings: sortFindings(all),
      markdown: out.join("\n"),
      data: {
        steps: steps.map((s) => ({ index: s.index, step: s.description, how: s.how, focusAfter: s.focusAfter, error: s.error, findings: s.findings.map((f) => f.id) })),
      },
    };
  },
});

type FlowArgs = {
  steps: Step[];
  keyboard: boolean;
  audit_each_step: boolean;
} & Parameters<typeof runAxe>[1];

async function runFlow(page: Page, args: FlowArgs, lang: Lang): Promise<StepReport[]> {
  const seen = new Set<string>();
  const reports: StepReport[] = [];

  const axeNew = async () => {
    if (!args.audit_each_step) return [];
    const results = await runAxe(page, args).catch(() => null);
    if (!results) return [];
    const fresh: Finding[] = [];
    for (const f of axeFindings(results, lang)) {
      const nodes = (f.nodes ?? []).filter((n) => !seen.has(`${f.id}|${n.selector}`));
      (f.nodes ?? []).forEach((n) => seen.add(`${f.id}|${n.selector}`));
      if (nodes.length) fresh.push({ ...f, nodes, count: nodes.length });
    }
    return fresh;
  };

  // Paso 0: estado inicial.
  reports.push({ index: 0, description: tr(lang, "Estado inicial", "Initial state"), findings: await axeNew(), focusAfter: "", how: "direct" });

  for (let i = 0; i < args.steps.length; i++) {
    const step = args.steps[i];
    const description = describeStep(step, lang);
    const findings: Finding[] = [];
    const before = await state(page);
    await watchMutations(page);
    let how: StepReport["how"] = "direct";

    try {
      if (step.action === "click" && args.keyboard && step.selector) {
        const r = await clickWithKeyboard(page, page.locator(step.selector).first(), step.selector, lang);
        how = r.how;
        if (r.finding) findings.push(r.finding);
        if (r.error) throw new UserError(r.error);
      } else {
        await runStep(page, step, lang);
      }
    } catch (e) {
      reports.push({ index: i + 1, description, findings, focusAfter: "", how, error: e instanceof UserError ? e.message : (e as Error).message.split("\n")[0] });
      break;
    }

    const after = await state(page).catch(async () => {
      await settle(page); // estaba navegando: esperamos y reintentamos una vez
      return state(page);
    });
    const navigated = after.url !== before.url;
    findings.push(...focusChecks(before, after, navigated, lang));
    if (!navigated) findings.push(...(await announcementChecks(page, after, lang)));
    for (const f of await formErrorChecks(page, lang)) {
      const nodes = (f.nodes ?? []).filter((n) => !seen.has(`${f.id}|${n.selector}`));
      nodes.forEach((n) => seen.add(`${f.id}|${n.selector}`));
      if (nodes.length) findings.push({ ...f, nodes, count: nodes.length });
    }
    findings.push(...(await axeNew()));

    reports.push({ index: i + 1, description, findings, focusAfter: after.focus.isBody ? "<body>" : after.focus.selector, how });
  }
  return reports;
}

/** Foto del estado: url, firma del DOM, diálogos visibles y dónde está el foco. */
async function state(page: Page): Promise<State> {
  return page.evaluate(
    ({ DIALOG_SEL }) => {
      const sel = (el: Element) => {
        if (el.id) return `#${CSS.escape(el.id)}`;
        const name = el.getAttribute("aria-label") || (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
        return `${el.tagName.toLowerCase()}${name ? ` "${name}"` : ""}`;
      };
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
      };
      const dialogs = [...document.querySelectorAll(DIALOG_SEL)].filter(visible).map(sel);
      const a = document.activeElement;
      const isBody = !a || a === document.body || a === document.documentElement;
      const inputs = [...document.querySelectorAll<HTMLInputElement>("input, select, textarea")].map((i) => `${i.checked ? 1 : 0}${i.value.length}`).join("");
      return {
        url: location.href,
        hash: `${document.body.innerHTML.length}|${document.querySelectorAll("*").length}|${inputs}`,
        dialogs,
        focus: { selector: isBody ? "<body>" : sel(a!), isBody, inDialog: !!a?.closest(DIALOG_SEL) },
      };
    },
    { DIALOG_SEL },
  );
}

/**
 * Hace el "clic" como lo haría alguien sin mouse: enfoca el elemento y presiona Enter (o Espacio).
 * Si no es enfocable o no responde al teclado, lo reporta y hace el clic con mouse para seguir el flujo.
 */
async function clickWithKeyboard(
  page: Page,
  loc: Locator,
  selector: string,
  lang: Lang,
): Promise<{ how: StepReport["how"]; finding?: Finding; error?: string }> {
  // Clic con mouse como último recurso; si falla (ej: otro elemento lo tapa), devolvemos el error
  // sin perder el hallazgo de teclado.
  const mouseClick = async () => {
    try {
      await loc.click({ timeout: 5_000 });
      await settle(page);
      return undefined;
    } catch (e) {
      const msg = (e as Error).message;
      const covered = /intercepts pointer events/.test(msg);
      return covered
        ? tr(lang, "Tampoco se pudo hacer clic con mouse: otro elemento lo tapa (¿un modal abierto?).", "A mouse click failed too: another element covers it (an open modal?).")
        : msg.split("\n")[0];
    }
  };
  await loc.waitFor({ state: "visible", timeout: 10_000 }).catch(() => {
    throw new UserError(tr(lang, "No encontré el elemento en la página.", "Couldn't find the element on the page."));
  });
  const info = await loc.evaluate((el) => {
    const h = el as HTMLElement;
    const focusable = h.tabIndex >= 0 && !(h as HTMLButtonElement).disabled && !h.closest("[inert]");
    const tag = h.tagName.toLowerCase();
    const type = (h as HTMLInputElement).type;
    const space = (tag === "input" && ["checkbox", "radio"].includes(type)) || h.getAttribute("role") === "checkbox" || h.getAttribute("role") === "switch";
    const html = h.outerHTML.slice(0, 120);
    return { focusable, space, html };
  });
  const node = { selector, html: info.html };

  if (!info.focusable) {
    const error = await mouseClick();
    return {
      how: "mouse",
      error,
      finding: {
        id: "flow/not-keyboard-operable",
        severity: "critical",
        title: tr(lang, "Este paso no se puede hacer con teclado: el elemento no recibe foco", "This step can't be done with a keyboard: the element can't receive focus"),
        who: tr(lang, "Personas que no usan mouse: el flujo queda bloqueado acá.", "People who don't use a mouse: the flow is blocked here."),
        fix: tr(lang, 'Usá `<button>` (o `<a href>` si navega). Si tiene que ser un div: `role="button" tabindex="0"` y manejar Enter y Espacio.', 'Use `<button>` (or `<a href>` if it navigates). If it must be a div: `role="button" tabindex="0"` and handle Enter and Space.'),
        wcag: ["2.1.1"],
        nodes: [node],
      },
    };
  }

  // Medimos el estado DESPUÉS de enfocar: el foco solo ya puede cambiar clases o estilos.
  await loc.focus();
  await page.waitForTimeout(50);
  const before = await state(page);
  await page.keyboard.press(info.space ? "Space" : "Enter");
  await settle(page);
  let after = await state(page).catch(() => null); // null: navegó y el contexto cambió
  if (!after || after.hash !== before.hash || after.url !== before.url || after.dialogs.length !== before.dialogs.length) return { how: "keyboard" };

  // Con Enter no pasó nada: probamos Espacio (algunos controles solo responden a uno).
  if (!info.space) {
    await page.keyboard.press("Space");
    await settle(page);
    after = await state(page).catch(() => null);
    if (!after || after.hash !== before.hash || after.url !== before.url) {
      return {
        how: "keyboard",
        finding: {
          id: "flow/enter-not-handled",
          severity: "moderate",
          title: tr(lang, "El control responde a Espacio pero no a Enter", "The control responds to Space but not Enter"),
          fix: tr(lang, "Los botones se activan con Enter y Espacio. Usá `<button>`, que maneja ambos.", "Buttons activate with both Enter and Space. Use `<button>`, which handles both."),
          wcag: ["2.1.1"],
          nodes: [node],
        },
      };
    }
  }

  // Ninguna tecla funcionó: hacemos clic con mouse para ver si el clic sí hace algo.
  const error = await mouseClick();
  if (error) return { how: "mouse", error };
  after = await state(page).catch(() => null);
  const mouseWorked = !after || after.hash !== before.hash || after.url !== before.url;
  return {
    how: "mouse",
    finding: mouseWorked
      ? {
          id: "flow/keyboard-not-handled",
          severity: "critical",
          title: tr(lang, "El elemento recibe foco pero no responde a Enter ni Espacio (con mouse sí funciona)", "The element gets focus but doesn't respond to Enter or Space (it works with a mouse)"),
          who: tr(lang, "Personas que no usan mouse: el flujo queda bloqueado acá.", "People who don't use a mouse: the flow is blocked here."),
          fix: tr(lang, "Usá `<button>`. Si es un elemento con `role=\"button\"`, manejá `keydown` para Enter y Espacio.", 'Use `<button>`. If it\'s an element with `role="button"`, handle `keydown` for Enter and Space.'),
          wcag: ["2.1.1"],
          nodes: [node],
        }
      : undefined,
  };
}

async function settle(page: Page) {
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  await page.waitForTimeout(300);
}

function focusChecks(before: State, after: State, navigated: boolean, lang: Lang): Finding[] {
  if (navigated) return [];
  const f: Finding[] = [];
  const opened = after.dialogs.filter((d) => !before.dialogs.includes(d));
  const closed = before.dialogs.filter((d) => !after.dialogs.includes(d));
  if (opened.length && !after.focus.inDialog) {
    f.push({
      id: "flow/dialog-focus-not-moved",
      severity: "critical",
      title: tr(lang, `Se abrió un diálogo (${opened[0]}) pero el foco quedó afuera`, `A dialog opened (${opened[0]}) but focus stayed outside`),
      who: tr(lang, "Usuarios de lector de pantalla (no se enteran de que se abrió) y de teclado (siguen tabulando detrás).", "Screen reader users (they don't know it opened) and keyboard users (they keep tabbing behind it)."),
      detail: tr(lang, `El foco está en ${after.focus.selector}.`, `Focus is on ${after.focus.selector}.`),
      fix: tr(lang, "Usá `<dialog>` con `showModal()` (mueve el foco solo) o enfocá el primer elemento / el título del diálogo al abrirlo.", "Use `<dialog>` with `showModal()` (moves focus automatically) or focus the first element / dialog title on open."),
      wcag: ["2.4.3"],
    });
  }
  if (closed.length && after.focus.isBody) {
    f.push({
      id: "flow/focus-lost-on-close",
      severity: "serious",
      title: tr(lang, "Al cerrar el diálogo el foco se perdió", "Focus was lost when the dialog closed"),
      who: tr(lang, "Usuarios de teclado y lector de pantalla: vuelven al principio de la página.", "Keyboard and screen reader users: they're sent back to the top of the page."),
      fix: tr(lang, "Al cerrar, devolvé el foco al botón que abrió el diálogo (`<dialog>` nativo lo hace solo).", "On close, return focus to the button that opened the dialog (native `<dialog>` does this for you)."),
      wcag: ["2.4.3"],
    });
  } else if (!closed.length && !before.focus.isBody && after.focus.isBody) {
    f.push({
      id: "flow/focus-lost",
      severity: "serious",
      title: tr(lang, `El foco se perdió (estaba en ${before.focus.selector})`, `Focus was lost (it was on ${before.focus.selector})`),
      detail: tr(lang, "El elemento enfocado desapareció o se re-renderizó y el foco volvió a <body>.", "The focused element disappeared or re-rendered and focus fell back to <body>."),
      fix: tr(lang, "Si el elemento se reemplaza, mové el foco a algo con sentido (el siguiente paso, el mensaje de resultado o el título).", "If the element is replaced, move focus somewhere meaningful (next step, result message or heading)."),
      wcag: ["2.4.3"],
    });
  }
  return f;
}

/** Registra los nodos agregados durante el paso, para saber qué apareció en pantalla. */
async function watchMutations(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __a11yMcpAdded?: Element[]; __a11yMcpMo?: MutationObserver };
    w.__a11yMcpMo?.disconnect();
    w.__a11yMcpAdded = [];
    w.__a11yMcpMo = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "characterData" && m.target.parentElement) w.__a11yMcpAdded!.push(m.target.parentElement);
        for (const n of m.addedNodes) {
          if (n.nodeType === 1) w.__a11yMcpAdded!.push(n as Element);
          else if (n.nodeType === 3 && n.parentElement) w.__a11yMcpAdded!.push(n.parentElement);
        }
      }
    });
    w.__a11yMcpMo.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
}

async function announcementChecks(page: Page, after: State, lang: Lang): Promise<Finding[]> {
  // Si el foco se movió a un diálogo, lo nuevo se anuncia por el foco: no hace falta live region.
  if (after.focus.inDialog) return [];
  const silent = await page.evaluate(
    ({ LIVE_SEL, DIALOG_SEL }) => {
      const w = window as unknown as { __a11yMcpAdded?: Element[]; __a11yMcpMo?: MutationObserver };
      w.__a11yMcpMo?.disconnect();
      const added = w.__a11yMcpAdded ?? [];
      const active = document.activeElement;
      const texts = new Set<string>();
      for (const el of added) {
        if (!el.isConnected || el.closest("[data-a11y-mcp-overlay]")) continue;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (r.width === 0 || r.height === 0 || s.visibility === "hidden") continue;
        if (el.closest(LIVE_SEL) || el.closest(DIALOG_SEL) || el.querySelector(LIVE_SEL)) continue;
        if (active && (el.contains(active) || active.contains(el))) continue;
        // Inputs que cambian de valor no son "mensajes".
        if (el.closest("input, select, textarea, option, [contenteditable]")) continue;
        const text = ((el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim();
        if (text.length >= 2 && text.length <= 160) texts.add(text);
      }
      return [...texts].slice(0, 5);
    },
    { LIVE_SEL, DIALOG_SEL },
  );
  if (!silent.length) return [];
  return [
    {
      id: "flow/unannounced-message",
      severity: "moderate",
      title: tr(lang, "Apareció contenido nuevo que el lector de pantalla no anuncia", "New content appeared that screen readers won't announce"),
      who: tr(lang, "Usuarios de lector de pantalla: no se enteran del resultado de su acción.", "Screen reader users: they never learn the result of their action."),
      detail: tr(lang, `Texto nuevo fuera de una live region: ${silent.map((t) => `"${t}"`).join(", ")}.`, `New text outside any live region: ${silent.map((t) => `"${t}"`).join(", ")}.`) +
        tr(lang, " Si es un mensaje de estado o error (no solo contenido nuevo), tiene que anunciarse.", " If it's a status or error message (not just new content), it must be announced."),
      fix: tr(lang, 'Poné los mensajes en un contenedor que ya exista en la página con `role="status"` (informativos) o `role="alert"` (errores), o mové el foco al mensaje.', 'Put messages in a container that already exists on the page with `role="status"` (info) or `role="alert"` (errors), or move focus to the message.'),
      wcag: ["4.1.3"],
    },
  ];
}

async function formErrorChecks(page: Page, lang: Lang): Promise<Finding[]> {
  const bad = await page.evaluate(() =>
    [...document.querySelectorAll('[aria-invalid="true"]')]
      .filter((el) => !el.getAttribute("aria-describedby") && !el.getAttribute("aria-errormessage"))
      .map((el) => (el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}[name="${el.getAttribute("name") ?? ""}"]`)),
  );
  if (!bad.length) return [];
  return [
    {
      id: "flow/error-not-associated",
      severity: "serious",
      title: tr(lang, "Campos marcados como inválidos sin un mensaje de error asociado", "Fields marked invalid without an associated error message"),
      who: tr(lang, "Usuarios de lector de pantalla: escuchan \"inválido\" pero no qué está mal.", 'Screen reader users: they hear "invalid" but not what\'s wrong.'),
      fix: tr(lang, 'Asociá el mensaje: `<input aria-invalid="true" aria-describedby="email-error">` + `<p id="email-error">Ingresá un email válido</p>`.', 'Link the message: `<input aria-invalid="true" aria-describedby="email-error">` + `<p id="email-error">Enter a valid email</p>`.'),
      wcag: ["3.3.1"],
      count: bad.length,
      nodes: bad.map((s) => ({ selector: s })),
    },
  ];
}
