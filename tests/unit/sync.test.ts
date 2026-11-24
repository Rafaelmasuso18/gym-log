import { describe, expect, it } from "vitest";
import { GymDB } from "@/lib/data/db";
import { pendingCount, pullAll, pushAll, syncOnce, type Remote, type Row } from "@/lib/data/sync";
import { ensureCatalog, createRoutineFromTemplate, saveSetValues, setsOfSession, listSessions, deleteSession, listDays, listDayExercises } from "@/lib/data/repo";
import { INITIAL_TEMPLATE } from "@/lib/domain/templates";
import { catalogId } from "@/lib/domain/catalog";
import type { SyncTable } from "@/lib/data/types";

/** Servidor falso en memoria que imita las reglas de Postgres (LWW + cursor synced_at). */
class FakeServer {
  tables = new Map<string, Map<string, Row & { synced_at: string }>>();
  clock = Date.parse("2026-11-24T10:00:00.000Z");
  online = true;
  upserts = 0;

  table(t: string) {
    if (!this.tables.has(t)) this.tables.set(t, new Map());
    return this.tables.get(t)!;
  }

  remote(): Remote {
    return {
      upsert: async (t: SyncTable, rows: Row[]) => {
        if (!this.online) return { error: { message: "Failed to fetch" } };
        for (const r of rows) {
          this.upserts++;
          const cur = this.table(t).get(r.id);
          if (cur && r.updated_at < cur.updated_at) continue; // trigger a_lww
          this.clock += 1;
          this.table(t).set(r.id, { ...r, synced_at: new Date(this.clock).toISOString() });
        }
        return { error: null };
      },
      pull: async (t: SyncTable, since: string | null, limit: number) => {
        if (!this.online) return { rows: [], error: { message: "Failed to fetch" } };
        const rows = [...this.table(t).values()]
          .filter((r) => !since || r.synced_at > since)
          .sort((a, b) => a.synced_at.localeCompare(b.synced_at))
          .slice(0, limit);
        return { rows: structuredClone(rows), error: null };
      },
      pullProfile: async () => ({ row: null, error: null }),
      pushProfile: async () => ({ error: null }),
    };
  }
}

const USER = "u1";
let n = 0;
const newDevice = () => new GymDB(`sync-${++n}-${Math.random()}`);

describe("sincronización offline-first", () => {
  it("sube lo pendiente, lo limpia y otro dispositivo lo recibe completo", async () => {
    const server = new FakeServer();
    const a = newDevice();
    await ensureCatalog(a);
    const routine = await createRoutineFromTemplate(a, USER, INITIAL_TEMPLATE, "es");
    const days = await listDays(a, routine.id);
    const rde = (await listDayExercises(a, days[0].id))[0];
    for (let s = 1; s <= 3; s++) {
      await saveSetValues(a, { userId: USER, fecha: "2026-11-23", day: { id: days[0].id, nombre: days[0].nombre, color: days[0].color }, exerciseId: rde.exercise_id, exerciseName: "x", exercisePosition: 0, serie: s, lado: null, peso: 10 * s, reps: 8 });
    }
    expect(await pendingCount(a)).toBeGreaterThan(0);
    const r1 = await syncOnce(a, server.remote(), USER);
    expect(r1.error).toBeNull();
    expect(await pendingCount(a)).toBe(0);

    const b = newDevice();
    await ensureCatalog(b);
    await syncOnce(b, server.remote(), USER);
    const sessions = await listSessions(b);
    expect(sessions).toHaveLength(1);
    expect(await setsOfSession(b, sessions[0].id)).toHaveLength(3);
    expect((await listDays(b, routine.id)).map((d) => d.nombre)).toHaveLength(5);
  });

  it("sin duplicados: reenviar muchas veces (reintentos tras cortes) deja una sola fila", async () => {
    const server = new FakeServer();
    const a = newDevice();
    await ensureCatalog(a);
    const routine = await createRoutineFromTemplate(a, USER, INITIAL_TEMPLATE, "es");
    const days = await listDays(a, routine.id);
    await saveSetValues(a, { userId: USER, fecha: "2026-11-23", day: { id: days[0].id, nombre: "L", color: "rose" }, exerciseId: catalogId("squat"), exerciseName: "x", exercisePosition: 0, serie: 1, lado: null, peso: 100, reps: 5 });
    // Fuerza que siga "sucio" para simular que la respuesta se perdió y el cliente reintenta
    for (let i = 0; i < 4; i++) {
      await a.sets.toCollection().modify({ _dirty: 1 });
      await pushAll(a, server.remote(), USER);
    }
    expect(server.table("sets").size).toBe(1);
    expect(server.table("sessions").size).toBe(1);
  });

  it("offline: los cambios se conservan y se envían al volver la conexión", async () => {
    const server = new FakeServer();
    const a = newDevice();
    await ensureCatalog(a);
    const routine = await createRoutineFromTemplate(a, USER, INITIAL_TEMPLATE, "es");
    const days = await listDays(a, routine.id);
    server.online = false;
    await saveSetValues(a, { userId: USER, fecha: "2026-11-23", day: { id: days[0].id, nombre: "L", color: "rose" }, exerciseId: catalogId("squat"), exerciseName: "x", exercisePosition: 0, serie: 1, lado: null, peso: 100, reps: 5 });
    const res = await syncOnce(a, server.remote(), USER);
    expect(res.error).not.toBeNull();
    expect(await pendingCount(a)).toBeGreaterThan(0);
    expect(await listSessions(a)).toHaveLength(1); // los datos locales siguen ahí
    server.online = true;
    const ok = await syncOnce(a, server.remote(), USER);
    expect(ok.error).toBeNull();
    expect(await pendingCount(a)).toBe(0);
    expect(server.table("sets").size).toBe(1);
  });

  it("conflicto: gana la última edición de cada serie", async () => {
    const server = new FakeServer();
    const a = newDevice();
    const b = newDevice();
    await ensureCatalog(a);
    await ensureCatalog(b);
    const routine = await createRoutineFromTemplate(a, USER, INITIAL_TEMPLATE, "es");
    const days = await listDays(a, routine.id);
    const input = { userId: USER, fecha: "2026-11-23", day: { id: days[0].id, nombre: "L", color: "rose" }, exerciseId: catalogId("squat"), exerciseName: "x", exercisePosition: 0, serie: 1, lado: null as null, reps: 5 };
    await saveSetValues(a, { ...input, peso: 100 });
    await syncOnce(a, server.remote(), USER);
    await syncOnce(b, server.remote(), USER);

    // B edita primero (offline) y A edita DESPUÉS (más reciente)
    const bSet = (await b.sets.toArray())[0];
    await b.sets.update(bSet.id, { peso: 105, updated_at: new Date(Date.now() + 3_600_000).toISOString(), _dirty: 1 });
    const aSet = (await a.sets.toArray())[0];
    await a.sets.update(aSet.id, { peso: 110, updated_at: new Date(Date.now() + 7_200_000).toISOString(), _dirty: 1 });
    await syncOnce(a, server.remote(), USER);
    await syncOnce(b, server.remote(), USER); // la edición vieja de B llega tarde y se descarta

    expect([...server.table("sets").values()][0].peso).toBe(110);
    expect((await b.sets.toArray())[0].peso).toBe(110); // B converge
    expect((await a.sets.toArray())[0].peso).toBe(110);
  });

  it("un cambio local pendiente más reciente no se pisa al traer datos del servidor", async () => {
    const server = new FakeServer();
    const a = newDevice();
    await ensureCatalog(a);
    const routine = await createRoutineFromTemplate(a, USER, INITIAL_TEMPLATE, "es");
    const days = await listDays(a, routine.id);
    await saveSetValues(a, { userId: USER, fecha: "2026-11-23", day: { id: days[0].id, nombre: "L", color: "rose" }, exerciseId: catalogId("squat"), exerciseName: "x", exercisePosition: 0, serie: 1, lado: null, peso: 100, reps: 5 });
    await syncOnce(a, server.remote(), USER);
    const s = (await a.sets.toArray())[0];
    await a.sets.update(s.id, { peso: 120, updated_at: "2099-01-01T00:00:00.000Z", _dirty: 1 });
    await pullAll(a, server.remote());
    expect((await a.sets.get(s.id))!.peso).toBe(120);
  });

  it("los borrados lógicos se propagan y nunca eliminan filas", async () => {
    const server = new FakeServer();
    const a = newDevice();
    const b = newDevice();
    await ensureCatalog(a);
    await ensureCatalog(b);
    const routine = await createRoutineFromTemplate(a, USER, INITIAL_TEMPLATE, "es");
    const days = await listDays(a, routine.id);
    await saveSetValues(a, { userId: USER, fecha: "2026-11-23", day: { id: days[0].id, nombre: "L", color: "rose" }, exerciseId: catalogId("squat"), exerciseName: "x", exercisePosition: 0, serie: 1, lado: null, peso: 100, reps: 5 });
    await syncOnce(a, server.remote(), USER);
    await syncOnce(b, server.remote(), USER);
    const [sess] = await listSessions(a);
    await deleteSession(a, sess.id);
    await syncOnce(a, server.remote(), USER);
    await syncOnce(b, server.remote(), USER);
    expect(await listSessions(b)).toHaveLength(0);
    expect(server.table("sessions").size).toBe(1); // sigue en el servidor, con deleted_at
    expect([...server.table("sessions").values()][0].deleted_at).not.toBeNull();
  });

  it("el catálogo global no se sube al servidor", async () => {
    const server = new FakeServer();
    const a = newDevice();
    await ensureCatalog(a);
    await a.exercises.toCollection().modify({ _dirty: 1 });
    await pushAll(a, server.remote(), USER);
    expect(server.table("exercises").size).toBe(0);
  });
});
