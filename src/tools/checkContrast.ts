import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { blend, contrastRatio, nearestPassing, parseColor, toHex } from "../contrast.js";

export function registerCheckContrast(server: McpServer) {
  server.registerTool(
    "check_contrast",
    {
      title: "Verificar contraste entre dos colores",
      description:
        "Calcula el contraste WCAG entre un color de texto (o ícono/borde) y su fondo, dice si cumple AA/AAA " +
        "y, si no cumple, sugiere el color más parecido que sí cumple (mismo tono, otra luminosidad). " +
        "No necesita abrir la página: usala antes de cambiar un color o un token de diseño, para elegir un " +
        "valor que cumpla en vez de adivinar, y para verificar colores propuestos.",
      inputSchema: {
        foreground: z.string().describe("Color del texto, ícono o borde: #8272cf, rgb(130 114 207), hsl(250 47% 63%), 'white'…"),
        background: z.string().default("#ffffff").describe("Color de fondo. Por defecto blanco."),
        font_size_px: z
          .number()
          .positive()
          .optional()
          .describe("Tamaño del texto en px. Define si aplica el umbral de texto grande (≥24px, o ≥18.66px en negrita)."),
        bold: z.boolean().default(false).describe("Si el texto está en negrita (font-weight ≥ 700)."),
        usage: z
          .enum(["text", "ui"])
          .default("text")
          .describe("'text' para texto; 'ui' para íconos, bordes de inputs, indicadores de foco (umbral 3:1)."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      let fgRaw, bg;
      try {
        bg = parseColor(args.background);
        fgRaw = parseColor(args.foreground);
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: (e as Error).message }] };
      }
      // Fondo semitransparente: asumimos que está sobre blanco. Texto semitransparente: se mezcla con el fondo.
      if (bg.a < 1) bg = blend(bg, { r: 255, g: 255, b: 255, a: 1 });
      const fg = fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
      const ratio = contrastRatio(fg, bg);

      const large =
        args.font_size_px !== undefined && (args.font_size_px >= 24 || (args.bold && args.font_size_px >= 18.66));
      const aaTarget = args.usage === "ui" || large ? 3 : 4.5;
      const aaaTarget = args.usage === "ui" ? null : large ? 4.5 : 7;
      const kind =
        args.usage === "ui"
          ? "componente de interfaz (WCAG 1.4.11)"
          : large
            ? "texto grande (WCAG 1.4.3)"
            : args.font_size_px === undefined
              ? "texto normal (WCAG 1.4.3; pasá font_size_px si es texto grande)"
              : "texto normal (WCAG 1.4.3)";

      const passAA = ratio >= aaTarget;
      const lines = [
        `# Contraste ${toHex(fg)} sobre ${toHex(bg)}`,
        "",
        `**Ratio: ${ratio.toFixed(2)}:1**, para ${kind}.`,
        "",
        `- AA (mínimo ${aaTarget}:1): ${passAA ? "✅ cumple" : "❌ no cumple"}`,
      ];
      if (aaaTarget) lines.push(`- AAA (mínimo ${aaaTarget}:1): ${ratio >= aaaTarget ? "✅ cumple" : "❌ no cumple"}`);
      if (fgRaw.a < 1) lines.push(`- Nota: el color tiene transparencia; medí el color resultante sobre el fondo (${toHex(fg)}).`);

      if (!passAA) {
        const fix = nearestPassing(fg, bg, aaTarget);
        lines.push("");
        lines.push("## Sugerencia");
        // Dos caminos: cambiar el color del texto o cambiar el fondo. Mostramos los que cambian poco
        // (ej: blanco sobre botón azul → oscurecer un poco el azul), y descartamos los que dan vuelta
        // el diseño (ej: fondo blanco → casi negro). Si ninguno cambia poco, mostramos el más cercano.
        const MAX_SHIFT = 0.3;
        const fixBg = nearestPassing(bg, fg, aaTarget);
        const options = [
          fix && { kind: "fg" as const, ...fix },
          fixBg && { kind: "bg" as const, ...fixBg },
        ].filter((o): o is NonNullable<typeof o> => !!o);
        const shown = options.filter((o) => o.dist <= MAX_SHIFT);
        if (!shown.length && options.length) shown.push(options.sort((a, b) => a.dist - b.dist)[0]);

        if (!shown.length) {
          lines.push("Ningún tono cercano llega al mínimo: elegí otra combinación de colores.");
        } else {
          for (const o of shown) {
            if (o.kind === "fg") {
              lines.push(
                `- **Cambiar el ${args.usage === "ui" ? "color" : "texto"}:** ${toHex(fg)} → **${o.hex}** (${o.ratio.toFixed(2)}:1). Mismo tono, solo cambia la luminosidad.`,
              );
              if (aaaTarget) {
                const fixAAA = nearestPassing(fg, bg, aaaTarget);
                if (fixAAA && fixAAA.dist <= MAX_SHIFT)
                  lines.push(`  - Para AAA: **${fixAAA.hex}** (${fixAAA.ratio.toFixed(2)}:1).`);
              }
            } else {
              lines.push(`- **${shown.length > 1 ? "O cambiar" : "Cambiar"} el fondo:** ${toHex(bg)} → **${o.hex}** (${o.ratio.toFixed(2)}:1).`);
            }
          }
          lines.push(
            "",
            "Si el color es un token de diseño (ej: `--indigo-light`), cambialo ahí y reemplazá los valores " +
              "escritos a mano por la variable.",
          );
        }
      }
      return { content: [{ type: "text", text: lines.join("\n") }] };
    },
  );
}
