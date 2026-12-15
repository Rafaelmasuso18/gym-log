import { nowIso } from "../domain/dates.ts";
import { newId } from "../domain/ids.ts";
import { matchCatalog, type ParsedImport } from "../import.ts";
import type { GymDB } from "./db.ts";
import { listDays, getActiveRoutine } from "./repo.ts";
import type { ExerciseRow, SessionRow, SetRow } from "./types.ts";

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export interface ImportPreview {
  sessions: number;
  sets: number;
  from: string | null;
  to: string | null;
  exercisesMatched: number;
  exercisesNew: string[];
}

/** Resuelve cada nombre de ejercicio importado: catálogo → ejercicio propio existente → nuevo. */
async function resolveExercises(db: GymDB, names: string[]) {
  const own = (await db.exercises.toArray()).filter((e) => !e.deleted_at);
  const byName = new Map<string, string>();
  for (const e of own) for (const n of [e.nombre_es, e.nombre_en]) if (n) byName.set(norm(n), e.id);
  const resolved = new Map<string, string | null>();
  for (const name of names) resolved.set(name, matchCatalog(name) ?? byName.get(norm(name)) ?? null);
  return resolved;
}

export async function previewImport(db: GymDB, parsed: ParsedImport): Promise<ImportPreview> {
  const names = [...new Set(parsed.sessions.flatMap((s) => s.sets.map((x) => x.exerciseName)))];
  const resolved = await resolveExercises(db, names);
  const dates = parsed.sessions.map((s) => s.fecha);
  return {
    sessions: parsed.sessions.length,
    sets: parsed.sessions.reduce((a, s) => a + s.sets.length, 0),
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    exercisesMatched: names.filter((n) => resolved.get(n)).length,
    exercisesNew: names.filter((n) => !resolved.get(n)),
  };
}

/** Escribe las sesiones importadas (ids deterministas ⇒ reimportar actualiza, no duplica). */
export async function commitImport(db: GymDB, userId: string, parsed: ParsedImport, locale: string): Promise<ImportPreview> {
  const names = [...new Set(parsed.sessions.flatMap((s) => s.sets.map((x) => x.exerciseName)))];
  const resolved = await resolveExercises(db, names);
  const created: ExerciseRow[] = [];
  const es = locale.startsWith("es");
  for (const n of names) {
    if (resolved.get(n)) continue;
    const row: ExerciseRow = {
      id: newId(), nombre_es: es ? n.slice(0, 80) : null, nombre_en: es ? null : n.slice(0, 80), grupo_muscular: "other",
      unilateral: parsed.sessions.some((s) => s.sets.some((x) => x.exerciseName === n && x.lado)), owner_id: userId,
      equipo: "otro", medida: parsed.sessions.some((s) => s.sets.some((x) => x.exerciseName === n && x.segundos)) ? "tiempo" : "reps",
      created_at: nowIso(), updated_at: nowIso(), deleted_at: null, _dirty: 1,
    };
    created.push(row);
    resolved.set(n, row.id);
  }
  const routine = await getActiveRoutine(db);
  const days = routine ? await listDays(db, routine.id) : [];
  const dayFor = (label: string) => {
    const n = norm(label);
    if (!n) return null;
    return days.find((d) => norm(d.nombre) === n || norm(d.nombre).startsWith(n) || n.startsWith(norm(d.nombre.split("·")[0]))) ?? null;
  };
  const sessions: SessionRow[] = [];
  const sets: SetRow[] = [];
  for (const s of parsed.sessions) {
    const day = dayFor(s.dia);
    const at = new Date(`${s.fecha}T12:00:00`).toISOString();
    sessions.push({
      id: s.id, user_id: userId, routine_day_id: day?.id ?? null, nombre_dia_copia: (day?.nombre ?? s.dia) || null,
      color_dia_copia: day?.color ?? "indigo", fecha: s.fecha, inicio: null, fin: null, notas: s.notas, created_at: at,
      updated_at: nowIso(), deleted_at: null, _dirty: 1,
    });
    for (const x of s.sets) {
      sets.push({
        id: x.id, session_id: s.id, exercise_id: resolved.get(x.exerciseName) ?? null, nombre_ejercicio_copia: x.exerciseName,
        orden_ejercicio: x.ordenEjercicio, orden: x.serie, peso: x.peso, reps: x.reps, lado: x.lado, rpe: x.rpe, segundos: x.segundos,
        created_at: at, updated_at: nowIso(), deleted_at: null, _dirty: 1,
      });
    }
  }
  if (created.length) await db.exercises.bulkPut(created);
  await db.sessions.bulkPut(sessions);
  for (let i = 0; i < sets.length; i += 200) await db.sets.bulkPut(sets.slice(i, i + 200));
  return {
    sessions: sessions.length, sets: sets.length, from: sessions[0]?.fecha ?? null, to: sessions[sessions.length - 1]?.fecha ?? null,
    exercisesMatched: names.length - created.length, exercisesNew: created.map((c) => c.nombre_es ?? c.nombre_en ?? ""),
  };
}
