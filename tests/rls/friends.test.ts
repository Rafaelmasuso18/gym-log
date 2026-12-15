import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createAdmin, createDb, expectDbError, makeUser, type Db } from "./harness.ts";
import { idFromSlug } from "../../src/lib/domain/ids.ts";

let db: Db;
let ana: string;
let ben: string;
let cris: string;

const uuid = (s: string) => idFromSlug(`friends:${s}`);

async function code(uid: string): Promise<string> {
  const r = await db.query<{ c: string }>(`select codigo_amigo as c from public.profiles where id = $1`, [uid]);
  return r.rows[0].c;
}
const rpc = <T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []) =>
  asUser(db, uid, () => db.query<T>(sql, params)).then((r) => r.rows);

async function addActivity(uid: string, slug: string, fecha: string, volumen = 1000) {
  await asUser(db, uid, () =>
    db.query(
      `insert into public.activity (id, user_id, fecha, titulo, series, volumen, records, detalle)
       values ($1, $2, $3, 'Pierna', 12, $4, 1, '[{"n":"Sentadilla","s":"100 × 5","c":4}]')`,
      [uuid(slug), uid, fecha, volumen],
    ),
  );
}

beforeAll(async () => {
  db = await createDb();
  const admin = await createAdmin(db);
  ana = await makeUser(db, admin, "ana@f.dev");
  ben = await makeUser(db, admin, "ben@f.dev");
  cris = await makeUser(db, admin, "cris@f.dev");
  await addActivity(ana, "a1", "2026-12-14", 5000);
  await addActivity(ben, "b1", "2026-12-15", 3000);
  await addActivity(cris, "c1", "2026-12-15", 9000);
}, 120_000);

describe("amistades", () => {
  it("cada perfil tiene un código de amigo distinto", async () => {
    const codes = [await code(ana), await code(ben), await code(cris)];
    expect(new Set(codes).size).toBe(3);
    for (const c of codes) expect(c).toMatch(/^[0-9A-F]{10}$/);
  });

  it("sin amistad no se ve la actividad de nadie (ni leyendo la tabla ni con la función)", async () => {
    expect(await rpc(ana, `select * from public.activity where user_id <> $1`, [ana])).toHaveLength(0);
    const feed = await rpc<{ user_id: string }>(ana, `select * from public.friend_feed('2026-01-01')`);
    expect(feed.map((f) => f.user_id)).toEqual([ana]);
  });

  it("no se pueden tocar las tablas sociales directamente", async () => {
    await expectDbError(rpc(ana, `insert into public.friendships (solicitante, destinatario, estado) values ($1, $2, 'aceptada')`, [ana, ben]), /permission denied/);
    await expectDbError(rpc(ana, `select * from public.friendships`), /permission denied/);
    await expectDbError(rpc(ana, `select * from public.reactions`), /permission denied/);
    await expectDbError(rpc(ana, `select * from public.routine_shares`), /permission denied/);
    await expectDbError(rpc(ana, `update public.profiles set codigo_amigo = 'AAAAAAAAAA' where id = $1`, [ana]), /permission denied/);
    await expectDbError(asAnon(db, () => db.query(`select public.friend_list()`)), /permission denied/);
  });

  it("solicitud por código: errores, aceptar y lista", async () => {
    expect((await rpc<{ r: string }>(ana, `select public.friend_send('NOEXISTE00') as r`))[0].r).toBe("not_found");
    expect((await rpc<{ r: string }>(ana, `select public.friend_send($1) as r`, [await code(ana)]))[0].r).toBe("self");
    expect((await rpc<{ r: string }>(ana, `select public.friend_send($1) as r`, [(await code(ben)).toLowerCase()]))[0].r).toBe("sent");
    expect((await rpc<{ r: string }>(ana, `select public.friend_send($1) as r`, [await code(ben)]))[0].r).toBe("already");

    // pendiente: aún no hay acceso
    expect((await rpc<{ user_id: string }>(ana, `select * from public.friend_feed('2026-01-01')`)).map((f) => f.user_id)).toEqual([ana]);
    const benList = await rpc<{ friendship_id: string; estado: string; entrante: boolean; user_id: string }>(ben, `select * from public.friend_list()`);
    expect(benList).toEqual([expect.objectContaining({ user_id: ana, estado: "pendiente", entrante: true })]);

    // solo el destinatario puede aceptar
    await rpc(ana, `select public.friend_respond($1, true)`, [benList[0].friendship_id]);
    expect((await rpc<{ estado: string }>(ana, `select * from public.friend_list()`))[0].estado).toBe("pendiente");
    await rpc(ben, `select public.friend_respond($1, true)`, [benList[0].friendship_id]);
    expect((await rpc<{ estado: string }>(ana, `select * from public.friend_list()`))[0].estado).toBe("aceptada");
  });

  it("si el otro ya me lo había pedido, enviar acepta", async () => {
    expect((await rpc<{ r: string }>(cris, `select public.friend_send($1) as r`, [await code(ben)]))[0].r).toBe("sent");
    expect((await rpc<{ r: string }>(ben, `select public.friend_send($1) as r`, [await code(cris)]))[0].r).toBe("accepted");
  });

  it("la actividad respeta la privacidad: sin pesos por defecto", async () => {
    const feed = await rpc<{ user_id: string; volumen: string | null; detalle: unknown; mio: boolean }>(ana, `select * from public.friend_feed('2026-01-01')`);
    expect(feed.map((f) => f.user_id).sort()).toEqual([ana, ben].sort()); // cris no es amiga de ana
    const benRow = feed.find((f) => f.user_id === ben)!;
    expect(benRow.volumen).toBeNull();
    expect(benRow.detalle).toBeNull();
    expect(feed.find((f) => f.user_id === ana)!.volumen).not.toBeNull();

    await rpc(ben, `update public.profiles set compartir_pesos = true where id = $1`, [ben]);
    const feed2 = await rpc<{ user_id: string; volumen: string | null; detalle: unknown }>(ana, `select * from public.friend_feed('2026-01-01')`);
    expect(Number(feed2.find((f) => f.user_id === ben)!.volumen)).toBe(3000);
    expect(feed2.find((f) => f.user_id === ben)!.detalle).toEqual([{ n: "Sentadilla", s: "100 × 5", c: 4 }]);

    await rpc(ben, `update public.profiles set compartir_actividad = false where id = $1`, [ben]);
    expect((await rpc<{ user_id: string }>(ana, `select * from public.friend_feed('2026-01-01')`)).map((f) => f.user_id)).toEqual([ana]);
    await rpc(ben, `update public.profiles set compartir_actividad = true where id = $1`, [ben]);
  });

  it("ranking: yo y mis amigos que lo permiten", async () => {
    const r = await rpc<{ user_id: string; dias: number; volumen: string | null }>(ana, `select * from public.friend_ranking('2026-12-14', '2026-12-20')`);
    expect(r.map((x) => x.user_id).sort()).toEqual([ana, ben].sort());
    await rpc(ben, `update public.profiles set compartir_ranking = false where id = $1`, [ben]);
    expect((await rpc<{ user_id: string }>(ana, `select * from public.friend_ranking('2026-12-14', '2026-12-20')`)).map((x) => x.user_id)).toEqual([ana]);
    await rpc(ben, `update public.profiles set compartir_ranking = true where id = $1`, [ben]);
  });

  it("reacciones: solo en actividad visible", async () => {
    expect((await rpc<{ r: boolean }>(ana, `select public.react_toggle($1) as r`, [uuid("b1")]))[0].r).toBe(true);
    const row = (await rpc<{ id: string; reacciones: number; reaccionado: boolean }>(ben, `select * from public.friend_feed('2026-01-01')`)).find((f) => f.id === uuid("b1"))!;
    expect(row).toEqual(expect.objectContaining({ reacciones: 1, reaccionado: false }));
    expect((await rpc<{ r: boolean }>(ana, `select public.react_toggle($1) as r`, [uuid("b1")]))[0].r).toBe(false);
    await expectDbError(rpc(ana, `select public.react_toggle($1)`, [uuid("c1")]), /not_found/);
  });

  it("rutinas: solo a amigos, y solo las ve el destinatario", async () => {
    await rpc(ana, `select public.routine_send($1, 'Full body', '{"dias":[]}'::jsonb)`, [ben]);
    await expectDbError(rpc(ana, `select public.routine_send($1, 'X', '{}'::jsonb)`, [cris]), /not_friends/);
    const inbox = await rpc<{ id: string; de: string; nombre: string }>(ben, `select * from public.routine_inbox()`);
    expect(inbox).toEqual([expect.objectContaining({ de: ana, nombre: "Full body" })]);
    expect(await rpc(cris, `select * from public.routine_inbox()`)).toHaveLength(0);
    await rpc(cris, `select public.routine_dismiss($1)`, [inbox[0].id]); // no es suya: no hace nada
    expect(await rpc(ben, `select * from public.routine_inbox()`)).toHaveLength(1);
    await rpc(ben, `select public.routine_dismiss($1)`, [inbox[0].id]);
    expect(await rpc(ben, `select * from public.routine_inbox()`)).toHaveLength(0);
  });

  it("fotos: los amigos pueden ver la foto, los demás no", async () => {
    await asUser(db, ben, () => db.query(`insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2)`, [`${ben}/avatar.webp`, ben]));
    expect(await rpc(ana, `select 1 from storage.objects where name = $1`, [`${ben}/avatar.webp`])).toHaveLength(1);
    await rpc(ben, `select public.friend_remove($1)`, [cris]);
    expect(await rpc(cris, `select 1 from storage.objects where name = $1`, [`${ben}/avatar.webp`])).toHaveLength(0);
  });

  it("bloquear: corta la amistad, el bloqueado no lo ve y no puede volver a pedirla", async () => {
    await rpc(ben, `select public.friend_block($1)`, [ana]);
    expect(await rpc(ana, `select * from public.friend_list()`)).toHaveLength(0);
    expect((await rpc<{ estado: string }>(ben, `select * from public.friend_list()`))[0].estado).toBe("bloqueada");
    expect((await rpc<{ r: string }>(ana, `select public.friend_send($1) as r`, [await code(ben)]))[0].r).toBe("not_found");
    expect((await rpc<{ user_id: string }>(ana, `select * from public.friend_feed('2026-01-01')`)).map((f) => f.user_id)).toEqual([ana]);
    // ana no puede deshacer el bloqueo de ben
    await rpc(ana, `select public.friend_remove($1)`, [ben]);
    expect(await rpc(ben, `select * from public.friend_list()`)).toHaveLength(1);
    await rpc(ben, `select public.friend_remove($1)`, [ana]);
    expect(await rpc(ben, `select * from public.friend_list()`)).toHaveLength(0);
  });

  it("frena a quien prueba códigos al azar", async () => {
    let last = "";
    for (let i = 0; i < 25; i++) last = (await rpc<{ r: string }>(cris, `select public.friend_send($1) as r`, [`ZZZZZZZZ${String(i).padStart(2, "0")}`]))[0].r;
    expect(last).toBe("rate_limited");
  });

  it("cambiar el código invalida el anterior", async () => {
    const old = await code(ana);
    const fresh = (await rpc<{ c: string }>(ana, `select public.friend_code_reset() as c`))[0].c;
    expect(fresh).not.toBe(old);
    expect((await rpc<{ r: string }>(ben, `select public.friend_send($1) as r`, [old]))[0].r).toBe("not_found");
  });
});
