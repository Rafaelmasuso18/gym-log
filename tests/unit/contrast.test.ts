import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Contraste AA (WCAG): ≥ 4,5:1 para texto normal. Lee los tokens reales de globals.css. */
const css = readFileSync(join(process.cwd(), "src", "app", "globals.css"), "utf8");

function lum([r, g, b]: number[]) {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function parse(v: string): { rgb: number[]; a: number } {
  const m = v.match(/rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)/);
  if (m) return { rgb: [+m[1], +m[2], +m[3]], a: +m[4] };
  return { rgb: hex(v), a: 1 };
}
const over = (fg: { rgb: number[]; a: number }, bg: number[]) => fg.rgb.map((c, i) => Math.round(c * fg.a + bg[i] * (1 - fg.a)));

function block(selector: string): Record<string, string> {
  const start = css.search(new RegExp(String.raw`(^|\n)` + selector.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`) + String.raw`\s*\{`));
  if (start < 0) throw new Error("bloque no encontrado: " + selector);
  const open = css.indexOf("{", start);
  const body = css.slice(open + 1, css.indexOf("}", open));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()]));
}

const ACCENTS = ["rose", "orange", "amber", "emerald", "teal", "sky", "indigo", "violet", "fuchsia"];

describe("contraste AA de los tokens de diseño", () => {
  const light = block(":root");
  const dark = block(':root[data-theme="dark"]');

  it.each([
    ["claro", light],
    ["oscuro", dark],
  ])("texto principal y secundario sobre fondo y tarjeta (%s)", (_n, t) => {
    for (const bg of ["bg", "surface", "surface-2"]) {
      expect(ratio(hex(t.text), hex(t[bg])), `text/${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex(t.muted), hex(t[bg])), `muted/${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("peligro y éxito legibles en ambos temas", () => {
    expect(ratio(hex(light.danger), hex(light.surface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(light.success), hex(light.surface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(dark.danger), hex(dark.surface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(dark.success), hex(dark.surface))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(light["warn-ink"]), hex("#fef3c7"))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(ACCENTS)("acento %s: texto blanco sobre el relleno y tinta sobre el fondo suave", (a) => {
    const l = block(`[data-accent="${a}"]`);
    expect(ratio([255, 255, 255], hex(l.accent)), "blanco/accent").toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex(l["accent-ink"]), hex(l["accent-soft"])), "ink/soft claro").toBeGreaterThanOrEqual(4.5);

    const d = block(`:root[data-theme="dark"] [data-accent="${a}"]`);
    const soft = parse(d["accent-soft"]);
    for (const surface of ["bg", "surface"]) {
      const bg = over(soft, hex(dark[surface]));
      expect(ratio(hex(d["accent-ink"]), bg), `ink/soft oscuro sobre ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("el acento por defecto (índigo) también cumple", () => {
    expect(ratio([255, 255, 255], hex("#4338ca"))).toBeGreaterThanOrEqual(4.5);
  });
});
