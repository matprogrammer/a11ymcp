import AxeBuilder from "@axe-core/playwright";
import type { AxeResults, Result } from "axe-core";
import type { Page } from "playwright";
import { z } from "zod";
import type { Lang } from "./i18n.js";
import { ruleText } from "./rules.js";
import type { Finding, Severity } from "./report.js";

/** Estándares soportados → tags de axe. EN 301 549 es la norma que exige la European Accessibility Act. */
export const STANDARDS = {
  wcag2a: ["wcag2a"],
  wcag2aa: ["wcag2a", "wcag2aa"],
  wcag21aa: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
  wcag22aa: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
  wcag22aaa: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "wcag2aaa"],
  en301549: ["EN-301-549"],
} as const;
export type Standard = keyof typeof STANDARDS;

export const axeShape = {
  standard: z
    .enum(Object.keys(STANDARDS) as [Standard, ...Standard[]])
    .default("wcag22aa")
    .describe(
      "Conformance target. 'wcag22aa' (default) is the usual legal baseline; 'en301549' is the EU standard " +
        "required by the European Accessibility Act; 'wcag22aaa' adds enhanced contrast and other AAA rules.",
    ),
  best_practices: z
    .boolean()
    .default(true)
    .describe("Also run axe best-practice rules (landmarks, heading-one, etc.), which aren't strict WCAG failures."),
  rules: z.array(z.string()).optional().describe("Run ONLY these axe rule ids (e.g. ['color-contrast'])."),
  disable_rules: z.array(z.string()).optional().describe("Axe rule ids to skip (e.g. known false positives)."),
};

export type AxeOptions = {
  standard: Standard;
  best_practices: boolean;
  rules?: string[];
  disable_rules?: string[];
  selector?: string;
};

export async function runAxe(page: Page, o: AxeOptions): Promise<AxeResults> {
  let b = new AxeBuilder({ page });
  if (o.rules?.length) b = b.withRules(o.rules);
  else b = b.withTags([...STANDARDS[o.standard], ...(o.best_practices ? ["best-practice"] : [])]);
  if (o.disable_rules?.length) b = b.disableRules(o.disable_rules);
  if (o.selector) b = b.include(o.selector);
  // Nuestro propio overlay de screenshots no tiene que analizarse.
  b = b.exclude("[data-a11y-mcp-overlay]");
  return b.analyze();
}

export function formatWcag(tag: string) {
  // "wcag143" -> "1.4.3", "wcag1410" -> "1.4.10"
  const d = tag.replace("wcag", "");
  return `${d[0]}.${d[1]}.${d.slice(2)}`;
}

export function wcagOf(v: Pick<Result, "tags">) {
  return v.tags.filter((t) => /^wcag\d{3,}$/.test(t)).map(formatWcag);
}

export function nodeSelector(target: unknown): string {
  // axe devuelve arrays (iframes / shadow DOM): ["iframe", "#btn"] o [["#host", "button"]].
  return (target as unknown[]).map((t) => (Array.isArray(t) ? t.join(" >>> ") : String(t))).join(" ");
}

function firstLine(summary?: string) {
  if (!summary) return "";
  return (
    summary
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !/^Fix (any|all) of the following/i.test(l))[0] ?? ""
  );
}

export function axeFindings(results: AxeResults, lang: Lang): Finding[] {
  return results.violations.map((v) => {
    const info = ruleText(v.id, lang);
    return {
      id: v.id,
      severity: (v.impact ?? "minor") as Severity,
      title: info?.impact ?? v.help,
      who: info?.who,
      fix: info?.fix ?? v.description,
      wcag: wcagOf(v),
      count: v.nodes.length,
      nodes: v.nodes.slice(0, 25).map((n) => ({
        selector: nodeSelector(n.target),
        html: n.html,
        detail: firstLine(n.failureSummary),
      })),
      helpUrl: v.helpUrl,
    };
  });
}
