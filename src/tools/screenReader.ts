import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describeTarget, targetShape, withPage, type Target } from "../browser.js";

const NAMED_ROLES = ["button", "link", "textbox", "combobox", "checkbox", "radio", "img", "switch", "slider", "searchbox", "spinbutton", "tab", "menuitem"];
const LANDMARKS = ["banner", "navigation", "main", "contentinfo", "search", "complementary"];

export function registerScreenReader(server: McpServer) {
  server.registerTool(
    "screen_reader_transcript",
    {
      title: "Lo que escucha un lector de pantalla",
      description:
        "Devuelve el árbol de accesibilidad de la página (lo que perciben VoiceOver, NVDA o TalkBack): " +
        "estructura de títulos, regiones (landmarks), controles sin nombre y textos de links repetidos o " +
        "ambiguos (\"Ver más\", \"Click acá\"). Usala para evaluar si la página se entiende sin verla.",
      inputSchema: {
        ...targetShape,
        selector: z.string().optional().describe("Limitar a una parte de la página."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      const target = args as Target;
      const snapshot = await withPage(target, (page) =>
        page.locator(args.selector ?? "body").first().ariaSnapshot(),
      );
      return { content: [{ type: "text", text: analyze(describeTarget(target), snapshot) }] };
    },
  );
}

function analyze(where: string, snapshot: string) {
  const lines = snapshot.split("\n");
  // Guardamos también el rol del padre (por indentación) para no contar dos veces
  // un ícono SVG dentro de un botón/link sin nombre: el problema es del botón.
  const stack: { indent: number; role: string }[] = [];
  const parsed = lines.map((l) => {
    const m = l.match(/^(\s*)-\s+([a-z]+)(?:\s+"([^"]*)")?(.*)$/);
    if (!m) return null;
    const indent = m[1].length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1]?.role ?? "";
    stack.push({ indent, role: m[2] });
    return { role: m[2], name: m[3] ?? "", rest: m[4], parent };
  });

  const issues: string[] = [];

  const unnamed = parsed.filter((p) => p && NAMED_ROLES.includes(p.role) && !p.name &&
      !(p.role === "img" && ["button", "link"].includes(p.parent)));
  if (unnamed.length) {
    issues.push(`🔴 **${unnamed.length} control(es) sin nombre.** Se anuncian solo como su rol: ` +
      unnamed.slice(0, 8).map((p) => `"${p!.role}"`).join(", ") + ".");
  }

  const headings = parsed.filter((p) => p?.role === "heading");
  const levels = headings.map((h) => Number(h!.rest.match(/level=(\d)/)?.[1] ?? 0));
  if (!levels.includes(1)) issues.push("🟠 **No hay `h1`.** Falta el título principal para orientarse.");
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] > levels[i - 1] + 1) {
      issues.push(`🟡 **Salto de títulos:** h${levels[i - 1]} → h${levels[i]} ("${headings[i]!.name}").`);
      break;
    }
  }

  const present = new Set(parsed.filter(Boolean).map((p) => p!.role));
  const missing = ["main", "navigation"].filter((l) => !present.has(l));
  if (missing.length) issues.push(`🟡 **Faltan regiones:** ${missing.join(", ")}. No se puede saltar directo a esas zonas.`);

  const linkNames = new Map<string, number>();
  for (const p of parsed) if (p?.role === "link" && p.name) linkNames.set(p.name.toLowerCase(), (linkNames.get(p.name.toLowerCase()) ?? 0) + 1);
  const vague = /^(ver más|ver mas|más|mas|click aquí|click acá|clic aquí|aquí|acá|leer más|read more|more|here|link)$/i;
  for (const [name, n] of linkNames) {
    if (vague.test(name) || n >= 3) {
      issues.push(`🟡 **Link ambiguo "${name}"** aparece ${n} ${n === 1 ? "vez" : "veces"}. Fuera de contexto no se sabe a dónde lleva; ` +
        `agregá contexto (ej: "Ver más sobre Zapatillas X") o un \`aria-label\`.`);
    }
  }

  const out: string[] = [`# Lector de pantalla: ${where}`, ""];
  out.push("## Estructura");
  out.push("**Títulos:**");
  const minLevel = Math.min(...levels);
  if (headings.length) headings.forEach((h, i) => out.push(`${"  ".repeat(levels[i] - minLevel)}- h${levels[i]} ${h!.name}`));
  else out.push("- (ninguno)");
  out.push(`**Regiones:** ${LANDMARKS.filter((l) => present.has(l)).join(", ") || "(ninguna)"}`);
  out.push("");
  out.push(issues.length ? `## Problemas (${issues.length})` : "✅ Sin problemas evidentes en el árbol de accesibilidad.");
  issues.forEach((i) => out.push(`- ${i}`));
  out.push("");
  out.push("## Árbol de accesibilidad");
  const max = 12000;
  out.push("```yaml");
  out.push(snapshot.length > max ? snapshot.slice(0, max) + "\n# …(truncado)" : snapshot);
  out.push("```");
  return out.join("\n");
}
