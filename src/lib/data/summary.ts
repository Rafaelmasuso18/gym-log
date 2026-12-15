import { addDays, weekStart as weekStartOf } from "../domain/dates.ts";
import { idFromSlug } from "../domain/ids.ts";
import { buildWeeklySummary, type SummarySession, type WeeklySummaryData } from "../domain/summary.ts";
import type { GymDB } from "./db.ts";
import { loadHistoryIndex } from "./repo.ts";
import type { ExerciseRow, SessionRow, SetRow } from "./types.ts";

/** JSON con las claves ordenadas, para comparar objetos sin depender del orden. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as Record<string, unknown>).sort().map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

export const summaryId = (userId: string, ws: string) => idFromSlug(`ws:${userId}:${ws}`);

function sessionsOfWeek(sessions: SessionRow[], setsBySession: Map<string, SetRow[]>, ws: string, exMap: Map<string, ExerciseRow>): SummarySession[] {
  const end = addDays(ws, 6);
  return sessions
    .filter((s) => s.fecha >= ws && s.fecha <= end)
    .map((s) => ({
      fecha: s.fecha,
      sets: (setsBySession.get(s.id) ?? []).map((x) => ({
        exerciseId: x.exercise_id,
        name: x.nombre_ejercicio_copia,
        group: (x.exercise_id ? exMap.get(x.exercise_id)?.grupo_muscular : undefined) ?? "other",
        peso: x.peso,
        reps: x.reps,
        segundos: x.segundos ?? null,
      })),
    }));
}

/**
 * Calcula el resumen (reglas deterministas, sin IA) de la semana que empieza en `ws`.
 * Lee las tablas de golpe y calcula en memoria: en iOS cada petición a IndexedDB cuesta.
 */
export async function computeSummary(db: GymDB, ws: string, today?: string): Promise<WeeklySummaryData> {
  const [exAll, routines, days, sessionsAll, setsAll, bwAll, index] = await Promise.all([
    db.exercises.toArray(),
    db.routines.toArray(),
    db.routine_days.toArray(),
    db.sessions.toArray(),
    db.sets.toArray(),
    db.body_weights.toArray(),
    loadHistoryIndex(db),
  ]);
  const exMap = new Map(exAll.map((e) => [e.id, e]));
  const routine = routines.filter((r) => !r.deleted_at && r.activa)[0];
  const planned = routine ? days.filter((d) => d.routine_id === routine.id && !d.deleted_at).length : 0;
  const sessions = sessionsAll.filter((s) => !s.deleted_at);
  const setsBySession = new Map<string, SetRow[]>();
  for (const s of setsAll) {
    if (s.deleted_at) continue;
    (setsBySession.get(s.session_id) ?? setsBySession.set(s.session_id, []).get(s.session_id)!).push(s);
  }
  const week = sessionsOfWeek(sessions, setsBySession, ws, exMap);
  const previous = sessionsOfWeek(sessions, setsBySession, addDays(ws, -7), exMap);
  const ids = [...new Set(week.flatMap((s) => s.sets.filter((x) => x.reps > 0 && x.exerciseId).map((x) => x.exerciseId!)))];
  const histories = ids.map((id) => {
    const ex = exMap.get(id);
    return {
      exerciseId: id,
      name: ex ? (ex.nombre_es ?? ex.nombre_en ?? "?") : "?",
      entries: (index.get(id) ?? []).map((e) => ({ fecha: e.fecha, sets: e.sets.map((s) => ({ peso: s.peso, reps: s.reps, segundos: s.segundos ?? null })) })),
    };
  });
  const bw = bwAll.filter((b) => !b.deleted_at).map((b) => ({ fecha: b.fecha, peso: b.peso })).sort((a, b) => a.fecha.localeCompare(b.fecha));
  return buildWeeklySummary({ weekStart: ws, planned, sessions: week, previousSessions: previous, histories, bodyWeights: bw, today });
}

/**
 * Al abrir la app: guarda (y sincroniza) el resumen de la semana en curso y de la anterior.
 * Solo escribe si cambió algo, para no generar tráfico de sincronización inútil.
 */
export async function refreshSummaries(db: GymDB, userId: string, today: string): Promise<void> {
  const current = weekStartOf(today);
  for (const ws of [current, addDays(current, -7)]) {
    const data = await computeSummary(db, ws, today);
    if (data.sesiones.hechas === 0 && data.peso.mediciones === 0) continue;
    const id = summaryId(userId, ws);
    const prev = await db.weekly_summaries.get(id);
    // Comparación independiente del orden de las claves: Postgres (jsonb) las reordena al guardar, y con
    // JSON.stringify el resumen "cambiaba" en cada arranque y se resubía siempre.
    if (prev && !prev.deleted_at && stableStringify(prev.datos_json) === stableStringify(data)) continue;
    const now = new Date().toISOString();
    await db.weekly_summaries.put({
      id, user_id: userId, semana_inicio: ws, datos_json: data, created_at: prev?.created_at ?? now,
      updated_at: now, deleted_at: null, _dirty: 1,
    });
  }
}
