import { chromium, type Browser, type Page } from "playwright";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { z } from "zod";

/**
 * Un único Chromium compartido por todas las tools.
 * Lanzarlo cuesta ~1s, así que lo levantamos la primera vez y lo reutilizamos.
 * Cada llamada a una tool abre su propio contexto (cookies/estado aislados).
 */
let browserPromise: Promise<Browser> | null = null;

function getBrowser(): Promise<Browser> {
  browserPromise ??= launchBrowser().catch((err) => {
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
 */
async function launchBrowser(): Promise<Browser> {
  const headless = true;

  const custom = process.env.A11YMCP_BROWSER_PATH;
  if (custom) return chromium.launch({ headless, executablePath: custom });

  if (existsSync(chromium.executablePath())) return chromium.launch({ headless });

  if (process.env.A11YMCP_NO_SYSTEM_BROWSER !== "1") {
    for (const channel of ["chrome", "msedge"]) {
      try {
        const b = await chromium.launch({ headless, channel });
        console.error(`a11y-agent-mcp: usando ${channel} del sistema`);
        return b;
      } catch {
        // no está instalado: probamos el siguiente
      }
    }
  }

  console.error("a11y-agent-mcp: no encontré Chrome; descargando Chromium (una sola vez, ~100 MB)…");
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
            new Error(
              "No pude descargar Chromium. Instalá Google Chrome, o corré `npx playwright install chromium`, " +
                "o definí A11YMCP_BROWSER_PATH con la ruta a un Chrome/Chromium.",
            ),
          ),
    );
  });
}

export async function closeBrowser() {
  if (!browserPromise) return;
  const b = await browserPromise;
  browserPromise = null;
  await b.close();
}

/** Parámetros comunes: qué página abrir. Se aceptan URL o HTML suelto. */
export const targetShape = {
  url: z
    .string()
    .optional()
    .describe("URL a analizar (http://localhost:3000/checkout, https://..., file://...)."),
  html: z
    .string()
    .optional()
    .describe("HTML a analizar directamente, útil para revisar un componente sin levantar un servidor."),
  viewport: z
    .enum(["desktop", "mobile"])
    .default("desktop")
    .describe("Tamaño de pantalla a emular."),
  wait_ms: z
    .number()
    .int()
    .min(0)
    .max(15000)
    .default(0)
    .describe("Espera extra después de cargar, para apps que renderizan tarde."),
};

export type Target = {
  url?: string;
  html?: string;
  viewport: "desktop" | "mobile";
  wait_ms: number;
};

/** Abre la página, ejecuta `fn` y siempre cierra el contexto. */
export async function withPage<T>(target: Target, fn: (page: Page) => Promise<T>): Promise<T> {
  if (!target.url && !target.html) {
    throw new Error("Pasá `url` o `html`.");
  }
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: target.viewport === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    isMobile: target.viewport === "mobile",
    hasTouch: target.viewport === "mobile",
  });
  const page = await context.newPage();
  try {
    if (target.url) {
      await page.goto(target.url, { waitUntil: "load", timeout: 30_000 });
    } else {
      await page.setContent(target.html!, { waitUntil: "load" });
    }
    if (target.wait_ms) await page.waitForTimeout(target.wait_ms);
    return await fn(page);
  } finally {
    await context.close();
  }
}

export function describeTarget(t: Target) {
  return t.url ?? "(HTML en línea)";
}
