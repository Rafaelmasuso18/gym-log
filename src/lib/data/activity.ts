import { addDays, nowIso } from "../domain/dates.ts";
import { formatWeight } from "../domain/numbers.ts";
import { recordTimeline } from "../domain/progress.ts";
import { totalVolume } from "../domain/training.ts";
import type { GymDB } from "./db.ts";
import { exerciseName, loadHistoryIndex } from "./repo.ts";
import type { ActivityDetail, ActivityRow, ExerciseRow, SessionRow, SetRow } from "./types.ts";

/** Cuántos días hacia atrás se publican (lo que ven los amigos: actividad, racha y ranking). */
export const ACTIVITY_WINDOW_DAYS = 120;
const MAX_DETAIL = 12;

type Payload = Pick<ActivityRow, "fecha" | "titulo" | "duracion_min" | "series" | "volumen" | "records" | "detalle">;

/** Resumen de un entreno a partir de sus series (solo las hechas). null si no hay ninguna. */
export function buildActivity(
  session: Pick<SessionRow, "fecha" | "nombre_dia_copia" | "inicio" | "fin">,
  sets: SetRow[],
  exercises: Map<string, ExerciseRow>,
  locale: string,
  tag: string,
  records: number,
): Payload | null {
  const done = sets.filter((s) => !s.deleted_at && s.reps > 0).sort((a, b) => a.orden_ejercicio - b.orden_ejercicio || a.orden - b.orden);
  if (!done.length) return null;
  const groups = new Map<string, SetRow[]>();
  for (const s of done) {
    const k = s.exercise_id ?? `n:${s.nombre_ejercicio_copia}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
  }
  const detalle: ActivityDetail[] = [...groups.values()].slice(0, MAX_DETAIL).map((g) => {
    const ex = g[0].exercise_id ? exercises.get(g[0].exercise_id) : undefined;
    const timed = g.some((s) => (s.segundos ?? 0) > 0);
    const best = timed
      ? [...g].sort((a, b) => (b.segundos ?? 0) - (a.segundos ?? 0))[0]
      : [...g].sort((a, b) => b.peso - a.peso || b.reps - a.reps)[0];
    const s = timed
      ? `${best.peso > 0 ? `${formatWeight(best.peso, tag)} kg · ` : ""}${best.segundos} s`
      : `${formatWeight(best.peso, tag)} × ${best.reps}`;
    return { n: (ex ? exerciseName(ex, locale) : g[0].nombre_ejercicio_copia).slice(0, 80), s, c: g.length };
  });
  const minutes =
    session.inicio && session.fin ? Math.min(1440, Math.max(1, Math.round((+new Date(session.fin) - +new Date(session.inicio)) / 60000))) : null;
  return {
    fecha: session.fecha,
    titulo: session.nombre_dia_copia ? session.nombre_dia_copia.slice(0, 80) : null,
    duracion_min: minutes,
    series: done.length,
    volumen: totalVolume(done),
    records: Math.min(500, records),
    detalle,
  };
}

const same = (a: Payload, b: Partial<ActivityRow>) =>
  a.fecha === b.fecha &&
  a.titulo === (b.titulo ?? null) &&
  a.duracion_min === (b.duracion_min ?? null) &&
  a.series === b.series &&
  a.volumen === Number(b.volumen) &&
  a.records === b.records &&
  JSON.stringify(a.detalle) === JSON.stringify(b.detalle ?? null);

/**
 * Mantiene `activity` al día con las sesiones de los últimos ACTIVITY_WINDOW_DAYS: crea, actualiza o
 * borra (lógicamente) el resumen de cada entreno. Solo escribe lo que cambió, así que es barato
 * llamarlo antes de cada sincronización. El entreno de hoy se publica mientras se hace y se va actualizando.
 */
export async function reconcileActivity(db: GymDB, userId: string, today: string, locale: string, tag: string): Promise<number> {
  const from = addDays(today, -ACTIVITY_WINDOW_DAYS);
  const [sessions, existing, index, exs] = await Promise.all([
    db.sessions.where("fecha").aboveOrEqual(from).toArray(),
    db.activity.where("fecha").aboveOrEqual(from).toArray(),
    loadHistoryIndex(db),
    db.exercises.toArray().then((l) => new Map(l.map((e) => [e.id, e]))),
  ]);
  const sessionIds = sessions.map((s) => s.id);
  const allSets = sessionIds.length ? await db.sets.where("session_id").anyOf(sessionIds).toArray() : [];
  const bySession = new Map<string, SetRow[]>();
  for (const s of allSets) (bySession.get(s.session_id) ?? bySession.set(s.session_id, []).get(s.session_id)!).push(s);

  // Récords por (ejercicio, fecha)
  const recordKeys = new Set<string>();
  for (const [exId, entries] of index) {
    for (const r of recordTimeline(entries.map((e) => ({ fecha: e.fecha, sets: e.sets.map((s) => ({ peso: s.peso, reps: s.reps, segundos: s.segundos ?? null })) })))) {
      if (r.fecha >= from) recordKeys.add(`${exId}|${r.fecha}`);
    }
  }

  const current = new Map(existing.map((a) => [a.id, a]));
  const wanted = new Map<string, Payload>();
  for (const s of sessions) {
    if (s.deleted_at || s.fecha > today) continue;
    const sets = bySession.get(s.id) ?? [];
    const exIds = new Set(sets.filter((x) => !x.deleted_at && x.reps > 0 && x.exercise_id).map((x) => x.exercise_id!));
    const records = [...exIds].filter((id) => recordKeys.has(`${id}|${s.fecha}`)).length;
    const p = buildActivity(s, sets, exs, locale, tag, records);
    if (p) wanted.set(s.id, p);
  }

  const stamp = nowIso();
  const writes: ActivityRow[] = [];
  for (const [id, p] of wanted) {
    const cur = current.get(id);
    if (cur && !cur.deleted_at && same(p, cur)) continue;
    writes.push({ id, user_id: userId, ...p, created_at: cur?.created_at ?? stamp, updated_at: stamp, deleted_at: null, _dirty: 1 });
  }
  for (const cur of existing) {
    if (!wanted.has(cur.id) && !cur.deleted_at) writes.push({ ...cur, updated_at: stamp, deleted_at: stamp, _dirty: 1 });
  }
  if (writes.length) await db.activity.bulkPut(writes);
  return writes.length;
}
