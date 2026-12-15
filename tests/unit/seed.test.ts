import { describe, expect, it } from "vitest";
import { GymDB } from "@/lib/data/db";
import { seedDemo } from "@/lib/data/demoSeed";
import { listBodyWeights, listSessions } from "@/lib/data/repo";
import { computeSummary } from "@/lib/data/summary";
import { weekStart } from "@/lib/domain/dates";

describe("datos de demostración", () => {
  it("genera 8 semanas de entrenos y pesos de forma determinista", async () => {
    const db = new GymDB(`seed-${Math.random()}`);
    await seedDemo(db, "demo", "2026-11-24", "es");
    const sessions = await listSessions(db);
    expect(sessions.length).toBeGreaterThan(30);
    expect((await listBodyWeights(db)).length).toBeGreaterThan(50);
    expect(new Set((await db.sets.toArray()).map((s) => s.session_id)).size).toBe(sessions.length);
    const summary = await computeSummary(db, weekStart("2026-11-23"));
    expect(summary.sesiones.hechas).toBe(1); // solo el lunes 23 es anterior a "hoy" (24)
  }, 30_000);
});

describe("resumen semanal: no se resube si no cambia", () => {
  it("stableStringify ignora el orden de las claves (jsonb las reordena)", async () => {
    const { stableStringify } = await import("@/lib/data/summary");
    expect(stableStringify({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(stableStringify({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
    expect(stableStringify({ a: 1 })).not.toBe(stableStringify({ a: 2 }));
  });

  it("refreshSummaries no marca como pendiente un resumen idéntico con las claves reordenadas", async () => {
    const { refreshSummaries } = await import("@/lib/data/summary");
    const db = new GymDB(`sum-${Math.random()}`);
    await seedDemo(db, "demo", "2026-11-24", "es");
    await refreshSummaries(db, "demo", "2026-11-24");
    const rows = await db.weekly_summaries.toArray();
    expect(rows.length).toBeGreaterThan(0);
    // Simula lo que llega del servidor: mismas claves, otro orden, y ya sincronizado
    for (const r of rows) {
      const reordered = JSON.parse(JSON.stringify(r.datos_json, Object.keys(r.datos_json as object).reverse()));
      await db.weekly_summaries.put({ ...r, datos_json: { ...reordered, ...(r.datos_json as object) }, _dirty: 0 });
    }
    await refreshSummaries(db, "demo", "2026-11-24");
    expect((await db.weekly_summaries.toArray()).every((r) => r._dirty === 0)).toBe(true);
  });
});
