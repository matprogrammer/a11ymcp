/**
 * Formato común de resultados para todas las tools.
 * Cada tool produce `Finding`s; de ahí salen el markdown (para el agente),
 * el JSON (para CI / integraciones) y el exit code del CLI.
 */
import { tr, type Lang } from "./i18n.js";

export const SEVERITIES = ["critical", "serious", "moderate", "minor"] as const;
export type Severity = (typeof SEVERITIES)[number];

export type FindingNode = { selector: string; html?: string; detail?: string };

export type Finding = {
  /** Identificador estable (regla de axe o chequeo propio, ej: "keyboard/unreachable"). */
  id: string;
  severity: Severity;
  title: string;
  /** A quién afecta. */
  who?: string;
  detail?: string;
  fix: string;
  /** Criterios WCAG, ej: ["2.1.1"]. */
  wcag?: string[];
  /** Cantidad de elementos afectados. */
  count?: number;
  nodes?: FindingNode[];
  helpUrl?: string;
};

export type Counts = Record<Severity, number>;

export type ToolResult = {
  tool: string;
  target: string;
  lang: Lang;
  findings: Finding[];
  /** Markdown listo para el agente o la terminal. */
  markdown: string;
  /** Datos específicos de la tool para el formato JSON. */
  data?: Record<string, unknown>;
  images?: { data: string; mimeType: string }[];
};

export const SEV_ICON: Record<Severity, string> = { critical: "🔴", serious: "🟠", moderate: "🟡", minor: "⚪" };

export function sevLabel(s: Severity, lang: Lang) {
  const es = { critical: "Crítico", serious: "Grave", moderate: "Moderado", minor: "Menor" };
  const en = { critical: "Critical", serious: "Serious", moderate: "Moderate", minor: "Minor" };
  return `${SEV_ICON[s]} ${(lang === "es" ? es : en)[s]}`;
}

export const SEV_ORDER: Record<Severity, number> = { critical: 0, serious: 1, moderate: 2, minor: 3 };

export function sortFindings(f: Finding[]) {
  return [...f].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || (b.count ?? 1) - (a.count ?? 1));
}

export function countBySeverity(findings: Finding[]): Counts {
  const c: Counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const f of findings) c[f.severity] += f.count ?? 1;
  return c;
}

/**
 * Puntaje orientativo 0-100. Penaliza por regla incumplida (no por elemento),
 * con un recargo chico por cantidad de elementos: 40 imágenes sin alt son
 * un mismo problema de proceso, no 40 problemas distintos.
 */
export function score(findings: Finding[]) {
  const W: Record<Severity, number> = { critical: 15, serious: 8, moderate: 3, minor: 1 };
  let penalty = 0;
  for (const f of findings) penalty += W[f.severity] * (1 + Math.min((f.count ?? 1) - 1, 10) * 0.1);
  return Math.max(0, Math.round(100 - penalty));
}

export function scoreLine(findings: Finding[], lang: Lang) {
  const s = score(findings);
  const grade = s >= 90 ? "🟢" : s >= 70 ? "🟡" : "🔴";
  return tr(
    lang,
    `**Puntaje: ${grade} ${s}/100** (orientativo: las pruebas automáticas no reemplazan una revisión manual)`,
    `**Score: ${grade} ${s}/100** (indicative: automated checks don't replace a manual review)`,
  );
}

export function countsLine(c: Counts, lang: Lang) {
  return tr(
    lang,
    `críticos: ${c.critical}, graves: ${c.serious}, moderados: ${c.moderate}, menores: ${c.minor}`,
    `critical: ${c.critical}, serious: ${c.serious}, moderate: ${c.moderate}, minor: ${c.minor}`,
  );
}

/** Renderiza hallazgos como secciones markdown. */
export function renderFindings(findings: Finding[], lang: Lang, opts: { maxNodes?: number; heading?: string } = {}) {
  const maxNodes = opts.maxNodes ?? 5;
  const h = opts.heading ?? "###";
  const out: string[] = [];
  for (const f of findings) {
    out.push(`${h} ${SEV_ICON[f.severity]} ${f.title}`);
    if (f.wcag?.length || f.id) {
      const wcag = f.wcag?.length ? ` · WCAG ${f.wcag.join(", ")}` : "";
      out.push(`- **${tr(lang, "Regla", "Rule")}:** \`${f.id}\`${wcag}`);
    }
    if (f.who) out.push(`- **${tr(lang, "A quién afecta", "Who it affects")}:** ${f.who}`);
    if (f.detail) out.push(`- ${f.detail}`);
    out.push(`- **${tr(lang, "Cómo arreglarlo", "How to fix")}:** ${f.fix}`);
    if (f.nodes?.length) {
      out.push(`- **${tr(lang, "Elementos", "Elements")} (${f.count ?? f.nodes.length}):**`);
      for (const n of f.nodes.slice(0, maxNodes)) {
        out.push(`  - \`${n.selector}\`${n.html ? `: \`${truncate(n.html, 140)}\`` : ""}`);
        if (n.detail) out.push(`    - ${n.detail}`);
      }
      const rest = (f.count ?? f.nodes.length) - Math.min(maxNodes, f.nodes.length);
      if (rest > 0) out.push(`  - ${tr(lang, `…y ${rest} más`, `…and ${rest} more`)}`);
    }
    if (f.helpUrl) out.push(`- ${tr(lang, "Más info", "Learn more")}: ${f.helpUrl}`);
    out.push("");
  }
  return out.join("\n");
}

export function truncate(s: string, n: number) {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > n ? flat.slice(0, n) + "…" : flat;
}

/** ¿Algún hallazgo alcanza el umbral? (para `--fail-on` en CI). */
export function failsThreshold(findings: Finding[], threshold: Severity | "none") {
  if (threshold === "none") return false;
  return findings.some((f) => SEV_ORDER[f.severity] <= SEV_ORDER[threshold]);
}

/** Representación JSON estable (sin markdown ni imágenes). */
export function toJson(r: ToolResult) {
  return {
    tool: r.tool,
    target: r.target,
    score: score(r.findings),
    counts: countBySeverity(r.findings),
    findings: r.findings,
    ...r.data,
  };
}
