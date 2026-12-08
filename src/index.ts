#!/usr/bin/env node
/**
 * a11y-agent-mcp: servidor MCP de accesibilidad.
 *
 * Cómo funciona MCP, en corto:
 *  - El cliente (Claude Code, Cursor, etc.) lanza este proceso y habla con él por stdin/stdout
 *    usando JSON-RPC. Por eso NUNCA hay que usar console.log: rompería el protocolo.
 *    Para logs, usá console.error (va a stderr).
 *  - Al conectarse, el cliente pide la lista de tools (`tools/list`) y el modelo ve
 *    nombre + descripción + schema de cada una.
 *  - Cuando el modelo decide usar una, el cliente manda `tools/call` y nosotros
 *    devolvemos `content` (texto, imágenes, etc.).
 */
import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { closeBrowser } from "./browser.js";
import { registerAuditPage } from "./tools/auditPage.js";
import { registerCheckContrast } from "./tools/checkContrast.js";
import { registerKeyboardWalk } from "./tools/keyboardWalk.js";
import { registerScreenReader } from "./tools/screenReader.js";

// La versión sale del package.json (dist/index.js → ../package.json), así no se desincroniza.
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

const server = new McpServer(
  { name: "a11y-agent-mcp", version },
  {
    // Las instrucciones se le pasan al modelo cuando se conecta el servidor.
    instructions:
      "Herramientas de accesibilidad web. Después de crear o modificar UI, verificala con " +
      "`audit_page` (reglas WCAG automáticas), `keyboard_walk` (uso solo con teclado) y " +
      "`screen_reader_transcript` (lo que percibe un lector de pantalla). Antes de cambiar un color, " +
      "elegí uno que cumpla con `check_contrast` en vez de adivinar. Corregí los problemas " +
      "en el código, volvé a correr las tools y explicale brevemente al usuario qué arreglaste y a quién beneficia.",
  },
);

registerAuditPage(server);
registerKeyboardWalk(server);
registerScreenReader(server);
registerCheckContrast(server);

const shutdown = async () => {
  await closeBrowser().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.stdin.on("close", shutdown);

await server.connect(new StdioServerTransport());
console.error("a11y-agent-mcp listo (stdio)");
