import type { Page } from "playwright";

export type Mark = { selector: string; label: string; color: string };

const OVERLAY = "data-a11y-mcp-overlay";
const MAX_HEIGHT = 3000; // px: más alto que esto, la imagen es ilegible para el modelo y pesa mucho

/**
 * Dibuja recuadros numerados sobre los elementos indicados, saca un screenshot
 * (JPEG, liviano) y quita las marcas. Devuelve la imagen en base64.
 */
export async function annotatedScreenshot(page: Page, marks: Mark[]): Promise<string> {
  await page.evaluate(
    ({ marks, OVERLAY }) => {
      const layer = document.createElement("div");
      layer.setAttribute(OVERLAY, "");
      layer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;";
      for (const m of marks) {
        let el: Element | null = null;
        try {
          el = document.querySelector(m.selector);
        } catch {
          continue; // selector inválido para querySelector (ej: de Playwright)
        }
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const box = document.createElement("div");
        box.style.cssText =
          `position:absolute;left:${r.left + scrollX - 2}px;top:${r.top + scrollY - 2}px;` +
          `width:${r.width + 4}px;height:${r.height + 4}px;border:3px solid ${m.color};border-radius:3px;box-sizing:border-box;`;
        const tag = document.createElement("div");
        tag.textContent = m.label;
        tag.style.cssText =
          `position:absolute;left:-3px;top:-20px;background:${m.color};color:#fff;font:bold 12px/16px system-ui,sans-serif;` +
          "padding:1px 5px;border-radius:3px;white-space:nowrap;";
        box.appendChild(tag);
        layer.appendChild(box);
      }
      document.body.appendChild(layer);
    },
    { marks, OVERLAY },
  );
  try {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const width = page.viewportSize()?.width ?? 1280;
    const buf = await page.screenshot({
      type: "jpeg",
      quality: 70,
      fullPage: true,
      clip: { x: 0, y: 0, width, height: Math.min(height, MAX_HEIGHT) },
      animations: "disabled",
    });
    return buf.toString("base64");
  } finally {
    await page.evaluate((OVERLAY) => document.querySelectorAll(`[${OVERLAY}]`).forEach((n) => n.remove()), OVERLAY);
  }
}

export const SEV_COLOR = { critical: "#d70022", serious: "#c2410c", moderate: "#a16207", minor: "#4b5563" } as const;
