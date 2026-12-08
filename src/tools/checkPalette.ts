import { z } from "zod";
import { formatShape, langShape, UserError } from "../browser.js";
import { blend, contrastRatio, parseColor, toHex, type RGBA } from "../contrast.js";
import { resolveLang, tr } from "../i18n.js";
import type { ToolResult } from "../report.js";
import { defineTool } from "../tool.js";

const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };

/** Nivel que alcanza un par: "AAA" (≥7), "AA" (≥4.5), "AA18" (≥3: texto grande / UI) o "—". */
function grade(ratio: number) {
  return ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA18" : "—";
}

export const checkPalette = defineTool({
  name: "check_palette",
  title: "Contrast matrix for a color palette",
  description:
    "Takes a set of named colors (design tokens) and returns a contrast matrix of every text/background pair, " +
    "marking which combinations pass for normal text (AA 4.5:1), large text and UI components (3:1) and AAA " +
    "(7:1), plus the list of safe pairs. Use it to audit a design system, a theme, or a dark-mode palette, and " +
    "to tell designers which combinations they can use.",
  shape: {
    colors: z
      .record(z.string(), z.string())
      .describe("Named colors, e.g. { 'primary': '#1a56db', 'gray-500': '#6b7280', 'white': '#fff', 'bg-dark': '#111827' }."),
    backgrounds: z
      .array(z.string())
      .optional()
      .describe("Names of the colors used as backgrounds. Defaults to all colors."),
    ...langShape,
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    const names = Object.keys(args.colors);
    if (names.length < 2) throw new UserError(tr(lang, "Pasá al menos 2 colores.", "Pass at least 2 colors."));
    if (names.length > 24) throw new UserError(tr(lang, "Máximo 24 colores.", "At most 24 colors."));
    const parsed: Record<string, RGBA> = {};
    for (const n of names) {
      try {
        const c = parseColor(args.colors[n]);
        parsed[n] = c.a < 1 ? blend(c, WHITE) : c;
      } catch (e) {
        throw new UserError(`${n}: ${(e as Error).message}`);
      }
    }
    const bgs = args.backgrounds?.length ? args.backgrounds.filter((b) => parsed[b]) : names;

    const pairs: { foreground: string; background: string; ratio: number; level: string }[] = [];
    for (const bg of bgs)
      for (const fg of names)
        if (fg !== bg) {
          const ratio = contrastRatio(parsed[fg], parsed[bg]);
          pairs.push({ foreground: fg, background: bg, ratio: Number(ratio.toFixed(2)), level: grade(ratio) });
        }

    const out: string[] = [`# ${tr(lang, "Matriz de contraste", "Contrast matrix")} (${names.length} ${tr(lang, "colores", "colors")})`, ""];
    out.push(
      tr(
        lang,
        "Filas: color del texto. Columnas: fondo. **AA** = texto normal (4.5:1) · **AA18** = solo texto grande (≥24px / ≥19px bold) e íconos/bordes (3:1) · **AAA** = 7:1 · **—** = no usar.",
        "Rows: text color. Columns: background. **AA** = normal text (4.5:1) · **AA18** = large text only (≥24px / ≥19px bold) and icons/borders (3:1) · **AAA** = 7:1 · **—** = don't use.",
      ),
      "",
    );
    out.push(`| ${tr(lang, "texto \\ fondo", "text \\ bg")} | ${bgs.map((b) => `${b}<br>\`${toHex(parsed[b])}\``).join(" | ")} |`);
    out.push(`|---|${bgs.map(() => "---").join("|")}|`);
    for (const fg of names) {
      const cells = bgs.map((bg) => {
        if (fg === bg) return "·";
        const p = pairs.find((x) => x.foreground === fg && x.background === bg)!;
        return `${p.ratio} ${p.level === "—" ? "—" : `**${p.level}**`}`;
      });
      out.push(`| ${fg} \`${toHex(parsed[fg])}\` | ${cells.join(" | ")} |`);
    }
    const safe = pairs.filter((p) => p.ratio >= 4.5).sort((a, b) => b.ratio - a.ratio);
    out.push("", `## ${tr(lang, "Combinaciones seguras para texto", "Safe text combinations")} (${safe.length})`);
    if (safe.length) safe.forEach((p) => out.push(`- ${p.foreground} ${tr(lang, "sobre", "on")} ${p.background}: ${p.ratio}:1 (${p.level})`));
    else out.push(tr(lang, "Ninguna. Hace falta al menos un color bien oscuro y uno bien claro.", "None. You need at least one very dark and one very light color."));
    const uiOnly = pairs.filter((p) => p.level === "AA18");
    if (uiOnly.length) {
      out.push("", `## ${tr(lang, "Solo para texto grande, íconos y bordes", "Only for large text, icons and borders")} (${uiOnly.length})`);
      uiOnly.forEach((p) => out.push(`- ${p.foreground} ${tr(lang, "sobre", "on")} ${p.background}: ${p.ratio}:1`));
    }
    out.push("", tr(lang, "Para ajustar un color que casi llega, usá `check_contrast`: sugiere el tono más cercano que cumple.", "To adjust a color that almost passes, use `check_contrast`: it suggests the closest passing shade."));

    return {
      tool: "check_palette",
      target: names.join(", "),
      lang,
      findings: [],
      markdown: out.join("\n"),
      data: { pairs },
    };
  },
});
