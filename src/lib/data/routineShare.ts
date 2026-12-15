import { EQUIPMENT, MUSCLE_GROUPS, type Equipment, type MuscleGroup } from "../domain/catalog.ts";
import type { GymDB } from "./db.ts";
import {
  activateRoutine,
  addDay,
  addExerciseToDay,
  createCustomExercise,
  createRoutine,
  exerciseName,
  getActiveRoutine,
  listDayExercises,
  listDays,
  updateDayExercise,
} from "./repo.ts";

/**
 * Rutina enviada a un amigo: copia autocontenida. Los ejercicios del catálogo viajan por id (es el
 * mismo para todos); los propios viajan con nombre y datos para recrearlos en la cuenta del amigo.
 */
export interface SharedExercise {
  exercise_id: string;
  /** true = ejercicio propio del que envía (hay que recrearlo) */
  propio: boolean;
  nombre: string;
  grupo: MuscleGroup;
  unilateral: boolean;
  equipo: Equipment | null;
  tiempo: boolean;
  series_objetivo: number;
  reps_min: number;
  reps_max: number;
  notas: string | null;
  descanso_seg: number | null;
  superserie: number | null;
  equipo_rutina: Equipment | null;
  segundos_objetivo: number | null;
}
export interface SharedRoutine {
  v: 1;
  dias: { nombre: string; color: string; ejercicios: SharedExercise[] }[];
}

const MAX_DAYS = 14;
const MAX_EX = 30;

export async function buildSharedRoutine(db: GymDB, routineId: string, locale: string): Promise<SharedRoutine> {
  const exs = new Map((await db.exercises.toArray()).map((e) => [e.id, e]));
  const dias: SharedRoutine["dias"] = [];
  for (const d of (await listDays(db, routineId)).slice(0, MAX_DAYS)) {
    const ejercicios: SharedExercise[] = [];
    for (const r of (await listDayExercises(db, d.id)).slice(0, MAX_EX)) {
      const ex = exs.get(r.exercise_id);
      if (!ex || ex.deleted_at) continue;
      ejercicios.push({
        exercise_id: ex.id,
        propio: ex.owner_id !== null,
        nombre: exerciseName(ex, locale).slice(0, 80),
        grupo: ex.grupo_muscular,
        unilateral: ex.unilateral,
        equipo: ex.equipo ?? null,
        tiempo: ex.medida === "tiempo",
        series_objetivo: r.series_objetivo,
        reps_min: r.reps_min,
        reps_max: r.reps_max,
        notas: r.notas ? r.notas.slice(0, 300) : null,
        descanso_seg: r.descanso_seg ?? null,
        superserie: r.superserie ?? null,
        equipo_rutina: r.equipo ?? null,
        segundos_objetivo: r.segundos_objetivo ?? null,
      });
    }
    dias.push({ nombre: d.nombre, color: d.color, ejercicios });
  }
  return { v: 1, dias };
}

/** Valida lo recibido (viene de otra persona): descarta lo que no encaja en vez de fallar. */
export function parseSharedRoutine(raw: unknown): SharedRoutine | null {
  if (!raw || typeof raw !== "object" || (raw as { v?: unknown }).v !== 1 || !Array.isArray((raw as { dias?: unknown }).dias)) return null;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const int = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null);
  const eq = (v: unknown) => (typeof v === "string" && (EQUIPMENT as readonly string[]).includes(v) ? (v as Equipment) : null);
  const dias: SharedRoutine["dias"] = [];
  for (const d of ((raw as { dias: unknown[] }).dias).slice(0, MAX_DAYS)) {
    if (!d || typeof d !== "object") continue;
    const dd = d as Record<string, unknown>;
    const ejercicios: SharedExercise[] = [];
    for (const e of (Array.isArray(dd.ejercicios) ? dd.ejercicios : []).slice(0, MAX_EX)) {
      if (!e || typeof e !== "object") continue;
      const x = e as Record<string, unknown>;
      const id = str(x.exercise_id, 40);
      const nombre = str(x.nombre, 80);
      if (!id || !nombre) continue;
      ejercicios.push({
        exercise_id: id,
        propio: x.propio === true,
        nombre,
        grupo: (MUSCLE_GROUPS as string[]).includes(x.grupo as string) ? (x.grupo as MuscleGroup) : "other",
        unilateral: x.unilateral === true,
        equipo: eq(x.equipo),
        tiempo: x.tiempo === true,
        series_objetivo: int(x.series_objetivo, 1, 20) ?? 3,
        reps_min: int(x.reps_min, 1, 100) ?? 8,
        reps_max: int(x.reps_max, 1, 100) ?? 12,
        notas: str(x.notas, 300),
        descanso_seg: int(x.descanso_seg, 15, 900),
        superserie: int(x.superserie, 1, 9),
        equipo_rutina: eq(x.equipo_rutina),
        segundos_objetivo: int(x.segundos_objetivo, 5, 3600),
      });
    }
    dias.push({ nombre: str(dd.nombre, 80) ?? "Día", color: str(dd.color, 20) ?? "blue", ejercicios });
  }
  return dias.length ? { v: 1, dias } : null;
}

/**
 * Crea la rutina recibida como una rutina más (no cambia cuál está activa). Ejercicios del catálogo:
 * mismo id; propios del otro: se reutiliza uno tuyo con el mismo nombre o se crea.
 */
export async function importSharedRoutine(db: GymDB, userId: string, nombre: string, data: SharedRoutine, locale: string): Promise<string> {
  const prevActive = await getActiveRoutine(db);
  const routine = await createRoutine(db, userId, nombre);
  const all = await db.exercises.toArray();
  const byId = new Map(all.map((e) => [e.id, e]));
  const mineByName = new Map(
    all.filter((e) => e.owner_id === userId && !e.deleted_at).map((e) => [exerciseName(e, locale).toLowerCase(), e.id]),
  );
  for (const d of data.dias) {
    const day = await addDay(db, routine.id, d.nombre, d.color);
    for (const e of d.ejercicios) {
      let exId: string | undefined;
      const known = byId.get(e.exercise_id);
      if (!e.propio && known && known.owner_id === null) exId = known.id;
      else exId = mineByName.get(e.nombre.toLowerCase());
      if (!exId) {
        const created = await createCustomExercise(db, userId, {
          nombre: e.nombre,
          grupo: e.grupo,
          unilateral: e.unilateral,
          locale,
          equipo: e.equipo ?? undefined,
          medida: e.tiempo ? "tiempo" : "reps",
        });
        exId = created.id;
        mineByName.set(e.nombre.toLowerCase(), exId);
      }
      const row = await addExerciseToDay(db, day.id, exId, { series: e.series_objetivo, repsMin: e.reps_min, repsMax: e.reps_max });
      await updateDayExercise(db, row.id, {
        notas: e.notas,
        descanso_seg: e.descanso_seg,
        superserie: e.superserie,
        equipo: e.equipo_rutina,
        segundos_objetivo: e.segundos_objetivo,
      });
    }
  }
  if (prevActive) await activateRoutine(db, prevActive.id);
  return routine.id;
}
