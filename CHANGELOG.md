# Changelog

## 0.2.1
- README: "How to use it" section with ready-to-copy example requests.
- README: correct names of the MCP prompts in Claude Code (`/mcp__a11y__a11y-fix`, `/mcp__a11y__a11y-review`).
- CI: test script works on Node 22+.

## 0.2.0

### New tools
- **`check_flow`**: runs a user flow step by step (add to cart → open cart → pay). Clicks are performed with the keyboard (focus + Enter/Space), so steps that need a mouse are caught. Checks focus management (focus moves into modals and returns when they close, never lost to `<body>`), messages a screen reader wouldn't announce (missing `aria-live` / `role="alert"`), form errors not linked to their field, and new axe violations in each state.
- **`check_visual`**: reflow at 320px / 400% zoom (WCAG 1.4.10), text spacing (1.4.12), animations that ignore `prefers-reduced-motion` or run for more than 5s (2.3.3, 2.2.2), and autoplaying audio (1.4.2).
- **`audit_site`**: crawls a site (or a list of URLs), audits each page and aggregates results: score per page, most widespread problems, and which ones come from shared components. Broken links show up as HTTP errors.
- **`check_palette`**: contrast matrix for a set of design tokens, with the safe pairs.

### Improvements
- **English and Spanish reports** (`lang` parameter, `A11YMCP_LANG`, or system language).
- **Common options on every page tool**: `actions` (open a modal, log in, trigger errors before analyzing), `wait_for`, `color_scheme: "dark"`, `reduced_motion`, `viewport: "tablet"`, `storage_state` (logged-in pages), `headers`, local file paths.
- **`format: "json"`** on every tool, for CI and integrations.
- `audit_page`: `standard` (WCAG 2.0/2.1/2.2 A/AA/AAA, **EN 301 549** for the European Accessibility Act), `rules` / `disable_rules`, indicative score, annotated **screenshot** of failing elements.
- `keyboard_walk`: focus hidden behind sticky headers or banners (WCAG 2.2 · 2.4.11), missing skip link, positive `tabindex`, Shift+Tab pass, screenshot with the numbered tab order.
- `screen_reader_transcript`: `mode: "speech"` linear transcript, page title and language, alt texts that are file names, links whose text is a URL.
- Plain-language explanations for 104 axe rules (was 27), in both languages.
- Friendly errors (dev server not running, element not found, timeouts) returned as tool errors the agent can act on.
- Browser is relaunched automatically if it crashes. `A11YMCP_HEADLESS=0` to watch it, `A11YMCP_TIMEOUT_MS` for slow pages.

### MCP
- Prompts: `a11y-fix` (audit → fix → verify loop) and `a11y-review` (report only).
- Resources: `a11y://rules` (rule catalog) and `a11y://checklist` (what still needs a human).

### CLI
- `npx a11y-agent-mcp audit|keyboard|sr|visual|flow|site|contrast|palette|all <url>` with `--json`, `--out`, `--screenshot` and `--fail-on` (exit code 1) for CI.

### Quality
- Unit and end-to-end test suite (`npm test`), including false-positive checks on the fixed examples. GitHub Actions CI.

## 0.1.2
- `check_contrast` tool. Count only visible focusable elements in `keyboard_walk`.

## 0.1.1
- README in English and Spanish.

## 0.1.0
- First release: `audit_page`, `keyboard_walk`, `screen_reader_transcript`.
