import type { Equipment } from "./catalog.ts";

/** Discos disponibles en el gimnasio y peso de la barra. Se guarda en el dispositivo (Ajustes). */
export interface PlateConfig {
  bar: number;
  plates: number[];
}

export const ALL_PLATES = [25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5];
export const DEFAULT_PLATES: PlateConfig = { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] };
export const BAR_OPTIONS = [20, 15, 10, 7, 0];

/** La calculadora de discos solo tiene sentido con barra o máquinas que se cargan con discos. */
export const usesPlates = (e: Equipment): boolean => e === "barra" || e === "maquina_discos";

export interface PlateLoad {
  /** Discos de UN lado, de mayor a menor */
  perSide: number[];
  /** Peso total que se consigue con esos discos */
  loaded: number;
  /** Lo que falta para llegar al objetivo (0 si es exacto) */
  remainder: number;
  /** Peso de la barra o base usado en el cálculo */
  base: number;
}

/**
 * Discos por lado para llegar a `total` kg. En la barra se descuenta su peso; en las máquinas de discos
 * el peso apuntado es solo el de los discos. Reparto voraz con pares ilimitados de cada disco
 * (en céntimos, para no arrastrar errores de coma flotante).
 */
export function platesFor(total: number, equipment: Equipment, cfg: PlateConfig): PlateLoad {
  const base = equipment === "barra" ? cfg.bar : 0;
  const c = (x: number) => Math.round(x * 100);
  let side = Math.floor((c(total) - c(base)) / 2);
  const perSide: number[] = [];
  if (side > 0) {
    for (const p of [...new Set(cfg.plates)].filter((x) => x > 0).sort((a, b) => b - a)) {
      while (side >= c(p)) {
        perSide.push(p);
        side -= c(p);
      }
    }
  }
  const loaded = (c(base) + 2 * perSide.reduce((a, p) => a + c(p), 0)) / 100;
  return { perSide, loaded, remainder: Math.max(0, Math.round((total - loaded) * 100) / 100), base };
}

/** Color de cada disco (código habitual de discos olímpicos), para dibujarlos. */
export function plateColor(p: number): string {
  if (p >= 25) return "#dc2626";
  if (p >= 20) return "#2563eb";
  if (p >= 15) return "#eab308";
  if (p >= 10) return "#16a34a";
  if (p >= 5) return "#e5e7eb";
  if (p >= 2.5) return "#1f2937";
  return "#9ca3af";
}
