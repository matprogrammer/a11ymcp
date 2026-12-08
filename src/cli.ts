/**
 * CLI: las mismas tools, desde la terminal o un pipeline de CI.
 *
 *   npx a11y-agent-mcp audit http://localhost:3000 --fail-on serious
 *
 * Exit codes: 0 = ok · 1 = hay problemas de la severidad indicada o peor · 2 = error.
 * Acá SÍ podemos escribir en stdout: no estamos hablando MCP.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { closeBrowser, UserError } from "./browser.js";
import { resolveLang } from "./i18n.js";
import { countBySeverity, failsThreshold, SEVERITIES, toJson, type Severity, type ToolResult } from "./report.js";
import type { ToolDef } from "./tool.js";
import { TOOLS } from "./tools/index.js";

const COMMANDS: Record<string, string> = {
  audit: "audit_page",
  keyboard: "keyboard_walk",
  sr: "screen_reader_transcript",
  "screen-reader": "screen_reader_transcript",
  visual: "check_visual",
  flow: "check_flow",
  site: "audit_site",
  contrast: "check_contrast",
  palette: "check_palette",
};

const HELP = `a11y-agent-mcp — accessibility checks for AI agents and CI

Usage:
  a11y-agent-mcp                       Start the MCP server (stdio). This is what MCP clients run.
  a11y-agent-mcp all <url>             audit + keyboard + screen reader + visual checks
  a11y-agent-mcp audit <url>           axe-core (WCAG 2.2 AA by default)
  a11y-agent-mcp keyboard <url>        keyboard-only walk
  a11y-agent-mcp sr <url> [--speech]   screen reader view
  a11y-agent-mcp visual <url>          reflow, text spacing, motion
  a11y-agent-mcp site <url>            crawl and audit several pages
  a11y-agent-mcp flow <flow.json>      run a flow: { "url": "...", "steps": [{ "action": "click", "selector": "..." }] }
  a11y-agent-mcp contrast <fg> [bg]    contrast between two colors
  a11y-agent-mcp palette name=#hex …   contrast matrix of a palette

<url> can be http(s)://, file:// or a local .html path.

Options:
  --json                    Output JSON instead of markdown
  --out <file>              Write the report to a file
  --fail-on <level>         Exit 1 if there are issues of this severity or worse:
                            critical | serious (default) | moderate | minor | none
  --lang <es|en>            Report language (default: A11YMCP_LANG or system language)
  --viewport <v>            desktop | tablet | mobile
  --standard <s>            wcag2a | wcag2aa | wcag21aa | wcag22aa | wcag22aaa | en301549
  --selector <css>          Limit to part of the page
  --wait-for <selector>     Wait for an element before analyzing
  --dark                    Emulate dark mode
  --reduced-motion          Emulate prefers-reduced-motion
  --storage-state <file>    Playwright storageState JSON (logged-in pages)
  --screenshot <file.jpg>   Save an annotated screenshot (audit, keyboard)
  --max-pages <n>           Pages to crawl (site)
  --size <px> --bold --ui   Contrast options
  -h, --help                Show help
  -v, --version             Show version

Environment: A11YMCP_LANG, A11YMCP_BROWSER_PATH, A11YMCP_HEADLESS=0, A11YMCP_TIMEOUT_MS
`;

export async function runCli(argv: string[], version: string): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        out: { type: "string" },
        "fail-on": { type: "string" },
        lang: { type: "string" },
        viewport: { type: "string" },
        standard: { type: "string" },
        selector: { type: "string" },
        "wait-for": { type: "string" },
        dark: { type: "boolean" },
        "reduced-motion": { type: "boolean" },
        "storage-state": { type: "string" },
        screenshot: { type: "string" },
        "max-pages": { type: "string" },
        speech: { type: "boolean" },
        size: { type: "string" },
        bold: { type: "boolean" },
        ui: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (e) {
    console.error((e as Error).message + "\n\n" + HELP);
    return 2;
  }
  const { values: o, positionals } = parsed;
  if (o.version) {
    console.log(version);
    return 0;
  }
  const [cmd, ...rest] = positionals;
  if (o.help || !cmd || cmd === "help") {
    console.log(HELP);
    return 0;
  }

  const failOn = (o["fail-on"] ?? "serious") as Severity | "none";
  if (failOn !== "none" && !SEVERITIES.includes(failOn)) {
    console.error(`--fail-on must be one of: ${SEVERITIES.join(", ")}, none`);
    return 2;
  }

  const common = {
    lang: o.lang,
    viewport: o.viewport,
    standard: o.standard,
    selector: o.selector,
    wait_for: o["wait-for"],
    color_scheme: o.dark ? "dark" : undefined,
    reduced_motion: o["reduced-motion"] || undefined,
    storage_state: o["storage-state"],
  };

  try {
    const names = cmd === "all" ? ["audit_page", "keyboard_walk", "screen_reader_transcript", "check_visual"] : [COMMANDS[cmd]];
    if (!names[0]) throw new UserError(`Unknown command "${cmd}". Run with --help.`);

    const results: ToolResult[] = [];
    for (const name of names) {
      const tool = TOOLS.find((t) => t.name === name) as unknown as ToolDef;
      let args: Record<string, unknown>;
      switch (name) {
        case "check_contrast":
          if (!rest[0]) throw new UserError("Usage: contrast <foreground> [background]");
          args = { foreground: rest[0], background: rest[1], font_size_px: o.size ? Number(o.size) : undefined, bold: o.bold, usage: o.ui ? "ui" : undefined, lang: o.lang };
          break;
        case "check_palette": {
          const colors = Object.fromEntries(rest.map((p) => p.split("=") as [string, string]));
          args = { colors, lang: o.lang };
          break;
        }
        case "check_flow": {
          if (!rest[0]) throw new UserError("Usage: flow <flow.json>");
          const file = JSON.parse(readFileSync(rest[0], "utf8"));
          args = { ...stripUndefined(common), ...file };
          break;
        }
        case "audit_site":
          args = { ...common, url: rest[0], max_pages: o["max-pages"] ? Number(o["max-pages"]) : undefined };
          break;
        default:
          if (!rest[0]) throw new UserError(`Usage: ${cmd} <url>`);
          args = { ...common, url: rest[0], mode: o.speech ? "speech" : undefined, screenshot: o.screenshot ? true : undefined };
      }
      const input = pick(stripUndefined(args), tool.shape);
      const parsedArgs = z.object(tool.shape).safeParse(input);
      if (!parsedArgs.success) {
        throw new UserError(parsedArgs.error.issues.map((i) => `--${String(i.path[0] ?? "").replace(/_/g, "-")}: ${i.message}`).join("\n"));
      }
      const r = await tool.run(parsedArgs.data as never);
      results.push(r);
      if (o.screenshot && r.images?.[0]) {
        const file = names.length > 1 ? o.screenshot.replace(/(\.\w+)?$/, `-${name}$1`) : o.screenshot;
        writeFileSync(file, Buffer.from(r.images[0].data, "base64"));
        console.error(`Screenshot: ${file}`);
      }
    }

    const report = o.json
      ? JSON.stringify(results.length === 1 ? toJson(results[0]) : results.map(toJson), null, 2)
      : results.map((r) => r.markdown).join("\n\n---\n\n");
    if (o.out) {
      writeFileSync(o.out, report + "\n");
      console.error(`Report: ${o.out}`);
    } else {
      console.log(report);
    }

    const all = results.flatMap((r) => r.findings);
    const failed = failsThreshold(all, failOn);
    const c = countBySeverity(all);
    const lang = resolveLang(o.lang);
    console.error(
      (failed ? "✖ " : "✔ ") +
        (lang === "es"
          ? `críticos ${c.critical} · graves ${c.serious} · moderados ${c.moderate} · menores ${c.minor}${failOn !== "none" ? ` (falla con: ${failOn})` : ""}`
          : `critical ${c.critical} · serious ${c.serious} · moderate ${c.moderate} · minor ${c.minor}${failOn !== "none" ? ` (fail on: ${failOn})` : ""}`),
    );
    return failed ? 1 : 0;
  } catch (e) {
    console.error(e instanceof UserError ? `Error: ${e.message}` : e);
    return 2;
  } finally {
    await closeBrowser().catch(() => {});
  }
}

function stripUndefined(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

/** Nos quedamos con las opciones que la tool acepta (ej: `selector` no aplica a check_visual). */
function pick(o: Record<string, unknown>, shape: z.ZodRawShape) {
  return Object.fromEntries(Object.entries(o).filter(([k]) => k in shape));
}
