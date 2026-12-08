/**
 * Traducción de las reglas de axe-core a lenguaje de impacto humano.
 * La idea del producto: quien lee no necesita saber WCAG; necesita saber
 * QUIÉN se queda afuera y CÓMO arreglarlo.
 *
 * Si una regla no está acá, usamos el texto de axe (en inglés) como fallback.
 */
import type { Lang } from "./i18n.js";

export type RuleText = {
  /** Qué le pasa a la persona usuaria. */
  impact: string;
  /** Quién se ve afectado. */
  who: string;
  /** Fix concreto, preferentemente con código. */
  fix: string;
};

type Entry = { es: RuleText; en: RuleText };

// Grupos de personas que se repiten mucho.
const SR = { es: "Usuarios de lector de pantalla.", en: "Screen reader users." };
const SR_VOICE = {
  es: "Usuarios de lector de pantalla y de control por voz.",
  en: "Screen reader and voice control users.",
};
const KB = { es: "Usuarios de teclado.", en: "Keyboard users." };
const SR_KB = { es: "Usuarios de lector de pantalla y de teclado.", en: "Screen reader and keyboard users." };

const r = (
  who: { es: string; en: string },
  es: [impact: string, fix: string],
  en: [impact: string, fix: string],
): Entry => ({
  es: { impact: es[0], who: who.es, fix: es[1] },
  en: { impact: en[0], who: who.en, fix: en[1] },
});

export const RULES: Record<string, Entry> = {
  /* ---------------- Imágenes y contenido no textual ---------------- */
  "image-alt": r(
    { es: "Personas ciegas o con baja visión que usan lector de pantalla.", en: "Blind and low-vision people using screen readers." },
    ['El lector de pantalla anuncia la imagen como "imagen" o lee el nombre del archivo.', 'Agregá `alt` describiendo la información que aporta la imagen. Si es decorativa, usá `alt=""`.'],
    ['The screen reader announces "image" or reads the file name.', 'Add `alt` describing what the image conveys. If it is decorative, use `alt=""`.'],
  ),
  "image-redundant-alt": r(
    SR,
    ["El texto alternativo repite el texto que ya está al lado, y se escucha dos veces.", 'Si el texto ya está visible, usá `alt=""` en la imagen.'],
    ["The alt text repeats nearby text, so it is heard twice.", 'If the text is already visible, use `alt=""` on the image.'],
  ),
  "input-image-alt": r(
    SR_VOICE,
    ['El botón-imagen (`<input type="image">`) se anuncia sin decir qué hace.', 'Agregá `alt` con la acción: `alt="Buscar"`.'],
    ['The image button (`<input type="image">`) is announced without saying what it does.', 'Add `alt` with the action: `alt="Search"`.'],
  ),
  "area-alt": r(
    SR,
    ["Las zonas clickeables del mapa de imagen no tienen nombre.", "Agregá `alt` a cada `<area>` con el destino."],
    ["Clickable image-map areas have no name.", "Add `alt` to each `<area>` describing the destination."],
  ),
  "object-alt": r(
    SR,
    ["El contenido embebido (`<object>`) no tiene descripción.", "Agregá texto alternativo dentro del `<object>` o `aria-label`."],
    ["Embedded content (`<object>`) has no description.", "Add fallback text inside `<object>` or an `aria-label`."],
  ),
  "svg-img-alt": r(
    SR,
    ["El SVG con rol de imagen no tiene descripción.", 'Agregá `<title>` dentro del SVG o `aria-label`. Si es decorativo: `aria-hidden="true"`.'],
    ["The SVG with an image role has no description.", 'Add a `<title>` inside the SVG or an `aria-label`. If decorative: `aria-hidden="true"`.'],
  ),
  "role-img-alt": r(
    SR,
    ['El elemento con `role="img"` no tiene descripción.', 'Agregá `aria-label` describiendo la imagen, o `aria-hidden="true"` si es decorativa.'],
    ['The element with `role="img"` has no description.', 'Add an `aria-label` describing the image, or `aria-hidden="true"` if decorative.'],
  ),
  "server-side-image-map": r(
    KB,
    ["El mapa de imagen del servidor no se puede usar con teclado.", "Reemplazalo por links normales o un mapa del lado del cliente (`<map>`)."],
    ["Server-side image maps can't be used with a keyboard.", "Replace it with regular links or a client-side `<map>`."],
  ),
  "video-caption": r(
    { es: "Personas sordas o con hipoacusia, y quien mira sin sonido.", en: "Deaf and hard-of-hearing people, and anyone watching without sound." },
    ["El video no tiene subtítulos.", 'Agregá `<track kind="captions" src="subs.vtt" srclang="es">`.'],
    ["The video has no captions.", 'Add `<track kind="captions" src="captions.vtt" srclang="en">`.'],
  ),
  "audio-caption": r(
    { es: "Personas sordas o con hipoacusia.", en: "Deaf and hard-of-hearing people." },
    ["El audio no tiene transcripción ni subtítulos.", "Ofrecé una transcripción o subtítulos."],
    ["The audio has no transcript or captions.", "Provide a transcript or captions."],
  ),
  "no-autoplay-audio": r(
    { es: "Usuarios de lector de pantalla (el audio tapa la voz) y personas con dificultades de atención.", en: "Screen reader users (audio drowns out speech) and people with attention difficulties." },
    ["Suena audio automáticamente y no se puede detener.", "No reproduzcas audio solo; si es necesario, que dure menos de 3s o tenga control para pausar."],
    ["Audio plays automatically and can't be stopped.", "Don't autoplay audio; if needed, keep it under 3s or provide a pause control."],
  ),

  /* ---------------- Nombres de controles ---------------- */
  "button-name": r(
    SR_VOICE,
    ['El botón se anuncia solo como "botón": no se sabe qué hace.', 'Poné texto visible dentro del botón o, si es solo un ícono, `aria-label="Cerrar"`.'],
    ['The button is announced only as "button": nobody knows what it does.', 'Put visible text inside the button or, if it is icon-only, `aria-label="Close"`.'],
  ),
  "input-button-name": r(
    SR_VOICE,
    ["El botón de formulario no tiene texto.", 'Agregá `value`: `<input type="submit" value="Enviar">`.'],
    ["The form button has no text.", 'Add a `value`: `<input type="submit" value="Send">`.'],
  ),
  "link-name": r(
    SR_VOICE,
    ['El link se anuncia como "link" sin destino.', "Agregá texto al link; si es un ícono, usá `aria-label` o texto oculto visualmente."],
    ['The link is announced as "link" with no destination.', "Add text to the link; if it is an icon, use `aria-label` or visually hidden text."],
  ),
  label: r(
    { es: "Usuarios de lector de pantalla; también quien hace clic en el texto esperando enfocar el campo.", en: "Screen reader users; also anyone clicking the text expecting to focus the field." },
    ["El campo se anuncia sin nombre: no se sabe qué dato pide.", 'Asociá un `<label for="id">` al input, o envolvelo con `<label>`. El placeholder NO reemplaza al label.'],
    ["The field is announced without a name: nobody knows what it asks for.", 'Associate a `<label for="id">` with the input, or wrap it in `<label>`. A placeholder is NOT a label.'],
  ),
  "label-title-only": r(
    SR,
    ["El campo solo tiene `title` como nombre, que no siempre se anuncia y no se ve.", "Usá un `<label>` visible."],
    ["The field is only named by `title`, which isn't always announced and isn't visible.", "Use a visible `<label>`."],
  ),
  "form-field-multiple-labels": r(
    SR,
    ["El campo tiene varios labels y el lector puede anunciar uno solo o mezclarlos.", "Dejá un solo `<label>`; para texto extra usá `aria-describedby`."],
    ["The field has several labels; screen readers may read only one or mix them.", "Keep a single `<label>`; use `aria-describedby` for extra text."],
  ),
  "select-name": r(
    SR,
    ["El desplegable se anuncia sin nombre.", "Asociá un `<label>` al `<select>`."],
    ["The dropdown is announced without a name.", "Associate a `<label>` with the `<select>`."],
  ),
  "label-content-name-mismatch": r(
    { es: "Usuarios de control por voz: dicen lo que ven y no funciona.", en: "Voice control users: they say what they see and it doesn't work." },
    ["El nombre accesible no incluye el texto visible.", 'El `aria-label` tiene que empezar con el texto visible (visible "Comprar" → `aria-label="Comprar zapatillas"`).'],
    ["The accessible name doesn't include the visible text.", 'The `aria-label` must contain the visible text, ideally at the start (visible "Buy" → `aria-label="Buy sneakers"`).'],
  ),
  "summary-name": r(
    SR,
    ["El `<summary>` del desplegable no tiene texto.", "Poné texto dentro del `<summary>`."],
    ["The disclosure `<summary>` has no text.", "Put text inside the `<summary>`."],
  ),
  "frame-title": r(
    SR,
    ["El iframe se anuncia sin descripción.", 'Agregá `title="Mapa de la sucursal"` (o lo que corresponda) al iframe.'],
    ["The iframe is announced without a description.", 'Add `title="Store location map"` (or whatever fits) to the iframe.'],
  ),
  "frame-title-unique": r(
    SR,
    ["Varios iframes tienen el mismo título y no se distinguen.", "Dale a cada iframe un `title` único."],
    ["Several iframes share the same title and can't be told apart.", "Give each iframe a unique `title`."],
  ),
  "aria-command-name": r(
    SR_VOICE,
    ["Un elemento con rol de botón, link o menú no tiene nombre.", "Agregá texto o `aria-label`."],
    ["An element with a button, link or menu role has no name.", "Add text or an `aria-label`."],
  ),
  "aria-input-field-name": r(
    SR,
    ["Un campo ARIA (combobox, listbox, slider…) no tiene nombre.", "Agregá `aria-label` o `aria-labelledby`."],
    ["An ARIA input (combobox, listbox, slider…) has no name.", "Add `aria-label` or `aria-labelledby`."],
  ),
  "aria-toggle-field-name": r(
    SR,
    ["Un switch o checkbox ARIA no tiene nombre.", "Agregá `aria-label` o `aria-labelledby`."],
    ["An ARIA switch or checkbox has no name.", "Add `aria-label` or `aria-labelledby`."],
  ),
  "aria-progressbar-name": r(
    SR,
    ["La barra de progreso no dice de qué es.", 'Agregá `aria-label="Subiendo archivo"`.'],
    ["The progress bar doesn't say what it measures.", 'Add `aria-label="Uploading file"`.'],
  ),
  "aria-meter-name": r(
    SR,
    ["El medidor no dice qué mide.", "Agregá `aria-label` o `aria-labelledby`."],
    ["The meter doesn't say what it measures.", "Add `aria-label` or `aria-labelledby`."],
  ),
  "aria-tooltip-name": r(
    SR,
    ["El tooltip no tiene texto.", "Poné el texto dentro del elemento con `role=\"tooltip\"`."],
    ["The tooltip has no text.", 'Put text inside the `role="tooltip"` element.'],
  ),
  "aria-treeitem-name": r(
    SR,
    ["Un ítem del árbol no tiene nombre.", "Agregá texto o `aria-label` al `treeitem`."],
    ["A tree item has no name.", "Add text or an `aria-label` to the `treeitem`."],
  ),
  "aria-tab-name": r(
    SR,
    ["Una pestaña no tiene nombre.", "Poné texto dentro del `role=\"tab\"` o `aria-label`."],
    ["A tab has no name.", 'Put text inside the `role="tab"` or add `aria-label`.'],
  ),
  "aria-dialog-name": r(
    SR,
    ['El modal se anuncia como "diálogo" sin decir de qué se trata.', 'Agregá `aria-labelledby` apuntando al título del modal, o `aria-label="Garantía extendida"`.'],
    ['The modal is announced as "dialog" without saying what it is about.', 'Add `aria-labelledby` pointing to the modal title, or `aria-label="Extended warranty"`.'],
  ),

  /* ---------------- Color y presentación ---------------- */
  "color-contrast": r(
    { es: "Personas con baja visión, daltonismo, adultos mayores, y cualquiera mirando el celular al sol.", en: "Low-vision and color-blind people, older adults, and anyone looking at a phone in the sun." },
    ["El texto es difícil o imposible de leer.", "Subí el contraste a 4.5:1 para texto normal o 3:1 para texto grande (≥24px o ≥19px bold). Usá `check_contrast` para encontrar el tono más parecido que cumple."],
    ["The text is hard or impossible to read.", "Raise contrast to 4.5:1 for normal text or 3:1 for large text (≥24px or ≥19px bold). Use `check_contrast` to find the closest passing shade."],
  ),
  "color-contrast-enhanced": r(
    { es: "Personas con baja visión.", en: "Low-vision people." },
    ["El texto no llega al contraste reforzado (AAA).", "Subí el contraste a 7:1 (texto normal) o 4.5:1 (texto grande). Usá `check_contrast`."],
    ["The text doesn't reach enhanced contrast (AAA).", "Raise contrast to 7:1 (normal text) or 4.5:1 (large text). Use `check_contrast`."],
  ),
  "link-in-text-block": r(
    { es: "Personas con daltonismo o baja visión.", en: "Color-blind and low-vision people." },
    ["El link dentro del texto solo se distingue por el color.", "Subrayá los links dentro de párrafos (o asegurá 3:1 contra el texto y un cambio visible al foco/hover)."],
    ["The link inside the text is only distinguishable by color.", "Underline links inside paragraphs (or ensure 3:1 against the text plus a visible change on focus/hover)."],
  ),
  "meta-viewport": r(
    { es: "Personas con baja visión.", en: "Low-vision people." },
    ["Se bloquea el zoom en mobile.", "Quitá `user-scalable=no` y `maximum-scale=1` del meta viewport."],
    ["Zoom is blocked on mobile.", "Remove `user-scalable=no` and `maximum-scale=1` from the meta viewport."],
  ),
  "meta-viewport-large": r(
    { es: "Personas con baja visión.", en: "Low-vision people." },
    ["El zoom en mobile está limitado.", "Permití al menos `maximum-scale=5`, o quitalo."],
    ["Mobile zoom is limited.", "Allow at least `maximum-scale=5`, or remove it."],
  ),
  "css-orientation-lock": r(
    { es: "Personas con el dispositivo montado en una posición fija (silla de ruedas, soporte).", en: "People with devices mounted in a fixed orientation (wheelchair, stand)." },
    ["La página fuerza una orientación (vertical u horizontal).", "No bloquees la orientación con CSS; adaptá el layout a ambas."],
    ["The page forces one orientation (portrait or landscape).", "Don't lock orientation in CSS; make the layout work in both."],
  ),
  "avoid-inline-spacing": r(
    { es: "Personas con dislexia o baja visión que ajustan el espaciado del texto.", en: "People with dyslexia or low vision who adjust text spacing." },
    ["El espaciado de texto está fijado con `!important` en línea y no se puede ajustar.", "Quitá `!important` de `line-height`, `letter-spacing` y `word-spacing` en el atributo `style`."],
    ["Text spacing is locked with inline `!important` and can't be adjusted.", "Remove `!important` from `line-height`, `letter-spacing` and `word-spacing` in the `style` attribute."],
  ),
  blink: r(
    { es: "Personas con epilepsia fotosensible o dificultades de atención.", en: "People with photosensitive epilepsy or attention difficulties." },
    ["Hay texto parpadeando.", "Quitá `<blink>`."],
    ["There is blinking text.", "Remove `<blink>`."],
  ),
  marquee: r(
    { es: "Personas con dificultades de lectura o atención.", en: "People with reading or attention difficulties." },
    ["Hay texto que se desplaza solo y no se puede pausar.", "Quitá `<marquee>`; si hace falta movimiento, dale un botón de pausa."],
    ["There is scrolling text that can't be paused.", "Remove `<marquee>`; if motion is needed, add a pause button."],
  ),

  /* ---------------- Estructura ---------------- */
  "html-has-lang": r(
    SR,
    ["El lector de pantalla puede leer el contenido con la pronunciación de otro idioma.", 'Agregá `<html lang="es">` (o el idioma que corresponda).'],
    ["The screen reader may read the content with the wrong language's pronunciation.", 'Add `<html lang="en">` (or the right language).'],
  ),
  "html-lang-valid": r(
    SR,
    ["El idioma declarado no es válido, así que se ignora.", 'Usá un código válido: `lang="es"`, `"es-AR"`, `"en"`.'],
    ["The declared language is invalid and gets ignored.", 'Use a valid code: `lang="en"`, `"en-US"`, `"es"`.'],
  ),
  "html-xml-lang-mismatch": r(
    SR,
    ["`lang` y `xml:lang` declaran idiomas distintos.", "Usá el mismo idioma en ambos (o quitá `xml:lang`)."],
    ["`lang` and `xml:lang` declare different languages.", "Use the same language in both (or remove `xml:lang`)."],
  ),
  "valid-lang": r(
    SR,
    ["Un fragmento declara un idioma inválido.", 'Corregí el `lang` del elemento (ej: `lang="en"`).'],
    ["A fragment declares an invalid language.", 'Fix the element\'s `lang` (e.g. `lang="es"`).'],
  ),
  "document-title": r(
    { es: "Usuarios de lector de pantalla y quien tiene muchas pestañas abiertas.", en: "Screen reader users and anyone with many tabs open." },
    ["La pestaña no tiene nombre; es lo primero que anuncia el lector de pantalla.", "Agregá un `<title>` que describa la página."],
    ["The tab has no name; it's the first thing a screen reader announces.", "Add a `<title>` describing the page."],
  ),
  "heading-order": r(
    { es: "Usuarios de lector de pantalla, que suelen recorrer la página por títulos.", en: "Screen reader users, who often navigate by headings." },
    ["Saltos en los niveles de títulos rompen la navegación por títulos.", "No saltees niveles (h1 → h2 → h3). Elegí el nivel por estructura, no por tamaño visual."],
    ["Skipped heading levels break heading navigation.", "Don't skip levels (h1 → h2 → h3). Choose the level by structure, not visual size."],
  ),
  "page-has-heading-one": r(
    SR,
    ["No hay un título principal para orientarse.", "Agregá un único `<h1>` con el tema de la página."],
    ["There is no main heading to get oriented.", "Add a single `<h1>` with the page topic."],
  ),
  "empty-heading": r(
    SR,
    ['Hay un título vacío: el lector anuncia "título" sin contenido.', "Poné texto en el título o quitalo si es solo un espaciador visual."],
    ['There is an empty heading: the screen reader announces "heading" with nothing.', "Put text in the heading or remove it if it's just a visual spacer."],
  ),
  "p-as-heading": r(
    SR,
    ["Hay párrafos en negrita usados como títulos, que no aparecen en la navegación por títulos.", "Usá `<h2>`/`<h3>` en vez de `<p><b>`."],
    ["Bold paragraphs are used as headings and don't show up in heading navigation.", "Use `<h2>`/`<h3>` instead of `<p><b>`."],
  ),
  region: r(
    SR,
    ["Hay contenido fuera de las regiones (landmarks), así que no se puede saltar a él.", "Envolvé el contenido en `<header>`, `<nav>`, `<main>` y `<footer>`."],
    ["Some content is outside any landmark, so users can't jump to it.", "Wrap content in `<header>`, `<nav>`, `<main>` and `<footer>`."],
  ),
  "landmark-one-main": r(
    SR_KB,
    ["No hay región principal: no se puede saltar directo al contenido.", "Envolvé el contenido principal en `<main>`."],
    ["There is no main landmark: users can't jump straight to the content.", "Wrap the main content in `<main>`."],
  ),
  "landmark-unique": r(
    SR,
    ["Hay varias regiones iguales sin nombre, y no se distinguen entre sí.", 'Diferenciá con `aria-label` (ej: `<nav aria-label="Principal">` y `<nav aria-label="Pie">`).'],
    ["Several identical landmarks have no name and can't be told apart.", 'Tell them apart with `aria-label` (e.g. `<nav aria-label="Main">` and `<nav aria-label="Footer">`).'],
  ),
  "landmark-no-duplicate-main": r(
    SR,
    ["Hay más de un `<main>`.", "Dejá un solo `<main>` visible por página."],
    ["There is more than one `<main>`.", "Keep a single visible `<main>` per page."],
  ),
  "landmark-no-duplicate-banner": r(
    SR,
    ["Hay más de un encabezado de página (banner).", "Dejá un solo `<header>` de nivel página (los de `<article>` no cuentan)."],
    ["There is more than one page banner.", "Keep a single page-level `<header>` (headers inside `<article>` don't count)."],
  ),
  "landmark-no-duplicate-contentinfo": r(
    SR,
    ["Hay más de un pie de página (contentinfo).", "Dejá un solo `<footer>` de nivel página."],
    ["There is more than one page footer (contentinfo).", "Keep a single page-level `<footer>`."],
  ),
  "landmark-banner-is-top-level": r(
    SR,
    ["El banner está anidado dentro de otra región.", "Sacá el `<header>` de página de dentro de otras regiones."],
    ["The banner is nested inside another landmark.", "Move the page `<header>` out of other landmarks."],
  ),
  "landmark-contentinfo-is-top-level": r(
    SR,
    ["El pie de página está anidado dentro de otra región.", "Sacá el `<footer>` de página de dentro de otras regiones."],
    ["The footer is nested inside another landmark.", "Move the page `<footer>` out of other landmarks."],
  ),
  "landmark-main-is-top-level": r(
    SR,
    ["El `<main>` está anidado dentro de otra región.", "El `<main>` no debe estar dentro de `<nav>`, `<header>`, etc."],
    ["`<main>` is nested inside another landmark.", "`<main>` must not be inside `<nav>`, `<header>`, etc."],
  ),
  "landmark-complementary-is-top-level": r(
    SR,
    ["El `<aside>` está anidado dentro de otra región.", "Ubicá el `<aside>` al nivel de `<main>`, no dentro."],
    ["The `<aside>` is nested inside another landmark.", "Place the `<aside>` alongside `<main>`, not inside it."],
  ),
  bypass: r(
    SR_KB,
    ["No hay forma de saltear el menú y bloques repetidos.", 'Agregá un skip link (`<a href="#main">Saltar al contenido</a>`) o regiones (`<main>`, `<nav>`).'],
    ["There's no way to skip the menu and repeated blocks.", 'Add a skip link (`<a href="#main">Skip to content</a>`) or landmarks (`<main>`, `<nav>`).'],
  ),
  "skip-link": r(
    KB,
    ["El skip link apunta a un destino que no existe.", 'Asegurate de que el `href="#id"` apunte a un elemento con ese id.'],
    ["The skip link points to a target that doesn't exist.", 'Make sure `href="#id"` points to an element with that id.'],
  ),
  list: r(
    SR,
    ["La lista está mal formada y no se anuncia la cantidad de ítems.", "`<ul>`/`<ol>` solo pueden contener `<li>` directamente."],
    ["The list is malformed and its item count isn't announced.", "`<ul>`/`<ol>` may only contain `<li>` directly."],
  ),
  listitem: r(
    SR,
    ["Hay `<li>` fuera de una lista.", "Envolvé los `<li>` en `<ul>` u `<ol>`."],
    ["There are `<li>` elements outside a list.", "Wrap the `<li>` elements in `<ul>` or `<ol>`."],
  ),
  "definition-list": r(
    SR,
    ["La lista de definiciones está mal formada.", "`<dl>` solo puede contener `<dt>`/`<dd>` (o `<div>` que los agrupe)."],
    ["The definition list is malformed.", "`<dl>` may only contain `<dt>`/`<dd>` (or `<div>` grouping them)."],
  ),
  dlitem: r(
    SR,
    ["Hay `<dt>`/`<dd>` fuera de una `<dl>`.", "Envolvelos en `<dl>`."],
    ["There are `<dt>`/`<dd>` outside a `<dl>`.", "Wrap them in a `<dl>`."],
  ),

  /* ---------------- Tablas ---------------- */
  "td-headers-attr": r(
    SR,
    ["Las celdas apuntan a encabezados que no existen.", "Revisá que los ids del atributo `headers` existan en la misma tabla."],
    ["Cells reference headers that don't exist.", "Check that the ids in `headers` exist in the same table."],
  ),
  "th-has-data-cells": r(
    SR,
    ["Hay encabezados de tabla que no describen ninguna celda.", "Revisá la estructura de la tabla; usá `scope=\"col\"` / `\"row\"`."],
    ["Some table headers don't describe any cell.", 'Review the table structure; use `scope="col"` / `"row"`.'],
  ),
  "td-has-header": r(
    SR,
    ["En una tabla grande, las celdas no tienen encabezado y no se sabe qué dato es cada una.", "Usá `<th scope=\"col\">` para las columnas y `<th scope=\"row\">` para las filas."],
    ["In a large table, cells have no header so nobody knows what each value is.", 'Use `<th scope="col">` for columns and `<th scope="row">` for rows.'],
  ),
  "empty-table-header": r(
    SR,
    ["Hay un encabezado de tabla vacío.", "Poné texto en el `<th>` (o usá `<td>` si no es un encabezado)."],
    ["A table header is empty.", "Put text in the `<th>` (or use `<td>` if it isn't a header)."],
  ),
  "scope-attr-valid": r(
    SR,
    ["El atributo `scope` está mal usado.", "Usá `scope` solo en `<th>`, con valor `col` o `row`."],
    ["The `scope` attribute is misused.", "Use `scope` only on `<th>`, with `col` or `row`."],
  ),
  "table-duplicate-name": r(
    SR,
    ["El `<caption>` y el `summary` de la tabla dicen lo mismo.", "Dejá uno solo o hacé que digan cosas distintas."],
    ["The table's `<caption>` and `summary` say the same thing.", "Keep only one, or make them different."],
  ),
  "table-fake-caption": r(
    SR,
    ["El título de la tabla es una celda, no un `<caption>`.", "Usá `<caption>` para el título de la tabla."],
    ["The table title is a cell instead of a `<caption>`.", "Use `<caption>` for the table title."],
  ),

  /* ---------------- ARIA ---------------- */
  "aria-allowed-attr": r(
    SR,
    ["Hay atributos ARIA que no aplican a ese rol, y el lector de pantalla puede ignorarlos o anunciarlos mal.", "Quitá el atributo o cambiá el rol. Regla de oro: si existe un elemento HTML nativo, usalo antes que ARIA."],
    ["Some ARIA attributes don't apply to that role; screen readers may ignore or misannounce them.", "Remove the attribute or change the role. Golden rule: prefer a native HTML element over ARIA."],
  ),
  "aria-allowed-role": r(
    SR,
    ["El rol ARIA no está permitido en ese elemento.", "Usá el elemento HTML correcto en vez de forzar un rol (ej: `<button>` en vez de `<a role=\"button\">`)."],
    ["The ARIA role isn't allowed on that element.", 'Use the right HTML element instead of forcing a role (e.g. `<button>` instead of `<a role="button">`).'],
  ),
  "aria-required-attr": r(
    SR,
    ["Al rol ARIA le falta un atributo obligatorio, así que el estado no se anuncia.", 'Agregá el atributo requerido (ej: `role="checkbox"` necesita `aria-checked`).'],
    ["The ARIA role is missing a required attribute, so its state isn't announced.", 'Add the required attribute (e.g. `role="checkbox"` needs `aria-checked`).'],
  ),
  "aria-required-children": r(
    SR,
    ["El componente ARIA no tiene los hijos que requiere (ej: un `list` sin `listitem`).", "Agregá los roles hijos requeridos (ej: `role=\"tablist\"` → hijos `role=\"tab\"`)."],
    ["The ARIA widget lacks required children (e.g. a `list` with no `listitem`).", 'Add the required child roles (e.g. `role="tablist"` → `role="tab"` children).'],
  ),
  "aria-required-parent": r(
    SR,
    ["Un rol ARIA está fuera del contenedor que lo requiere (ej: `tab` fuera de `tablist`).", "Ubicalo dentro de su padre correcto."],
    ["An ARIA role is outside its required container (e.g. `tab` outside `tablist`).", "Place it inside the correct parent."],
  ),
  "aria-roles": r(
    SR,
    ["Hay un rol ARIA que no existe, y se ignora.", "Corregí el rol (ej: `role=\"buton\"` → `role=\"button\"`), o mejor usá el elemento nativo."],
    ["An ARIA role doesn't exist and is ignored.", 'Fix the role (e.g. `role="buton"` → `role="button"`), or better, use the native element.'],
  ),
  "aria-valid-attr": r(
    SR,
    ["Hay un atributo ARIA mal escrito, y se ignora.", "Corregí el nombre (ej: `aria-labeledby` → `aria-labelledby`)."],
    ["An ARIA attribute is misspelled and is ignored.", "Fix the name (e.g. `aria-labeledby` → `aria-labelledby`)."],
  ),
  "aria-valid-attr-value": r(
    SR,
    ["Un atributo ARIA tiene un valor inválido y se ignora.", "Revisá el valor (ej: `aria-expanded` solo acepta true/false; los `aria-*by` deben apuntar a ids existentes)."],
    ["An ARIA attribute has an invalid value and is ignored.", "Check the value (e.g. `aria-expanded` only accepts true/false; `aria-*by` must point to existing ids)."],
  ),
  "aria-prohibited-attr": r(
    SR,
    ["Se usa un atributo ARIA prohibido para ese rol (ej: `aria-label` en un `<div>` sin rol).", "Dale un rol al elemento, o mové el texto a contenido visible."],
    ["An ARIA attribute is prohibited for that role (e.g. `aria-label` on a role-less `<div>`).", "Give the element a role, or move the text into visible content."],
  ),
  "aria-conditional-attr": r(
    SR,
    ["Un atributo ARIA se usa en un contexto donde no corresponde.", "Revisá la combinación rol/atributo (ej: `aria-checked` en un checkbox nativo)."],
    ["An ARIA attribute is used in a context where it doesn't apply.", "Check the role/attribute combo (e.g. `aria-checked` on a native checkbox)."],
  ),
  "aria-deprecated-role": r(
    SR,
    ["Se usa un rol ARIA obsoleto.", "Reemplazalo por el rol vigente o por HTML nativo."],
    ["A deprecated ARIA role is used.", "Replace it with the current role or native HTML."],
  ),
  "aria-hidden-body": r(
    SR,
    ['Toda la página está oculta para el lector de pantalla (`aria-hidden` en `<body>`).', 'Quitá `aria-hidden="true"` del `<body>`.'],
    ["The whole page is hidden from screen readers (`aria-hidden` on `<body>`).", 'Remove `aria-hidden="true"` from `<body>`.'],
  ),
  "aria-hidden-focus": r(
    { es: "Usuarios de lector de pantalla con teclado.", en: "Screen reader users navigating with a keyboard." },
    ['Hay un elemento oculto al lector de pantalla que igual recibe foco: el foco cae en "la nada".', 'Agregá `tabindex="-1"` a lo enfocable dentro de `aria-hidden`, o usá `inert`.'],
    ['An element hidden from screen readers still receives focus: focus lands on "nothing".', 'Add `tabindex="-1"` to focusables inside `aria-hidden`, or use `inert`.'],
  ),
  "aria-text": r(
    SR,
    ['Un `role="text"` contiene elementos enfocables, que dejan de anunciarse.', 'No uses `role="text"` sobre contenido con links o botones.'],
    ['A `role="text"` contains focusable elements that stop being announced.', 'Don\'t use `role="text"` on content with links or buttons.'],
  ),
  "aria-braille-equivalent": r(
    { es: "Usuarios de línea braille.", en: "Braille display users." },
    ["Hay `aria-braillelabel` sin un nombre accesible equivalente.", "Agregá también `aria-label` o texto visible."],
    ["`aria-braillelabel` is used without an equivalent accessible name.", "Also add an `aria-label` or visible text."],
  ),
  "aria-roledescription": r(
    SR,
    ["`aria-roledescription` se usa en un elemento sin rol semántico.", "Usalo solo en elementos con un rol válido, y con moderación."],
    ["`aria-roledescription` is used on an element without a semantic role.", "Only use it on elements with a valid role, and sparingly."],
  ),
  "presentation-role-conflict": r(
    SR,
    ['Un elemento con `role="presentation"`/`"none"` es enfocable o tiene ARIA global, así que el rol se ignora.', 'Quitá el `tabindex`/ARIA o el `role="presentation"`.'],
    ['An element with `role="presentation"`/`"none"` is focusable or has global ARIA, so the role is ignored.', 'Remove the `tabindex`/ARIA or the `role="presentation"`.'],
  ),
  "nested-interactive": r(
    SR_KB,
    ["Hay controles interactivos anidados: el interno no se anuncia o no se puede activar.", "No anides botones o links dentro de otros botones o links."],
    ["Interactive controls are nested: the inner one isn't announced or can't be activated.", "Don't nest buttons or links inside other buttons or links."],
  ),
  "duplicate-id-aria": r(
    SR,
    ["Hay ids repetidos, así que los labels o descripciones apuntan al elemento equivocado.", "Hacé únicos los ids (en React, usá `useId()`)."],
    ["Duplicate ids make labels or descriptions point to the wrong element.", "Make ids unique (in React, use `useId()`)."],
  ),
  "duplicate-id-active": r(
    SR_KB,
    ["Hay elementos enfocables con el mismo id.", "Hacé únicos los ids (en React, usá `useId()`)."],
    ["Focusable elements share the same id.", "Make ids unique (in React, use `useId()`)."],
  ),
  "duplicate-id": r(
    SR,
    ["Hay ids repetidos en la página.", "Hacé únicos los ids (en React, usá `useId()`)."],
    ["There are duplicate ids on the page.", "Make ids unique (in React, use `useId()`)."],
  ),

  /* ---------------- Teclado y foco ---------------- */
  tabindex: r(
    KB,
    ["Hay `tabindex` positivos que alteran el orden natural de tabulación.", 'Usá `tabindex="0"` o `-1`; ordená el foco con el orden del DOM.'],
    ["Positive `tabindex` values break the natural tab order.", 'Use `tabindex="0"` or `-1`; control focus order with DOM order.'],
  ),
  "scrollable-region-focusable": r(
    KB,
    ["Hay una zona con scroll que no se puede desplazar con teclado.", 'Agregá `tabindex="0"` y un nombre accesible a la región con scroll.'],
    ["A scrollable area can't be scrolled with the keyboard.", 'Add `tabindex="0"` and an accessible name to the scrollable region.'],
  ),
  "frame-focusable-content": r(
    KB,
    ['Un iframe con contenido interactivo tiene `tabindex="-1"` y no se puede entrar con teclado.', 'Quitá `tabindex="-1"` del iframe.'],
    ['An iframe with interactive content has `tabindex="-1"` and can\'t be reached by keyboard.', 'Remove `tabindex="-1"` from the iframe.'],
  ),
  "focus-order-semantics": r(
    SR_KB,
    ["Un elemento enfocable no tiene un rol que explique qué es.", "Usá un elemento interactivo nativo o agregá el `role` correcto."],
    ["A focusable element has no role explaining what it is.", "Use a native interactive element or add the right `role`."],
  ),
  accesskeys: r(
    KB,
    ["Hay atajos de teclado (`accesskey`) repetidos.", "Hacé únicos los `accesskey`, o quitalos (suelen chocar con atajos del lector)."],
    ["Keyboard shortcuts (`accesskey`) are duplicated.", "Make `accesskey` values unique, or remove them (they often clash with screen reader shortcuts)."],
  ),
  "target-size": r(
    { es: "Personas con temblor o movilidad reducida, y cualquiera en mobile.", en: "People with tremors or limited dexterity, and anyone on mobile." },
    ["El área táctil es muy chica y cuesta tocarla.", "El área clickeable tiene que medir al menos 24×24px (ideal 44×44px)."],
    ["The touch target is too small to hit reliably.", "Make the clickable area at least 24×24px (ideally 44×44px)."],
  ),

  /* ---------------- Formularios y tiempo ---------------- */
  "autocomplete-valid": r(
    { es: "Personas con discapacidad motriz o cognitiva, y todos en mobile.", en: "People with motor or cognitive disabilities, and everyone on mobile." },
    ["El autocompletado no funciona, así que hay que tipear todo a mano.", 'Usá valores válidos: `autocomplete="email"`, `"postal-code"`, `"cc-number"`, etc.'],
    ["Autofill doesn't work, so everything must be typed by hand.", 'Use valid values: `autocomplete="email"`, `"postal-code"`, `"cc-number"`, etc.'],
  ),
  "meta-refresh": r(
    { es: "Usuarios de lector de pantalla y personas que leen más despacio.", en: "Screen reader users and slower readers." },
    ["La página se recarga o redirige sola por tiempo.", "Quitá `<meta http-equiv=\"refresh\">`; si hace falta, dejá que la persona lo controle."],
    ["The page reloads or redirects on a timer.", 'Remove `<meta http-equiv="refresh">`; if needed, let the user control it.'],
  ),
  "meta-refresh-no-exceptions": r(
    { es: "Usuarios de lector de pantalla y personas que leen más despacio.", en: "Screen reader users and slower readers." },
    ["La página se recarga o redirige sola por tiempo.", "Quitá `<meta http-equiv=\"refresh\">`."],
    ["The page reloads or redirects on a timer.", 'Remove `<meta http-equiv="refresh">`.'],
  ),
  "identical-links-same-purpose": r(
    SR,
    ["Links con el mismo texto llevan a lugares distintos.", "Diferenciá el texto de cada link según su destino."],
    ["Links with the same text go to different places.", "Make each link's text reflect its destination."],
  ),
  "hidden-content": r(
    SR,
    ["Hay contenido oculto que no se pudo analizar.", "Volvé a correr el análisis con ese contenido visible (usá `actions` para abrirlo)."],
    ["Some hidden content couldn't be analyzed.", "Re-run the analysis with that content visible (use `actions` to open it)."],
  ),
};

export function ruleText(id: string, lang: Lang): RuleText | undefined {
  return RULES[id]?.[lang];
}
