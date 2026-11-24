import { catalogId } from "../domain/catalog.ts";
import { addDays, nowIso, weekStart } from "../domain/dates.ts";
import { INITIAL_TEMPLATE } from "../domain/templates.ts";
import type { GymDB } from "./db.ts";
import { bodyWeightId, createRoutineFromTemplate, ensureCatalog, getActiveRoutine, listDayExercises, listDays } from "./repo.ts";
import { newId } from "../domain/ids.ts";
import type { BodyWeightRow, SessionRow, SetRow } from "./types.ts";
import { setMeta } from "./db.ts";

/** PRNG determinista (mulberry32) para que la demo sea siempre igual. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE: Record<string, number> = {
  "cable-lateral-raise": 8, "incline-press": 62, "overhead-press": 42, "chest-fly": 14, "triceps-rope-extension": 17, dips: 0, crunch: 0,
  "lat-pulldown": 62, "low-cable-row-bar": 60, "kelso-shrug": 30, "rear-delt-fly": 15, "cable-curl": 22, "bayesian-curl": 12,
  squat: 90, "romanian-deadlift": 80, "leg-extension": 35, "seated-leg-curl": 45, "hip-abduction": 55, "standing-calf-raise": 70,
  "neutral-grip-cable-row": 55, "close-grip-pulldown": 58, "hammer-curl": 16,
};

/** Datos de demostración: 8 semanas de entrenos con progresión + peso corporal. */
export async function seedDemo(db: GymDB, userId: string, today: string, locale = "es", weeks = 8): Promise<void> {
  await ensureCatalog(db);
  let routine = await getActiveRoutine(db);
  if (!routine) routine = await createRoutineFromTemplate(db, userId, INITIAL_TEMPLATE, locale);
  const days = await listDays(db, routine.id);
  const rand = rng(42);
  const thisWeek = weekStart(today);
  const nameBySlug = new Map(INITIAL_TEMPLATE.dias.flatMap((d) => d.ejercicios.map((e) => [catalogId(e.slug), e.slug] as const)));

  const rdesByDay = new Map<string, Awaited<ReturnType<typeof listDayExercises>>>();
  for (const d of days) rdesByDay.set(d.id, await listDayExercises(db, d.id));
  const sessionsRows: SessionRow[] = [];
  const setRows: SetRow[] = [];
  const iso = (fecha: string, hh: number) => new Date(`${fecha}T${String(hh).padStart(2, "0")}:00:00`).toISOString();
  for (let w = weeks; w >= 0; w--) {
    const monday = addDays(thisWeek, -7 * w);
    for (let di = 0; di < days.length; di++) {
      const fecha = addDays(monday, di);
      if (fecha >= today) continue;
      if (w > 0 && rand() < 0.1) continue; // algún día suelto sin entrenar (la semana en curso siempre completa)
      const day = days[di];
      const rdes = rdesByDay.get(day.id) ?? [];
      const sid = newId();
      sessionsRows.push({
        id: sid, user_id: userId, routine_day_id: day.id, nombre_dia_copia: day.nombre, color_dia_copia: day.color, fecha,
        inicio: iso(fecha, 18), fin: iso(fecha, 19), notas: null, created_at: nowIso(), updated_at: nowIso(), deleted_at: null, _dirty: 1,
      });
      for (const rde of rdes) {
        const slug = nameBySlug.get(rde.exercise_id) ?? "";
        const base = BASE[slug] ?? 20;
        const prog = base * (1 + (weeks - w) * 0.012);
        const peso = base === 0 ? 0 : Math.round(prog / 2.5) * 2.5 || 2.5;
        for (let s = 1; s <= rde.series_objetivo; s++) {
          const reps = Math.max(1, Math.min(rde.reps_max + 1, rde.reps_min + Math.floor(rand() * (rde.reps_max - rde.reps_min + 2)) - (s > 2 ? 1 : 0)));
          const lados = slug === "leg-extension" || slug === "triceps-rope-extension" ? (["I", "D"] as const) : ([null] as const);
          for (const lado of lados) {
            setRows.push({
              id: newId(), session_id: sid, exercise_id: rde.exercise_id, nombre_ejercicio_copia: slug.replace(/-/g, " "),
              orden_ejercicio: rde.orden, orden: s, peso, reps, lado, rpe: null, created_at: nowIso(), updated_at: nowIso(), deleted_at: null, _dirty: 1,
            });
          }
        }
      }
    }
  }
  await db.sessions.bulkPut(sessionsRows);
  for (let i = 0; i < setRows.length; i += 200) await db.sets.bulkPut(setRows.slice(i, i + 200));
  const bwRows: BodyWeightRow[] = [];
  for (let i = weeks * 7; i >= 1; i--) {
    const fecha = addDays(today, -i);
    const trend = 73 - ((weeks * 7 - i) / (weeks * 7)) * 2.6;
    bwRows.push({ id: bodyWeightId(userId, fecha), user_id: userId, fecha, peso: Math.round((trend + (rand() - 0.5) * 0.8) * 10) / 10, created_at: nowIso(), updated_at: nowIso(), deleted_at: null, _dirty: 1 });
  }
  await db.body_weights.bulkPut(bwRows);
  await setMeta(db, "demoSeeded", nowIso());
  await setMeta(db, "onboarded", true);
}
