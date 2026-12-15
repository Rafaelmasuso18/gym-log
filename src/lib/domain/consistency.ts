import { addDays, weekStart } from "./dates.ts";

/**
 * Constancia: racha de semanas seguidas cumpliendo el plan y mapa de calor de días entrenados.
 * Todo se calcula con las fechas de las sesiones que tienen al menos una serie hecha.
 */

export interface StreakInfo {
  /** Semanas seguidas (hasta la actual) con al menos `target` entrenos */
  current: number;
  best: number;
  /** Entrenos de la semana en curso */
  thisWeek: number;
  /** Entrenos por semana que cuentan para la racha (los días de la rutina, máx. 7; 1 sin rutina) */
  target: number;
}

export function weeklyCounts(sessionDates: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of sessionDates) {
    const w = weekStart(f);
    m.set(w, (m.get(w) ?? 0) + 1);
  }
  return m;
}

/**
 * La semana en curso solo suma cuando ya se cumplió: mientras tanto no rompe la racha (aún hay tiempo).
 */
export function streak(sessionDates: string[], planned: number, today: string): StreakInfo {
  const target = planned > 0 ? Math.min(planned, 7) : 1;
  const counts = weeklyCounts(sessionDates.filter((f) => f <= today));
  const cw = weekStart(today);
  const thisWeek = counts.get(cw) ?? 0;

  let current = thisWeek >= target ? 1 : 0;
  let w = addDays(cw, -7);
  while ((counts.get(w) ?? 0) >= target) {
    current++;
    w = addDays(w, -7);
  }

  let best = 0;
  const weeks = [...counts.keys()].sort();
  if (weeks.length) {
    let run = 0;
    for (let x = weeks[0]; x <= cw; x = addDays(x, 7)) {
      if ((counts.get(x) ?? 0) >= target) best = Math.max(best, ++run);
      else if (x !== cw) run = 0;
    }
  }
  return { current, best: Math.max(best, current), thisWeek, target };
}

export interface HeatCell {
  fecha: string;
  /** 0 = sin entreno; 1..4 = intensidad por nº de series del día */
  level: 0 | 1 | 2 | 3 | 4;
  sets: number;
  future: boolean;
}

export function heatLevel(sets: number): HeatCell["level"] {
  if (sets <= 0) return 0;
  if (sets <= 8) return 1;
  if (sets <= 16) return 2;
  if (sets <= 24) return 3;
  return 4;
}

/** Columnas de lunes a domingo de las últimas `weeks` semanas (la última es la actual). */
export function heatmap(setsByDate: Map<string, number>, today: string, weeks = 26): HeatCell[][] {
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  const cols: HeatCell[][] = [];
  for (let c = 0; c < weeks; c++) {
    const col: HeatCell[] = [];
    for (let d = 0; d < 7; d++) {
      const fecha = addDays(first, c * 7 + d);
      const sets = setsByDate.get(fecha) ?? 0;
      col.push({ fecha, sets, level: heatLevel(sets), future: fecha > today });
    }
    cols.push(col);
  }
  return cols;
}
