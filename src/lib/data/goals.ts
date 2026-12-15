import { addDays } from "../domain/dates.ts";
import { exerciseBest, goalAchieved } from "../domain/goals.ts";
import type { GymDB } from "./db.ts";
import { markGoalAchieved } from "./repo.ts";
import type { GoalRow, SetRow } from "./types.ts";

/** Series válidas (de sesiones no borradas) de un ejercicio. */
async function liveSetsOf(db: GymDB, exerciseId: string): Promise<SetRow[]> {
  const sets = (await db.sets.where("exercise_id").equals(exerciseId).toArray()).filter((s) => !s.deleted_at);
  if (!sets.length) return [];
  const ids = [...new Set(sets.map((s) => s.session_id))];
  const alive = new Set((await db.sessions.bulkGet(ids)).filter((s) => s && !s.deleted_at).map((s) => s!.id));
  return sets.filter((s) => alive.has(s.session_id));
}

/** Media de los últimos 7 días con medición (la misma que se ve en Peso corporal). */
export async function currentBodyAvg(db: GymDB, today: string): Promise<number | null> {
  const rows = (await db.body_weights.toArray()).filter((r) => !r.deleted_at && r.fecha <= today).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const last = rows.at(-1);
  if (!last) return null;
  const from = addDays(last.fecha, -6);
  const win = rows.filter((r) => r.fecha >= from);
  return Math.round((win.reduce((a, r) => a + r.peso, 0) / win.length) * 100) / 100;
}

/** Valor actual de un objetivo (mejor marca o media de peso corporal). */
export async function goalCurrent(db: GymDB, g: GoalRow, today: string): Promise<number | null> {
  if (g.tipo === "peso_corporal") return currentBodyAvg(db, today);
  if (!g.exercise_id) return null;
  const best = exerciseBest(await liveSetsOf(db, g.exercise_id), g.metrica);
  return best > 0 ? best : null;
}

/**
 * Marca como conseguidos los objetivos pendientes que ya se alcanzaron y los devuelve (para avisar).
 * `exerciseId` limita la comprobación a un ejercicio (al guardar una serie); "body" al peso corporal.
 */
export async function checkGoals(db: GymDB, today: string, scope?: { exerciseId?: string | null; body?: boolean }): Promise<GoalRow[]> {
  const pending = (await db.goals.toArray()).filter((g) => {
    if (g.deleted_at || g.conseguido_en) return false;
    if (scope?.exerciseId !== undefined) return g.exercise_id === scope.exerciseId;
    if (scope?.body) return g.tipo === "peso_corporal";
    return true;
  });
  const done: GoalRow[] = [];
  for (const g of pending) {
    if (goalAchieved(g, await goalCurrent(db, g, today))) {
      await markGoalAchieved(db, g.id, today);
      done.push(g);
    }
  }
  return done;
}
