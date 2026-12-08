// Demo rápida: levanta el servidor como lo haría Claude Code o Cursor (un proceso hijo por stdio),
// lista las tools y corre las principales sobre una URL (por defecto, el ejemplo roto).
//   npm run test:smoke                            → examples/checkout-roto.html
//   npm run test:smoke -- http://localhost:3000   → tu app
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { pathToFileURL } from "node:url";
import path from "node:path";

const url = process.argv[2] ?? pathToFileURL(path.resolve("examples/checkout-roto.html")).href;

const client = new Client({ name: "smoke", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: { ...process.env }, stderr: "inherit" }));

const { tools } = await client.listTools();
console.log("Tools:", tools.map((t) => t.name).join(", "), "\n");

for (const name of ["audit_page", "keyboard_walk", "screen_reader_transcript", "check_visual"]) {
  const t0 = Date.now();
  const res = await client.callTool({ name, arguments: { url } });
  console.log(`\n==================== ${name} (${Date.now() - t0} ms) ====================\n`);
  console.log(res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"));
}
await client.close();
