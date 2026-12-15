import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { catalogId } from "@/lib/domain/catalog";
import { openDb } from "@/lib/data/db";
import { reconcileActivity } from "@/lib/data/activity";
import {
  addDay, addExerciseToDay, createCustomExercise, createRoutine, deleteSession, ensureCatalog, getActiveRoutine, listDayExercises, listDays,
  listRoutines, saveSetValues, updateDayExercise,
} from "@/lib/data/repo";
import { buildSharedRoutine, importSharedRoutine, parseSharedRoutine } from "@/lib/data/routineShare";
import { inviteLink, normalizeCode, prettyCode } from "@/lib/social";

describe("códigos de amigo", () => {
  it("normaliza lo que se escribe o pega", () => {
    expect(normalizeCode(" abcde-12345 ")).toBe("ABCDE12345");
    expect(normalizeCode("ABCDE 12345 extra")).toBe("ABCDE12345");
    expect(prettyCode("ABCDE12345")).toBe("ABCDE 12345");
    expect(inviteLink("https://x.app", "ABCDE12345")).toBe("https://x.app/friends?code=ABCDE12345");
  });
});

describe("resumen de entrenos para los amigos", () => {
  const day = { id: null, nombre: "Pierna", color: "blue" };
  const base = { userId: "u", day, exercisePosition: 0, lado: null as null };

  it("publica los entrenos terminados, con récords, y se actualiza o borra con la sesión", async () => {
    const db = openDb("u-activity");
    await ensureCatalog(db);
    const squat = { ...base, exerciseId: catalogId("squat"), exerciseName: "Sentadilla" };
    await saveSetValues(db, { ...squat, fecha: "2026-12-10", serie: 1, peso: 80, reps: 5 });
    await saveSetValues(db, { ...squat, fecha: "2026-12-14", serie: 1, peso: 100, reps: 5 });
    await saveSetValues(db, { ...squat, fecha: "2026-12-14", serie: 2, peso: 90, reps: 8 });
    // el de hoy, en curso, también se publica
    await saveSetValues(db, { ...squat, fecha: "2026-12-15", serie: 1, peso: 60, reps: 10 });
    // una fecha futura no
    await saveSetValues(db, { ...squat, fecha: "2026-12-20", serie: 1, peso: 60, reps: 10 });

    expect(await reconcileActivity(db, "u", "2026-12-15", "es", "es-ES")).toBe(3);
    const rows = (await db.activity.toArray()).sort((a, b) => a.fecha.localeCompare(b.fecha));
    expect(rows.map((r) => r.fecha)).toEqual(["2026-12-10", "2026-12-14", "2026-12-15"]);
    expect(rows[1]).toMatchObject({ titulo: "Pierna", series: 2, volumen: 100 * 5 + 90 * 8, records: 1, _dirty: 1, user_id: "u" });
    expect(rows[1].detalle).toEqual([{ n: "Sentadilla", s: "100 × 5", c: 2 }]);

    // sin cambios: no reescribe nada
    expect(await reconcileActivity(db, "u", "2026-12-15", "es", "es-ES")).toBe(0);

    // editar una serie actualiza el resumen
    await saveSetValues(db, { ...squat, fecha: "2026-12-14", serie: 2, peso: 95, reps: 8 });
    expect(await reconcileActivity(db, "u", "2026-12-15", "es", "es-ES")).toBe(1);
    expect((await db.activity.get(rows[1].id))!.volumen).toBe(100 * 5 + 95 * 8);

    // una serie más hoy actualiza el de hoy
    await saveSetValues(db, { ...squat, fecha: "2026-12-15", serie: 2, peso: 60, reps: 10 });
    expect(await reconcileActivity(db, "u", "2026-12-15", "es", "es-ES")).toBe(1);
    expect((await db.activity.get(rows[2].id))!.series).toBe(2);

    // borrar la sesión borra (lógicamente) su resumen
    // (y el del 14 deja de contar como récord: ya no hay un entreno anterior que superar)
    await deleteSession(db, rows[0].id);
    expect(await reconcileActivity(db, "u", "2026-12-15", "es", "es-ES")).toBe(2);
    expect((await db.activity.get(rows[0].id))!.deleted_at).not.toBeNull();
  });

  it("series por tiempo: sin volumen y con segundos en el detalle", async () => {
    const db = openDb("u-activity-timed");
    await ensureCatalog(db);
    await saveSetValues(db, { ...base, exerciseId: catalogId("plank"), exerciseName: "Plancha", fecha: "2026-12-14", serie: 1, peso: 0, reps: 1, segundos: 60 });
    await reconcileActivity(db, "u", "2026-12-15", "es", "es-ES");
    const [a] = await db.activity.toArray();
    expect(a).toMatchObject({ volumen: 0, series: 1 });
    expect(a.detalle![0].s).toBe("60 s");
  });
});

describe("enviar rutinas a un amigo", () => {
  it("ida y vuelta: catálogo por id, ejercicios propios recreados, sin cambiar la rutina activa", async () => {
    const a = openDb("u-share-a");
    await ensureCatalog(a);
    const r = await createRoutine(a, "ana", "Torso/Pierna");
    const d = await addDay(a, r.id, "Torso", "red");
    const bench = await addExerciseToDay(a, d.id, catalogId("bench-press"), { series: 4, repsMin: 6, repsMax: 8 });
    await updateDayExercise(a, bench.id, { descanso_seg: 180, superserie: 1 });
    const mine = await createCustomExercise(a, "ana", { nombre: "Remo raro", grupo: "back", unilateral: true, locale: "es", equipo: "polea" });
    await addExerciseToDay(a, d.id, mine.id);
    const payload = JSON.parse(JSON.stringify(await buildSharedRoutine(a, r.id, "es")));

    const b = openDb("u-share-b");
    await ensureCatalog(b);
    const own = await createRoutine(b, "ben", "La mía");
    const parsed = parseSharedRoutine(payload)!;
    const newId = await importSharedRoutine(b, "ben", "Torso/Pierna", parsed, "es");

    expect((await getActiveRoutine(b))!.id).toBe(own.id);
    expect((await listRoutines(b)).map((x) => x.nombre).sort()).toEqual(["La mía", "Torso/Pierna"]);
    const [day] = await listDays(b, newId);
    expect(day).toMatchObject({ nombre: "Torso", color: "red" });
    const exs = await listDayExercises(b, day.id);
    expect(exs[0]).toMatchObject({ exercise_id: catalogId("bench-press"), series_objetivo: 4, reps_min: 6, reps_max: 8, descanso_seg: 180, superserie: 1 });
    const copy = await b.exercises.get(exs[1].exercise_id);
    expect(copy).toMatchObject({ owner_id: "ben", nombre_es: "Remo raro", grupo_muscular: "back", unilateral: true, equipo: "polea" });
    expect(copy!.id).not.toBe(mine.id);

    // Importar otra vez reutiliza el ejercicio propio con el mismo nombre
    await importSharedRoutine(b, "ben", "Otra", parsed, "es");
    expect((await b.exercises.toArray()).filter((e) => e.owner_id === "ben")).toHaveLength(1);
  });

  it("descarta datos raros en vez de fallar", () => {
    expect(parseSharedRoutine(null)).toBeNull();
    expect(parseSharedRoutine({ v: 2, dias: [] })).toBeNull();
    const p = parseSharedRoutine({
      v: 1,
      dias: [{ nombre: "X".repeat(200), color: 5, ejercicios: [{ exercise_id: "a", nombre: "Y", grupo: "hack", series_objetivo: 999, equipo: "nave" }, { nope: true }] }],
    })!;
    expect(p.dias[0].nombre).toHaveLength(80);
    expect(p.dias[0].color).toBe("blue");
    expect(p.dias[0].ejercicios).toHaveLength(1);
    expect(p.dias[0].ejercicios[0]).toMatchObject({ grupo: "other", series_objetivo: 20, equipo: null });
  });
});
