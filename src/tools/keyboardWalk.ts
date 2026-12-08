import { z } from "zod";
import type { Page } from "playwright";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describeTarget, targetShape, withPage, type Target } from "../browser.js";

type Stop = {
  idx: number;
  selector: string;
  label: string; // ej: button "Cerrar"
  hasName: boolean;
  focusVisible: boolean;
  visible: boolean;
  top: number;
  inDialog: boolean;
};

type Issue = { severity: "🔴" | "🟠" | "🟡"; title: string; detail: string; fix: string };

const IDX = "data-a11y-mcp-idx";

export function registerKeyboardWalk(server: McpServer) {
  server.registerTool(
    "keyboard_walk",
    {
      title: "Recorrer la página solo con teclado",
      description:
        "Navega la página con Tab como lo haría una persona que no usa mouse y reporta: elementos " +
        "clickeables a los que no se llega con teclado, foco invisible, controles sin nombre accesible, " +
        "trampas de foco, saltos en el orden de tabulación y modales que no se cierran con Escape. " +
        "Detecta problemas que axe-core no puede ver. Usala sobre formularios, menús, modales y flujos críticos.",
      inputSchema: {
        ...targetShape,
        max_steps: z
          .number()
          .int()
          .min(5)
          .max(200)
          .default(60)
          .describe("Cantidad máxima de veces que se presiona Tab."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      const target = args as Target;
      const report = await withPage(target, (page) => walk(page, args.max_steps));
      return { content: [{ type: "text", text: format(describeTarget(target), report) }] };
    },
  );
}

async function walk(page: Page, maxSteps: number) {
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
      el.matches(FOCUSABLE) && !(el as HTMLElement).hasAttribute("disabled") &&
      (el as HTMLElement).tabIndex >= 0;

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
        const sibs = cur.parentElement
          ? [...cur.parentElement.children].filter((c) => c.tagName === cur!.tagName)
          : [];
        parts.unshift(sibs.length > 1 ? `${tag}:nth-of-type(${sibs.indexOf(cur) + 1})` : tag);
        cur = cur.parentElement;
      }
      return parts.join(" > ");
    };

    const styleKey = (el: Element) => {
      const s = getComputedStyle(el);
      return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor,
        s.borderColor, s.color, s.textDecorationLine].join("|");
    };

    const all = [...document.querySelectorAll("*")];
    const baseline: Record<string, string> = {};
    const selectors: Record<string, string> = {};
    // Separamos visibles de ocultos: menús cerrados, modales sin abrir, etc. no cuentan como "faltantes".
    const visibleIdx: number[] = [];
    let hiddenCount = 0;
    all.forEach((el, i) => {
      if (isFocusable(el)) {
        el.setAttribute(IDX, String(i));
        baseline[i] = styleKey(el);
        selectors[i] = selectorOf(el);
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
        unreachable.push({
          selector: selectorOf(el),
          text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
        });
      }
    }
    return { baseline, selectors, unreachable, visibleIdx, hiddenCount };
  }, IDX);

  // 2) Recorrido con Tab.
  const stops: Stop[] = [];
  let trap: Stop[] | null = null;
  let reachedEnd = false;

  for (let step = 0; step < maxSteps; step++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(
      ({ IDX, baseline }) => {
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) return null;
        const idx = Number(el.getAttribute(IDX) ?? -1);
        const s = getComputedStyle(el);
        const key = [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor,
          s.borderColor, s.color, s.textDecorationLine].join("|");
        const hasOutline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
        const r = el.getBoundingClientRect();
        const visible = r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.opacity !== "0" &&
          r.right > 0 && r.bottom > -window.scrollY && r.left < window.innerWidth + 1;
        return {
          idx,
          focusVisible: hasOutline || (idx >= 0 && baseline[idx] !== undefined && baseline[idx] !== key),
          visible,
          top: r.top + window.scrollY,
          inDialog: !!el.closest('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'),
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
    const label = (snap.split("\n")[0] ?? "").replace(/^-\s*/, "").replace(/:$/, "").trim() || "(sin rol)";
    const hasName = /"[^"]+"/.test(label);

    const seenAt = stops.findIndex((s) => s.idx === info.idx && info.idx >= 0);
    const stop: Stop = { ...info, selector: pre.selectors[info.idx] ?? "(elemento dinámico)", label, hasName };
    if (seenAt >= 0) {
      // Volvimos a un elemento ya visitado sin pasar por el final del documento.
      trap = stops.slice(seenAt);
      break;
    }
    stops.push(stop);
  }

  // 3) Si hay un modal abierto, ¿se cierra con Escape?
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

function format(where: string, r: Awaited<ReturnType<typeof walk>>) {
  const issues: Issue[] = [];

  for (const u of r.pre.unreachable.slice(0, 10)) {
    issues.push({
      severity: "🔴",
      title: `No se puede usar con teclado: \`${u.selector}\`${u.text ? ` ("${u.text}")` : ""}`,
      detail: "Parece clickeable (cursor pointer u onclick) pero no recibe foco con Tab.",
      fix: "Usá `<button>` (o `<a href>` si navega). Si tiene que ser un div: `role=\"button\" tabindex=\"0\"` y manejar Enter y Espacio.",
    });
  }

  if (r.trap) {
    const allDialog = r.trap.every((s) => s.inDialog);
    issues.push({
      severity: allDialog ? "🟡" : "🔴",
      title: allDialog ? "El foco circula dentro de un modal" : "Trampa de foco",
      detail:
        `Tab vuelve a \`${r.trap[0].selector}\` después de ${r.trap.length} elemento(s), sin llegar al resto de la página. ` +
        (allDialog
          ? "En un modal abierto es lo esperado, siempre que se pueda cerrar con Escape."
          : "La persona queda atrapada y no puede llegar al resto del contenido."),
      fix: allDialog
        ? "Verificá que Escape cierre el modal y que el foco vuelva al botón que lo abrió."
        : "Revisá los handlers de keydown/focus que fuerzan el foco, o los `tabindex` positivos.",
    });
  }

  if (r.escape === "stays") {
    issues.push({
      severity: "🔴",
      title: "El modal no se cierra con Escape",
      detail: "Hay un diálogo abierto y presionar Escape no lo cierra.",
      fix: "Usá `<dialog>` nativo con `showModal()` (Escape funciona solo) o escuchá `keydown` con Escape para cerrarlo.",
    });
  }

  const noName = r.stops.filter((s) => !s.hasName);
  if (noName.length) {
    issues.push({
      severity: "🔴",
      title: `${noName.length} elemento(s) enfocable(s) sin nombre accesible`,
      detail: noName.slice(0, 8).map((s) => `\`${s.selector}\` se anuncia como "${s.label}"`).join("; "),
      fix: "Agregá texto visible o `aria-label` (ej: botones que son solo un ícono).",
    });
  }

  const noRing = r.stops.filter((s) => s.visible && !s.focusVisible);
  if (noRing.length) {
    issues.push({
      severity: "🟠",
      title: `${noRing.length} elemento(s) sin indicador de foco visible`,
      detail:
        "Cuando reciben foco no cambia nada visualmente, así que la persona no sabe dónde está. " +
        noRing.slice(0, 8).map((s) => `\`${s.selector}\``).join(", "),
      fix: "No uses `outline: none` sin reemplazo. Agregá por ejemplo `:focus-visible { outline: 2px solid; outline-offset: 2px }`.",
    });
  }

  const hidden = r.stops.filter((s) => !s.visible);
  if (hidden.length) {
    issues.push({
      severity: "🟠",
      title: `${hidden.length} elemento(s) invisible(s) reciben foco`,
      detail: "El foco \"desaparece\": " + hidden.slice(0, 8).map((s) => `\`${s.selector}\``).join(", "),
      fix: "Si está oculto, que no sea enfocable (`display:none`, `hidden`, `inert` o `tabindex=\"-1\"`). Los skip links tienen que mostrarse al recibir foco.",
    });
  }

  const jumps: string[] = [];
  for (let i = 1; i < r.stops.length; i++) {
    const a = r.stops[i - 1], b = r.stops[i];
    if (b.top < a.top - 80 && !b.inDialog) jumps.push(`\`${a.selector}\` → \`${b.selector}\``);
  }
  if (jumps.length) {
    issues.push({
      severity: "🟡",
      title: "El orden de foco salta hacia arriba",
      detail: `El foco vuelve a una zona anterior de la página: ${jumps.slice(0, 5).join("; ")}.`,
      fix: "Hacé que el orden del DOM coincida con el orden visual. Evitá `tabindex` positivos y reordenar con CSS (`order`, `flex-direction: row-reverse`).",
    });
  }

  // Enfocables visibles que Tab nunca alcanzó (solo tiene sentido si el recorrido terminó normalmente).
  if (r.reachedEnd && !r.trap) {
    const reached = new Set(r.stops.map((s) => s.idx));
    const missed = r.pre.visibleIdx.filter((i) => !reached.has(i));
    if (missed.length) {
      issues.push({
        severity: "🟡",
        title: `${missed.length} elemento(s) visible(s) que Tab no alcanzó`,
        detail:
          "Están en pantalla y parecen enfocables, pero el recorrido terminó sin pasar por ellos: " +
          missed.slice(0, 8).map((i) => `\`${r.pre.selectors[i]}\``).join(", ") +
          ". Puede ser un iframe, un `tabindex` mal puesto o JavaScript que mueve el foco.",
        fix: "Revisá si alguien que usa solo teclado necesita llegar ahí. Si no, que no sea enfocable.",
      });
    }
  }

  if (!r.reachedEnd && !r.trap) {
    issues.push({
      severity: "🟡",
      title: `Se cortó el recorrido después de ${r.maxSteps} Tabs`,
      detail: "La página tiene muchos elementos enfocables antes del contenido, o el análisis no terminó.",
      fix: "Si es una página larga, subí `max_steps`. Considerá agregar un skip link (\"Saltar al contenido\").",
    });
  }

  const out: string[] = [];
  out.push(`# Recorrido con teclado: ${where}`);
  out.push("");
  out.push(
    `Presioné Tab ${r.stops.length} ${r.stops.length === 1 ? "vez" : "veces"}. ` +
      `Hay ${r.pre.visibleIdx.length} elemento(s) enfocable(s) visible(s)` +
      (r.pre.hiddenCount
        ? ` y ${r.pre.hiddenCount} oculto(s) (menús cerrados, modales sin abrir, etc.), que no cuentan como problema.`
        : ".") +
      (r.escape === "closes" ? " El modal abierto se cierra correctamente con Escape ✅." : ""),
  );
  out.push("");
  if (issues.length === 0) {
    out.push("✅ No encontré problemas de navegación con teclado.");
  } else {
    out.push(`## Problemas (${issues.length})`);
    for (const i of issues) {
      out.push(`### ${i.severity} ${i.title}`);
      out.push(`- ${i.detail}`);
      out.push(`- **Cómo arreglarlo:** ${i.fix}`);
      out.push("");
    }
  }
  out.push("## Orden de tabulación");
  out.push("Esto es lo que va escuchando una persona que recorre la página con Tab y lector de pantalla:");
  r.stops.forEach((s, i) => {
    const flags = [!s.hasName && "sin nombre", s.visible && !s.focusVisible && "foco invisible", !s.visible && "oculto"]
      .filter(Boolean)
      .join(", ");
    out.push(`${i + 1}. ${s.label}: \`${s.selector}\`${flags ? ` ⚠️ ${flags}` : ""}`);
  });
  return out.join("\n");
}
