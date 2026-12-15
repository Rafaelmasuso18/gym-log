import { addDays } from "./dates.ts";
import { bestsOf, estimate1RM, isTimedSet, maxSeconds, maxWeight, totalVolume, type SetLite } from "./training.ts";

export interface SessionSets {
  fecha: string;
  sets: SetLite[];
}

export type Metric = "peso" | "volumen" | "e1rm" | "segundos";

export interface Point {
  x: string;
  y: number;
}

/** Valores de una sesión para un ejercicio (solo series con repeticiones). */
export function sessionMetrics(sets: SetLite[]): { peso: number; volumen: number; e1rm: number; segundos: number } {
  const valid = sets.filter((s) => s.reps > 0);
  return { peso: maxWeight(valid), volumen: totalVolume(valid), e1rm: bestsOf(valid).e1rm, segundos: maxSeconds(valid) };
}

/** ¿Es un ejercicio por tiempo? (todas sus series registradas son por tiempo) */
export function isTimedHistory(entries: SessionSets[]): boolean {
  const all = entries.flatMap((e) => e.sets.filter((s) => s.reps > 0));
  return all.length > 0 && all.every(isTimedSet);
}

export function metricSeries(entries: SessionSets[], metric: Metric): Point[] {
  const byDate = new Map<string, number>();
  for (const e of entries) {
    const v = sessionMetrics(e.sets)[metric];
    if (v > 0) byDate.set(e.fecha, Math.max(byDate.get(e.fecha) ?? 0, v));
  }
  return [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([x, y]) => ({ x, y }));
}

export function filterRange(points: Point[], range: "8w" | "6m" | "all", today: string): Point[] {
  if (range === "all") return points;
  const from = addDays(today, range === "8w" ? -56 : -183);
  return points.filter((p) => p.x >= from);
}

export interface RecordEvent {
  fecha: string;
  kind: "peso" | "e1rm" | "segundos";
  value: number;
  /** peso × reps de la serie que lo logró */
  peso: number;
  reps: number;
}

/**
 * Línea temporal de récords: cada sesión se compara con TODAS las anteriores. La primera sesión
 * solo fija la base (no cuenta como récord).
 */
export function recordTimeline(entries: SessionSets[]): RecordEvent[] {
  const sorted = [...entries].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const out: RecordEvent[] = [];
  const history: SetLite[] = [];
  for (const e of sorted) {
    const timed = e.sets.filter((s) => s.reps > 0 && isTimedSet(s));
    if (timed.length) {
      const prevBest = maxSeconds(history);
      const top = [...timed].sort((a, b) => (b.segundos ?? 0) - (a.segundos ?? 0))[0];
      if (history.some(isTimedSet) && (top.segundos ?? 0) > prevBest) out.push({ fecha: e.fecha, kind: "segundos", value: top.segundos ?? 0, peso: top.peso, reps: top.reps });
      history.push(...timed);
    }
    const valid = e.sets.filter((s) => s.reps > 0 && s.peso > 0 && !isTimedSet(s));
    if (history.some((s) => !isTimedSet(s)) && valid.length) {
      const prev = bestsOf(history);
      const top = [...valid].sort((a, b) => b.peso - a.peso || b.reps - a.reps)[0];
      if (top.peso > prev.peso) out.push({ fecha: e.fecha, kind: "peso", value: top.peso, peso: top.peso, reps: top.reps });
      const bestE = valid.reduce((m, s) => ((estimate1RM(s.peso, s.reps) ?? 0) > (estimate1RM(m.peso, m.reps) ?? 0) ? s : m), valid[0]);
      const e1 = estimate1RM(bestE.peso, bestE.reps) ?? 0;
      if (e1 > prev.e1rm) out.push({ fecha: e.fecha, kind: "e1rm", value: e1, peso: bestE.peso, reps: bestE.reps });
    }
    history.push(...valid);
  }
  return out;
}

/**
 * Estancado: con ≥4 sesiones, las 3 últimas no superan el mejor 1RM estimado anterior (o la mejor
 * duración, en los ejercicios por tiempo).
 */
export function isStalled(entries: SessionSets[]): boolean {
  const sorted = [...entries].filter((e) => e.sets.some((s) => s.reps > 0)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (sorted.length < 4) return false;
  const key: "e1rm" | "segundos" = isTimedHistory(sorted) ? "segundos" : "e1rm";
  const recent = sorted.slice(-3);
  const earlier = sorted.slice(0, -3);
  const bestEarlier = Math.max(...earlier.map((e) => sessionMetrics(e.sets)[key]));
  const bestRecent = Math.max(...recent.map((e) => sessionMetrics(e.sets)[key]));
  if (bestEarlier <= 0) return false;
  return bestRecent <= bestEarlier;
}
