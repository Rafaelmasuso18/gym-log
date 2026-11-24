import { addDays } from "./dates.ts";
import { round2 } from "./numbers.ts";

export interface WeightPoint {
  fecha: string;
  peso: number;
}

/**
 * Media móvil de `window` días de calendario: para cada medición, la media de las mediciones
 * dentro de los últimos `window` días (incluido el propio). Tolera días sin pesar.
 */
export function movingAverage(points: WeightPoint[], window = 7): WeightPoint[] {
  const sorted = [...points].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  return sorted.map((p) => {
    const from = addDays(p.fecha, -(window - 1));
    const inWin = sorted.filter((q) => q.fecha >= from && q.fecha <= p.fecha);
    const avg = inWin.reduce((a, q) => a + q.peso, 0) / inWin.length;
    return { fecha: p.fecha, peso: round2(avg) };
  });
}

/** Cambio entre la media de la última semana y la de la semana anterior (null si no hay datos). */
export function weeklyTrend(points: WeightPoint[], until: string): { current: number; previous: number; delta: number } | null {
  const avg = (from: string, to: string) => {
    const xs = points.filter((p) => p.fecha >= from && p.fecha <= to);
    return xs.length ? xs.reduce((a, p) => a + p.peso, 0) / xs.length : null;
  };
  const cur = avg(addDays(until, -6), until);
  const prev = avg(addDays(until, -13), addDays(until, -7));
  if (cur === null || prev === null) return null;
  return { current: round2(cur), previous: round2(prev), delta: round2(cur - prev) };
}
