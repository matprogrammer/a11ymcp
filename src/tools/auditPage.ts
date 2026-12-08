import AxeBuilder from "@axe-core/playwright";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describeTarget, targetShape, withPage, type Target } from "../browser.js";
import { RULES } from "../rules.js";

const IMPACT_ORDER = { critical: 0, serious: 1, moderate: 2, minor: 3 } as const;
type Impact = keyof typeof IMPACT_ORDER;

const IMPACT_LABEL: Record<Impact, string> = {
  critical: "🔴 Crítico",
  serious: "🟠 Grave",
  moderate: "🟡 Moderado",
  minor: "⚪ Menor",
};

/**
 * Registrar una tool en MCP = nombre + descripción + schema de entrada + handler.
 * La DESCRIPCIÓN es clave: es lo que lee el modelo para decidir cuándo llamarla.
 */
export function registerAuditPage(server: McpServer) {
  server.registerTool(
    "audit_page",
    {
      title: "Auditar accesibilidad de una página",
      description:
        "Analiza una página o fragmento HTML con axe-core (WCAG 2.2 A/AA) y devuelve los problemas de " +
        "accesibilidad ordenados por impacto, explicando a quién afectan y cómo arreglarlos. " +
        "Usala después de crear o modificar UI (componentes, formularios, modales, páginas) para " +
        "verificar que sea accesible, y volvé a correrla después de aplicar los fixes.",
      inputSchema: {
        ...targetShape,
        selector: z
          .string()
          .optional()
          .describe("Limitar el análisis a una parte de la página (ej: '#checkout-form')."),
        max_issues: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Máximo de reglas a reportar, priorizando las más graves."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      const target = args as Target;
      const results = await withPage(target, async (page) => {
        let builder = new AxeBuilder({ page }).withTags([
          "wcag2a",
          "wcag2aa",
          "wcag21a",
          "wcag21aa",
          "wcag22aa",
          "best-practice",
        ]);
        if (args.selector) builder = builder.include(args.selector);
        return builder.analyze();
      });

      const violations = [...results.violations].sort(
        (a, b) =>
          IMPACT_ORDER[(a.impact ?? "minor") as Impact] - IMPACT_ORDER[(b.impact ?? "minor") as Impact],
      );

      const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
      for (const v of violations) counts[(v.impact ?? "minor") as Impact] += v.nodes.length;
      const totalNodes = Object.values(counts).reduce((a, b) => a + b, 0);

      const lines: string[] = [];
      lines.push(`# Auditoría de accesibilidad: ${describeTarget(target)}`);
      lines.push("");
      if (violations.length === 0) {
        lines.push("✅ axe-core no encontró violaciones automáticas.");
        lines.push("");
        lines.push(
          "Ojo: las pruebas automáticas cubren solo una parte de los problemas. " +
            "Corré también `keyboard_walk` y `screen_reader_transcript`.",
        );
        return { content: [{ type: "text", text: lines.join("\n") }] };
      }

      lines.push(
        `Encontré **${violations.length} reglas incumplidas** en **${totalNodes} elementos** ` +
          `(críticos: ${counts.critical}, graves: ${counts.serious}, moderados: ${counts.moderate}, menores: ${counts.minor}).`,
      );
      lines.push("");

      for (const v of violations.slice(0, args.max_issues)) {
        const info = RULES[v.id];
        const impact = (v.impact ?? "minor") as Impact;
        const wcag = v.tags.filter((t) => /^wcag\d{3,}$/.test(t)).map(formatWcag);

        lines.push(`## ${IMPACT_LABEL[impact]} · ${info?.impacto ?? v.help}`);
        lines.push(`- **Regla:** \`${v.id}\`${wcag.length ? ` (WCAG ${wcag.join(", ")})` : ""}`);
        if (info) lines.push(`- **A quién afecta:** ${info.afecta}`);
        lines.push(`- **Cómo arreglarlo:** ${info?.fix ?? v.description}`);
        lines.push(`- **Elementos (${v.nodes.length}):**`);
        for (const node of v.nodes.slice(0, 5)) {
          lines.push(`  - \`${node.target.join(" ")}\`: \`${truncate(node.html, 140)}\``);
          const detail = firstLine(node.failureSummary);
          if (detail) lines.push(`    - ${detail}`);
        }
        if (v.nodes.length > 5) lines.push(`  - …y ${v.nodes.length - 5} más`);
        lines.push(`- Más info: ${v.helpUrl}`);
        lines.push("");
      }

      if (violations.length > args.max_issues) {
        const rest = violations.slice(args.max_issues).map((v) => v.id);
        lines.push(`Otras ${rest.length} reglas sin detallar: ${rest.join(", ")}.`);
        lines.push("");
      }
      if (results.incomplete.length) {
        lines.push(
          `Además, ${results.incomplete.length} chequeo(s) necesitan revisión manual ` +
            `(axe no pudo decidir: ${results.incomplete.map((i) => i.id).join(", ")}).`,
        );
      }

      return {
        content: [{ type: "text", text: lines.join("\n") }],
      };
    },
  );
}

function formatWcag(tag: string) {
  // "wcag143" -> "1.4.3", "wcag1410" -> "1.4.10"
  const d = tag.replace("wcag", "");
  return `${d[0]}.${d[1]}.${d.slice(2)}`;
}

function truncate(s: string, n: number) {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > n ? flat.slice(0, n) + "…" : flat;
}

function firstLine(summary?: string) {
  if (!summary) return "";
  return summary
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^Fix (any|all) of the following/i.test(l))[0];
}
