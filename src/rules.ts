/**
 * Traducción de las reglas de axe-core a lenguaje de impacto humano.
 * La idea del producto: quien lee no necesita saber WCAG; necesita saber
 * QUIÉN se queda afuera y CÓMO arreglarlo.
 *
 * Si una regla no está acá, usamos el texto de axe (en inglés) como fallback.
 */
export type RuleInfo = {
  /** Qué le pasa a la persona usuaria. */
  impacto: string;
  /** Quién se ve afectado. */
  afecta: string;
  /** Fix concreto, preferentemente con código. */
  fix: string;
};

export const RULES: Record<string, RuleInfo> = {
  "image-alt": {
    impacto: "El lector de pantalla anuncia la imagen como \"imagen\" o lee el nombre del archivo.",
    afecta: "Personas ciegas o con baja visión que usan lector de pantalla.",
    fix: 'Agregá `alt` describiendo la información que aporta la imagen. Si es decorativa, usá `alt=""`.',
  },
  "button-name": {
    impacto: 'El botón se anuncia solo como "botón": no se sabe qué hace.',
    afecta: "Usuarios de lector de pantalla y de control por voz.",
    fix: 'Poné texto visible dentro del botón o, si es solo un ícono, `aria-label="Cerrar"`.',
  },
  "link-name": {
    impacto: 'El link se anuncia como "link" sin destino.',
    afecta: "Usuarios de lector de pantalla y de control por voz.",
    fix: "Agregá texto al link; si es un ícono, usá `aria-label` o texto oculto visualmente.",
  },
  label: {
    impacto: "El campo se anuncia sin nombre: no se sabe qué dato pide.",
    afecta: "Usuarios de lector de pantalla; también quien hace clic en el texto esperando enfocar el campo.",
    fix: 'Asociá un `<label for="id">` al input, o envolvelo con `<label>`. El placeholder NO reemplaza al label.',
  },
  "select-name": {
    impacto: "El desplegable se anuncia sin nombre.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "Asociá un `<label>` al `<select>`.",
  },
  "color-contrast": {
    impacto: "El texto es difícil o imposible de leer.",
    afecta: "Personas con baja visión, daltonismo, adultos mayores, y cualquiera mirando el celular al sol.",
    fix: "Subí el contraste a 4.5:1 para texto normal o 3:1 para texto grande (≥24px o ≥19px bold). Usá `check_contrast` para encontrar el tono más parecido que cumple.",
  },
  "html-has-lang": {
    impacto: "El lector de pantalla puede leer el contenido con la pronunciación de otro idioma.",
    afecta: "Usuarios de lector de pantalla.",
    fix: 'Agregá `<html lang="es">` (o el idioma que corresponda).',
  },
  "document-title": {
    impacto: "La pestaña no tiene nombre; es lo primero que anuncia el lector de pantalla.",
    afecta: "Usuarios de lector de pantalla y quien tiene muchas pestañas abiertas.",
    fix: "Agregá un `<title>` que describa la página.",
  },
  "heading-order": {
    impacto: "Saltos en los niveles de títulos rompen la navegación por títulos.",
    afecta: "Usuarios de lector de pantalla, que suelen recorrer la página por títulos.",
    fix: "No saltees niveles (h1 → h2 → h3). Elegí el nivel por estructura, no por tamaño visual.",
  },
  "page-has-heading-one": {
    impacto: "No hay un título principal para orientarse.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "Agregá un único `<h1>` con el tema de la página.",
  },
  region: {
    impacto: "Hay contenido fuera de las regiones (landmarks), así que no se puede saltar a él.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "Envolvé el contenido en `<header>`, `<nav>`, `<main>` y `<footer>`.",
  },
  "landmark-one-main": {
    impacto: "No hay región principal: no se puede saltar directo al contenido.",
    afecta: "Usuarios de lector de pantalla y teclado.",
    fix: "Envolvé el contenido principal en `<main>`.",
  },
  "aria-allowed-attr": {
    impacto: "Hay atributos ARIA que no aplican a ese rol, y el lector de pantalla puede ignorarlos o anunciarlos mal.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "Quitá el atributo o cambiá el rol. Regla de oro: si existe un elemento HTML nativo, usalo antes que ARIA.",
  },
  "aria-required-attr": {
    impacto: "Al rol ARIA le falta un atributo obligatorio, así que el estado no se anuncia.",
    afecta: "Usuarios de lector de pantalla.",
    fix: 'Agregá el atributo requerido (ej: `role="checkbox"` necesita `aria-checked`).',
  },
  "aria-valid-attr-value": {
    impacto: "Un atributo ARIA tiene un valor inválido y se ignora.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "Revisá el valor (ej: `aria-expanded` solo acepta true/false; los `aria-*by` deben apuntar a ids existentes).",
  },
  "aria-hidden-focus": {
    impacto: "Hay un elemento oculto al lector de pantalla que igual recibe foco: el foco cae en \"la nada\".",
    afecta: "Usuarios de lector de pantalla con teclado.",
    fix: 'Agregá `tabindex="-1"` a lo enfocable dentro de `aria-hidden`, o usá `inert`.',
  },
  "nested-interactive": {
    impacto: "Hay controles interactivos anidados: el interno no se anuncia o no se puede activar.",
    afecta: "Usuarios de lector de pantalla y teclado.",
    fix: "No anides botones o links dentro de otros botones o links.",
  },
  "duplicate-id-aria": {
    impacto: "Hay ids repetidos, así que los labels o descripciones apuntan al elemento equivocado.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "Hacé únicos los ids (en React, usá `useId()`).",
  },
  "meta-viewport": {
    impacto: "Se bloquea el zoom en mobile.",
    afecta: "Personas con baja visión.",
    fix: "Quitá `user-scalable=no` y `maximum-scale=1` del meta viewport.",
  },
  "scrollable-region-focusable": {
    impacto: "Hay una zona con scroll que no se puede desplazar con teclado.",
    afecta: "Usuarios de teclado.",
    fix: 'Agregá `tabindex="0"` y un nombre accesible a la región con scroll.',
  },
  "target-size": {
    impacto: "El área táctil es muy chica y cuesta tocarla.",
    afecta: "Personas con temblor o movilidad reducida, y cualquiera en mobile.",
    fix: "El área clickeable tiene que medir al menos 24×24px (ideal 44×44px).",
  },
  list: {
    impacto: "La lista está mal formada y no se anuncia la cantidad de ítems.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "`<ul>`/`<ol>` solo pueden contener `<li>` directamente.",
  },
  "frame-title": {
    impacto: "El iframe se anuncia sin descripción.",
    afecta: "Usuarios de lector de pantalla.",
    fix: 'Agregá `title="Mapa de la sucursal"` (o lo que corresponda) al iframe.',
  },
  "aria-dialog-name": {
    impacto: "El modal se anuncia como \"diálogo\" sin decir de qué se trata.",
    afecta: "Usuarios de lector de pantalla.",
    fix: 'Agregá `aria-labelledby` apuntando al título del modal, o `aria-label="Garantía extendida"`.',
  },
  "svg-img-alt": {
    impacto: "El SVG con rol de imagen no tiene descripción.",
    afecta: "Usuarios de lector de pantalla.",
    fix: 'Agregá `<title>` dentro del SVG o `aria-label`. Si es decorativo: `aria-hidden="true"`.',
  },
  "role-img-alt": {
    impacto: "El elemento con `role=\"img\"` no tiene descripción.",
    afecta: "Usuarios de lector de pantalla.",
    fix: 'Agregá `aria-label` describiendo la imagen, o `aria-hidden="true"` si es decorativa.',
  },
  "empty-heading": {
    impacto: "Hay un título vacío: el lector anuncia \"título\" sin contenido.",
    afecta: "Usuarios de lector de pantalla.",
    fix: "Poné texto en el título o quitalo si es solo un espaciador visual.",
  },
  "autocomplete-valid": {
    impacto: "El autocompletado no funciona, así que hay que tipear todo a mano.",
    afecta: "Personas con discapacidad motriz o cognitiva, y todos en mobile.",
    fix: 'Usá valores válidos: `autocomplete="email"`, `"postal-code"`, `"cc-number"`, etc.',
  },
  "landmark-unique": {
    impacto: "Hay varias regiones iguales sin nombre, y no se distinguen entre sí.",
    afecta: "Usuarios de lector de pantalla.",
    fix: 'Diferenciá con `aria-label` (ej: `<nav aria-label="Principal">` y `<nav aria-label="Pie">`).',
  },
};
