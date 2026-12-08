/**
 * Servidor MCP.
 *
 * Cómo funciona MCP, en corto:
 *  - El cliente (Claude Code, Cursor, etc.) lanza este proceso y habla con él por stdin/stdout
 *    usando JSON-RPC. Por eso NUNCA hay que usar console.log: rompería el protocolo.
 *    Para logs, usá console.error (va a stderr).
 *  - Al conectarse, el cliente pide la lista de tools (`tools/list`) y el modelo ve
 *    nombre + descripción + schema de cada una.
 *  - Cuando el modelo decide usar una, el cliente manda `tools/call` y nosotros
 *    devolvemos `content` (texto, imágenes, etc.).
 *  - Además de tools, un servidor puede ofrecer:
 *      · prompts: plantillas que la persona elige desde el cliente (ej: "/a11y-fix" en Claude Code).
 *      · resources: documentos que el cliente puede leer (acá: catálogo de reglas y checklist manual).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { UserError } from "./browser.js";
import { defaultLang } from "./i18n.js";
import { toJson, type ToolResult } from "./report.js";
import { RULES } from "./rules.js";
import type { ToolDef } from "./tool.js";
import { TOOLS } from "./tools/index.js";

const INSTRUCTIONS =
  "Web accessibility tools. After creating or changing UI, verify it: `audit_page` (automated WCAG rules), " +
  "`keyboard_walk` (keyboard-only use), `screen_reader_transcript` (what a screen reader perceives) and " +
  "`check_visual` (zoom/reflow, text spacing, motion). For interactive flows (checkout, login, modals, menus) " +
  "use `check_flow`, which performs each step with the keyboard and checks focus management and announcements. " +
  "Use `audit_site` for an overview of several pages. Before changing a color, pick one that passes with " +
  "`check_contrast` (or `check_palette` for a set of tokens) instead of guessing. Pass `lang` matching the " +
  "conversation language. Fix the problems in the code, run the tools again, and briefly tell the user what " +
  "you fixed and who it helps. Automated checks can't verify everything: mention what still needs a human " +
  "(see the a11y://checklist resource).";

export function createServer(version: string) {
  const server = new McpServer({ name: "a11y-agent-mcp", version }, { instructions: INSTRUCTIONS });

  for (const tool of TOOLS) registerTool(server, tool as unknown as ToolDef);

  /* ---------------- Prompts ---------------- */
  server.registerPrompt(
    "a11y-fix",
    {
      title: "Find and fix accessibility issues",
      description: "Full loop: audit a page with every tool, fix the code, verify, and summarize who benefits.",
      argsSchema: {
        url: z.string().describe("Page to check, e.g. http://localhost:3000/checkout"),
        scope: z.string().optional().describe("Optional: component or area to focus on, e.g. 'the checkout form'"),
      },
    },
    ({ url, scope }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Check the accessibility of ${url}${scope ? `, focusing on ${scope}` : ""}.\n\n` +
              "1. Run `audit_page`, `keyboard_walk`, `screen_reader_transcript` and `check_visual` on it.\n" +
              "2. If there are interactive parts (modals, menus, forms), run `check_flow` through them.\n" +
              "3. Fix the problems in the source code, most severe first. Prefer native HTML over ARIA. " +
              "Use `check_contrast` to pick colors.\n" +
              "4. Run the tools again to verify.\n" +
              "5. Summarize briefly: what you fixed, who it helps, and what still needs manual testing.",
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "a11y-review",
    {
      title: "Accessibility review (no code changes)",
      description: "Audit a page and report prioritized findings in plain language, without changing code.",
      argsSchema: { url: z.string().describe("Page to review") },
    },
    ({ url }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Review the accessibility of ${url} using the a11y tools (audit_page, keyboard_walk, ` +
              "screen_reader_transcript, check_visual). Don't change any code. Report the issues grouped by " +
              "priority, in plain language: what happens, who is affected, and the fix. End with the manual " +
              "checks a human still needs to do.",
          },
        },
      ],
    }),
  );

  /* ---------------- Resources ---------------- */
  server.registerResource(
    "rules",
    "a11y://rules",
    {
      title: "Rule catalog",
      description: "Every axe-core rule this server explains: what happens, who is affected and how to fix it.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: rulesCatalog() }] }),
  );

  server.registerResource(
    "checklist",
    "a11y://checklist",
    {
      title: "Manual testing checklist",
      description: "What automated tools can't verify and a human still needs to check.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: MANUAL_CHECKLIST[defaultLang()] }] }),
  );

  return server;
}

function registerTool(server: McpServer, tool: ToolDef) {
  server.registerTool(
    tool.name,
    { title: tool.title, description: tool.description, inputSchema: tool.shape, annotations: tool.annotations },
    async (args: Record<string, unknown>) => {
      try {
        const result = await tool.run(args as never);
        return toContent(result, args.format === "json");
      } catch (e) {
        // Error "de usuario" (URL caída, selector inexistente): mensaje limpio para que el agente lo resuelva.
        // isError: true le dice al modelo que la tool falló, en vez de tomarlo como un resultado.
        const msg = e instanceof UserError ? e.message : `${(e as Error).message}`;
        if (!(e instanceof UserError)) console.error(`a11y-agent-mcp: ${tool.name} failed:`, e);
        return { isError: true, content: [{ type: "text" as const, text: msg }] };
      }
    },
  );
}

function toContent(r: ToolResult, json: boolean) {
  const content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[] = [
    { type: "text", text: json ? JSON.stringify(toJson(r), null, 2) : r.markdown },
  ];
  for (const img of r.images ?? []) content.push({ type: "image", data: img.data, mimeType: img.mimeType });
  return { content };
}

function rulesCatalog() {
  const lang = defaultLang();
  const out = [lang === "es" ? "# Catálogo de reglas" : "# Rule catalog", ""];
  for (const [id, e] of Object.entries(RULES)) {
    const t = e[lang];
    out.push(`## \`${id}\``, `- ${t.impact}`, `- **${lang === "es" ? "A quién afecta" : "Who"}:** ${t.who}`, `- **Fix:** ${t.fix}`, "");
  }
  return out.join("\n");
}

const MANUAL_CHECKLIST = {
  en: `# Manual accessibility checklist

Automated tools (including this one) catch roughly 30–50% of accessibility problems. Check these by hand:

## Content
- [ ] Alt texts are **meaningful** (the tools only check that they exist).
- [ ] Link and button texts make sense out of context.
- [ ] Headings describe their section.
- [ ] Instructions don't rely only on shape, color, size or position ("click the green button").
- [ ] Language is plain; errors explain how to fix them.

## Media
- [ ] Videos have accurate captions (not just auto-generated).
- [ ] Videos with important visual information have audio description.
- [ ] Audio has a transcript.

## Interaction
- [ ] Complete every critical flow using only the keyboard (\`check_flow\` helps).
- [ ] Custom widgets (combobox, tabs, menus, date pickers) follow the ARIA Authoring Practices keyboard patterns (arrows, Home/End).
- [ ] Content that appears on hover/focus (tooltips, menus) can be dismissed with Escape and doesn't disappear when the pointer moves onto it (WCAG 1.4.13).
- [ ] Time limits can be extended or turned off.
- [ ] Drag-and-drop has a single-pointer alternative (WCAG 2.5.7).
- [ ] Authentication doesn't require memorizing or transcribing (WCAG 3.3.8): paste and password managers work.

## Screen reader
- [ ] Test the main flow with a real screen reader: VoiceOver (macOS: Cmd+F5), NVDA (Windows, free) or TalkBack (Android).
- [ ] Dynamic updates (cart count, search results, errors) are announced.
- [ ] Page title changes on SPA route changes, and focus moves to the new content.

## Visual
- [ ] Zoom to 200% in the browser: nothing overlaps or gets cut off.
- [ ] Windows High Contrast / forced colors mode: icons and focus are still visible.
- [ ] Information isn't conveyed by color alone (charts, required fields, status).
`,
  es: `# Checklist manual de accesibilidad

Las herramientas automáticas (incluida esta) detectan aproximadamente un 30–50% de los problemas. Revisá esto a mano:

## Contenido
- [ ] Los textos alternativos **tienen sentido** (las tools solo verifican que existan).
- [ ] Los textos de links y botones se entienden fuera de contexto.
- [ ] Los títulos describen su sección.
- [ ] Las instrucciones no dependen solo de forma, color, tamaño o posición ("tocá el botón verde").
- [ ] El lenguaje es claro; los errores explican cómo resolverlos.

## Multimedia
- [ ] Los videos tienen subtítulos correctos (no solo automáticos).
- [ ] Los videos con información visual importante tienen audiodescripción.
- [ ] El audio tiene transcripción.

## Interacción
- [ ] Completá cada flujo crítico solo con teclado (\`check_flow\` ayuda).
- [ ] Los componentes custom (combobox, tabs, menús, date pickers) siguen los patrones de teclado de ARIA Authoring Practices (flechas, Inicio/Fin).
- [ ] El contenido que aparece con hover/foco (tooltips, menús) se cierra con Escape y no desaparece al mover el puntero encima (WCAG 1.4.13).
- [ ] Los límites de tiempo se pueden extender o desactivar.
- [ ] Arrastrar y soltar tiene alternativa con un solo toque (WCAG 2.5.7).
- [ ] El login no exige memorizar o transcribir (WCAG 3.3.8): pegar y los gestores de contraseñas funcionan.

## Lector de pantalla
- [ ] Probá el flujo principal con un lector real: VoiceOver (macOS: Cmd+F5), NVDA (Windows, gratis) o TalkBack (Android).
- [ ] Las actualizaciones dinámicas (contador del carrito, resultados de búsqueda, errores) se anuncian.
- [ ] En SPAs, el título cambia en cada ruta y el foco va al contenido nuevo.

## Visual
- [ ] Zoom 200% en el navegador: nada se superpone ni se corta.
- [ ] Modo de alto contraste de Windows / forced colors: íconos y foco siguen visibles.
- [ ] La información no depende solo del color (gráficos, campos obligatorios, estados).
`,
};
