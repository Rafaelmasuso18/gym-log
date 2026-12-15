import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { CATALOG, globalExercises } from "@/lib/domain/catalog";
import { heatLevel, heatmap, streak } from "@/lib/domain/consistency";
import { exerciseBest, goalAchieved, goalProgress } from "@/lib/domain/goals";
import { DEFAULT_PLATES, platesFor, usesPlates } from "@/lib/domain/plates";
import { isStalled, recordTimeline, sessionMetrics } from "@/lib/domain/progress";
import { buildWeeklySummary, needsDeload } from "@/lib/domain/summary";
import { detectRecords, totalVolume } from "@/lib/domain/training";
import { openDb } from "@/lib/data/db";
import { checkGoals } from "@/lib/data/goals";
import {
  activateRoutine, createGoal, createRoutine, deleteRoutine, duplicateRoutine, ensureCatalog, getActiveRoutine, listDayExercises, listDays,
  listRoutines, saveSetValues, addDay, addExerciseToDay, updateDayExercise,
} from "@/lib/data/repo";
import { catalogId } from "@/lib/domain/catalog";
import { workoutRows } from "@/lib/export";
import { parseImport } from "@/lib/import";

describe("calculadora de discos", () => {
  it("barra de 20: 100 kg = 25 + 15 por lado", () => {
    expect(platesFor(100, "barra", DEFAULT_PLATES)).toMatchObject({ perSide: [25, 15], loaded: 100, remainder: 0, base: 20 });
  });
  it("decimales: 62,5 kg = 20 + 1,25 por lado", () => {
    expect(platesFor(62.5, "barra", DEFAULT_PLATES).perSide).toEqual([20, 1.25]);
  });
  it("si no sale exacto, dice cuánto falta", () => {
    const r = platesFor(61, "barra", DEFAULT_PLATES);
    expect(r.loaded).toBe(60);
    expect(r.remainder).toBe(1);
  });
  it("menos que la barra: sin discos", () => {
    expect(platesFor(15, "barra", DEFAULT_PLATES).perSide).toEqual([]);
  });
  it("máquina de discos: el peso apuntado son solo discos", () => {
    expect(platesFor(100, "maquina_discos", DEFAULT_PLATES)).toMatchObject({ perSide: [25, 25], base: 0 });
  });
  it("respeta los discos disponibles y el peso de la barra", () => {
    expect(platesFor(60, "barra", { bar: 15, plates: [10, 5] }).perSide).toEqual([10, 10]);
    expect(platesFor(60, "barra", { bar: 15, plates: [10, 5] }).remainder).toBe(5);
  });
  it("solo barra y máquina de discos usan la calculadora", () => {
    expect(usesPlates("barra")).toBe(true);
    expect(usesPlates("maquina_discos")).toBe(true);
    expect(usesPlates("mancuernas")).toBe(false);
    expect(usesPlates("polea")).toBe(false);
  });
  it("todo el catálogo tiene material y la plancha va por tiempo", () => {
    expect(CATALOG.every((e) => !!e.equipment)).toBe(true);
    const plank = globalExercises().find((e) => e.nombre_es === "Plancha")!;
    expect(plank.medida).toBe("tiempo");
    expect(globalExercises().find((e) => e.nombre_es === "Sentadilla")!.equipo).toBe("barra");
  });
});

describe("series por tiempo", () => {
  const plank = [
    { fecha: "2026-11-02", sets: [{ peso: 0, reps: 1, segundos: 40 }] },
    { fecha: "2026-11-09", sets: [{ peso: 0, reps: 1, segundos: 55 }, { peso: 0, reps: 1, segundos: 50 }] },
  ];
  it("no suman volumen ni 1RM", () => {
    expect(totalVolume([{ peso: 10, reps: 1, segundos: 60 }])).toBe(0);
    expect(sessionMetrics([{ peso: 10, reps: 1, segundos: 60 }])).toEqual({ peso: 10, volumen: 0, e1rm: 0, segundos: 60 });
  });
  it("récord cuando dura más que nunca", () => {
    expect(detectRecords([{ peso: 0, reps: 1, segundos: 40 }], { peso: 0, reps: 1, segundos: 45 })).toEqual(["segundos"]);
    expect(detectRecords([{ peso: 0, reps: 1, segundos: 40 }], { peso: 0, reps: 1, segundos: 30 })).toEqual([]);
  });
  it("la línea de récords usa segundos", () => {
    expect(recordTimeline(plank)).toEqual([{ fecha: "2026-11-09", kind: "segundos", value: 55, peso: 0, reps: 1 }]);
  });
  it("estancado por tiempo", () => {
    const e = ["01", "02", "03", "04"].map((d, i) => ({ fecha: `2026-11-${d}`, sets: [{ peso: 0, reps: 1, segundos: i === 0 ? 60 : 50 }] }));
    expect(isStalled(e)).toBe(true);
  });
});

describe("racha y mapa de calor", () => {
  // Semanas (lunes): 2026-11-23, 11-30, 12-07, 12-14
  const week = (monday: string, n: number) => Array.from({ length: n }, (_, i) => `${monday.slice(0, 8)}${String(+monday.slice(8) + i).padStart(2, "0")}`);
  it("cuenta semanas seguidas cumpliendo el plan", () => {
    const dates = [...week("2026-11-23", 5), ...week("2026-11-30", 5), ...week("2026-12-07", 5)];
    expect(streak(dates, 5, "2026-12-15")).toMatchObject({ current: 3, best: 3, thisWeek: 0, target: 5 });
  });
  it("la semana en curso no rompe la racha hasta que termina", () => {
    const dates = [...week("2026-11-30", 5), ...week("2026-12-07", 5), "2026-12-14"];
    expect(streak(dates, 5, "2026-12-15").current).toBe(2);
  });
  it("una semana floja corta la racha, pero se recuerda la mejor", () => {
    const dates = [...week("2026-11-16", 5), ...week("2026-11-23", 5), ...week("2026-11-30", 3), ...week("2026-12-07", 5)];
    expect(streak(dates, 5, "2026-12-13")).toMatchObject({ current: 1, best: 2 });
  });
  it("sin rutina basta con 1 entreno por semana", () => {
    expect(streak(["2026-12-01", "2026-12-08"], 0, "2026-12-10")).toMatchObject({ current: 2, target: 1 });
  });
  it("mapa de calor: 26 columnas de lunes a domingo, la última es la actual", () => {
    const g = heatmap(new Map([["2026-12-15", 20]]), "2026-12-15", 26);
    expect(g).toHaveLength(26);
    expect(g[25][0].fecha).toBe("2026-12-14");
    expect(g[25][1]).toMatchObject({ fecha: "2026-12-15", level: 3, future: false });
    expect(g[25][2].future).toBe(true);
    expect([0, 5, 12, 20, 30].map(heatLevel)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("objetivos", () => {
  it("de ejercicio: progreso desde el valor inicial", () => {
    const g = { tipo: "ejercicio" as const, metrica: "peso" as const, objetivo: 100, inicial: 80 };
    expect(goalProgress(g, 90)).toBe(50);
    expect(goalAchieved(g, 99)).toBe(false);
    expect(goalAchieved(g, 100)).toBe(true);
  });
  it("de peso corporal: bajar o subir según el punto de partida", () => {
    const bajar = { tipo: "peso_corporal" as const, metrica: "peso_corporal" as const, objetivo: 80, inicial: 85 };
    expect(goalProgress(bajar, 83)).toBe(40);
    expect(goalAchieved(bajar, 80.5)).toBe(false);
    expect(goalAchieved(bajar, 79.9)).toBe(true);
    const subir = { ...bajar, objetivo: 75, inicial: 70 };
    expect(goalAchieved(subir, 75.2)).toBe(true);
  });
  it("mejor marca por métrica (las series por tiempo no cuentan como peso)", () => {
    const sets = [{ peso: 60, reps: 8 }, { peso: 70, reps: 3 }, { peso: 20, reps: 1, segundos: 60 }];
    expect(exerciseBest(sets, "peso")).toBe(70);
    expect(exerciseBest(sets, "e1rm")).toBe(77);
    expect(exerciseBest(sets, "segundos")).toBe(60);
  });
});

describe("aviso de descarga", () => {
  it("regla: ≥3 estancados y un tercio de lo entrenado", () => {
    expect(needsDeload(3, 9)).toBe(true);
    expect(needsDeload(3, 10)).toBe(false);
    expect(needsDeload(2, 3)).toBe(false);
  });
  it("aparece en el resumen semanal", () => {
    const stalledHistory = (id: string) => ({
      exerciseId: id,
      name: id,
      entries: ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"].map((f, i) => ({ fecha: f, sets: [{ peso: i === 0 ? 100 : 90, reps: 5 }] })),
    });
    const data = buildWeeklySummary({
      weekStart: "2026-11-23",
      planned: 3,
      sessions: [{ fecha: "2026-11-23", sets: [{ exerciseId: "a", name: "a", group: "chest", peso: 90, reps: 5 }] }],
      previousSessions: [],
      histories: ["a", "b", "c"].map(stalledHistory),
      bodyWeights: [],
      today: "2026-11-30",
    });
    expect(data.estancados).toHaveLength(3);
    expect(data.valoracion.notas).toContain("deload");
  });
});

describe("datos: rutinas, series por tiempo, objetivos (IndexedDB)", () => {
  it("varias rutinas: solo una activa, duplicar y borrar sin tocar entrenos", async () => {
    const db = openDb("u-routines");
    await ensureCatalog(db);
    const a = await createRoutine(db, "u", "A");
    const day = await addDay(db, a.id, "Lunes · Pecho", "sky");
    const rde = await addExerciseToDay(db, day.id, catalogId("bench-press"));
    await updateDayExercise(db, rde.id, { descanso_seg: 180, superserie: 1, segundos_objetivo: 2 });
    expect(await db.routine_day_exercises.get(rde.id)).toMatchObject({ descanso_seg: 180, superserie: 1, segundos_objetivo: 5 });

    const b = await createRoutine(db, "u", "B");
    expect((await getActiveRoutine(db))!.id).toBe(b.id);
    expect((await listRoutines(db)).filter((r) => r.activa)).toHaveLength(1);

    const copy = await duplicateRoutine(db, a.id, "(copia)");
    expect(copy.activa).toBe(false);
    const copyDays = await listDays(db, copy.id);
    expect(copyDays).toHaveLength(1);
    expect((await listDayExercises(db, copyDays[0].id))[0]).toMatchObject({ descanso_seg: 180, superserie: 1 });

    await activateRoutine(db, a.id);
    await saveSetValues(db, { userId: "u", fecha: "2026-12-14", day: { id: day.id, nombre: day.nombre, color: "sky" }, exerciseId: catalogId("bench-press"), exerciseName: "Press", exercisePosition: 0, serie: 1, lado: null, peso: 60, reps: 8 });
    await deleteRoutine(db, a.id);
    expect((await getActiveRoutine(db))!.id).not.toBe(a.id);
    expect((await db.sessions.toArray()).filter((s) => !s.deleted_at)).toHaveLength(1);
    expect((await db.sets.toArray()).filter((s) => !s.deleted_at)).toHaveLength(1);
  });

  it("series por tiempo, RIR y exportación", async () => {
    const db = openDb("u-timed");
    const day = { id: null, nombre: null, color: null };
    const base = { userId: "u", fecha: "2026-12-14", day, exerciseId: catalogId("plank"), exerciseName: "Plancha", exercisePosition: 0, serie: 1, lado: null as null };
    const row = await saveSetValues(db, { ...base, peso: 0, reps: 1, segundos: 45 });
    expect(row).toMatchObject({ reps: 1, segundos: 45, rpe: null });
    // Cambiar el RIR no toca los segundos; quitarlo (null) lo borra
    expect(await saveSetValues(db, { ...base, peso: 0, reps: 1, rpe: 8 })).toMatchObject({ segundos: 45, rpe: 8 });
    expect(await saveSetValues(db, { ...base, peso: 0, reps: 1, rpe: null })).toMatchObject({ segundos: 45, rpe: null });
    const [r] = await workoutRows(db);
    expect(r).toMatchObject({ reps: 1, segundos: 45, volumen: 0 });
  });

  it("los objetivos se marcan solos al alcanzarse", async () => {
    const db = openDb("u-goals");
    const g = await createGoal(db, "u", { tipo: "ejercicio", exerciseId: catalogId("squat"), metrica: "peso", objetivo: 100, inicial: 80, fechaLimite: null });
    const day = { id: null, nombre: null, color: null };
    const base = { userId: "u", fecha: "2026-12-14", day, exerciseId: catalogId("squat"), exerciseName: "Sentadilla", exercisePosition: 0, lado: null as null };
    await saveSetValues(db, { ...base, serie: 1, peso: 95, reps: 5 });
    expect(await checkGoals(db, "2026-12-14", { exerciseId: catalogId("squat") })).toHaveLength(0);
    await saveSetValues(db, { ...base, serie: 2, peso: 100, reps: 2 });
    const done = await checkGoals(db, "2026-12-14", { exerciseId: catalogId("squat") });
    expect(done.map((x) => x.id)).toEqual([g.id]);
    expect((await db.goals.get(g.id))!.conseguido_en).toBe("2026-12-14");
    // No se vuelve a avisar
    expect(await checkGoals(db, "2026-12-15")).toHaveLength(0);
  });

  it("el catálogo local se actualiza con material y medida", async () => {
    const db = openDb("u-catalog");
    const id = catalogId("plank");
    await db.exercises.put({ id, nombre_es: "Plancha", nombre_en: "Plank", grupo_muscular: "abs", unilateral: false, owner_id: null, updated_at: "2026-01-01T00:00:00.000Z", deleted_at: null, _dirty: 0 });
    await ensureCatalog(db);
    expect(await db.exercises.get(id)).toMatchObject({ equipo: "peso_corporal", medida: "tiempo", _dirty: 0 });
  });
});

describe("importar series por tiempo", () => {
  it("columna segundos (sin reps)", () => {
    const p = parseImport([["fecha", "ejercicio", "segundos"], ["2026-12-14", "Plancha", "60"]], "u");
    expect(p.missing).toEqual([]);
    expect(p.sessions[0].sets[0]).toMatchObject({ reps: 1, segundos: 60 });
  });
});
