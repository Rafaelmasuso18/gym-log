export const LOCALES = ["es", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "es";
export const LOCALE_COOKIE = "gym-lang";
export const LOCALE_STORAGE_KEY = "gym-lang";
/** Momento en que el usuario eligió idioma EN ESTE DISPOSITIVO (para decidir frente al perfil). */
export const LOCALE_CHOSEN_AT_KEY = "gym-lang-at";

export function isLocale(x: unknown): x is Locale {
  return x === "es" || x === "en";
}

/** Intl necesita una etiqueta regional para formatear (coma/punto decimal, fechas…). */
export function intlTag(l: Locale): string {
  return l === "es" ? "es-ES" : "en-GB";
}
