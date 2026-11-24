import { beforeEach, describe, expect, it } from "vitest";
import { GymDB } from "@/lib/data/db";
import {
  createRoutineFromTemplate,
  deleteDay,
  duplicateDay,
  ensureCatalog,
  exerciseHistory,
  findOngoingSession,
  findSession,
  lastPerformance,
  listDayExercises,
  listDays,
  listSessions,
  removeDayExercise,
  saveSetValues,
  setsOfSession,
  updateDay,
  updateDayExercise,
  addExerciseToDay,
  deleteSession,
  upsertBodyWeight,
  listBodyWeights,
  bodyWeightId,
  restoreSession,
} from "@/lib/data/repo";
import { INITIAL_TEMPLATE } from "@/lib/domain/templates";
import { catalogId } from "@/lib/domain/catalog";
import { suggestDay } from "@/lib/domain/training";

const USER = "user-1";
const MON = "2026-11-23";
const TUE = "2026-11-24";

let db: GymDB;
let n = 0;

async function setup() {
  db = new GymDB(`test-${++n}-${Math.random()}`);
  await ensureCatalog(db);
  const routine = await createRoutineFromTemplate(db, USER, INITIAL_TEMPLATE, "es");
  const days = await listDays(db, routine.id);
  return { routine, days };
}

async function logMonday(days: Awaited<ReturnType<typeof listDays>>) {
  const monday = days[0];
  const rdes = await listDayExercises(db, monday.id);
  const incline = rdes.find((r) => r.exercise_id === catalogId("incline-press"))!;
  const day = { id: monday.id, nombre: monday.nombre, color: monday.color };
  for (let s = 1; s <= 3; s++) {
    await saveSetValues(db, {
      userId: USER, fecha: MON, day, exerciseId: incline.exercise_id, exerciseName: "Press inclinado",
      exercisePosition: incline.orden, serie: s, lado: null, peso: 60 + s, reps: 8 - s + 1,
    });
  }
  return { monday, incline, day };
}

beforeEach(async () => {
  await setup().then(() => undefined);
});

describe("REGRESIÓN CRÍTICA: el historial nunca se vacía", () => {
  it("registrar el lunes, abrir el martes y comprobar que el lunes sigue completo", async () => {
    const { days } = await setup();
    const { monday } = await logMonday(days);

    // --- Martes: el día sugerido es el siguiente y no tiene sesión todavía
    const sessions = await listSessions(db);
    const suggested = suggestDay(days, sessions, TUE);
    expect(suggested).toBe(days[1].id);
    expect(await findSession(db, TUE, suggested)).toBeUndefined();

    // --- El lunes sigue intacto con TODOS sus datos
    const mon = await findSession(db, MON, monday.id);
    expect(mon).toBeDefined();
    expect(mon!.nombre_dia_copia).toBe(monday.nombre);
    const sets = await setsOfSession(db, mon!.id);
    expect(sets.map((s) => [s.orden, s.peso, s.reps])).toEqual([
      [1, 61, 8],
      [2, 62, 7],
      [3, 63, 6],
    ]);

    // --- Y el martes muestra "última vez" con los datos del press inclinado del lunes
    const last = await lastPerformance(db, catalogId("incline-press"), TUE);
    expect(last?.fecha).toBe(MON);
    expect(last?.sets.map((s) => s.peso)).toEqual([61, 62, 63]);
  });

  it("registrar el martes NO modifica ni sobrescribe el lunes", async () => {
    const { days } = await setup();
    const { monday } = await logMonday(days);
    const tuesday = days[1];
    const tueRde = (await listDayExercises(db, tuesday.id))[0];
    await saveSetValues(db, {
      userId: USER, fecha: TUE, day: { id: tuesday.id, nombre: tuesday.nombre, color: tuesday.color },
      exerciseId: tueRde.exercise_id, exerciseName: "Jalón", exercisePosition: 0, serie: 1, lado: null, peso: 50, reps: 8,
    });
    const mon = await findSession(db, MON, monday.id);
    expect((await setsOfSession(db, mon!.id)).length).toBe(3);
    expect((await listSessions(db)).length).toBe(2);
  });

  it("editar o borrar la rutina NO cambia las sesiones pasadas (copias de nombre)", async () => {
    const { days } = await setup();
    const { monday, incline } = await logMonday(days);
    const nombreOriginal = monday.nombre;

    await updateDay(db, monday.id, { nombre: "Push renombrado", color: "amber" });
    await removeDayExercise(db, incline.id);
    await updateDayExercise(db, (await listDayExercises(db, monday.id))[0].id, { series_objetivo: 5 });
    await deleteDay(db, monday.id);

    const mon = await findSession(db, MON, monday.id);
    expect(mon!.nombre_dia_copia).toBe(nombreOriginal);
    expect(mon!.color_dia_copia).toBe("rose");
    const sets = await setsOfSession(db, mon!.id);
    expect(sets).toHaveLength(3);
    expect(sets.every((s) => s.nombre_ejercicio_copia === "Press inclinado")).toBe(true);
    expect((await exerciseHistory(db, catalogId("incline-press"))).length).toBe(1);
  });

  it("volver a guardar un valor edita la serie (no la duplica)", async () => {
    const { days } = await setup();
    const { monday, incline, day } = await logMonday(days);
    await saveSetValues(db, {
      userId: USER, fecha: MON, day, exerciseId: incline.exercise_id, exerciseName: "Press inclinado",
      exercisePosition: incline.orden, serie: 2, lado: null, peso: 65, reps: 9,
    });
    const mon = await findSession(db, MON, monday.id);
    const sets = await setsOfSession(db, mon!.id);
    expect(sets).toHaveLength(3);
    expect(sets[1]).toMatchObject({ peso: 65, reps: 9 });
  });

  it("vaciar los campos borra la serie de forma lógica y se puede rehacer", async () => {
    const { days } = await setup();
    const { monday, incline, day } = await logMonday(days);
    await saveSetValues(db, {
      userId: USER, fecha: MON, day, exerciseId: incline.exercise_id, exerciseName: "x",
      exercisePosition: incline.orden, serie: 3, lado: null, peso: null, reps: null,
    });
    const mon = await findSession(db, MON, monday.id);
    expect(await setsOfSession(db, mon!.id)).toHaveLength(2);
    const raw = await db.sets.where("session_id").equals(mon!.id).toArray();
    expect(raw).toHaveLength(3); // la fila sigue ahí con deleted_at
    expect(raw.filter((r) => r.deleted_at)).toHaveLength(1);
  });

  it("una sesión borrada se puede restaurar con todas sus series", async () => {
    const { days } = await setup();
    const { monday } = await logMonday(days);
    const mon = (await findSession(db, MON, monday.id))!;
    await deleteSession(db, mon.id);
    expect(await findSession(db, MON, monday.id)).toBeUndefined();
    await restoreSession(db, mon.id);
    expect(await setsOfSession(db, mon.id)).toHaveLength(3);
  });

  it("se puede registrar un entreno con otra fecha (sesión pasada) sin tocar las demás", async () => {
    const { days } = await setup();
    await logMonday(days);
    const monday = days[0];
    const rde = (await listDayExercises(db, monday.id)).find((r) => r.exercise_id === catalogId("overhead-press"))!;
    await saveSetValues(db, {
      userId: USER, fecha: "2026-11-16", day: { id: monday.id, nombre: monday.nombre, color: monday.color },
      exerciseId: rde.exercise_id, exerciseName: "Press militar", exercisePosition: 1, serie: 1, lado: null, peso: 40, reps: 8,
    });
    expect((await listSessions(db)).map((s) => s.fecha)).toEqual(["2026-11-16", MON]);
    // "última vez" para el lunes 23 del press inclinado sigue siendo el suyo propio de otra fecha
    const last = await lastPerformance(db, catalogId("overhead-press"), MON);
    expect(last?.fecha).toBe("2026-11-16");
  });

  it("una sesión que cruza la medianoche se puede continuar y cuenta como la fecha de inicio", async () => {
    const { days } = await setup();
    await logMonday(days);
    // Son las 00:20 del martes; la última serie se guardó hace pocos minutos
    const ongoing = await findOngoingSession(db, TUE, new Date());
    // findOngoing compara con la hora real; forzamos la actividad reciente
    expect(ongoing === undefined || ongoing.fecha === MON).toBe(true);
    const mon = (await findSession(db, MON, days[0].id))!;
    await db.sessions.update(mon.id, { fin: new Date().toISOString() });
    const again = await findOngoingSession(db, TUE, new Date());
    expect(again?.id).toBe(mon.id);
    expect(again?.fecha).toBe(MON);
    // y hace 10 horas ya no
    await db.sessions.update(mon.id, { fin: new Date(Date.now() - 10 * 3_600_000).toISOString() });
    expect(await findOngoingSession(db, TUE, new Date())).toBeUndefined();
  });
});

describe("ejercicios unilaterales (por lado)", () => {
  it("guarda izquierda y derecha como series distintas de la misma serie", async () => {
    const { days } = await setup();
    const wed = days[2];
    const rde = (await listDayExercises(db, wed.id)).find((r) => r.exercise_id === catalogId("leg-extension"))!;
    const day = { id: wed.id, nombre: wed.nombre, color: wed.color };
    const common = { userId: USER, fecha: "2026-11-25", day, exerciseId: rde.exercise_id, exerciseName: "Extensión", exercisePosition: rde.orden, serie: 1 };
    await saveSetValues(db, { ...common, lado: "I", peso: 40, reps: 12 });
    await saveSetValues(db, { ...common, lado: "D", peso: 40, reps: 11 });
    const s = (await findSession(db, "2026-11-25", wed.id))!;
    const sets = await setsOfSession(db, s.id);
    expect(sets.map((x) => [x.lado, x.reps])).toEqual([["D", 11], ["I", 12]]);
  });
});

describe("editor de rutinas", () => {
  it("duplicar un día crea una copia independiente (Pierna miércoles / viernes)", async () => {
    const { days } = await setup();
    const wed = days[2];
    const copy = await duplicateDay(db, wed.id, "(copia)");
    const a = await listDayExercises(db, wed.id);
    const b = await listDayExercises(db, copy.id);
    expect(b).toHaveLength(a.length);
    expect(b.map((r) => r.id)).not.toEqual(a.map((r) => r.id));
    await updateDayExercise(db, b[0].id, { series_objetivo: 6 });
    expect((await listDayExercises(db, wed.id))[0].series_objetivo).toBe(a[0].series_objetivo);
  });

  it("mantiene reps_min <= reps_max", async () => {
    const { days } = await setup();
    const rde = (await listDayExercises(db, days[0].id))[0];
    await updateDayExercise(db, rde.id, { reps_min: 20 });
    const after = (await listDayExercises(db, days[0].id))[0];
    expect(after.reps_min).toBeLessThanOrEqual(after.reps_max);
  });

  it("añadir ejercicios los coloca al final", async () => {
    const { days } = await setup();
    const before = await listDayExercises(db, days[0].id);
    const added = await addExerciseToDay(db, days[0].id, catalogId("bench-press"));
    const after = await listDayExercises(db, days[0].id);
    expect(after).toHaveLength(before.length + 1);
    expect(after[after.length - 1].id).toBe(added.id);
  });
});

describe("peso corporal", () => {
  it("una medición por día (id determinista) y editable", async () => {
    await setup();
    await upsertBodyWeight(db, USER, TUE, 70.4);
    await upsertBodyWeight(db, USER, TUE, 70.1);
    const rows = await listBodyWeights(db);
    expect(rows).toHaveLength(1);
    expect(rows[0].peso).toBe(70.1);
    expect(rows[0].id).toBe(bodyWeightId(USER, TUE));
  });
});
