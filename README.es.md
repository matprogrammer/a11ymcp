# a11y-agent-mcp

[![npm version](https://img.shields.io/npm/v/a11y-agent-mcp?color=1a56db)](https://www.npmjs.com/package/a11y-agent-mcp)
[![license: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![node](https://img.shields.io/node/v/a11y-agent-mcp)](package.json)

[English](README.md) · **Español**

Servidor MCP que le da a tu agente de código (Claude Code, Cursor, VS Code, Windsurf…) la capacidad de **verificar y corregir accesibilidad web mientras escribe UI**. No hace falta saber de accesibilidad: el agente audita la página, arregla el código y te explica a quién beneficia cada cambio.

## Por qué

Las herramientas automáticas como axe-core detectan solo una parte de los problemas. Los que de verdad dejan gente afuera tienen que ver con **usar** la página: ¿se llega a todos los controles con teclado? ¿Se ve dónde está el foco? ¿El modal se cierra con Escape? ¿Qué anuncia realmente un lector de pantalla?

a11y-agent-mcp corre axe-core **y además** recorre la página como lo haría una persona que usa teclado y lector de pantalla, así tu agente detecta lo que axe no ve.

## Ejemplo

Un checkout donde el botón "Pagar" es un `<div>` con `onclick`. Para axe-core está todo bien:

```
audit_page
✅ axe-core no encontró violaciones automáticas.
```

`keyboard_walk` recorre la página con Tab y descubre que nadie sin mouse puede pagar:

```
keyboard_walk
### 🔴 No se puede usar con teclado: `main > div` ("Pay now")
- Parece clickeable (cursor pointer u onclick) pero no recibe foco con Tab.
- Cómo arreglarlo: Usá `<button>` (o `<a href>` si navega). Si tiene que ser un div:
  `role="button" tabindex="0"` y manejar Enter y Espacio.
```

Tu agente lee esto, cambia el `<div>` por un `<button>`, vuelve a correr la tool y te cuenta qué arregló.

## Instalación

Requiere **Node 22.12 o superior**.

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

**Claude Desktop, Windsurf y otros clientes**: agregá esto a la configuración de MCP:

```json
{
  "mcpServers": {
    "a11y": { "command": "npx", "args": ["-y", "a11y-agent-mcp"] }
  }
}
```

Después pedile al agente, por ejemplo: *"Usando el MCP a11y, auditá la accesibilidad de http://localhost:3000/ y decime los problemas por prioridad. No cambies código todavía"*.

## Tools

| Tool | Qué hace | Qué detecta que axe solo no ve |
|---|---|---|
| `audit_page` | axe-core (WCAG 2.2 A/AA) explicado como impacto humano: a quién afecta y cómo arreglarlo | — |
| `keyboard_walk` | Recorre la página con Tab como alguien que no usa mouse | Divs clickeables inalcanzables, foco invisible, trampas de foco, saltos en el orden, modales que no cierran con Escape |
| `screen_reader_transcript` | El árbol de accesibilidad: lo que perciben VoiceOver o NVDA | Estructura de títulos, regiones faltantes, controles sin nombre, links ambiguos ("Ver más" ×N) |
| `check_contrast` | Contraste WCAG entre dos colores, sin abrir la página | Sugiere el tono más parecido que cumple AA/AAA (cambiando el texto o el fondo), para elegir un color en vez de adivinarlo |

Las tres primeras aceptan `url` (incluye `http://localhost:…` y `file://…`) o un fragmento `html`, además de `viewport: "mobile" | "desktop"`.

### Permisos

La primera vez que el agente use cada tool, tu cliente te va a pedir permiso. Todas son **de solo lectura**: abren la página en un navegador invisible y la analizan, sin modificar archivos ni enviar datos. En Claude Code podés aprobarlas todas de una vez agregando esto a `~/.claude/settings.json`:

```json
{ "permissions": { "allow": ["mcp__a11y"] } }
```

## Privacidad

El servidor corre **en tu máquina**, así que puede analizar tu `localhost`. Tu código y tus páginas no salen de tu computadora.

## Navegador

a11y-agent-mcp necesita un navegador basado en Chromium y lo busca en este orden:

1. `A11YMCP_BROWSER_PATH`, si la definís (ruta a un ejecutable de Chrome o Chromium).
2. El Chromium de Playwright, si ya lo tenés instalado.
3. **Google Chrome o Microsoft Edge** instalados en tu máquina (lo más común: no descarga nada).
4. Si no encuentra ninguno, descarga Chromium una sola vez (~100 MB).

## Desarrollo

```bash
npm install
npm run build
npm run test:smoke                            # corre las 3 tools sobre examples/checkout-roto.html
npm run test:smoke -- http://localhost:3000   # o sobre tu app
npm run inspect                               # MCP Inspector: UI web para llamar las tools a mano
```

`examples/checkout-roto.html` tiene los errores típicos de un e-commerce. `examples/checkout-ok.html` es la versión corregida y debería dar 0 problemas, así que sirve como test de falsos positivos.

Para usar tu copia local en Claude Code en vez de la publicada:

```bash
claude mcp add a11y -- node /ruta/absoluta/a11y-mcp/dist/index.js
```

> Regla de oro de MCP por stdio: **nunca escribir en stdout** (`console.log`, ni procesos hijos). stdout es el canal del protocolo. Usá `console.error`.

### Publicar una versión

```bash
npm version patch   # o minor / major
npm publish         # compila solo gracias a prepublishOnly
```

En paquetes nuevos npm usa "staged publishing": la versión queda en espera hasta que la aprobás en npmjs.com con 2FA.

## Roadmap

- [ ] Reportes en inglés (opción `lang`)
- [ ] `check_flow`: recorrer un flujo completo ("agregar al carrito y pagar") solo con teclado
- [x] Tool `check_contrast` (0.1.2)
- [ ] Screenshot del foco en cada paso
- [ ] Análisis estático de JSX/TSX sin levantar la app
- [ ] Registro en el MCP Registry oficial y directorios
- [ ] Mismo motor como GitHub App que comenta en PRs

## Licencia

[MIT](LICENSE)
