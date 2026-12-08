# a11y-agent-mcp

[![npm version](https://img.shields.io/npm/v/a11y-agent-mcp?color=1a56db)](https://www.npmjs.com/package/a11y-agent-mcp)
[![CI](https://github.com/matprogrammer/a11ymcp/actions/workflows/ci.yml/badge.svg)](https://github.com/matprogrammer/a11ymcp/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![node](https://img.shields.io/node/v/a11y-agent-mcp)](package.json)

**English** · [Español](README.es.md)

An MCP server (and CLI) that lets your AI coding agent (Claude Code, Cursor, VS Code, Windsurf…) **check and fix web accessibility while it writes UI**. You don't need to know accessibility: the agent audits the page, fixes the code, and tells you who each fix helps.

## Why

Automated checkers like axe-core only catch part of the problems. The ones that really lock people out are about **using** the page: can you reach every control with the keyboard? Can you see where focus is? When a modal opens, does focus move into it? Is "Added to cart" announced? What does a screen reader actually say?

a11y-agent-mcp runs axe-core **and** walks the page and its flows like a keyboard and screen reader user would, so your agent catches what axe can't see.

## Example

A checkout where the "Pay now" button is a `<div>` with an `onclick`. axe-core says it's fine:

```
audit_page
✅ axe-core found no automated violations.
```

`keyboard_walk` tabs through the page and finds that nobody without a mouse can pay:

```
keyboard_walk
### 🔴 1 clickable element can't be used with a keyboard
- They look clickable (pointer cursor or onclick) but never receive focus with Tab.
- How to fix: Use `<button>` (or `<a href>` if it navigates). If it must be a div:
  `role="button" tabindex="0"` and handle Enter and Space.
```

And `check_flow` walks the cart flow with the keyboard:

```
## ⚠️ 2. Open the cart ⌨️
### 🔴 A dialog opened (div "Cart") but focus stayed outside
## ⚠️ 3. Close the cart ⌨️
### 🟠 Focus was lost when the dialog closed
```

Your agent reads this, fixes the code, runs the tools again, and tells you what it fixed.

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

## How to use it

Start your site (e.g. `npm run dev`), open your agent in the project folder and ask in plain language. You don't need to name the tools: the agent picks them. Some examples:

**General review (no code changes)**

> Using the a11y MCP, audit http://localhost:3000 with audit_page, keyboard_walk, screen_reader_transcript and check_visual. List the issues by priority, don't change any code yet.

**Find and fix**

> Check the accessibility of http://localhost:3000/checkout with the a11y MCP, fix the problems in the code starting with the most severe, verify again, and tell me what you fixed and who it helps.

**A whole flow with the keyboard**

> Use check_flow on http://localhost:3000: open the menu, go to a product, add it to the cart and open the cart. Tell me whether a keyboard-only user can complete it.

**A state that needs interaction (modal, menu, errors)**

> Audit the login modal on http://localhost:3000: open it with the "Sign in" button, submit the empty form, and check how errors are shown and announced.

**Dark mode and mobile**

> Check the contrast of http://localhost:3000 in dark mode and on mobile.

**The whole site**

> Use audit_site on http://localhost:3000 with 20 pages and tell me which problems repeat and which shared component to fix them in.

**Colors and design tokens**

> Check the colors in `tailwind.config.js` with check_palette and tell me which combinations I can use for text.

> I need a gray for secondary text on `#f8fafc`, similar to `#94a3b8`, that passes AA.

**What a screen reader hears**

> Show me with screen_reader_transcript in speech mode how a screen reader reads http://localhost:3000/product/1.

In Claude Code you can also use the built-in prompts: `/mcp__a11y__a11y-fix` (audit → fix → verify) and `/mcp__a11y__a11y-review` (report only).

## Tools

| Tool | What it does | What it catches that axe can't |
|---|---|---|
| `audit_page` | axe-core (WCAG 2.2 AA by default, or EN 301 549 / AAA), explained as human impact, with a score and an optional annotated screenshot | — |
| `keyboard_walk` | Tabs (and Shift+Tabs) through the page like someone who doesn't use a mouse | Clickable divs you can't reach, invisible focus, focus hidden behind sticky headers or banners (WCAG 2.2), focus traps, order jumps, positive tabindex, missing skip link, modals that don't close with Escape |
| `check_flow` | Runs a user flow step by step, performing clicks **with the keyboard** | Steps that need a mouse, focus not moving into modals or lost when they close, status/error messages not announced, form errors not linked to fields, new violations in each state |
| `screen_reader_transcript` | The accessibility tree, or a linear transcript of what VoiceOver/NVDA would read | Heading outline, missing landmarks, unnamed controls, alt texts that are file names, vague links ("Read more" ×N) |
| `check_visual` | Zoom/reflow at 320px, text spacing, motion | Horizontal scroll at 400% zoom, text clipped by fixed heights, animations ignoring "reduce motion", autoplaying audio |
| `audit_site` | Crawls several pages and aggregates the results | Which problems are everywhere and come from shared components (fix once, fix all); broken links |
| `check_contrast` | WCAG contrast between two colors, no page needed | Suggests the closest shade that passes AA/AAA, so the agent picks a color instead of guessing |
| `check_palette` | Contrast matrix of a set of design tokens | Which token pairs are safe for text, which only for large text/icons |

### Common options

Every page tool accepts:

| Option | Use |
|---|---|
| `url` / `html` | `http://localhost:…`, `https://…`, `file://…`, a local `.html` path, or an HTML snippet |
| `actions` | Steps to run **before** analyzing: open a modal, a menu, log in, trigger validation errors. `[{ "action": "click", "selector": "text=Add to cart" }]` |
| `viewport` | `desktop` · `tablet` · `mobile` |
| `color_scheme` | `dark` to check dark mode |
| `reduced_motion` | Emulate `prefers-reduced-motion` |
| `wait_for` / `wait_ms` | Wait for an element or a delay (apps that render late) |
| `storage_state` / `headers` | Logged-in pages (Playwright storageState) or auth headers for staging |
| `lang` | `en` · `es` (reports in English or Spanish) |
| `format` | `markdown` (default) · `json` |

Selectors are Playwright selectors: CSS (`#pay`), text (`text=Pay now`) or role (`role=button[name="Pay now"]`).

### Prompts and resources

- **Prompts**: `a11y-fix` (audit → fix → verify loop) and `a11y-review` (report only, no code changes).
- **Resources**: `a11y://rules` (plain-language catalog of 104 rules) and `a11y://checklist` (what still needs a human).

### Permissions

The first time your agent uses each tool, your client will ask for permission. All tools are **read-only**: they open the page in a headless browser and analyze it, without changing files or sending data anywhere. In Claude Code you can approve them all at once by adding this to `~/.claude/settings.json`:

```json
{ "permissions": { "allow": ["mcp__a11y"] } }
```

## CLI and CI

The same engine runs from the terminal, so you can gate pull requests:

```bash
npx a11y-agent-mcp all http://localhost:3000            # audit + keyboard + screen reader + visual
npx a11y-agent-mcp audit http://localhost:3000/checkout --standard en301549 --screenshot audit.jpg
npx a11y-agent-mcp flow checkout-flow.json               # { "url": "...", "steps": [...] }
npx a11y-agent-mcp site https://staging.example.com --max-pages 20 --json --out a11y.json
npx a11y-agent-mcp contrast "#8272cf" "#ffffff"
npx a11y-agent-mcp --help
```

Exit code is `1` when there are issues of the `--fail-on` severity or worse (`critical`, `serious` (default), `moderate`, `minor`, `none`), `2` on errors.

GitHub Actions example:

```yaml
- run: npm run build && (npm start &) && npx wait-on http://localhost:3000
- run: npx -y a11y-agent-mcp all http://localhost:3000 --fail-on serious --out a11y-report.md
```

## Configuration

| Variable | Effect |
|---|---|
| `A11YMCP_LANG` | Default report language (`en` / `es`). Otherwise the system language is used. |
| `A11YMCP_BROWSER_PATH` | Path to a Chrome/Chromium executable. |
| `A11YMCP_HEADLESS=0` | Show the browser window (debug flows). |
| `A11YMCP_TIMEOUT_MS` | Page load timeout (default 30000). |
| `A11YMCP_NO_SYSTEM_BROWSER=1` | Don't use the system Chrome/Edge. |

## Privacy

The server runs **on your machine**, so it can test your `localhost`. Your code and pages never leave your computer.

## Browser

a11y-agent-mcp needs a Chromium-based browser and looks for one in this order:

1. `A11YMCP_BROWSER_PATH`, if set.
2. Playwright's Chromium, if already installed.
3. **Google Chrome or Microsoft Edge** installed on your machine (most common: nothing to download).
4. If none is found, it downloads Chromium once (~100 MB).

## Development

```bash
npm install
npm test                                      # build + unit and end-to-end tests
npm run test:smoke -- http://localhost:3000   # run the main tools on your app
npm run inspect                               # MCP Inspector: web UI to call the tools by hand
```

The `examples/` folder has broken pages (`*-roto.html`) and their fixed versions (`*-ok.html`). The fixed ones must report 0 issues, so they double as false-positive tests.

To use your local copy in Claude Code instead of the published one:

```bash
claude mcp add a11y -- node /absolute/path/to/a11y-mcp/dist/index.js
```

> Golden rule for stdio MCP servers: **never write to stdout** (`console.log`, child processes). stdout is the protocol channel. Use `console.error`.

## Roadmap

- [x] English reports (0.2.0)
- [x] `check_flow`: walk a whole flow with the keyboard only (0.2.0)
- [x] Screenshots with failing elements and tab order (0.2.0)
- [x] CLI for CI (0.2.0)
- [ ] Static analysis of JSX/TSX without running the app
- [ ] Listing in the official MCP Registry and directories
- [ ] Same engine as a GitHub App that comments on pull requests

## License

[MIT](LICENSE)
