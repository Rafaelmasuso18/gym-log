import { describe, expect, it } from "vitest";
import { matchCatalog, parseCsv, parseDateLoose, parseImport } from "@/lib/import";
import { catalogId } from "@/lib/domain/catalog";

describe("importador CSV", () => {
  it("detecta delimitador ; (Excel en español) y comillas", () => {
    const r = parseCsv('Fecha;Ejercicio;Peso;Reps\n23/11/2026;"Press, inclinado";62,5;8\n');
    expect(r).toEqual([["Fecha", "Ejercicio", "Peso", "Reps"], ["23/11/2026", "Press, inclinado", "62,5", "8"]]);
  });
  it("fechas en varios formatos", () => {
    expect(parseDateLoose("2026-11-23")).toBe("2026-11-23");
    expect(parseDateLoose("23/11/2026")).toBe("2026-11-23");
    expect(parseDateLoose("3-1-26")).toBe("2026-01-03");
    expect(parseDateLoose("2026-11-23 18:30")).toBe("2026-11-23");
    expect(parseDateLoose("46349")).toBe("2026-11-23"); // serie de Excel
    expect(parseDateLoose("31/02/2026")).toBeNull();
    expect(parseDateLoose("hola")).toBeNull();
  });
  it("agrupa en sesiones, numera series y respeta lado y coma decimal", () => {
    const csv = [
      "Fecha;Día;Ejercicio;Peso (kg);Repeticiones;Lado",
      "23/11/2026;Lunes;Press inclinado;62,5;8;",
      "23/11/2026;Lunes;Press inclinado;62,5;7;",
      "23/11/2026;Lunes;Extensión de cuádriceps;40;12;izq",
      "23/11/2026;Lunes;Extensión de cuádriceps;40;11;der",
      "24/11/2026;Martes;Jalón con barra;50;8;",
      "24/11/2026;Martes;Jalón con barra;50;0;",
      ";Martes;Jalón con barra;50;8;",
    ].join("\n");
    const p = parseImport(parseCsv(csv), "u1");
    expect(p.missing).toEqual([]);
    expect(p.sessions).toHaveLength(2);
    const mon = p.sessions[0];
    expect(mon.sets.map((s) => [s.exerciseName, s.serie, s.peso, s.reps, s.lado])).toEqual([
      ["Press inclinado", 1, 62.5, 8, null],
      ["Press inclinado", 2, 62.5, 7, null],
      ["Extensión de cuádriceps", 1, 40, 12, "I"],
      ["Extensión de cuádriceps", 1, 40, 11, "D"],
    ]);
    expect(p.skipped.map((s) => s.reason)).toEqual(["no_reps", "no_date"]);
  });
  it("ids deterministas: importar dos veces da los mismos ids (sin duplicados)", () => {
    const csv = "fecha,ejercicio,peso,reps\n2026-11-23,Press,60,8\n";
    const a = parseImport(parseCsv(csv), "u1");
    const b = parseImport(parseCsv(csv), "u1");
    expect(a.sessions[0].id).toBe(b.sessions[0].id);
    expect(a.sessions[0].sets[0].id).toBe(b.sessions[0].sets[0].id);
    expect(parseImport(parseCsv(csv), "u2").sessions[0].id).not.toBe(a.sessions[0].id);
  });
  it("avisa si faltan columnas obligatorias", () => {
    expect(parseImport(parseCsv("a,b\n1,2"), "u").missing).toEqual(["fecha", "ejercicio", "reps"]);
  });
  it("lee el CSV exportado por la propia app", () => {
    const csv = "﻿fecha,dia,ejercicio,serie,lado,peso_kg,reps,rpe,volumen,notas_sesion\r\n2026-11-23,Lunes,Press inclinado,1,,62.5,8,,500,\r\n";
    const p = parseImport(parseCsv(csv), "u");
    expect(p.sessions[0].sets[0]).toMatchObject({ peso: 62.5, reps: 8, serie: 1 });
  });
  it("empareja nombres con el catálogo (ES/EN, sin tildes)", () => {
    expect(matchCatalog("PRESS INCLINADO")).toBe(catalogId("incline-press"));
    expect(matchCatalog("Romanian deadlift")).toBe(catalogId("romanian-deadlift"));
    expect(matchCatalog("Sentadilla")).toBe(catalogId("squat"));
    expect(matchCatalog("Ejercicio raro inventado")).toBeNull();
  });
});
