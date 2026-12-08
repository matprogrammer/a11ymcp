# a11y-agent-mcp

[![npm version](https://img.shields.io/npm/v/a11y-agent-mcp?color=1a56db)](https://www.npmjs.com/package/a11y-agent-mcp)
[![CI](https://github.com/matprogrammer/a11ymcp/actions/workflows/ci.yml/badge.svg)](https://github.com/matprogrammer/a11ymcp/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![node](https://img.shields.io/node/v/a11y-agent-mcp)](package.json)

[English](README.md) · **Español**

Servidor MCP (y CLI) que le da a tu agente de código (Claude Code, Cursor, VS Code, Windsurf…) la capacidad de **verificar y corregir accesibilidad web mientras escribe UI**. No hace falta saber de accesibilidad: el agente audita la página, arregla el código y te explica a quién beneficia cada cambio.

## Por qué

Las herramientas automáticas como axe-core detectan solo una parte de los problemas. Los que de verdad dejan gente afuera tienen que ver con **usar** la página: ¿se llega a todos los controles con teclado? ¿Se ve dónde está el foco? Cuando se abre un modal, ¿el foco entra? ¿Se anuncia "Agregado al carrito"? ¿Qué dice realmente un lector de pantalla?

a11y-agent-mcp corre axe-core **y además** recorre la página y sus flujos como lo haría una persona que usa teclado y lector de pantalla, así tu agente detecta lo que axe no ve.

## Ejemplo

Un checkout donde el botón "Pagar" es un `<div>` con `onclick`. Para axe-core está todo bien:

```
audit_page
✅ axe-core no encontró violaciones automáticas.
```

`keyboard_walk` recorre la página con Tab y descubre que nadie sin mouse puede pagar:

```
keyboard_walk
### 🔴 1 elemento clickeable que no se puede usar con teclado
- Parecen clickeables (cursor pointer u onclick) pero no reciben foco con Tab.
- Cómo arreglarlo: Usá `<button>` (o `<a href>` si navega). Si tiene que ser un div:
  `role="button" tabindex="0"` y manejar Enter y Espacio.
```

Y `check_flow` recorre el flujo del carrito con teclado:

```
## ⚠️ 2. Abrir el carrito ⌨️
### 🔴 Se abrió un diálogo (div "Carrito") pero el foco quedó afuera
## ⚠️ 3. Cerrar el carrito ⌨️
### 🟠 Al cerrar el diálogo el foco se perdió
```

Tu agente lee esto, arregla el código, vuelve a correr las tools y te cuenta qué arregló.

## Instalación

Requiere **Node 22.12 o superior**.

**Claude Code**

```bash
claude mcp add a11y -e A11YMCP_LANG=es -- npx -y a11y-agent-mcp
```

**Cursor**

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=a11y&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImExMXktYWdlbnQtbWNwIl19)

**VS Code**

```bash
code --add-mcp '{"name":"a11y","command":"npx","args":["-y","a11y-agent-mcp"],"env":{"A11YMCP_LANG":"es"}}'
```

**Claude Desktop, Windsurf y otros clientes**: agregá esto a la configuración de MCP:

```json
{
  "mcpServers": {
    "a11y": { "command": "npx", "args": ["-y", "a11y-agent-mcp"], "env": { "A11YMCP_LANG": "es" } }
  }
}
```

`A11YMCP_LANG=es` hace que los reportes salgan en español por defecto (igual el agente elige el idioma de la conversación con el parámetro `lang`).

## Cómo usarlo

Levantá tu sitio (por ejemplo `npm run dev`), abrí tu agente en la carpeta del proyecto y pedile lo que necesites en lenguaje natural. No hace falta nombrar las tools: el agente elige cuáles usar. Algunos ejemplos:

**Revisión general (sin tocar código)**

> Con el MCP a11y, auditá http://localhost:3000 con audit_page, keyboard_walk, screen_reader_transcript y check_visual. Listame los problemas por prioridad, sin cambiar código todavía.

**Encontrar y arreglar**

> Revisá la accesibilidad de http://localhost:3000/checkout con el MCP a11y, arreglá los problemas en el código empezando por los más graves, volvé a verificar y contame qué arreglaste y a quién beneficia.

**Un flujo completo con teclado**

> Usá check_flow en http://localhost:3000: abrí el menú, entrá a un producto, agregalo al carrito y abrí el carrito. Decime si alguien que usa solo teclado puede completarlo.

**Un estado que requiere interacción (modal, menú, errores)**

> Auditá el modal de login de http://localhost:3000: abrilo con el botón "Ingresar", enviá el formulario vacío y revisá cómo se muestran y anuncian los errores.

**Modo oscuro y mobile**

> Revisá el contraste de http://localhost:3000 en modo oscuro y en mobile.

**Todo el sitio**

> Usá audit_site en http://localhost:3000 con 20 páginas y decime qué problemas se repiten y en qué componente compartido conviene arreglarlos.

**Colores y tokens de diseño**

> Revisá con check_palette los colores de `tailwind.config.js` y decime qué combinaciones puedo usar para texto.

> Necesito un gris para texto secundario sobre `#f8fafc` parecido a `#94a3b8` que cumpla AA.

**Lo que escucha un lector de pantalla**

> Mostrame con screen_reader_transcript en modo speech cómo lee un lector de pantalla http://localhost:3000/producto/1.

En Claude Code también podés usar los prompts incluidos: `/mcp__a11y__a11y-fix` (auditar → arreglar → verificar) y `/mcp__a11y__a11y-review` (solo reporte).

## Tools

| Tool | Qué hace | Qué detecta que axe solo no ve |
|---|---|---|
| `audit_page` | axe-core (WCAG 2.2 AA por defecto, o EN 301 549 / AAA) explicado como impacto humano, con puntaje y screenshot anotado opcional | — |
| `keyboard_walk` | Recorre la página con Tab (y Shift+Tab) como alguien que no usa mouse | Divs clickeables inalcanzables, foco invisible, foco tapado por headers o banners fijos (WCAG 2.2), trampas de foco, saltos en el orden, tabindex positivo, falta de skip link, modales que no cierran con Escape |
| `check_flow` | Ejecuta un flujo paso a paso, haciendo los clics **con teclado** | Pasos que requieren mouse, foco que no entra al modal o se pierde al cerrarlo, mensajes de estado/error que no se anuncian, errores de formulario no asociados al campo, problemas nuevos en cada estado |
| `screen_reader_transcript` | El árbol de accesibilidad, o la transcripción lineal de lo que leería VoiceOver/NVDA | Estructura de títulos, regiones faltantes, controles sin nombre, alts que son nombres de archivo, links ambiguos ("Ver más" ×N) |
| `check_visual` | Zoom/reflow a 320px, espaciado de texto, movimiento | Scroll horizontal con zoom 400%, textos cortados por alturas fijas, animaciones que ignoran "reducir movimiento", audio automático |
| `audit_site` | Recorre varias páginas y agrega los resultados | Qué problemas están en todas partes y vienen de componentes compartidos (se arreglan una vez); links rotos |
| `check_contrast` | Contraste WCAG entre dos colores, sin abrir la página | Sugiere el tono más parecido que cumple AA/AAA, para elegir un color en vez de adivinarlo |
| `check_palette` | Matriz de contraste de un set de tokens de diseño | Qué pares de tokens sirven para texto y cuáles solo para texto grande/íconos |

### Opciones comunes

Todas las tools que abren una página aceptan:

| Opción | Para qué |
|---|---|
| `url` / `html` | `http://localhost:…`, `https://…`, `file://…`, una ruta local `.html` o un fragmento HTML |
| `actions` | Pasos a ejecutar **antes** de analizar: abrir un modal, un menú, loguearse, provocar errores de validación. `[{ "action": "click", "selector": "text=Agregar al carrito" }]` |
| `viewport` | `desktop` · `tablet` · `mobile` |
| `color_scheme` | `dark` para revisar el modo oscuro |
| `reduced_motion` | Emular `prefers-reduced-motion` |
| `wait_for` / `wait_ms` | Esperar un elemento o un tiempo (apps que renderizan tarde) |
| `storage_state` / `headers` | Páginas logueadas (storageState de Playwright) o headers de autenticación para staging |
| `lang` | `es` · `en` (reportes en español o inglés) |
| `format` | `markdown` (por defecto) · `json` |

Los selectores son de Playwright: CSS (`#pagar`), texto (`text=Pagar ahora`) o rol (`role=button[name="Pagar ahora"]`).

### Prompts y resources

- **Prompts**: `a11y-fix` (ciclo auditar → arreglar → verificar) y `a11y-review` (solo reporte, sin tocar código).
- **Resources**: `a11y://rules` (catálogo de 104 reglas explicadas en lenguaje simple) y `a11y://checklist` (lo que todavía necesita una persona).

### Permisos

La primera vez que el agente use cada tool, tu cliente te va a pedir permiso. Todas son **de solo lectura**: abren la página en un navegador invisible y la analizan, sin modificar archivos ni enviar datos. En Claude Code podés aprobarlas todas de una vez agregando esto a `~/.claude/settings.json`:

```json
{ "permissions": { "allow": ["mcp__a11y"] } }
```

## CLI y CI

El mismo motor corre desde la terminal, así que podés bloquear pull requests:

```bash
npx a11y-agent-mcp all http://localhost:3000            # audit + teclado + lector + visual
npx a11y-agent-mcp audit http://localhost:3000/checkout --standard en301549 --screenshot audit.jpg
npx a11y-agent-mcp flow flujo-checkout.json              # { "url": "...", "steps": [...] }
npx a11y-agent-mcp site https://staging.ejemplo.com --max-pages 20 --json --out a11y.json
npx a11y-agent-mcp contrast "#8272cf" "#ffffff" --lang es
npx a11y-agent-mcp --help
```

El exit code es `1` si hay problemas de la severidad de `--fail-on` o peor (`critical`, `serious` (por defecto), `moderate`, `minor`, `none`), y `2` si hubo un error.

Ejemplo en GitHub Actions:

```yaml
- run: npm run build && (npm start &) && npx wait-on http://localhost:3000
- run: npx -y a11y-agent-mcp all http://localhost:3000 --fail-on serious --lang es --out reporte-a11y.md
```

## Configuración

| Variable | Efecto |
|---|---|
| `A11YMCP_LANG` | Idioma por defecto de los reportes (`es` / `en`). Si no está, se usa el del sistema. |
| `A11YMCP_BROWSER_PATH` | Ruta a un ejecutable de Chrome/Chromium. |
| `A11YMCP_HEADLESS=0` | Mostrar la ventana del navegador (para depurar flujos). |
| `A11YMCP_TIMEOUT_MS` | Tiempo máximo de carga de la página (por defecto 30000). |
| `A11YMCP_NO_SYSTEM_BROWSER=1` | No usar el Chrome/Edge del sistema. |

## Privacidad

El servidor corre **en tu máquina**, así que puede analizar tu `localhost`. Tu código y tus páginas no salen de tu computadora.

## Navegador

a11y-agent-mcp necesita un navegador basado en Chromium y lo busca en este orden:

1. `A11YMCP_BROWSER_PATH`, si la definís.
2. El Chromium de Playwright, si ya lo tenés instalado.
3. **Google Chrome o Microsoft Edge** instalados en tu máquina (lo más común: no descarga nada).
4. Si no encuentra ninguno, descarga Chromium una sola vez (~100 MB).

## Desarrollo

```bash
npm install
npm test                                      # build + tests unitarios y de punta a punta
npm run test:smoke -- http://localhost:3000   # corre las tools principales sobre tu app
npm run inspect                               # MCP Inspector: UI web para llamar las tools a mano
```

La carpeta `examples/` tiene páginas rotas (`*-roto.html`) y sus versiones corregidas (`*-ok.html`). Las corregidas tienen que dar 0 problemas, así que sirven como test de falsos positivos.

Estructura del código:

```
src/
  index.ts        entrada: sin argumentos → servidor MCP; con comando → CLI
  server.ts       registro de tools, prompts y resources MCP
  cli.ts          CLI para terminal y CI
  tool.ts         defineTool(): una definición que usan el servidor y el CLI
  browser.ts      Chromium compartido, opciones comunes, acciones, errores amigables
  axe.ts          motor de axe-core compartido
  rules.ts        catálogo de reglas en lenguaje humano (es/en)
  report.ts       hallazgos, severidades, puntaje, markdown y JSON
  tools/*.ts      una tool por archivo
```

Para usar tu copia local en Claude Code en vez de la publicada:

```bash
claude mcp add a11y -- node /ruta/absoluta/a11y-mcp/dist/index.js
```

> Regla de oro de MCP por stdio: **nunca escribir en stdout** (`console.log`, ni procesos hijos). stdout es el canal del protocolo. Usá `console.error`.

### Publicar una versión

```bash
npm version patch   # o minor / major
npm publish         # compila y corre los tests solo, gracias a prepublishOnly
```

En paquetes nuevos npm usa "staged publishing": la versión queda en espera hasta que la aprobás en npmjs.com con 2FA.

## Roadmap

- [x] Reportes en inglés (0.2.0)
- [x] `check_flow`: recorrer un flujo completo solo con teclado (0.2.0)
- [x] Screenshots con los elementos con problemas y el orden de foco (0.2.0)
- [x] CLI para CI (0.2.0)
- [ ] Análisis estático de JSX/TSX sin levantar la app
- [ ] Registro en el MCP Registry oficial y directorios
- [ ] Mismo motor como GitHub App que comenta en PRs

## Licencia

[MIT](LICENSE)
