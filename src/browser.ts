import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { resolveLang, tr, type Lang } from "./i18n.js";

/**
 * Un único Chromium compartido por todas las tools.
 * Lanzarlo cuesta ~1s, así que lo levantamos la primera vez y lo reutilizamos.
 * Cada llamada a una tool abre su propio contexto (cookies/estado aislados).
 */
let browserPromise: Promise<Browser> | null = null;

function getBrowser(): Promise<Browser> {
  browserPromise ??= launchBrowser()
    .then((b) => {
      // Si Chrome se cae (o lo cierran), la próxima llamada lanza uno nuevo.
      b.on("disconnected", () => {
        browserPromise = null;
      });
      return b;
    })
    .catch((err) => {
      browserPromise = null; // permitir reintentar en la próxima llamada
      throw err;
    });
  return browserPromise;
}

/**
 * Quien instala con `npx a11y-agent-mcp` no tiene el Chromium de Playwright.
 * Orden de búsqueda:
 *   0. A11YMCP_BROWSER_PATH: ruta explícita a un ejecutable de Chrome/Chromium.
 *   1. Chromium de Playwright, si ya está descargado.
 *   2. Chrome o Edge instalados en el sistema (no descarga nada).
 *   3. Descargar Chromium una sola vez (~100 MB) y usarlo.
 * A11YMCP_HEADLESS=0 abre una ventana visible (útil para depurar flujos).
 */
async function launchBrowser(): Promise<Browser> {
  const headless = process.env.A11YMCP_HEADLESS !== "0";

  const custom = process.env.A11YMCP_BROWSER_PATH;
  if (custom) return chromium.launch({ headless, executablePath: custom });

  if (existsSync(chromium.executablePath())) return chromium.launch({ headless });

  if (process.env.A11YMCP_NO_SYSTEM_BROWSER !== "1") {
    for (const channel of ["chrome", "msedge"]) {
      try {
        const b = await chromium.launch({ headless, channel });
        console.error(`a11y-agent-mcp: using system ${channel}`);
        return b;
      } catch {
        // no está instalado: probamos el siguiente
      }
    }
  }

  console.error("a11y-agent-mcp: Chrome not found; downloading Chromium (once, ~100 MB)…");
  await installChromium();
  return chromium.launch({ headless });
}

function installChromium(): Promise<void> {
  // Usamos el CLI de la misma versión de Playwright que tenemos como dependencia.
  // `playwright/cli` no está en sus "exports", así que lo ubicamos desde su package.json.
  const pkgJson = createRequire(import.meta.url).resolve("playwright/package.json");
  const cli = path.join(path.dirname(pkgJson), "cli.js");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "install", "chromium"], {
      // ¡Importante! stdout del hijo va a NUESTRO stderr: stdout es el canal del protocolo MCP.
      stdio: ["ignore", process.stderr, process.stderr],
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(
            new UserError(
              "Could not download Chromium. Install Google Chrome, run `npx playwright install chromium`, " +
                "or set A11YMCP_BROWSER_PATH to a Chrome/Chromium executable.",
            ),
          ),
    );
  });
}

export async function closeBrowser() {
  if (!browserPromise) return;
  const b = await browserPromise.catch(() => null);
  browserPromise = null;
  await b?.close();
}

/** Error con un mensaje pensado para la persona (se muestra tal cual, sin stack). */
export class UserError extends Error {}

export const NAV_TIMEOUT = Number(process.env.A11YMCP_TIMEOUT_MS) || 30_000;

/* ------------------------------------------------------------------------------------------------
 * Acciones: pasos que se ejecutan antes de analizar (abrir un modal, loguearse, completar un form).
 * ---------------------------------------------------------------------------------------------- */

export const ACTIONS = [
  "click", "fill", "type", "press", "hover", "focus", "select", "check", "uncheck",
  "wait_for", "wait", "goto", "scroll",
] as const;

export const stepSchema = z.object({
  action: z.enum(ACTIONS).describe("What to do."),
  selector: z
    .string()
    .optional()
    .describe(
      "Playwright selector of the element: CSS ('#pay'), text ('text=Pay now') or role " +
        "('role=button[name=\"Pay now\"]'). Optional for press/wait/goto/scroll.",
    ),
  value: z
    .string()
    .optional()
    .describe(
      "fill/type: text to enter. select: option value or label. press: key (Enter, Escape, Tab, ArrowDown…). " +
        "goto: URL. scroll: pixels.",
    ),
  ms: z.number().int().min(0).max(30000).optional().describe("wait: milliseconds. wait_for: timeout."),
  label: z.string().optional().describe("Human description of the step, shown in the report (e.g. 'Open the cart')."),
});
export type Step = z.infer<typeof stepSchema>;

export function describeStep(s: Step, lang: Lang) {
  if (s.label) return s.label;
  const sel = s.selector ? ` \`${s.selector}\`` : "";
  const val = s.value ? ` "${s.value}"` : "";
  const es: Record<Step["action"], string> = {
    click: `Clic en${sel}`, fill: `Completar${sel} con${val}`, type: `Escribir${val} en${sel}`,
    press: `Tecla${val || " Enter"}${sel ? ` en${sel}` : ""}`, hover: `Pasar el mouse por${sel}`, focus: `Enfocar${sel}`,
    select: `Elegir${val} en${sel}`, check: `Marcar${sel}`, uncheck: `Desmarcar${sel}`,
    wait_for: `Esperar a que aparezca${sel}`, wait: `Esperar ${s.ms ?? 500} ms`, goto: `Ir a${val || sel}`,
    scroll: `Scroll${sel ? ` hasta${sel}` : ""}`,
  };
  const en: Record<Step["action"], string> = {
    click: `Click${sel}`, fill: `Fill${sel} with${val}`, type: `Type${val} into${sel}`,
    press: `Press${val || " Enter"}${sel ? ` on${sel}` : ""}`, hover: `Hover${sel}`, focus: `Focus${sel}`,
    select: `Select${val} in${sel}`, check: `Check${sel}`, uncheck: `Uncheck${sel}`,
    wait_for: `Wait for${sel}`, wait: `Wait ${s.ms ?? 500} ms`, goto: `Go to${val || sel}`,
    scroll: `Scroll${sel ? ` to${sel}` : ""}`,
  };
  return (lang === "es" ? es : en)[s.action];
}

export async function runStep(page: Page, s: Step, lang: Lang) {
  const timeout = s.ms ?? 10_000;
  const loc = () => {
    if (!s.selector) throw new UserError(tr(lang, `La acción "${s.action}" necesita \`selector\`.`, `Action "${s.action}" needs a \`selector\`.`));
    return page.locator(s.selector).first();
  };
  try {
    switch (s.action) {
      case "click": await loc().click({ timeout }); break;
      case "fill": await loc().fill(s.value ?? "", { timeout }); break;
      case "type": await loc().pressSequentially(s.value ?? "", { timeout }); break;
      case "press":
        if (s.selector) await loc().press(s.value ?? "Enter", { timeout });
        else await page.keyboard.press(s.value ?? "Enter");
        break;
      case "hover": await loc().hover({ timeout }); break;
      case "focus": await loc().focus({ timeout }); break;
      case "select": await loc().selectOption(s.value ?? "", { timeout }); break;
      case "check": await loc().check({ timeout }); break;
      case "uncheck": await loc().uncheck({ timeout }); break;
      case "wait_for": await loc().waitFor({ state: "visible", timeout }); break;
      case "wait": await page.waitForTimeout(s.ms ?? 500); break;
      case "goto": await page.goto(normalizeUrl(s.value ?? s.selector ?? ""), { waitUntil: "load", timeout: NAV_TIMEOUT }); break;
      case "scroll":
        if (s.selector) await loc().scrollIntoViewIfNeeded({ timeout });
        else await page.mouse.wheel(0, Number(s.value ?? 800));
        break;
    }
  } catch (e) {
    if (e instanceof UserError) throw e;
    const msg = (e as Error).message.split("\n")[0];
    throw new UserError(tr(lang, `Falló el paso "${describeStep(s, lang)}": ${msg}`, `Step "${describeStep(s, lang)}" failed: ${msg}`));
  }
  // Dejamos que la UI reaccione (render de React, animaciones cortas, navegación).
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  await page.waitForTimeout(200);
}

/* ------------------------------------------------------------------------------------------------
 * Parámetros comunes: qué página abrir y en qué condiciones.
 * ---------------------------------------------------------------------------------------------- */

export const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844 },
} as const;

export const langShape = {
  lang: z
    .enum(["es", "en"])
    .optional()
    .describe("Report language. Use the language of the conversation with the user."),
};

export const formatShape = {
  format: z
    .enum(["markdown", "json"])
    .default("markdown")
    .describe("'markdown' (default) for reading; 'json' for structured data (CI, dashboards, diffs)."),
};

export const targetShape = {
  url: z
    .string()
    .optional()
    .describe("URL to analyze (http://localhost:3000/checkout, https://…, file://…, or a local .html path)."),
  html: z
    .string()
    .optional()
    .describe("HTML to analyze directly; handy to check a component without running a server."),
  viewport: z.enum(["desktop", "tablet", "mobile"]).default("desktop").describe("Screen size to emulate."),
  color_scheme: z
    .enum(["light", "dark"])
    .optional()
    .describe("Emulate prefers-color-scheme. Use 'dark' to check contrast in dark mode."),
  reduced_motion: z.boolean().optional().describe("Emulate prefers-reduced-motion: reduce."),
  actions: z
    .array(stepSchema)
    .max(30)
    .optional()
    .describe(
      "Steps to run BEFORE analyzing, to reach a state: open a modal or menu, log in, fill a form, " +
        "trigger validation errors. Example: [{action:'click', selector:'text=Add to cart'}].",
    ),
  wait_for: z
    .string()
    .optional()
    .describe("Selector to wait for before analyzing (better than wait_ms for apps that render late)."),
  wait_ms: z.number().int().min(0).max(15000).default(0).describe("Extra wait after loading, in ms."),
  storage_state: z
    .string()
    .optional()
    .describe("Path to a Playwright storageState JSON (cookies + localStorage) to analyze logged-in pages."),
  headers: z
    .record(z.string(), z.string())
    .optional()
    .describe("Extra HTTP headers (e.g. Authorization for a staging environment)."),
  ...langShape,
};

const targetSchema = z.object(targetShape);
export type Target = z.output<typeof targetSchema>;

/** Rutas locales ("./index.html", "/abs/page.html") → file://. Sin esquema → http://. */
export function normalizeUrl(u: string) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
  const local = path.resolve(u);
  if (existsSync(local)) return pathToFileURL(local).href;
  return `http://${u}`;
}

export function describeTarget(t: { url?: string; html?: string }) {
  return t.url ?? "(inline HTML)";
}

export async function newContext(target: Target) {
  const browser = await getBrowser();
  const vp = VIEWPORTS[target.viewport];
  const opts: BrowserContextOptions = {
    viewport: vp,
    isMobile: target.viewport === "mobile",
    hasTouch: target.viewport !== "desktop",
    colorScheme: target.color_scheme,
    reducedMotion: target.reduced_motion ? "reduce" : undefined,
    extraHTTPHeaders: target.headers,
  };
  if (target.storage_state) {
    if (!existsSync(target.storage_state)) {
      throw new UserError(`storage_state not found: ${target.storage_state}`);
    }
    opts.storageState = target.storage_state;
  }
  return browser.newContext(opts);
}

/** Navega a la URL (o carga el HTML), ejecuta las acciones previas y las esperas. */
export type LoadOptions = { skipActions?: boolean; failOnHttpError?: boolean };

export async function loadTarget(page: Page, target: Target, opts: LoadOptions = {}) {
  const lang = resolveLang(target.lang);
  if (target.url) {
    const url = normalizeUrl(target.url);
    let status = 0;
    try {
      status = (await page.goto(url, { waitUntil: "load", timeout: NAV_TIMEOUT }))?.status() ?? 0;
    } catch (e) {
      throw friendlyNavError(e as Error, url, lang);
    }
    if (status >= 400) {
      if (opts.failOnHttpError) throw new UserError(`HTTP ${status}`);
      console.error(`a11y-agent-mcp: ${url} returned HTTP ${status}`);
    }
  } else {
    await page.setContent(target.html!, { waitUntil: "load" });
  }
  if (target.wait_for) {
    await page
      .locator(target.wait_for)
      .first()
      .waitFor({ state: "visible", timeout: NAV_TIMEOUT })
      .catch(() => {
        throw new UserError(tr(lang, `No apareció \`${target.wait_for}\` en la página.`, `\`${target.wait_for}\` never appeared on the page.`));
      });
  }
  if (target.wait_ms) await page.waitForTimeout(target.wait_ms);
  if (!opts.skipActions) for (const s of target.actions ?? []) await runStep(page, s, lang);
}

function friendlyNavError(e: Error, url: string, lang: Lang) {
  const m = e.message;
  if (/ERR_CONNECTION_REFUSED/.test(m))
    return new UserError(
      tr(
        lang,
        `No pude conectarme a ${url}. ¿Está corriendo el servidor de desarrollo?`,
        `Could not connect to ${url}. Is the dev server running?`,
      ),
    );
  if (/ERR_NAME_NOT_RESOLVED/.test(m))
    return new UserError(tr(lang, `No existe el dominio de ${url}.`, `Could not resolve the domain of ${url}.`));
  if (/ERR_FILE_NOT_FOUND/.test(m))
    return new UserError(tr(lang, `No existe el archivo ${url}.`, `File not found: ${url}.`));
  if (/Timeout/i.test(m))
    return new UserError(
      tr(
        lang,
        `${url} tardó más de ${NAV_TIMEOUT / 1000}s en cargar (podés subir A11YMCP_TIMEOUT_MS).`,
        `${url} took more than ${NAV_TIMEOUT / 1000}s to load (you can raise A11YMCP_TIMEOUT_MS).`,
      ),
    );
  return new UserError(m.split("\n")[0]);
}

/** Abre la página, ejecuta `fn` y siempre cierra el contexto. */
export async function withPage<T>(
  target: Target,
  fn: (page: Page) => Promise<T>,
  opts: LoadOptions = {},
): Promise<T> {
  if (!target.url && !target.html) {
    throw new UserError(tr(resolveLang(target.lang), "Pasá `url` o `html`.", "Pass `url` or `html`."));
  }
  const context = await newContext(target);
  const page = await context.newPage();
  try {
    await loadTarget(page, target, opts);
    return await fn(page);
  } finally {
    await context.close().catch(() => {});
  }
}
