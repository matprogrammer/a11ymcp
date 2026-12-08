import { z } from "zod";
import { describeTarget, formatShape, targetShape, withPage } from "../browser.js";
import { plural, resolveLang, tr, type Lang } from "../i18n.js";
import { renderFindings, scoreLine, sortFindings, type Finding, type ToolResult } from "../report.js";
import { defineTool } from "../tool.js";

const NAMED_ROLES = ["button", "link", "textbox", "combobox", "checkbox", "radio", "img", "switch", "slider", "searchbox", "spinbutton", "tab", "menuitem", "dialog"];
const LANDMARKS = ["banner", "navigation", "main", "contentinfo", "search", "complementary", "form", "region"];

type Node = { indent: number; role: string; name: string; attrs: string; text: string; parent: string; children: number };

export const screenReader = defineTool({
  name: "screen_reader_transcript",
  title: "What a screen reader announces",
  description:
    "Returns the page's accessibility tree, i.e. what VoiceOver, NVDA or TalkBack perceive: page title and " +
    "language, heading outline, landmarks, unnamed controls, images whose alt is a file name, and vague or " +
    "repeated link texts ('Read more' ×N). With `mode: 'speech'` it returns a linear transcript of how a screen " +
    "reader would read the page top to bottom. Use it to judge whether the page makes sense without seeing it.",
  shape: {
    ...targetShape,
    selector: z.string().optional().describe("Limit to part of the page."),
    mode: z
      .enum(["tree", "speech"])
      .default("tree")
      .describe("'tree': accessibility tree (YAML). 'speech': linear transcript as a screen reader reads it."),
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    const { snapshot, title, htmlLang } = await withPage(args, async (page) => ({
      snapshot: await page.locator(args.selector ?? "body").first().ariaSnapshot(),
      title: await page.title(),
      htmlLang: await page.evaluate(() => document.documentElement.lang),
    }));
    const where = describeTarget(args);
    const nodes = parse(snapshot);
    const findings = sortFindings(analyze(nodes, { title, htmlLang, scoped: !!args.selector }, lang));
    const speech = toSpeech(nodes, lang);

    const headings = nodes.filter((n) => n.role === "heading");
    const present = new Set(nodes.map((n) => n.role));

    const out: string[] = [`# ${tr(lang, "Lector de pantalla", "Screen reader")}: ${where}`, ""];
    out.push(`## ${tr(lang, "Estructura", "Structure")}`);
    out.push(`- **${tr(lang, "Título de la página", "Page title")}:** ${title ? `"${title}"` : tr(lang, "(vacío)", "(empty)")}`);
    out.push(`- **${tr(lang, "Idioma", "Language")}:** ${htmlLang || tr(lang, "(sin declarar)", "(not declared)")}`);
    out.push(`- **${tr(lang, "Regiones", "Landmarks")}:** ${LANDMARKS.filter((l) => present.has(l)).join(", ") || tr(lang, "(ninguna)", "(none)")}`);
    out.push(`- **${tr(lang, "Títulos", "Headings")}:**`);
    const levels = headings.map(levelOf);
    const minLevel = Math.min(...levels);
    if (headings.length) headings.forEach((h, i) => out.push(`  ${"  ".repeat(levels[i] - minLevel)}- h${levels[i]} ${h.name}`));
    else out.push(`  - ${tr(lang, "(ninguno)", "(none)")}`);
    out.push("");

    if (findings.length) {
      out.push(scoreLine(findings, lang), "", `## ${tr(lang, "Problemas", "Problems")} (${findings.length})`, "");
      out.push(renderFindings(findings, lang, { maxNodes: 8 }));
    } else {
      out.push(tr(lang, "✅ Sin problemas evidentes en el árbol de accesibilidad.", "✅ No obvious problems in the accessibility tree."), "");
    }

    const max = 12000;
    if (args.mode === "speech") {
      out.push(`## ${tr(lang, "Transcripción (lectura de arriba a abajo)", "Transcript (reading top to bottom)")}`);
      const text = speech.map((l, i) => `${i + 1}. ${l}`).join("\n");
      out.push(text.length > max ? text.slice(0, max) + `\n…(${tr(lang, "truncado", "truncated")})` : text);
    } else {
      out.push(`## ${tr(lang, "Árbol de accesibilidad", "Accessibility tree")}`, "```yaml");
      out.push(snapshot.length > max ? snapshot.slice(0, max) + `\n# …(${tr(lang, "truncado", "truncated")})` : snapshot);
      out.push("```");
    }

    return {
      tool: "screen_reader_transcript",
      target: where,
      lang,
      findings,
      markdown: out.join("\n"),
      data: {
        title,
        lang: htmlLang,
        headings: headings.map((h) => ({ level: levelOf(h), text: h.name })),
        landmarks: LANDMARKS.filter((l) => present.has(l)),
        ...(args.mode === "speech" ? { transcript: speech } : { ariaSnapshot: snapshot }),
      },
    };
  },
});

function parse(snapshot: string): Node[] {
  // Guardamos también el rol del padre (por indentación) para no contar dos veces
  // un ícono SVG dentro de un botón/link sin nombre: el problema es del botón.
  const stack: Node[] = [];
  const out: Node[] = [];
  for (const l of snapshot.split("\n")) {
    const m = l.match(/^(\s*)-\s+([a-z]+)(?:\s+"((?:[^"\\]|\\.)*)")?([^:]*)(?::\s*(.*))?$/);
    if (!m) continue;
    const indent = m[1].length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parentNode = stack[stack.length - 1];
    if (parentNode) parentNode.children++;
    const node: Node = {
      indent,
      role: m[2],
      name: (m[3] ?? "").replace(/\\"/g, '"'),
      attrs: m[4] ?? "",
      text: (m[5] ?? "").replace(/^"|"$/g, ""),
      parent: parentNode?.role ?? "",
      children: 0,
    };
    stack.push(node);
    out.push(node);
  }
  return out;
}

const levelOf = (n: Node) => Number(n.attrs.match(/level=(\d)/)?.[1] ?? 0);

function analyze(nodes: Node[], page: { title: string; htmlLang: string; scoped: boolean }, lang: Lang): Finding[] {
  const f: Finding[] = [];

  const unnamed = nodes.filter(
    (p) => NAMED_ROLES.includes(p.role) && !p.name && !(p.role === "img" && ["button", "link"].includes(p.parent)),
  );
  if (unnamed.length) {
    f.push({
      id: "sr/unnamed-control",
      severity: "critical",
      title: tr(lang, `${plural(unnamed.length, "control sin nombre", "controles sin nombre")}: se anuncian solo como su rol`, `${plural(unnamed.length, "unnamed control", "unnamed controls")}: announced only by role`),
      fix: tr(lang, "Agregá texto visible, `aria-label` o `alt` según corresponda.", "Add visible text, `aria-label` or `alt` as appropriate."),
      wcag: ["4.1.2"],
      count: unnamed.length,
      nodes: unnamed.map((p) => ({ selector: `${p.role}`, detail: tr(lang, `se anuncia "${p.role}"`, `announced as "${p.role}"`) })),
    });
  }

  const fileLike = /(\.(png|jpe?g|gif|svg|webp|avif)$)|^(img|image|imagen|foto|photo|dsc|screenshot|captura)[\s_-]*\d+/i;
  const badAlt = nodes.filter((p) => p.role === "img" && fileLike.test(p.name));
  if (badAlt.length) {
    f.push({
      id: "sr/alt-is-filename",
      severity: "serious",
      title: tr(lang, `${plural(badAlt.length, "imagen tiene", "imágenes tienen")} como texto alternativo un nombre de archivo`, `${plural(badAlt.length, "image uses", "images use")} a file name as alt text`),
      who: tr(lang, "Personas ciegas: escuchan \"IMG_2034.jpg\" en vez de qué muestra la imagen.", 'Blind people: they hear "IMG_2034.jpg" instead of what the image shows.'),
      fix: tr(lang, "Escribí un `alt` que describa la información de la imagen (o `alt=\"\"` si es decorativa).", 'Write an `alt` describing what the image conveys (or `alt=""` if decorative).'),
      wcag: ["1.1.1"],
      count: badAlt.length,
      nodes: badAlt.map((p) => ({ selector: `img "${p.name}"` })),
    });
  }
  const redundant = nodes.filter((p) => p.role === "img" && /^(imagen|foto|image|picture|photo|icono|icon)( de| of)?\b/i.test(p.name) && !fileLike.test(p.name));
  if (redundant.length) {
    f.push({
      id: "sr/alt-redundant-prefix",
      severity: "minor",
      title: tr(lang, 'Textos alternativos que empiezan con "imagen de" / "foto de"', 'Alt texts starting with "image of" / "photo of"'),
      detail: tr(lang, 'El lector ya anuncia "imagen": se escucha "imagen, imagen de…".', 'Screen readers already say "image": users hear "image, image of…".'),
      fix: tr(lang, "Sacá el prefijo y describí directamente el contenido.", "Drop the prefix and describe the content directly."),
      wcag: ["1.1.1"],
      count: redundant.length,
      nodes: redundant.map((p) => ({ selector: `img "${p.name}"` })),
    });
  }

  if (!page.scoped) {
    if (!page.title.trim()) {
      f.push({
        id: "sr/no-title",
        severity: "serious",
        title: tr(lang, "La página no tiene título", "The page has no title"),
        detail: tr(lang, "Es lo primero que anuncia el lector al abrirla o cambiar de pestaña.", "It's the first thing announced when opening the page or switching tabs."),
        fix: tr(lang, "Agregá `<title>Checkout · Mi tienda</title>`; en SPAs, actualizalo en cada ruta.", "Add `<title>Checkout · My store</title>`; in SPAs, update it on every route."),
        wcag: ["2.4.2"],
      });
    }
    if (!page.htmlLang.trim()) {
      f.push({
        id: "sr/no-lang",
        severity: "serious",
        title: tr(lang, "La página no declara el idioma", "The page doesn't declare its language"),
        detail: tr(lang, "El lector puede leer con la pronunciación de otro idioma.", "The screen reader may use the wrong pronunciation."),
        fix: tr(lang, 'Agregá `<html lang="es">`.', 'Add `<html lang="en">`.'),
        wcag: ["3.1.1"],
      });
    }
  }

  const headings = nodes.filter((p) => p.role === "heading");
  const levels = headings.map(levelOf);
  if (!page.scoped && !levels.includes(1)) {
    f.push({
      id: "sr/no-h1",
      severity: "moderate",
      title: tr(lang, "No hay `h1`", "There is no `h1`"),
      detail: tr(lang, "Falta el título principal para orientarse.", "There's no main heading to get oriented."),
      fix: tr(lang, "Agregá un único `<h1>` con el tema de la página.", "Add a single `<h1>` with the page topic."),
      wcag: ["1.3.1"],
    });
  }
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] > levels[i - 1] + 1) {
      f.push({
        id: "sr/heading-skip",
        severity: "moderate",
        title: tr(lang, `Salto de títulos: h${levels[i - 1]} → h${levels[i]} ("${headings[i].name}")`, `Heading level skip: h${levels[i - 1]} → h${levels[i]} ("${headings[i].name}")`),
        fix: tr(lang, "No saltees niveles. Elegí el nivel por estructura, no por tamaño visual.", "Don't skip levels. Pick the level by structure, not visual size."),
        wcag: ["1.3.1"],
      });
      break;
    }
  }

  const present = new Set(nodes.map((p) => p.role));
  const missing = page.scoped ? [] : ["main", "navigation"].filter((l) => !present.has(l));
  if (missing.length) {
    f.push({
      id: "sr/missing-landmarks",
      severity: "moderate",
      title: tr(lang, `Faltan regiones: ${missing.join(", ")}`, `Missing landmarks: ${missing.join(", ")}`),
      detail: tr(lang, "No se puede saltar directo a esas zonas.", "Users can't jump straight to those areas."),
      fix: tr(lang, "Usá `<main>` y `<nav>` en vez de `<div>`.", "Use `<main>` and `<nav>` instead of `<div>`."),
      wcag: ["1.3.1"],
    });
  }

  const linkNames = new Map<string, number>();
  for (const p of nodes) if (p.role === "link" && p.name) linkNames.set(p.name.toLowerCase(), (linkNames.get(p.name.toLowerCase()) ?? 0) + 1);
  const vague = /^(ver más|ver mas|más|mas|click aquí|click acá|clic aquí|haz clic aquí|aquí|acá|leer más|saber más|read more|learn more|more|click here|here|link|details|detalles)$/i;
  const ambiguous = [...linkNames].filter(([name, n]) => vague.test(name) || n >= 3);
  if (ambiguous.length) {
    f.push({
      id: "sr/vague-links",
      severity: "moderate",
      title: tr(lang, "Links ambiguos o repetidos", "Vague or repeated links"),
      who: tr(lang, "Usuarios de lector de pantalla que listan los links de la página.", "Screen reader users who list all links on a page."),
      detail: ambiguous.map(([name, n]) => `"${name}" ×${n}`).join(", "),
      fix: tr(lang, 'Agregá contexto (ej: "Ver más sobre Zapatillas X") o un `aria-label` que lo incluya.', 'Add context (e.g. "Read more about Sneakers X") or an `aria-label` that includes it.'),
      wcag: ["2.4.4"],
    });
  }
  const urlLinks = nodes.filter((p) => p.role === "link" && /^https?:\/\//i.test(p.name));
  if (urlLinks.length) {
    f.push({
      id: "sr/url-as-link-text",
      severity: "minor",
      title: tr(lang, `${plural(urlLinks.length, "link usa", "links usan")} la URL como texto`, `${plural(urlLinks.length, "link uses", "links use")} the URL as text`),
      detail: tr(lang, "El lector la deletrea entera.", "Screen readers spell it out character by character."),
      fix: tr(lang, "Usá un texto descriptivo del destino.", "Use descriptive text for the destination."),
      wcag: ["2.4.4"],
      count: urlLinks.length,
    });
  }
  return f;
}

/** Convierte el árbol en algo parecido a lo que dice un lector de pantalla leyendo de arriba a abajo. */
function toSpeech(nodes: Node[], lang: Lang): string[] {
  const ES: Record<string, string> = {
    heading: "encabezado", link: "enlace", button: "botón", textbox: "campo de texto", searchbox: "campo de búsqueda",
    checkbox: "casilla", radio: "botón de opción", combobox: "cuadro combinado", img: "imagen", list: "lista",
    navigation: "navegación", main: "principal", banner: "banner", contentinfo: "información de contenido",
    complementary: "complementario", region: "región", form: "formulario", search: "búsqueda", dialog: "diálogo",
    alertdialog: "diálogo de alerta", table: "tabla", switch: "interruptor", slider: "control deslizante",
    tab: "pestaña", tablist: "lista de pestañas", menu: "menú", menuitem: "elemento de menú", option: "opción",
    listbox: "cuadro de lista", spinbutton: "campo numérico", progressbar: "barra de progreso", alert: "alerta",
    group: "grupo", radiogroup: "grupo de opciones", separator: "separador", figure: "figura", article: "artículo",
  };
  const STATES_ES: Record<string, string> = {
    checked: "marcado", disabled: "no disponible", expanded: "expandido", pressed: "presionado", selected: "seleccionado", required: "obligatorio",
  };
  const role = (r: string) => (lang === "es" ? ES[r] ?? r : r);
  const out: string[] = [];
  for (const n of nodes) {
    if (["listitem", "paragraph", "generic", "row", "rowgroup", "cell", "gridcell", "columnheader", "rowheader", "strong", "emphasis", "code"].includes(n.role)) {
      if (n.text) out.push(n.text);
      else if (n.name) out.push(n.name);
      continue;
    }
    if (n.role === "text") {
      if (n.text) out.push(n.text);
      continue;
    }
    const parts: string[] = [];
    if (n.name) parts.push(`"${n.name}"`);
    if (n.role === "heading") parts.push(`${role("heading")} ${tr(lang, "nivel", "level")} ${levelOf(n)}`);
    else if (n.role === "list") parts.push(`${role("list")}, ${plural(n.children, tr(lang, "elemento", "item"), tr(lang, "elementos", "items"))}`);
    else parts.push(role(n.role));
    const states = [...n.attrs.matchAll(/\[(\w+)(?:=(\w+))?\]/g)]
      .filter(([, k, v]) => k !== "level" && v !== "false")
      .map(([, k]) => (lang === "es" ? STATES_ES[k] ?? k : k));
    if (/\[checked=false\]/.test(n.attrs) || (["checkbox", "switch"].includes(n.role) && !/\[checked/.test(n.attrs)))
      states.push(tr(lang, "no marcado", "not checked"));
    if (/\[expanded=false\]/.test(n.attrs)) states.push(tr(lang, "contraído", "collapsed"));
    if (!n.name && NAMED_ROLES.includes(n.role)) states.push(tr(lang, "⚠️ sin nombre", "⚠️ no name"));
    out.push([...parts, ...states].join(", ") + (n.text && n.role !== "heading" ? `: ${n.text}` : ""));
  }
  return out;
}
