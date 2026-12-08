import { z } from "zod";
import { axeFindings, axeShape, runAxe } from "../axe.js";
import { formatShape, normalizeUrl, targetShape, UserError, withPage } from "../browser.js";
import { resolveLang, tr } from "../i18n.js";
import { ruleText } from "../rules.js";
import { countBySeverity, score, SEV_ICON, SEV_ORDER, type Finding, type Severity, type ToolResult } from "../report.js";
import { defineTool } from "../tool.js";

const SKIP_EXT = /\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|docx?|xlsx?|pptx?|csv|xml|json|txt)$/i;
const SKIP_PATH = /(logout|log-out|signout|sign-out|cerrar-sesion|salir)/i;

type PageResult = { url: string; findings: Finding[]; error?: string };

export const auditSite = defineTool({
  name: "audit_site",
  title: "Audit several pages of a site",
  description:
    "Crawls a site from a start URL (same origin, following links) or audits an explicit list of URLs, runs " +
    "axe-core on each page and returns an aggregated report: score per page, the most widespread problems " +
    "first, and which ones come from shared components (header, footer, product card) so fixing them once " +
    "fixes every page. Use it to get an overview of a whole app or to decide where to start.",
  shape: {
    url: targetShape.url.describe("Start URL. Links on the same origin are followed."),
    urls: z.array(z.string()).max(50).optional().describe("Explicit list of URLs to audit (instead of crawling)."),
    max_pages: z.number().int().min(1).max(50).default(10).describe("Maximum pages to audit when crawling."),
    include: z.string().optional().describe("Only crawl URLs whose path matches this regex (e.g. '^/(shop|cart)')."),
    viewport: targetShape.viewport,
    color_scheme: targetShape.color_scheme,
    storage_state: targetShape.storage_state,
    headers: targetShape.headers,
    wait_ms: targetShape.wait_ms,
    ...axeShape,
    lang: targetShape.lang,
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    if (!args.url && !args.urls?.length) throw new UserError(tr(lang, "Pasá `url` o `urls`.", "Pass `url` or `urls`."));
    const crawling = !args.urls?.length;
    const queue = (crawling ? [args.url!] : args.urls!).map((u) => clean(normalizeUrl(u)));
    const origin = new URL(queue[0]).origin;
    const include = args.include ? new RegExp(args.include) : null;
    const seen = new Set(queue);
    const results: PageResult[] = [];
    const limit = crawling ? args.max_pages : queue.length;

    const base = {
      viewport: args.viewport,
      color_scheme: args.color_scheme,
      storage_state: args.storage_state,
      headers: args.headers,
      wait_ms: args.wait_ms,
      lang,
    };

    // 3 páginas en paralelo: rápido sin saturar el servidor de desarrollo.
    const processOne = async () => {
        const url = queue.shift()!;
        const slot: PageResult = { url, findings: [] };
        results.push(slot);
        try {
          const { findings, links } = await withPage({ ...base, url }, async (page) => {
            const res = await runAxe(page, args);
            const links = crawling
              ? await page.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).href))
              : [];
            return { findings: axeFindings(res, lang), links };
          }, { failOnHttpError: true });
          slot.findings = findings;
          for (const l of links) {
            let u: URL;
            try {
              u = new URL(l);
            } catch {
              continue;
            }
            const c = clean(u.href);
            if (u.origin !== origin || seen.has(c) || SKIP_EXT.test(u.pathname) || SKIP_PATH.test(u.pathname)) continue;
            if (include && !include.test(u.pathname)) continue;
            seen.add(c);
            queue.push(c);
          }
        } catch (e) {
          slot.error = (e as Error).message.split("\n")[0];
        }
    };
    const worker = async () => {
      while (queue.length && results.length < limit) await processOne();
    };
    // La primera página sola (de ahí salen los links); después, 3 en paralelo.
    await processOne();
    await Promise.all([worker(), worker(), worker()]);

    // Agregado por regla.
    type Agg = { id: string; severity: Severity; pages: Set<string>; nodes: number; selectors: Map<string, number>; title: string; fix: string; wcag?: string[]; helpUrl?: string };
    const agg = new Map<string, Agg>();
    for (const p of results)
      for (const f of p.findings) {
        const a = agg.get(f.id) ?? { id: f.id, severity: f.severity, pages: new Set(), nodes: 0, selectors: new Map(), title: f.title, fix: f.fix, wcag: f.wcag, helpUrl: f.helpUrl };
        a.pages.add(p.url);
        a.nodes += f.count ?? 1;
        for (const n of f.nodes ?? []) a.selectors.set(n.selector, (a.selectors.get(n.selector) ?? 0) + 1);
        agg.set(f.id, a);
      }
    const rules = [...agg.values()].sort((a, b) => b.pages.size - a.pages.size || SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
    const ok = results.filter((p) => !p.error);
    const avg = ok.length ? Math.round(ok.reduce((s, p) => s + score(p.findings), 0) / ok.length) : 0;

    const findings: Finding[] = rules.map((a) => {
      // Selectores genéricos ("html", "h1", "p:nth-child(2)") no indican un componente compartido.
      const generic = /^[a-z][a-z0-9]*(:nth-(child|of-type)\(\d+\))?$/;
      const shared = [...a.selectors].filter(([sel, n]) => n >= 2 && ok.length >= 2 && !generic.test(sel));
      return {
        id: a.id,
        severity: a.severity,
        title: a.title,
        who: ruleText(a.id, lang)?.who,
        fix: a.fix,
        wcag: a.wcag,
        count: a.nodes,
        detail:
          tr(lang, `En ${a.pages.size} de ${ok.length} páginas.`, `On ${a.pages.size} of ${ok.length} pages.`) +
          (shared.length ? tr(lang, " 🧩 Viene de un componente compartido: arreglarlo una vez lo corrige en todas.", " 🧩 Comes from a shared component: fixing it once fixes it everywhere.") : ""),
        nodes: (shared.length ? shared : [...a.selectors]).slice(0, 5).map(([selector, n]) => ({ selector, detail: tr(lang, `en ${n} página(s)`, `on ${n} page(s)`) })),
        helpUrl: a.helpUrl,
      };
    });

    const out: string[] = [`# ${tr(lang, "Auditoría del sitio", "Site audit")}: ${origin}`, ""];
    out.push(
      tr(lang, `**${ok.length} página(s) analizadas** · puntaje promedio **${avg}/100** · estándar \`${args.standard}\``, `**${ok.length} page(s) audited** · average score **${avg}/100** · standard \`${args.standard}\``),
      "",
    );
    out.push(`## ${tr(lang, "Páginas", "Pages")}`, "", `| ${tr(lang, "Página", "Page")} | ${tr(lang, "Puntaje", "Score")} | 🔴 | 🟠 | 🟡 | ⚪ |`, "|---|---|---|---|---|---|");
    for (const p of [...results].sort((a, b) => score(a.findings) - score(b.findings))) {
      if (p.error) {
        out.push(`| ${p.url} | ⛔ ${p.error} | | | | |`);
        continue;
      }
      const c = countBySeverity(p.findings);
      out.push(`| ${p.url} | ${score(p.findings)} | ${c.critical} | ${c.serious} | ${c.moderate} | ${c.minor} |`);
    }
    out.push("", `## ${tr(lang, "Problemas más extendidos", "Most widespread problems")}`, "");
    if (!rules.length) out.push(tr(lang, "✅ axe-core no encontró violaciones en ninguna página.", "✅ axe-core found no violations on any page."));
    for (const f of findings.slice(0, 20)) {
      out.push(`### ${SEV_ICON[f.severity]} ${f.title}`);
      out.push(`- **${tr(lang, "Regla", "Rule")}:** \`${f.id}\`${f.wcag?.length ? ` · WCAG ${f.wcag.join(", ")}` : ""} · ${f.detail}`);
      out.push(`- **${tr(lang, "Cómo arreglarlo", "How to fix")}:** ${f.fix}`);
      for (const n of f.nodes ?? []) out.push(`  - \`${n.selector}\` (${n.detail})`);
      out.push("");
    }
    out.push(
      tr(lang, "Para el detalle de una página, corré `audit_page` sobre esa URL. Las pruebas automáticas no reemplazan `keyboard_walk` y `check_flow` en los flujos críticos.", "For details on one page, run `audit_page` on that URL. Automated checks don't replace `keyboard_walk` and `check_flow` on critical flows."),
    );

    return {
      tool: "audit_site",
      target: origin,
      lang,
      findings,
      markdown: out.join("\n"),
      data: {
        averageScore: avg,
        pages: results.map((p) => ({ url: p.url, error: p.error, score: p.error ? null : score(p.findings), counts: countBySeverity(p.findings), rules: p.findings.map((f) => f.id) })),
      },
    };
  },
});

/** Sacamos el #hash: misma página. */
function clean(u: string) {
  try {
    const x = new URL(u);
    x.hash = "";
    return x.href;
  } catch {
    return u;
  }
}
