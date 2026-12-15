import type { GoalMetric } from "../data/types.ts";
import { best1RM, isTimedSet, maxSeconds, maxWeight, type SetLite } from "./training.ts";

export interface GoalLite {
  tipo: "ejercicio" | "peso_corporal";
  metrica: GoalMetric;
  objetivo: number;
  inicial: number | null;
}

/** Mejor marca de siempre de un ejercicio en la métrica del objetivo (0 si no hay series). */
export function exerciseBest(sets: SetLite[], metrica: GoalMetric): number {
  const done = sets.filter((s) => s.reps > 0);
  if (metrica === "segundos") return maxSeconds(done);
  if (metrica === "e1rm") return best1RM(done);
  return maxWeight(done.filter((s) => !isTimedSet(s)));
}

/** Peso corporal: se busca bajar si el objetivo está por debajo del punto de partida. */
export function isDecreasing(g: GoalLite, current: number | null): boolean {
  if (g.tipo !== "peso_corporal") return false;
  const start = g.inicial ?? current;
  return start !== null && g.objetivo < start;
}

export function goalAchieved(g: GoalLite, current: number | null): boolean {
  if (current === null || current <= 0) return false;
  return isDecreasing(g, current) ? current <= g.objetivo : current >= g.objetivo;
}

/** Porcentaje recorrido desde el valor inicial hasta el objetivo (0–100). */
export function goalProgress(g: GoalLite, current: number | null): number {
  if (current === null) return 0;
  if (goalAchieved(g, current)) return 100;
  const start = g.inicial ?? 0;
  const span = g.objetivo - start;
  if (span === 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((current - start) / span) * 100)));
}
