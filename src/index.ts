#!/usr/bin/env node
/**
 * a11y-agent-mcp
 *
 *   a11y-agent-mcp             → servidor MCP por stdio (lo que lanzan Claude Code, Cursor, etc.)
 *   a11y-agent-mcp <comando>   → CLI (CI, terminal). Ver `a11y-agent-mcp --help`.
 */
import { createRequire } from "node:module";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { closeBrowser } from "./browser.js";
import { runCli } from "./cli.js";
import { createServer } from "./server.js";

// La versión sale del package.json (dist/index.js → ../package.json), así no se desincroniza.
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

const argv = process.argv.slice(2);

if (argv.length && argv[0] !== "mcp") {
  process.exitCode = await runCli(argv, version);
} else {
  const server = createServer(version);

  const shutdown = async () => {
    await closeBrowser().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("close", shutdown);

  await server.connect(new StdioServerTransport());
  console.error(`a11y-agent-mcp ${version} ready (stdio)`);
}
