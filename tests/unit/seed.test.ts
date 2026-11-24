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
