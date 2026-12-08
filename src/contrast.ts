/**
 * Contraste de color según WCAG 2.x, sin navegador (cálculo puro).
 * https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
 */
export type RGBA = { r: number; g: number; b: number; a: number }; // r,g,b 0-255, a 0-1

const NAMED: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff",
  yellow: "#ffff00", orange: "#ffa500", purple: "#800080", gray: "#808080", grey: "#808080",
  silver: "#c0c0c0", navy: "#000080", teal: "#008080", maroon: "#800000", olive: "#808000",
  lime: "#00ff00", aqua: "#00ffff", cyan: "#00ffff", fuchsia: "#ff00ff", magenta: "#ff00ff",
  pink: "#ffc0cb", brown: "#a52a2a", indigo: "#4b0082", violet: "#ee82ee", gold: "#ffd700",
  darkgray: "#a9a9a9", darkgrey: "#a9a9a9", lightgray: "#d3d3d3", lightgrey: "#d3d3d3",
  dimgray: "#696969", whitesmoke: "#f5f5f5", transparent: "#00000000",
};

/** Acepta #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla() y nombres comunes. */
export function parseColor(input: string): RGBA {
  const raw = input.trim().toLowerCase();
  const c = NAMED[raw] ?? raw;

  if (c.startsWith("#")) {
    let h = c.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) throw new Error(`Color inválido: ${input}`);
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }

  const fn = c.match(/^(rgba?|hsla?)\((.+)\)$/);
  if (fn) {
    const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
    const num = (v: string, max: number) => (v.endsWith("%") ? (parseFloat(v) / 100) * max : parseFloat(v));
    const alpha = parts[3] !== undefined ? num(parts[3], 1) : 1;
    if (fn[1].startsWith("rgb")) {
      return { r: num(parts[0], 255), g: num(parts[1], 255), b: num(parts[2], 255), a: alpha };
    }
    const { r, g, b } = hslToRgb(parseFloat(parts[0]), num(parts[1], 1), num(parts[2], 1));
    return { r, g, b, a: alpha };
  }
  throw new Error(`Color no soportado: "${input}". Usá hex (#8272cf), rgb(), hsl() o un nombre CSS.`);
}

/** Si el color es semitransparente, lo mezclamos sobre el fondo (como lo ve el ojo). */
export function blend(fg: RGBA, bg: RGBA): RGBA {
  const a = fg.a;
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
}

function luminance({ r, g, b }: RGBA) {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function contrastRatio(fg: RGBA, bg: RGBA) {
  const [l1, l2] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

export function toHex({ r, g, b }: RGBA) {
  return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}

export function rgbToHsl({ r, g, b }: RGBA) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === R ? ((G - B) / d + (G < B ? 6 : 0)) * 60 : max === G ? ((B - R) / d + 2) * 60 : ((R - G) / d + 4) * 60;
  return { h, s, l };
}

export function hslToRgb(h: number, s: number, l: number): RGBA {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a: 1 };
}

/**
 * Busca el color más parecido (mismo tono y saturación, cambiando solo la luminosidad)
 * que cumpla el ratio pedido contra el fondo. Prueba oscurecer y aclarar y devuelve el más cercano.
 */
export function nearestPassing(
  fg: RGBA,
  bg: RGBA,
  target: number,
): { hex: string; ratio: number; dist: number } | null {
  const { h, s, l } = rgbToHsl(fg);
  let best: { hex: string; ratio: number; dist: number } | null = null;
  for (const dir of [-1, 1]) {
    for (let step = 1; step <= 1000; step++) {
      const nl = l + (dir * step) / 1000;
      if (nl < 0 || nl > 1) break;
      const cand = hslToRgb(h, s, nl);
      // Redondeamos a hex antes de medir, para que el valor sugerido cumpla de verdad.
      const hex = toHex(cand);
      const ratio = contrastRatio(parseColor(hex), bg);
      if (ratio >= target) {
        const dist = Math.abs(nl - l);
        if (!best || dist < best.dist) best = { hex, ratio, dist };
        break;
      }
    }
  }
  return best; // dist = cuánto cambió la luminosidad (0-1)
}
