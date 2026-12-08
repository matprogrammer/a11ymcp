/**
 * Idioma de los reportes. Todo el texto que ve una persona pasa por `tr()`.
 *
 * Orden para elegir idioma:
 *   1. El parámetro `lang` de la tool (el agente lo elige según la conversación).
 *   2. A11YMCP_LANG (es / en).
 *   3. El idioma del sistema (LANG / LC_ALL): si empieza con "es", español.
 *   4. Inglés.
 */
export type Lang = "es" | "en";

export function defaultLang(): Lang {
  const explicit = (process.env.A11YMCP_LANG ?? "").toLowerCase();
  if (explicit.startsWith("es")) return "es";
  if (explicit.startsWith("en")) return "en";
  const sys = (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || "").toLowerCase();
  return sys.startsWith("es") ? "es" : "en";
}

export function resolveLang(lang?: string): Lang {
  return lang === "es" || lang === "en" ? lang : defaultLang();
}

/** Texto bilingüe en línea: tr(lang, "Hola", "Hello"). */
export const tr = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);

/** "1 elemento" / "3 elementos". */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
