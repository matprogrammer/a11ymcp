import { z } from "zod";
import { annotatedScreenshot, SEV_COLOR } from "../annotate.js";
import { axeFindings, axeShape, runAxe, STANDARDS } from "../axe.js";
import { describeTarget, formatShape, targetShape, withPage } from "../browser.js";
import { resolveLang, tr } from "../i18n.js";
import {
  countBySeverity,
  countsLine,
  renderFindings,
  scoreLine,
  sortFindings,
  type ToolResult,
} from "../report.js";
import { defineTool } from "../tool.js";

export const auditPage = defineTool({
  name: "audit_page",
  title: "Audit page accessibility (WCAG)",
  description:
    "Runs axe-core on a page or HTML snippet (WCAG 2.2 A/AA by default, or EN 301 549 / AAA) and returns the " +
    "accessibility violations sorted by severity, explaining who is affected and how to fix each one, plus an " +
    "indicative score. Use it after creating or changing UI (components, forms, modals, pages), and run it again " +
    "after applying fixes. Use `actions` to audit states that need interaction (open modal, menu, form errors), " +
    "`color_scheme: 'dark'` for dark mode, and `screenshot: true` to see the failing elements highlighted.",
  shape: {
    ...targetShape,
    ...axeShape,
    selector: z.string().optional().describe("Limit the analysis to part of the page (e.g. '#checkout-form')."),
    max_issues: z.number().int().min(1).max(100).default(15).describe("Max rules to detail, most severe first."),
    screenshot: z
      .boolean()
      .default(false)
      .describe("Also return a screenshot with the failing elements outlined and numbered."),
    ...formatShape,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async run(args): Promise<ToolResult> {
    const lang = resolveLang(args.lang);
    const { results, image } = await withPage(args, async (page) => {
      const results = await runAxe(page, args);
      let image: string | undefined;
      if (args.screenshot && results.violations.length) {
        const sorted = sortFindings(axeFindings(results, lang)).slice(0, args.max_issues);
        image = await annotatedScreenshot(
          page,
          sorted.flatMap((f, i) =>
            (f.nodes ?? []).slice(0, 10).map((n) => ({
              selector: n.selector,
              label: `${i + 1}. ${f.id}`,
              color: SEV_COLOR[f.severity],
            })),
          ),
        );
      }
      return { results, image };
    });

    const findings = sortFindings(axeFindings(results, lang));
    const where = describeTarget(args);
    const counts = countBySeverity(findings);
    const total = findings.reduce((a, f) => a + (f.count ?? 1), 0);
    const std = args.rules?.length ? `rules: ${args.rules.join(", ")}` : args.standard;

    const out: string[] = [`# ${tr(lang, "Auditoría de accesibilidad", "Accessibility audit")}: ${where}`, ""];
    const ctx = [
      `${tr(lang, "Estándar", "Standard")}: \`${std}\``,
      `viewport: ${args.viewport}`,
      args.color_scheme && `color_scheme: ${args.color_scheme}`,
      args.selector && `selector: \`${args.selector}\``,
      args.actions?.length && tr(lang, `${args.actions.length} acción(es) previas`, `${args.actions.length} prior action(s)`),
    ].filter(Boolean);
    out.push(ctx.join(" · "), "");

    if (!findings.length) {
      out.push(tr(lang, "✅ axe-core no encontró violaciones automáticas.", "✅ axe-core found no automated violations."), "");
      out.push(
        tr(
          lang,
          "Ojo: las pruebas automáticas detectan solo una parte de los problemas. Corré también `keyboard_walk`, " +
            "`screen_reader_transcript` y `check_visual`.",
          "Note: automated tests only catch part of the problems. Also run `keyboard_walk`, " +
            "`screen_reader_transcript` and `check_visual`.",
        ),
      );
    } else {
      out.push(scoreLine(findings, lang), "");
      out.push(
        tr(
          lang,
          `Encontré **${findings.length} reglas incumplidas** en **${total} elementos** (${countsLine(counts, lang)}).`,
          `Found **${findings.length} failing rules** across **${total} elements** (${countsLine(counts, lang)}).`,
        ),
        "",
      );
      out.push(renderFindings(findings.slice(0, args.max_issues), lang, { heading: "##" }));
      if (findings.length > args.max_issues) {
        const rest = findings.slice(args.max_issues).map((f) => f.id);
        out.push(tr(lang, `Otras ${rest.length} reglas sin detallar: ${rest.join(", ")}.`, `${rest.length} more rules not detailed: ${rest.join(", ")}.`), "");
      }
    }

    if (results.incomplete.length) {
      out.push(
        tr(
          lang,
          `**Revisión manual:** ${results.incomplete.length} chequeo(s) que axe no pudo decidir (${results.incomplete.map((i) => i.id).join(", ")}). ` +
            "Suele pasar con contraste sobre imágenes o degradés.",
          `**Manual review:** ${results.incomplete.length} check(s) axe couldn't decide (${results.incomplete.map((i) => i.id).join(", ")}). ` +
            "Common with contrast over images or gradients.",
        ),
      );
    }
    out.push("", `_${tr(lang, "Reglas evaluadas", "Rules evaluated")}: ${results.passes.length + results.violations.length + results.incomplete.length} · axe-core ${results.testEngine.version} · ${STANDARDS[args.standard].join(", ")}_`);

    return {
      tool: "audit_page",
      target: where,
      lang,
      findings,
      markdown: out.join("\n"),
      data: {
        standard: args.standard,
        passes: results.passes.length,
        incomplete: results.incomplete.map((i) => ({ id: i.id, help: i.help, nodes: i.nodes.length })),
        axeVersion: results.testEngine.version,
      },
      images: image ? [{ data: image, mimeType: "image/jpeg" }] : undefined,
    };
  },
});
