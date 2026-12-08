// Prueba de punta a punta: levanta el servidor como lo haría Claude Code o Cursor
// (un proceso hijo por stdio), lista las tools y llama a cada una sobre el ejemplo.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { pathToFileURL } from "node:url";
import path from "node:path";

const url = process.argv[2] ?? pathToFileURL(path.resolve("examples/checkout-roto.html")).href;

const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: { ...process.env }, stderr: "inherit" }));

const { tools } = await client.listTools();
console.log("Tools:", tools.map((t) => t.name).join(", "), "\n");

for (const name of ["audit_page", "keyboard_walk", "screen_reader_transcript"]) {
  const t0 = Date.now();
  const res = await client.callTool({ name, arguments: { url } });
  console.log(`\n==================== ${name} (${Date.now() - t0} ms) ====================\n`);
  console.log(res.content.map((c) => c.text).join("\n"));
}
await client.close();
