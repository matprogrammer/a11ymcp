# a11y-agent-mcp

Servidor MCP que le da a tu agente de código (Claude Code, Cursor, VS Code, Windsurf…) la capacidad de **verificar y corregir accesibilidad** mientras escribe UI. No hace falta saber de accesibilidad: el agente audita, arregla y te explica a quién beneficia cada cambio.

## Instalación

Requiere **Node 22.12 o superior**.

**Claude Code**

```bash
claude mcp add a11y -- npx -y a11y-agent-mcp
```

**Cursor, VS Code, Windsurf, Claude Desktop**: agregá esto a la configuración de MCP:

```json
{
  "mcpServers": {
    "a11y": { "command": "npx", "args": ["-y", "a11y-agent-mcp"] }
  }
}
```

Después pedile al agente, por ejemplo: *"Revisá la accesibilidad de http://localhost:3000/checkout y arreglá lo que encuentres"*.

### Navegador

a11y-agent-mcp necesita un navegador basado en Chromium y lo busca en este orden:

1. `A11YMCP_BROWSER_PATH`, si la definís (ruta a un ejecutable de Chrome o Chromium).
2. El Chromium de Playwright, si ya lo tenés instalado.
3. **Google Chrome o Microsoft Edge** instalados en tu máquina (lo más común: no descarga nada).
4. Si no encuentra ninguno, descarga Chromium una sola vez (~100 MB).

## Tools

| Tool | Qué hace | Qué detecta que axe solo no ve |
|---|---|---|
| `audit_page` | axe-core (WCAG 2.2 A/AA) con explicaciones en lenguaje de impacto humano | — |
| `keyboard_walk` | Recorre la página con Tab como alguien sin mouse | Divs clickeables inalcanzables, foco invisible, trampas de foco, saltos de orden, modales que no cierran con Esc |
| `screen_reader_transcript` | Árbol de accesibilidad (lo que oye VoiceOver/NVDA) | Estructura de títulos, regiones faltantes, links ambiguos ("Ver más" ×N) |

Todas aceptan `url` (incluye `http://localhost:…` y `file://…`) o `html` (un fragmento suelto), además de `viewport: "mobile" | "desktop"`.

> El servidor corre **en tu máquina**, así que puede analizar tu `localhost`. Tu código no sale de tu computadora.

## Desarrollo

```bash
npm install
npm run build
npm run test:smoke                            # corre las 3 tools sobre examples/checkout-roto.html
npm run test:smoke -- http://localhost:3000   # o sobre tu app
npm run inspect                               # MCP Inspector: UI web para llamar las tools a mano
```

Para usar tu copia local en Claude Code en vez de la publicada:

```bash
claude mcp add a11y -- node /ruta/absoluta/a11y-mcp/dist/index.js
```

`examples/checkout-roto.html` tiene los errores típicos de un e-commerce. `examples/checkout-ok.html` es la versión corregida y debería dar 0 problemas, así que sirve como test de falsos positivos.

### Estructura

```
src/
  index.ts              # crea el McpServer, registra tools, transporte stdio
  browser.ts            # búsqueda/descarga de navegador + parámetros comunes (url/html/viewport)
  rules.ts              # reglas de axe traducidas a "qué pasa / a quién afecta / cómo arreglar"
  tools/
    auditPage.ts
    keyboardWalk.ts
    screenReader.ts
```

> Regla de oro de MCP por stdio: **nunca escribir en stdout** (`console.log`, ni procesos hijos). stdout es el canal del protocolo. Usá `console.error`.

### Publicar una versión

```bash
npm version patch   # o minor / major
npm publish         # compila solo gracias a prepublishOnly
```

## Roadmap

- [ ] `check_flow`: recorrer un flujo completo ("agregar al carrito y pagar") solo con teclado
- [ ] Screenshot del foco en cada paso (devolver `image` en el content)
- [ ] Análisis estático de JSX/TSX sin levantar la app
- [ ] Registro en el MCP Registry oficial y directorios
- [ ] Mismo motor como GitHub App que comenta en PRs
