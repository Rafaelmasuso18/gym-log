import { describe, expect, it } from "vitest";
import { parseDecimal, toInputString, formatWeight } from "@/lib/domain/numbers";
import { addDays, addMonths, dateStr, diffDays, isDateStr, sessionDateFromStart, weekStart, weekdayIndex, daysInMonth } from "@/lib/domain/dates";
import { bestsOf, detectRecords, doubleProgression, estimate1RM, suggestDay, totalVolume, weekdayOfName, weightIncrement } from "@/lib/domain/training";
import { movingAverage, weeklyTrend } from "@/lib/domain/movingAverage";
import { CATALOG, catalogId, exercisesSeedSql, globalExercises } from "@/lib/domain/catalog";
import { idFromSlug, newId, UUID_RE } from "@/lib/domain/ids";
import { INITIAL_TEMPLATE, templateExerciseIds } from "@/lib/domain/templates";
import { buildWeeklySummary } from "@/lib/domain/summary";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

describe("parseDecimal (coma y punto)", () => {
  it.each([
    ["62,5", 62.5],
    ["62.5", 62.5],
    [" 62,5 kg", 62.5],
    ["100", 100],
    ["0,25", 0.25],
    ["1.234,5", 1234.5],
    ["1,234.5", 1234.5],
    ["1.234.567", 1234567],
    ["-3,5", -3.5],
  ])("%s → %s", (input, out) => {
    expect(parseDecimal(input)).toBe(out);
  });
  it.each(["", "  ", "abc", "6,5,5x", "--1", "kg"])("rechaza %j", (input) => {
    expect(parseDecimal(input)).toBeNull();
  });
  it("formatea con la coma o el punto según el idioma", () => {
    expect(toInputString(62.5, "es")).toBe("62,5");
    expect(toInputString(62.5, "en")).toBe("62.5");
    expect(formatWeight(62.5, "es-ES")).toBe("62,5");
    expect(formatWeight(62.5, "en-US")).toBe("62.5");
    expect(formatWeight(null, "es")).toBe("–");
  });
});

describe("fechas", () => {
  it("dateStr usa la fecha LOCAL, no la UTC", () => {
    expect(dateStr(new Date(2026, 10, 24, 23, 59))).toBe("2026-11-24");
    expect(dateStr(new Date(2026, 10, 24, 0, 1))).toBe("2026-11-24");
  });
  it("suma días y meses con cambios de mes/año", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addMonths("2026-11-24", 2)).toBe("2027-01-01");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-01");
    expect(daysInMonth("2028-02-10")).toBe(29);
    expect(diffDays("2026-11-24", "2026-11-17")).toBe(7);
  });
  it("la semana empieza en lunes", () => {
    expect(weekdayIndex("2026-11-23")).toBe(0); // lunes
    expect(weekdayIndex("2026-11-29")).toBe(6); // domingo
    expect(weekStart("2026-11-26")).toBe("2026-11-23");
    expect(weekStart("2026-11-29")).toBe("2026-11-23");
  });
  it("valida fechas", () => {
    expect(isDateStr("2026-02-29")).toBe(false);
    expect(isDateStr("2028-02-29")).toBe(true);
    expect(isDateStr("2026-1-1")).toBe(false);
  });
  it("una sesión que cruza la medianoche se asigna a la fecha de inicio", () => {
    const start = new Date(2026, 10, 23, 23, 40);
    expect(sessionDateFromStart(start)).toBe("2026-11-23");
  });
});

describe("1RM, volumen y doble progresión", () => {
  it("1RM de Epley y límite de fiabilidad", () => {
    expect(estimate1RM(100, 1)).toBe(100);
    expect(estimate1RM(100, 5)).toBe(116.7);
    expect(estimate1RM(100, 30)).toBeNull();
    expect(estimate1RM(0, 5)).toBeNull();
  });
  it("volumen total", () => {
    expect(totalVolume([{ peso: 80, reps: 8 }, { peso: 80, reps: 7 }])).toBe(1200);
  });
  it("incremento según carga", () => {
    expect(weightIncrement(5)).toBe(0.5);
    expect(weightIncrement(15)).toBe(1);
    expect(weightIncrement(80)).toBe(2.5);
  });
  it("sugiere subir peso cuando TODAS las series llegan al tope del rango", () => {
    const sets = [
      { peso: 60, reps: 8 },
      { peso: 60, reps: 8 },
      { peso: 60, reps: 8 },
    ];
    expect(doubleProgression({ lastSets: sets, seriesObjetivo: 3, repsMin: 6, repsMax: 8 })).toEqual({ kind: "increase", from: 60, peso: 62.5 });
  });
  it("no sube si una serie se queda por debajo del tope", () => {
    const sets = [
      { peso: 60, reps: 8 },
      { peso: 60, reps: 8 },
      { peso: 60, reps: 7 },
    ];
    expect(doubleProgression({ lastSets: sets, seriesObjetivo: 3, repsMin: 6, repsMax: 8 })).toEqual({ kind: "keep", peso: 60 });
  });
  it("no sube si faltan series", () => {
    const sets = [{ peso: 60, reps: 8 }, { peso: 60, reps: 8 }];
    expect(doubleProgression({ lastSets: sets, seriesObjetivo: 3, repsMin: 6, repsMax: 8 }).kind).toBe("keep");
  });
  it("unilateral exige series en ambos lados", () => {
    const one = Array.from({ length: 2 }, () => ({ peso: 40, reps: 12 }));
    expect(doubleProgression({ lastSets: one, seriesObjetivo: 2, repsMin: 10, repsMax: 12, unilateral: true }).kind).toBe("keep");
    const both = Array.from({ length: 4 }, () => ({ peso: 40, reps: 12 }));
    expect(doubleProgression({ lastSets: both, seriesObjetivo: 2, repsMin: 10, repsMax: 12, unilateral: true }).kind).toBe("increase");
  });
  it("sin historial no hay consejo", () => {
    expect(doubleProgression({ lastSets: [], seriesObjetivo: 3, repsMin: 6, repsMax: 8 })).toEqual({ kind: "none" });
  });
});

describe("récords personales", () => {
  const prev = [
    { peso: 60, reps: 8 },
    { peso: 60, reps: 7 },
  ];
  it("la primera vez no cuenta como récord", () => {
    expect(detectRecords([], { peso: 100, reps: 5 })).toEqual([]);
  });
  it("detecta récord de peso y de 1RM", () => {
    expect(detectRecords(prev, { peso: 65, reps: 6 })).toEqual(["peso", "e1rm"]);
  });
  it("detecta mejora de 1RM sin subir peso (más repeticiones)", () => {
    expect(detectRecords(prev, { peso: 60, reps: 10 })).toEqual(["e1rm", "volumen"]);
  });
  it("igualar no es batir", () => {
    expect(detectRecords(prev, { peso: 60, reps: 8 })).toEqual([]);
  });
  it("bestsOf", () => {
    expect(bestsOf(prev)).toEqual({ peso: 60, e1rm: 76, volumen: 480, segundos: 0 });
  });
});

describe("día sugerido", () => {
  const days = [
    { id: "lun", orden: 0 },
    { id: "mar", orden: 1 },
    { id: "mie", orden: 2 },
    { id: "jue", orden: 3 },
    { id: "vie", orden: 4 },
  ];
  it("sin historial → primer día", () => {
    expect(suggestDay(days, [], "2026-11-23")).toBe("lun");
  });
  it("tras entrenar el lunes, el martes sugiere el siguiente", () => {
    expect(suggestDay(days, [{ fecha: "2026-11-23", routine_day_id: "lun" }], "2026-11-24")).toBe("mar");
  });
  it("si hoy ya hay sesión, se retoma", () => {
    expect(suggestDay(days, [{ fecha: "2026-11-24", routine_day_id: "mar" }], "2026-11-24")).toBe("mar");
  });
  it("si se salta un día, continúa la rotación desde el último entrenado", () => {
    const s = [
      { fecha: "2026-11-23", routine_day_id: "lun" },
      { fecha: "2026-11-24", routine_day_id: "mar" },
    ];
    expect(suggestDay(days, s, "2026-11-26")).toBe("mie");
  });
  it("al completar la semana empieza otra vuelta", () => {
    const s = days.map((d, i) => ({ fecha: addDays("2026-11-23", i), routine_day_id: d.id }));
    expect(suggestDay(days, s, "2026-11-30")).toBe("lun");
  });
  it("tras una pausa larga vuelve al principio", () => {
    expect(suggestDay(days, [{ fecha: "2026-10-01", routine_day_id: "jue" }], "2026-11-24")).toBe("lun");
  });
  it("sin días → null", () => {
    expect(suggestDay([], [], "2026-11-24")).toBeNull();
  });

  describe("días con nombre de día de la semana (rutina de Rafa)", () => {
    const named = [
      { id: "lun", orden: 0, nombre: "Lunes · Pecho, hombro, tríceps" },
      { id: "mar", orden: 1, nombre: "Martes · Espalda, bíceps" },
      { id: "mie", orden: 2, nombre: "Miércoles · Pierna" },
      { id: "jue", orden: 3, nombre: "Jueves · Torso" },
      { id: "vie", orden: 4, nombre: "Viernes · Pierna" },
    ];
    it("FALLO REPORTADO: tras días sin entrenar, un miércoles sugiere el miércoles (no el martes)", () => {
      // Último entreno el lunes de la semana pasada; hoy es miércoles 25/11/2026
      expect(suggestDay(named, [{ fecha: "2026-11-16", routine_day_id: "lun" }], "2026-11-25")).toBe("mie");
      // Entrenó el lunes 23 y se saltó el martes: el miércoles sigue siendo miércoles
      expect(suggestDay(named, [{ fecha: "2026-11-23", routine_day_id: "lun" }], "2026-11-25")).toBe("mie");
    });
    it("sin historial también sigue el calendario", () => {
      expect(suggestDay(named, [], "2026-11-26")).toBe("jue");
    });
    it("si hoy ya hay sesión (p. ej. hizo el martes un miércoles), se retoma esa", () => {
      expect(suggestDay(named, [{ fecha: "2026-11-25", routine_day_id: "mar" }], "2026-11-25")).toBe("mar");
    });
    it("el fin de semana (sin día que coincida) vuelve a la rotación", () => {
      const s = [{ fecha: "2026-11-27", routine_day_id: "vie" }];
      expect(suggestDay(named, s, "2026-11-28")).toBe("lun");
    });
    it("funciona con nombres en inglés y sin tildes", () => {
      const en = [
        { id: "a", orden: 0, nombre: "Monday · Chest" },
        { id: "b", orden: 1, nombre: "Wednesday - Legs" },
      ];
      expect(suggestDay(en, [], "2026-11-25")).toBe("b");
      expect(weekdayOfName("miercoles pierna")).toBe(2);
      expect(weekdayOfName("MIÉRCOLES")).toBe(2);
      expect(weekdayOfName("Push")).toBeNull();
      expect(weekdayOfName("Martillo y curl")).toBeNull(); // "martillo" no es "martes"
    });
  });
});

describe("peso corporal", () => {
  const pts = [
    { fecha: "2026-11-17", peso: 71 },
    { fecha: "2026-11-18", peso: 70.8 },
    { fecha: "2026-11-20", peso: 70.6 },
    { fecha: "2026-11-23", peso: 70.2 },
    { fecha: "2026-11-24", peso: 70.0 },
  ];
  it("media móvil de 7 días de calendario (tolera días sin pesar)", () => {
    const ma = movingAverage(pts, 7);
    expect(ma[0].peso).toBe(71);
    expect(ma[4].peso).toBe(70.4); // 18,20,23,24 → (70.8+70.6+70.2+70)/4 = 70.4; el 17 queda fuera
  });
  it("tendencia semanal", () => {
    const t = weeklyTrend(pts, "2026-11-24");
    expect(t).not.toBeNull();
    expect(t!.delta).toBeLessThan(0);
  });
});

describe("catálogo e identificadores", () => {
  it("los ids deterministas tienen forma de UUID y son únicos", () => {
    const ids = globalExercises().map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(UUID_RE);
    expect(idFromSlug("a")).toBe(idFromSlug("a"));
    expect(idFromSlug("a")).not.toBe(idFromSlug("b"));
    expect(newId()).toMatch(UUID_RE);
  });
  it("no hay slugs repetidos y todos tienen nombre en ambos idiomas", () => {
    expect(new Set(CATALOG.map((c) => c.slug)).size).toBe(CATALOG.length);
    for (const c of CATALOG) {
      expect(c.es.length).toBeGreaterThan(1);
      expect(c.en.length).toBeGreaterThan(1);
    }
  });
  it("la plantilla inicial usa solo ejercicios del catálogo y respeta los datos de Rafa", () => {
    const ids = new Set(globalExercises().map((e) => e.id));
    for (const id of templateExerciseIds(INITIAL_TEMPLATE)) expect(ids.has(id)).toBe(true);
    expect(INITIAL_TEMPLATE.dias).toHaveLength(5);
    const [lun, mar, mie, jue, vie] = INITIAL_TEMPLATE.dias;
    expect(lun.ejercicios).toHaveLength(7);
    expect(mar.ejercicios).toHaveLength(7);
    expect(mie.ejercicios).toEqual(vie.ejercicios);
    expect(mie.ejercicios).not.toBe(vie.ejercicios);
    expect(jue.ejercicios).toHaveLength(7);
    const slugs = INITIAL_TEMPLATE.dias.flatMap((d) => d.ejercicios.map((e) => e.slug));
    expect(slugs).not.toContain("leg-press");
    expect(slugs).not.toContain("chest-supported-row");
    const incline = lun.ejercicios.find((e) => e.slug === "incline-press")!;
    expect([incline.series, incline.repsMin, incline.repsMax]).toEqual([3, 6, 8]);
  });
  it("la migración de ejercicios globales está al día con el catálogo (npm run gen:exercises)", () => {
    const dir = join(process.cwd(), "supabase", "migrations");
    // Solo la semilla más reciente sigue al catálogo; las antiguas ya están aplicadas y no se tocan.
    const file = readdirSync(dir).filter((f) => f.endsWith("_exercises_seed.sql")).sort().at(-1)!;
    expect(readFileSync(join(dir, file), "utf8")).toBe(exercisesSeedSql());
    expect(catalogId("squat")).toMatch(UUID_RE);
  });
});

describe("resumen semanal", () => {
  const set = (peso: number, reps: number) => ({ exerciseId: "e1", name: "Press", group: "chest" as const, peso, reps });
  const base = (over: Partial<Parameters<typeof buildWeeklySummary>[0]> = {}) =>
    buildWeeklySummary({
      weekStart: "2026-11-23",
      planned: 5,
      sessions: [],
      previousSessions: [],
      histories: [],
      bodyWeights: [],
      ...over,
    });

  it("sin entrenos → valoración 'none'", () => {
    expect(base().valoracion.nivel).toBe("none");
  });
  it("semana completa con más volumen → excelente", () => {
    const sessions = ["23", "24", "25", "26", "27"].map((d) => ({ fecha: `2026-11-${d}`, sets: [set(60, 8), set(60, 8)] }));
    const prev = [{ fecha: "2026-11-16", sets: [set(50, 8)] }];
    const s = base({ sessions, previousSessions: prev, today: "2026-12-01" });
    expect(s.sesiones).toEqual({ hechas: 5, planificadas: 5 });
    expect(s.valoracion.nivel).toBe("excellent");
    expect(s.valoracion.notas).toContain("volumeUp");
    expect(s.valoracion.notas).toContain("allDone");
    expect(s.volumen.porGrupo.chest).toBe(4800);
  });
  it("una semana EN CURSO no se juzga como floja ni se compara el volumen con una semana completa", () => {
    const s = base({ sessions: [{ fecha: "2026-11-23", sets: [set(60, 8)] }], previousSessions: [{ fecha: "2026-11-16", sets: [set(60, 8), set(60, 8), set(60, 8)] }], today: "2026-11-24" });
    expect(s.enCurso).toBe(true);
    expect(s.valoracion.nivel).not.toBe("low");
    expect(s.volumen.cambioPct).toBeNull();
  });
  it("detecta récords de la semana y ejercicios estancados", () => {
    const histories = [
      { exerciseId: "e1", name: "Press", entries: [
        { fecha: "2026-10-26", sets: [{ peso: 60, reps: 8 }] },
        { fecha: "2026-11-02", sets: [{ peso: 60, reps: 8 }] },
        { fecha: "2026-11-09", sets: [{ peso: 60, reps: 8 }] },
        { fecha: "2026-11-16", sets: [{ peso: 60, reps: 8 }] },
        { fecha: "2026-11-23", sets: [{ peso: 65, reps: 8 }] },
      ] },
      { exerciseId: "e2", name: "Remo", entries: [
        { fecha: "2026-10-26", sets: [{ peso: 70, reps: 8 }] },
        { fecha: "2026-11-02", sets: [{ peso: 60, reps: 8 }] },
        { fecha: "2026-11-09", sets: [{ peso: 60, reps: 8 }] },
        { fecha: "2026-11-23", sets: [{ peso: 60, reps: 8 }] },
      ] },
    ];
    const s = base({ sessions: [{ fecha: "2026-11-23", sets: [set(65, 8)] }], histories });
    expect(s.records.map((r) => r.exerciseId)).toContain("e1");
    expect(s.estancados.map((e) => e.exerciseId)).toEqual(["e2"]);
  });
  it("tendencia del peso corporal", () => {
    const bw = [
      { fecha: "2026-11-17", peso: 71 }, { fecha: "2026-11-19", peso: 71 },
      { fecha: "2026-11-23", peso: 70.4 }, { fecha: "2026-11-25", peso: 70.4 },
    ];
    const s = base({ bodyWeights: bw });
    expect(s.peso.delta).toBeLessThan(0);
    expect(s.valoracion.notas).toContain("weightDown");
  });
});
