import { CATALOG, catalogId, globalExercises, type MuscleGroup } from "../domain/catalog.ts";
import { addDays, nowIso } from "../domain/dates.ts";
import { idFromSlug, newId } from "../domain/ids.ts";
import type { RoutineTemplate } from "../domain/templates.ts";
import type { GymDB } from "./db.ts";
import type {
  BodyWeightRow,
  ExerciseRow,
  RoutineDayExerciseRow,
  RoutineDayRow,
  RoutineRow,
  SessionRow,
  SetRow,
  Side,
} from "./types.ts";

/* Todas las escrituras pasan por aquí: sellan updated_at y marcan la fila como pendiente de subir. */
const stamp = () => ({ updated_at: nowIso(), _dirty: 1 as const });

/* ---------------------------------------------------------------- Catálogo */

export async function ensureCatalog(db: GymDB): Promise<void> {
  const existing = new Set((await db.exercises.toCollection().primaryKeys()) as string[]);
  const missing = globalExercises()
    .filter((e) => !existing.has(e.id))
    .map<ExerciseRow>((e) => ({ ...e, updated_at: "2026-01-01T00:00:00.000Z", deleted_at: null, _dirty: 0 }));
  if (missing.length) await db.exercises.bulkPut(missing);
}

export function exerciseName(ex: Pick<ExerciseRow, "nombre_es" | "nombre_en">, locale: string): string {
  const es = ex.nombre_es?.trim();
  const en = ex.nombre_en?.trim();
  return locale.startsWith("es") ? (es || en || "?") : (en || es || "?");
}

export async function createCustomExercise(
  db: GymDB,
  userId: string,
  input: { nombre: string; grupo: MuscleGroup; unilateral: boolean; locale: string },
): Promise<ExerciseRow> {
  const nombre = input.nombre.trim().slice(0, 80);
  if (!nombre) throw new Error("nombre vacío");
  const row: ExerciseRow = {
    id: newId(),
    nombre_es: input.locale.startsWith("es") ? nombre : null,
    nombre_en: input.locale.startsWith("es") ? null : nombre,
    grupo_muscular: input.grupo,
    unilateral: input.unilateral,
    owner_id: userId,
    created_at: nowIso(),
    deleted_at: null,
    ...stamp(),
  };
  await db.exercises.put(row);
  return row;
}

/* ---------------------------------------------------------------- Rutina */

export async function getActiveRoutine(db: GymDB): Promise<RoutineRow | undefined> {
  const all = await db.routines.toArray();
  return all.filter((r) => !r.deleted_at && r.activa).sort((a, b) => a.updated_at.localeCompare(b.updated_at))[0];
}

export async function createRoutine(db: GymDB, userId: string, nombre: string): Promise<RoutineRow> {
  const row: RoutineRow = { id: newId(), user_id: userId, nombre, activa: true, created_at: nowIso(), deleted_at: null, ...stamp() };
  await db.routines.put(row);
  return row;
}

/** Crea la rutina del usuario a partir de una plantilla (o vacía si no se pasa plantilla). */
export async function createRoutineFromTemplate(
  db: GymDB,
  userId: string,
  template: RoutineTemplate | null,
  locale: string,
  emptyName = "Mi rutina",
): Promise<RoutineRow> {
  const es = locale.startsWith("es");
  const routine = await createRoutine(db, userId, template ? (es ? template.nombre.es : template.nombre.en) : emptyName);
  if (!template) return routine;
  const exercisesById = new Map<string, ExerciseRow>();
  for (const ex of await db.exercises.toArray()) exercisesById.set(ex.id, ex);
  const days: RoutineDayRow[] = [];
  const rdes: RoutineDayExerciseRow[] = [];
  template.dias.forEach((d, di) => {
    const day: RoutineDayRow = {
      id: newId(),
      routine_id: routine.id,
      orden: di,
      nombre: es ? d.nombre.es : d.nombre.en,
      color: d.color,
      created_at: nowIso(),
      deleted_at: null,
      ...stamp(),
    };
    days.push(day);
    d.ejercicios.forEach((e, ei) => {
      const exId = catalogId(e.slug);
      if (!exercisesById.has(exId) && !CATALOG.some((c) => c.slug === e.slug)) return;
      rdes.push({
        id: newId(),
        routine_day_id: day.id,
        exercise_id: exId,
        orden: ei,
        series_objetivo: e.series,
        reps_min: e.repsMin,
        reps_max: e.repsMax,
        unilateral: null,
        notas: e.notas ?? null,
        created_at: nowIso(),
        deleted_at: null,
        ...stamp(),
      });
    });
  });
  await db.transaction("rw", db.routine_days, db.routine_day_exercises, async () => {
    await db.routine_days.bulkPut(days);
    await db.routine_day_exercises.bulkPut(rdes);
  });
  return routine;
}

export async function listDays(db: GymDB, routineId: string): Promise<RoutineDayRow[]> {
  const rows = await db.routine_days.where("routine_id").equals(routineId).toArray();
  return rows.filter((d) => !d.deleted_at).sort((a, b) => a.orden - b.orden);
}

export async function listDayExercises(db: GymDB, dayId: string): Promise<RoutineDayExerciseRow[]> {
  const rows = await db.routine_day_exercises.where("routine_day_id").equals(dayId).toArray();
  return rows.filter((d) => !d.deleted_at).sort((a, b) => a.orden - b.orden);
}

export async function addDay(db: GymDB, routineId: string, nombre: string, color: string): Promise<RoutineDayRow> {
  const days = await listDays(db, routineId);
  const row: RoutineDayRow = {
    id: newId(),
    routine_id: routineId,
    orden: days.length ? Math.max(...days.map((d) => d.orden)) + 1 : 0,
    nombre: nombre.trim().slice(0, 80) || "Día",
    color,
    created_at: nowIso(),
    deleted_at: null,
    ...stamp(),
  };
  await db.routine_days.put(row);
  return row;
}

export async function updateDay(db: GymDB, dayId: string, patch: Partial<Pick<RoutineDayRow, "nombre" | "color">>): Promise<void> {
  const p: Partial<RoutineDayRow> = { ...patch, ...stamp() };
  if (p.nombre !== undefined) p.nombre = p.nombre.trim().slice(0, 80) || "Día";
  await db.routine_days.update(dayId, p);
}

export async function reorderDays(db: GymDB, orderedIds: string[]): Promise<void> {
  await db.transaction("rw", db.routine_days, async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      const row = await db.routine_days.get(orderedIds[i]);
      if (row && row.orden !== i) await db.routine_days.update(row.id, { orden: i, ...stamp() });
    }
  });
}

/** Borra el día de la RUTINA (plantilla). Las sesiones ya registradas no se tocan. */
export async function deleteDay(db: GymDB, dayId: string): Promise<void> {
  const t = nowIso();
  await db.transaction("rw", db.routine_days, db.routine_day_exercises, async () => {
    await db.routine_days.update(dayId, { deleted_at: t, updated_at: t, _dirty: 1 });
    const rdes = await db.routine_day_exercises.where("routine_day_id").equals(dayId).toArray();
    for (const r of rdes) if (!r.deleted_at) await db.routine_day_exercises.update(r.id, { deleted_at: t, updated_at: t, _dirty: 1 });
  });
}

/** Duplica un día (copia independiente: editar una no afecta a la otra). */
export async function duplicateDay(db: GymDB, dayId: string, copySuffix: string): Promise<RoutineDayRow> {
  const src = await db.routine_days.get(dayId);
  if (!src) throw new Error("día no encontrado");
  const days = await listDays(db, src.routine_id);
  const copy: RoutineDayRow = {
    ...src,
    id: newId(),
    orden: Math.max(...days.map((d) => d.orden)) + 1,
    nombre: `${src.nombre} ${copySuffix}`.slice(0, 80),
    created_at: nowIso(),
    deleted_at: null,
    ...stamp(),
  };
  const rdes = (await listDayExercises(db, dayId)).map<RoutineDayExerciseRow>((r) => ({
    ...r,
    id: newId(),
    routine_day_id: copy.id,
    created_at: nowIso(),
    deleted_at: null,
    ...stamp(),
  }));
  await db.transaction("rw", db.routine_days, db.routine_day_exercises, async () => {
    await db.routine_days.put(copy);
    await db.routine_day_exercises.bulkPut(rdes);
  });
  return copy;
}

export async function addExerciseToDay(
  db: GymDB,
  dayId: string,
  exerciseId: string,
  defaults: { series?: number; repsMin?: number; repsMax?: number } = {},
): Promise<RoutineDayExerciseRow> {
  const list = await listDayExercises(db, dayId);
  const row: RoutineDayExerciseRow = {
    id: newId(),
    routine_day_id: dayId,
    exercise_id: exerciseId,
    orden: list.length ? Math.max(...list.map((r) => r.orden)) + 1 : 0,
    series_objetivo: defaults.series ?? 3,
    reps_min: defaults.repsMin ?? 8,
    reps_max: defaults.repsMax ?? 12,
    unilateral: null,
    notas: null,
    created_at: nowIso(),
    deleted_at: null,
    ...stamp(),
  };
  await db.routine_day_exercises.put(row);
  return row;
}

export async function updateDayExercise(
  db: GymDB,
  id: string,
  patch: Partial<Pick<RoutineDayExerciseRow, "series_objetivo" | "reps_min" | "reps_max" | "notas" | "unilateral">>,
): Promise<void> {
  const p = { ...patch };
  if (p.series_objetivo !== undefined) p.series_objetivo = Math.min(20, Math.max(1, Math.round(p.series_objetivo)));
  if (p.reps_min !== undefined) p.reps_min = Math.min(100, Math.max(1, Math.round(p.reps_min)));
  if (p.reps_max !== undefined) p.reps_max = Math.min(100, Math.max(1, Math.round(p.reps_max)));
  const cur = await db.routine_day_exercises.get(id);
  if (!cur) return;
  const min = p.reps_min ?? cur.reps_min;
  const max = p.reps_max ?? cur.reps_max;
  if (min > max) {
    // Mantener el invariante: se ajusta el valor que NO se acaba de tocar.
    if (patch.reps_min !== undefined) p.reps_max = min;
    else p.reps_min = max;
  }
  if (p.notas !== undefined && p.notas !== null) p.notas = p.notas.slice(0, 500) || null;
  await db.routine_day_exercises.update(id, { ...p, ...stamp() });
}

export async function reorderDayExercises(db: GymDB, orderedIds: string[]): Promise<void> {
  await db.transaction("rw", db.routine_day_exercises, async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      const row = await db.routine_day_exercises.get(orderedIds[i]);
      if (row && row.orden !== i) await db.routine_day_exercises.update(row.id, { orden: i, ...stamp() });
    }
  });
}

export async function removeDayExercise(db: GymDB, id: string): Promise<void> {
  const t = nowIso();
  await db.routine_day_exercises.update(id, { deleted_at: t, updated_at: t, _dirty: 1 });
}

/* ---------------------------------------------------------------- Sesiones */

export interface DayContext {
  id: string | null;
  nombre: string | null;
  color: string | null;
}

export async function findSession(db: GymDB, fecha: string, routineDayId: string | null): Promise<SessionRow | undefined> {
  const rows = await db.sessions.where("fecha").equals(fecha).toArray();
  return rows.find((s) => !s.deleted_at && (s.routine_day_id ?? null) === routineDayId);
}

export async function sessionsOn(db: GymDB, fecha: string): Promise<SessionRow[]> {
  const rows = await db.sessions.where("fecha").equals(fecha).toArray();
  return rows.filter((s) => !s.deleted_at);
}

/**
 * Si una sesión empezó ayer y se sigue usando (última actividad hace menos de `maxHours` h),
 * se devuelve para continuarla: una sesión que cruza la medianoche cuenta como la fecha de INICIO.
 */
export async function findOngoingSession(db: GymDB, today: string, now: Date = new Date(), maxHours = 4): Promise<SessionRow | undefined> {
  const yesterday = addDays(today, -1);
  const rows = (await sessionsOn(db, yesterday)).filter((s) => s.routine_day_id);
  const recent = rows
    .filter((s) => now.getTime() - new Date(s.fin ?? s.updated_at).getTime() < maxHours * 3_600_000)
    .sort((a, b) => (b.fin ?? b.updated_at).localeCompare(a.fin ?? a.updated_at));
  return recent[0];
}

export async function ensureSession(db: GymDB, userId: string, fecha: string, day: DayContext): Promise<SessionRow> {
  const existing = await findSession(db, fecha, day.id);
  if (existing) return existing;
  const now = new Date();
  const row: SessionRow = {
    id: newId(),
    user_id: userId,
    routine_day_id: day.id,
    nombre_dia_copia: day.nombre,
    color_dia_copia: day.color,
    fecha,
    inicio: now.toISOString(),
    fin: null,
    notas: null,
    created_at: nowIso(),
    deleted_at: null,
    ...stamp(),
  };
  await db.sessions.put(row);
  return row;
}

export interface SaveSetInput {
  userId: string;
  fecha: string;
  day: DayContext;
  exerciseId: string | null;
  exerciseName: string;
  exercisePosition: number;
  serie: number;
  lado: Side | null;
  peso: number | null;
  reps: number | null;
  rpe?: number | null;
}

/**
 * Guarda (o borra, si no hay ni peso ni repeticiones) una serie. Es idempotente por
 * (sesión, ejercicio, serie, lado): editar no duplica. La sesión se crea al guardar la primera serie.
 */
export async function saveSetValues(db: GymDB, input: SaveSetInput): Promise<SetRow | null> {
  const emptyVals = (input.peso === null || Number.isNaN(input.peso)) && (input.reps === null || Number.isNaN(input.reps));
  return db.transaction("rw", db.sessions, db.sets, async () => {
    const lado = input.lado ?? null;
    const session = emptyVals ? await findSession(db, input.fecha, input.day.id) : await ensureSession(db, input.userId, input.fecha, input.day);
    if (!session) return null;
    const sets = await db.sets.where("session_id").equals(session.id).toArray();
    const existing = sets.find(
      (s) => !s.deleted_at && s.exercise_id === input.exerciseId && s.orden === input.serie && (s.lado ?? null) === lado,
    );
    if (emptyVals) {
      if (existing) await db.sets.update(existing.id, { deleted_at: nowIso(), updated_at: nowIso(), _dirty: 1 });
      return null;
    }
    const peso = Math.min(1000, Math.max(0, input.peso ?? 0));
    const reps = Math.min(1000, Math.max(0, Math.round(input.reps ?? 0)));
    const base = {
      session_id: session.id,
      exercise_id: input.exerciseId,
      nombre_ejercicio_copia: input.exerciseName,
      orden_ejercicio: input.exercisePosition,
      orden: input.serie,
      peso,
      reps,
      lado,
      rpe: input.rpe ?? existing?.rpe ?? null,
    };
    let row: SetRow;
    if (existing) {
      row = { ...existing, ...base, ...stamp() };
    } else {
      row = { id: newId(), created_at: nowIso(), deleted_at: null, ...base, ...stamp() };
    }
    await db.sets.put(row);
    if (session.fecha === input.fecha) {
      await db.sessions.update(session.id, { fin: nowIso(), ...stamp() });
    }
    return row;
  });
}

export async function setsOfSession(db: GymDB, sessionId: string): Promise<SetRow[]> {
  const rows = await db.sets.where("session_id").equals(sessionId).toArray();
  return rows
    .filter((s) => !s.deleted_at)
    .sort((a, b) => a.orden_ejercicio - b.orden_ejercicio || a.orden - b.orden || (a.lado ?? "").localeCompare(b.lado ?? ""));
}

export async function updateSessionNotes(db: GymDB, sessionId: string, notas: string): Promise<void> {
  await db.sessions.update(sessionId, { notas: notas.slice(0, 2000) || null, ...stamp() });
}

export async function updateSessionDate(db: GymDB, sessionId: string, fecha: string): Promise<void> {
  await db.sessions.update(sessionId, { fecha, ...stamp() });
}

/** Borrado lógico de una sesión y sus series. */
export async function deleteSession(db: GymDB, sessionId: string): Promise<void> {
  const t = nowIso();
  await db.transaction("rw", db.sessions, db.sets, async () => {
    await db.sessions.update(sessionId, { deleted_at: t, updated_at: t, _dirty: 1 });
    const sets = await db.sets.where("session_id").equals(sessionId).toArray();
    for (const s of sets) if (!s.deleted_at) await db.sets.update(s.id, { deleted_at: t, updated_at: t, _dirty: 1 });
  });
}

export async function restoreSession(db: GymDB, sessionId: string): Promise<void> {
  const t = nowIso();
  await db.transaction("rw", db.sessions, db.sets, async () => {
    await db.sessions.update(sessionId, { deleted_at: null, updated_at: t, _dirty: 1 });
    const sets = await db.sets.where("session_id").equals(sessionId).toArray();
    for (const s of sets) if (s.deleted_at) await db.sets.update(s.id, { deleted_at: null, updated_at: t, _dirty: 1 });
  });
}

export async function listSessions(db: GymDB, from?: string, to?: string): Promise<SessionRow[]> {
  let rows: SessionRow[];
  if (from && to) rows = await db.sessions.where("fecha").between(from, to, true, true).toArray();
  else rows = await db.sessions.toArray();
  return rows.filter((s) => !s.deleted_at).sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.inicio ?? "").localeCompare(b.inicio ?? ""));
}

/* ------------------------------------------------- "Última vez" y progreso */

export interface PastPerformance {
  fecha: string;
  sessionId: string;
  sets: SetRow[];
}

/**
 * Series de la sesión anterior (estrictamente anterior a `fecha`, o de otra sesión ese día) con
 * este ejercicio. Alimenta el "última vez: peso × reps" junto a cada campo.
 */
export async function lastPerformance(db: GymDB, exerciseId: string, fecha: string, excludeSessionId?: string): Promise<PastPerformance | null> {
  const sets = (await db.sets.where("exercise_id").equals(exerciseId).toArray()).filter((s) => !s.deleted_at && s.reps > 0);
  if (!sets.length) return null;
  const ids = new Set(sets.map((s) => s.session_id));
  const sessions = (await db.sessions.toArray()).filter((s) => ids.has(s.id) && !s.deleted_at);
  const eligible = sessions
    .filter((s) => s.id !== excludeSessionId && s.fecha <= fecha)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.inicio ?? "").localeCompare(a.inicio ?? ""));
  const pick = eligible[0];
  if (!pick) return null;
  return {
    fecha: pick.fecha,
    sessionId: pick.id,
    sets: sets.filter((s) => s.session_id === pick.id).sort((a, b) => a.orden - b.orden || (a.lado ?? "").localeCompare(b.lado ?? "")),
  };
}

export interface ExerciseHistoryEntry {
  fecha: string;
  sessionId: string;
  sets: SetRow[];
}

/** Todo el historial de un ejercicio, de más antiguo a más reciente, agrupado por sesión. */
export async function exerciseHistory(db: GymDB, exerciseId: string): Promise<ExerciseHistoryEntry[]> {
  const sets = (await db.sets.where("exercise_id").equals(exerciseId).toArray()).filter((s) => !s.deleted_at);
  if (!sets.length) return [];
  const ids = new Set(sets.map((s) => s.session_id));
  const sessions = (await db.sessions.toArray()).filter((s) => ids.has(s.id) && !s.deleted_at);
  return sessions
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.inicio ?? "").localeCompare(b.inicio ?? ""))
    .map((s) => ({ fecha: s.fecha, sessionId: s.id, sets: sets.filter((x) => x.session_id === s.id) }));
}

/**
 * Índice de historial por ejercicio en 2 lecturas (todas las series y todas las sesiones) en vez de
 * una consulta por ejercicio: en iOS cada petición a IndexedDB cuesta, así que se lee de golpe y se
 * agrupa en memoria.
 */
export type HistoryIndex = Map<string, ExerciseHistoryEntry[]>;

export async function loadHistoryIndex(db: GymDB): Promise<HistoryIndex> {
  const [allSets, allSessions] = await Promise.all([db.sets.toArray(), db.sessions.toArray()]);
  const sessions = new Map(allSessions.filter((s) => !s.deleted_at).map((s) => [s.id, s]));
  const byEx = new Map<string, Map<string, SetRow[]>>();
  for (const s of allSets) {
    if (s.deleted_at || !s.exercise_id || !sessions.has(s.session_id)) continue;
    const m = byEx.get(s.exercise_id) ?? byEx.set(s.exercise_id, new Map()).get(s.exercise_id)!;
    (m.get(s.session_id) ?? m.set(s.session_id, []).get(s.session_id)!).push(s);
  }
  const out: HistoryIndex = new Map();
  for (const [ex, m] of byEx) {
    out.set(
      ex,
      [...m.entries()]
        .map(([sid, sets]) => ({ fecha: sessions.get(sid)!.fecha, sessionId: sid, sets: sets.sort((a, b) => a.orden - b.orden || (a.lado ?? "").localeCompare(b.lado ?? "")), inicio: sessions.get(sid)!.inicio ?? "" }))
        .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.inicio.localeCompare(b.inicio))
        .map(({ fecha, sessionId, sets }) => ({ fecha, sessionId, sets })),
    );
  }
  return out;
}

/** Última sesión anterior (≤ fecha, distinta de la actual) con series de este ejercicio, desde el índice. */
export function lastFromIndex(entries: ExerciseHistoryEntry[] | undefined, fecha: string, excludeSessionId?: string): PastPerformance | null {
  if (!entries) return null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.sessionId === excludeSessionId || e.fecha > fecha) continue;
    const sets = e.sets.filter((s) => s.reps > 0);
    if (sets.length) return { fecha: e.fecha, sessionId: e.sessionId, sets };
  }
  return null;
}

export async function exercisesMap(db: GymDB): Promise<Map<string, ExerciseRow>> {
  return new Map((await db.exercises.toArray()).map((e) => [e.id, e]));
}

/* ---------------------------------------------------------------- Peso corporal */

export const bodyWeightId = (userId: string, fecha: string) => idFromSlug(`bw:${userId}:${fecha}`);

export async function upsertBodyWeight(db: GymDB, userId: string, fecha: string, peso: number): Promise<BodyWeightRow> {
  const id = bodyWeightId(userId, fecha);
  const prev = await db.body_weights.get(id);
  const row: BodyWeightRow = {
    id,
    user_id: userId,
    fecha,
    peso: Math.round(peso * 100) / 100,
    created_at: prev?.created_at ?? nowIso(),
    deleted_at: null,
    ...stamp(),
  };
  await db.body_weights.put(row);
  return row;
}

export async function deleteBodyWeight(db: GymDB, id: string): Promise<void> {
  const t = nowIso();
  await db.body_weights.update(id, { deleted_at: t, updated_at: t, _dirty: 1 });
}

export async function listBodyWeights(db: GymDB): Promise<BodyWeightRow[]> {
  const rows = await db.body_weights.toArray();
  return rows.filter((r) => !r.deleted_at).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/* ---------------------------------------------------------------- Perfil */

export async function updateProfileLocal(db: GymDB, id: string, patch: Partial<{ nombre: string; idioma: "es" | "en"; tema: "system" | "light" | "dark"; avatar_path: string | null }>): Promise<void> {
  await db.profile.update(id, { ...patch, updated_at: nowIso(), _dirty: 1 });
}
