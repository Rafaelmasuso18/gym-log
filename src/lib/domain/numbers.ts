/** Acepta "62,5", "62.5", " 62,5 kg", "1.234,5" (miles con punto) y "1,234.5" (miles con coma). */
export function parseDecimal(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  let s = input.trim().replace(/\s+/g, "").replace(/[a-zA-Z]+$/g, "");
  if (!s) return null;
  if (!/^[-+]?[\d.,]+$/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma !== -1 && lastDot !== -1) {
    // El separador que aparece último es el decimal; el otro son miles.
    const dec = lastComma > lastDot ? "," : ".";
    const thousands = dec === "," ? "." : ",";
    s = s.split(thousands).join("").replace(dec, ".");
  } else if (lastComma !== -1 || lastDot !== -1) {
    const sep = lastComma !== -1 ? "," : ".";
    const parts = s.split(sep);
    if (parts.length > 2) {
      // "1.234.567" → miles (los grupos deben ser de 3 cifras); "6,5,5" no es un número válido
      if (!parts.slice(1).every((p) => p.length === 3)) return null;
      s = parts.join("");
    } else {
      s = parts.join(".");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function roundTo(n: number, step = 0.25): number {
  return Math.round(n / step) * step;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatNumber(n: number, locale: string, maxFraction = 2): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFraction }).format(n);
}

export function formatWeight(n: number | null | undefined, locale: string, maxFraction = 2): string {
  if (n === null || n === undefined) return "–";
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFraction }).format(n);
}

/** Texto para meter en un input: usa la coma o el punto según el idioma. */
export function toInputString(n: number | null | undefined, locale: string): string {
  if (n === null || n === undefined) return "";
  const s = String(round2(n));
  return locale.startsWith("es") ? s.replace(".", ",") : s;
}
