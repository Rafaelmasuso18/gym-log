/**
 * Generación de identificadores.
 *
 * - `newId()` → UUID v4 generado en el cliente (sesiones, series…). Nunca depende del servidor,
 *   así que se puede crear offline y el upsert por id evita duplicados.
 * - `idFromSlug()` → UUID determinista (mismo texto ⇒ mismo id). Se usa para el catálogo global de
 *   ejercicios, el peso corporal diario y los resúmenes semanales, de modo que dos dispositivos
 *   que crean "lo mismo" offline convergen en la misma fila en vez de duplicarla.
 */

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback (contextos no seguros / tests antiguos)
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined") crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function fnv1a(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** UUID con forma v4 derivado de forma determinista de un texto. */
export function idFromSlug(slug: string): string {
  const parts = [
    fnv1a(slug, 0x811c9dc5),
    fnv1a(slug, 0x9e3779b1),
    fnv1a(slug, 0x85ebca6b),
    fnv1a(slug, 0xc2b2ae35),
  ].map((n) => n.toString(16).padStart(8, "0"));
  const hex = parts.join("");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
