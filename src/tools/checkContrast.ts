import { z } from "zod";
import { formatShape, langShape, UserError } from "../browser.js";
import { blend, contrastRatio, nearestPassing, parseColor, toHex, type RGBA } from "../contrast.js";
import { resolveLang, tr } from "../i18n.js";
import type { Finding, ToolResult } from "../report.js";
import { defineTool } from "../tool.js";

const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };

export const checkContrast = defineTool({
  name: "check_contrast",
  title: "Check contrast between two colors",
  description:
    "Computes the WCAG contrast ratio between a text (or icon/border) color and its background, says whether " +
    "it passes AA/AAA and, if not, suggests the closest passing color (same hue, different lightness) for the " +
    "text or the background. No page needed: use it BEFORE changing a color or design token, to pick a value " +
    "that passes instead of guessing, and to verify proposed colors.",
  shape: {
    foreground: z.string().describe("Text, icon or border color: #8272cf, rgb(130 114 207), hsl(250 47% 63%), 'white'…"),
    background: z.string().default("#ffffff").describe("Background color. Defaults to white."),
    font_size_px: z
      .number()
      .positive()
      .optional()
      .describe("Text size in px. Decides whether the large-text threshold applies (≥24px, or ≥18.66px bold)."),
    bold: z.boolean().default(false).describe("Whether the text is bold (font-weight ≥ 700)."),
    usage: z
      .enum(["text", "ui"])
      .default("text")
      .describe("'text' for text; 'ui' for icons, input borders, focus indicators (3:1 threshold)."),
    ...langShape,
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    let fgRaw: RGBA, bg: RGBA;
    try {
      bg = parseColor(args.background);
      fgRaw = parseColor(args.foreground);
    } catch (e) {
      throw new UserError((e as Error).message);
    }
    // Fondo semitransparente: asumimos que está sobre blanco. Texto semitransparente: se mezcla con el fondo.
    if (bg.a < 1) bg = blend(bg, WHITE);
    const fg = fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
    const ratio = contrastRatio(fg, bg);

    const large = args.font_size_px !== undefined && (args.font_size_px >= 24 || (args.bold && args.font_size_px >= 18.66));
    const aaTarget = args.usage === "ui" || large ? 3 : 4.5;
    const aaaTarget = args.usage === "ui" ? null : large ? 4.5 : 7;
    const kind =
      args.usage === "ui"
        ? tr(lang, "componente de interfaz (WCAG 1.4.11)", "UI component (WCAG 1.4.11)")
        : large
          ? tr(lang, "texto grande (WCAG 1.4.3)", "large text (WCAG 1.4.3)")
          : args.font_size_px === undefined
            ? tr(lang, "texto normal (WCAG 1.4.3; pasá font_size_px si es texto grande)", "normal text (WCAG 1.4.3; pass font_size_px if it's large text)")
            : tr(lang, "texto normal (WCAG 1.4.3)", "normal text (WCAG 1.4.3)");

    const passAA = ratio >= aaTarget;
    const passAAA = aaaTarget ? ratio >= aaaTarget : null;
    const ok = tr(lang, "✅ cumple", "✅ passes");
    const ko = tr(lang, "❌ no cumple", "❌ fails");
    const lines = [
      `# ${tr(lang, "Contraste", "Contrast")} ${toHex(fg)} ${tr(lang, "sobre", "on")} ${toHex(bg)}`,
      "",
      `**${tr(lang, "Ratio", "Ratio")}: ${ratio.toFixed(2)}:1**, ${tr(lang, "para", "for")} ${kind}.`,
      "",
      `- AA (${tr(lang, "mínimo", "minimum")} ${aaTarget}:1): ${passAA ? ok : ko}`,
    ];
    if (aaaTarget) lines.push(`- AAA (${tr(lang, "mínimo", "minimum")} ${aaaTarget}:1): ${passAAA ? ok : ko}`);
    if (fgRaw.a < 1)
      lines.push(tr(lang, `- Nota: el color tiene transparencia; medí el color resultante sobre el fondo (${toHex(fg)}).`, `- Note: the color is translucent; measured the resulting color over the background (${toHex(fg)}).`));

    const suggestions: { change: "foreground" | "background"; hex: string; ratio: number; level: "AA" | "AAA" }[] = [];
    if (!passAA) {
      lines.push("", `## ${tr(lang, "Sugerencia", "Suggestion")}`);
      // Dos caminos: cambiar el color del texto o cambiar el fondo. Mostramos los que cambian poco
      // (ej: blanco sobre botón azul → oscurecer un poco el azul), y descartamos los que dan vuelta
      // el diseño (ej: fondo blanco → casi negro). Si ninguno cambia poco, mostramos el más cercano.
      const MAX_SHIFT = 0.3;
      const fix = nearestPassing(fg, bg, aaTarget);
      const fixBg = nearestPassing(bg, fg, aaTarget);
      const options = [fix && { kind: "fg" as const, ...fix }, fixBg && { kind: "bg" as const, ...fixBg }].filter(
        (o): o is NonNullable<typeof o> => !!o,
      );
      const shown = options.filter((o) => o.dist <= MAX_SHIFT);
      if (!shown.length && options.length) shown.push(options.sort((a, b) => a.dist - b.dist)[0]);

      if (!shown.length) {
        lines.push(tr(lang, "Ningún tono cercano llega al mínimo: elegí otra combinación de colores.", "No nearby shade reaches the minimum: choose another color combination."));
      } else {
        for (const o of shown) {
          if (o.kind === "fg") {
            suggestions.push({ change: "foreground", hex: o.hex, ratio: o.ratio, level: "AA" });
            const what = args.usage === "ui" ? tr(lang, "el color", "the color") : tr(lang, "el texto", "the text");
            lines.push(
              tr(lang, `- **Cambiar ${what}:** ${toHex(fg)} → **${o.hex}** (${o.ratio.toFixed(2)}:1). Mismo tono, solo cambia la luminosidad.`, `- **Change ${what}:** ${toHex(fg)} → **${o.hex}** (${o.ratio.toFixed(2)}:1). Same hue, only lightness changes.`),
            );
            if (aaaTarget) {
              const fixAAA = nearestPassing(fg, bg, aaaTarget);
              if (fixAAA && fixAAA.dist <= MAX_SHIFT) {
                suggestions.push({ change: "foreground", hex: fixAAA.hex, ratio: fixAAA.ratio, level: "AAA" });
                lines.push(tr(lang, `  - Para AAA: **${fixAAA.hex}** (${fixAAA.ratio.toFixed(2)}:1).`, `  - For AAA: **${fixAAA.hex}** (${fixAAA.ratio.toFixed(2)}:1).`));
              }
            }
          } else {
            suggestions.push({ change: "background", hex: o.hex, ratio: o.ratio, level: "AA" });
            const label = shown.length > 1 ? tr(lang, "O cambiar el fondo", "Or change the background") : tr(lang, "Cambiar el fondo", "Change the background");
            lines.push(`- **${label}:** ${toHex(bg)} → **${o.hex}** (${o.ratio.toFixed(2)}:1).`);
          }
        }
        lines.push(
          "",
          tr(lang, "Si el color es un token de diseño (ej: `--indigo-light`), cambialo ahí y reemplazá los valores escritos a mano por la variable.", "If the color is a design token (e.g. `--indigo-light`), change it there and replace hard-coded values with the variable."),
        );
      }
    }

    const findings: Finding[] = passAA
      ? []
      : [
          {
            id: args.usage === "ui" ? "contrast/non-text" : "contrast/text",
            severity: "serious",
            title: tr(lang, `Contraste insuficiente: ${ratio.toFixed(2)}:1 (mínimo ${aaTarget}:1)`, `Insufficient contrast: ${ratio.toFixed(2)}:1 (minimum ${aaTarget}:1)`),
            fix: suggestions[0] ? `${suggestions[0].change} → ${suggestions[0].hex}` : tr(lang, "Elegí otra combinación de colores.", "Choose another color combination."),
            wcag: [args.usage === "ui" ? "1.4.11" : "1.4.3"],
          },
        ];
    return {
      tool: "check_contrast",
      target: `${toHex(fg)} / ${toHex(bg)}`,
      lang,
      findings,
      markdown: lines.join("\n"),
      data: { foreground: toHex(fg), background: toHex(bg), ratio: Number(ratio.toFixed(2)), large, aa: passAA, aaa: passAAA, suggestions },
    };
  },
});
