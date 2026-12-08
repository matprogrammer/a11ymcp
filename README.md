# a11y-agent-mcp

[![npm version](https://img.shields.io/npm/v/a11y-agent-mcp?color=1a56db)](https://www.npmjs.com/package/a11y-agent-mcp)
[![license: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![node](https://img.shields.io/node/v/a11y-agent-mcp)](package.json)

**English** · [Español](README.es.md)

An MCP server that lets your AI coding agent (Claude Code, Cursor, VS Code, Windsurf…) **check and fix web accessibility while it writes UI**. You don't need to know accessibility: the agent audits the page, fixes the code, and tells you who each fix helps.

## Why

Automated checkers like axe-core only catch part of the problems. The ones that really lock people out are about **using** the page: can you reach every control with the keyboard? Can you see where focus is? Does the modal close with Escape? What does a screen reader actually announce?

a11y-agent-mcp runs axe-core **and** walks the page like a keyboard and screen reader user would, so your agent catches what axe can't see.

## Example

A checkout where the "Pay now" button is a `<div>` with an `onclick`. axe-core says it's fine:

```
audit_page
✅ axe-core no encontró violaciones automáticas.
```

`keyboard_walk` tabs through the page and finds that nobody without a mouse can pay:

```
keyboard_walk
### 🔴 No se puede usar con teclado: `main > div` ("Pay now")
- Parece clickeable (cursor pointer u onclick) pero no recibe foco con Tab.
- Cómo arreglarlo: Usá `<button>` (o `<a href>` si navega). Si tiene que ser un div:
  `role="button" tabindex="0"` y manejar Enter y Espacio.
```

Your agent reads this, swaps the `<div>` for a `<button>`, runs the tool again, and tells you what it fixed.

> Reports are currently in Spanish. English output is on the roadmap.

## Install

Requires **Node 22.12+**.

**Claude Code**

```bash
claude mcp add a11y -- npx -y a11y-agent-mcp
```

**Cursor**

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=a11y&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImExMXktYWdlbnQtbWNwIl19)

**VS Code**

```bash
code --add-mcp '{"name":"a11y","command":"npx","args":["-y","a11y-agent-mcp"]}'
```

**Claude Desktop, Windsurf and other clients**: add this to your MCP config:

```json
{
  "mcpServers": {
    "a11y": { "command": "npx", "args": ["-y", "a11y-agent-mcp"] }
  }
}
```

Then ask your agent something like: *"Using the a11y MCP, audit the accessibility of http://localhost:3000/ and list the issues by priority. Don't change any code yet."*

## Tools

| Tool | What it does | What it catches that axe can't |
|---|---|---|
| `audit_page` | axe-core (WCAG 2.2 A/AA), explained as human impact: who is affected and how to fix it | — |
| `keyboard_walk` | Tabs through the page like someone who doesn't use a mouse | Clickable divs you can't reach, invisible focus, focus traps, focus order jumps, modals that don't close with Escape |
| `screen_reader_transcript` | The accessibility tree, i.e. what VoiceOver or NVDA perceive | Heading structure, missing landmarks, unnamed controls, vague links ("Read more" ×N) |
| `check_contrast` | WCAG contrast between two colors, without opening the page | Suggests the closest shade that passes AA/AAA (changing the text or the background), so the agent picks a color instead of guessing |

The first three take a `url` (including `http://localhost:…` and `file://…`) or an `html` snippet, plus `viewport: "mobile" | "desktop"`.

### Permissions

The first time your agent uses each tool, your client will ask for permission. All tools are **read-only**: they open the page in a headless browser and analyze it, without changing files or sending data anywhere. In Claude Code you can approve them all at once by adding this to `~/.claude/settings.json`:

```json
{ "permissions": { "allow": ["mcp__a11y"] } }
```

## Privacy

The server runs **on your machine**, so it can test your `localhost`. Your code and pages never leave your computer.

## Browser

a11y-agent-mcp needs a Chromium-based browser and looks for one in this order:

1. `A11YMCP_BROWSER_PATH`, if set (path to a Chrome or Chromium executable).
2. Playwright's Chromium, if already installed.
3. **Google Chrome or Microsoft Edge** installed on your machine (most common: nothing to download).
4. If none is found, it downloads Chromium once (~100 MB).

## Development

```bash
npm install
npm run build
npm run test:smoke                            # runs the 3 tools on examples/checkout-roto.html
npm run test:smoke -- http://localhost:3000   # or on your app
npm run inspect                               # MCP Inspector: web UI to call the tools by hand
```

`examples/checkout-roto.html` has the typical e-commerce mistakes. `examples/checkout-ok.html` is the fixed version and should report 0 issues, so it doubles as a false-positive test.

To use your local copy in Claude Code instead of the published one:

```bash
claude mcp add a11y -- node /absolute/path/to/a11y-mcp/dist/index.js
```

> Golden rule for stdio MCP servers: **never write to stdout** (`console.log`, child processes). stdout is the protocol channel. Use `console.error`.

## Roadmap

- [ ] English reports (`lang` option)
- [ ] `check_flow`: walk a whole flow ("add to cart and pay") with the keyboard only
- [x] `check_contrast` tool (0.1.2)
- [ ] Focus screenshots at each step
- [ ] Static analysis of JSX/TSX without running the app
- [ ] Listing in the official MCP Registry and directories
- [ ] Same engine as a GitHub App that comments on pull requests

## License

[MIT](LICENSE)
