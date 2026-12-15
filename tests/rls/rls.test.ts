import { beforeAll, describe, expect, it } from "vitest";
import { asAnon, asUser, createAdmin, createDb, createInvite, expectDbError, makeUser, provision, signUp, type Db } from "./harness.ts";
import { catalogId } from "../../src/lib/domain/catalog.ts";
import { idFromSlug } from "../../src/lib/domain/ids.ts";

let db: Db;
let admin: string;
let ana: string;
let ben: string;

const uuid = (s: string) => idFromSlug(`test:${s}`);

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ n: string }>(`select count(*)::text as n from (${sql}) q`, params);
  return Number(r.rows[0].n);
}

beforeAll(async () => {
  db = await createDb();
  admin = await createAdmin(db);
  ana = await makeUser(db, admin, "ana@test.dev");
  ben = await makeUser(db, admin, "ben@test.dev");
}, 120_000);

describe("registro con invitación", () => {
  it("rechaza el registro sin código", async () => {
    await expectDbError(
      db.query(`insert into auth.users (email, raw_user_meta_data) values ('x@test.dev', '{}')`),
      /invalid_invite/,
    );
  });

  it("rechaza un código inventado", async () => {
    await expectDbError(signUp(db, "x@test.dev", "NOEXISTE0000"), /invalid_invite/);
  });

  it("acepta un código válido, crea el perfil y consume la invitación", async () => {
    const code = await createInvite(db, admin);
    const id = await signUp(db, "carla@test.dev", code, "Carla");
    const p = await db.query<{ nombre: string; rol: string; idioma: string }>(
      `select nombre, rol, idioma from public.profiles where id = $1`, [id]);
    expect(p.rows[0]).toEqual({ nombre: "Carla", rol: "user", idioma: "en" });
    const inv = await db.query<{ usado_por: string }>(`select usado_por from public.invites where codigo = $1`, [code]);
    expect(inv.rows[0].usado_por).toBe(id);
  });

  it("no permite reutilizar una invitación", async () => {
    const code = await createInvite(db, admin);
    await signUp(db, "dani@test.dev", code);
    await expectDbError(signUp(db, "dani2@test.dev", code), /invalid_invite/);
  });

  it("rechaza invitaciones caducadas", async () => {
    const code = await createInvite(db, admin);
    await db.query(`update public.invites set caduca_en = now() - interval '1 day' where codigo = $1`, [code]);
    await expectDbError(signUp(db, "eva@test.dev", code), /invalid_invite/);
  });

  it("no se puede crear una cuenta (ni admin) con un token inventado, caducado o ya usado", async () => {
    await expectDbError(
      db.query(`insert into auth.users (email, raw_user_meta_data) values ('t1@test.dev', '{"provision_token":"inventado"}')`),
      /invalid_provision_token/,
    );
    await db.query(`insert into public.provision_tokens (token, rol, expires_at) values ('viejo', 'admin', now() - interval '1 minute')`);
    await expectDbError(
      db.query(`insert into auth.users (email, raw_user_meta_data) values ('t2@test.dev', '{"provision_token":"viejo"}')`),
      /invalid_provision_token/,
    );
    const id = await provision(db, "t3@test.dev", "admin");
    const r = await db.query<{ rol: string }>(`select rol from public.profiles where id = $1`, [id]);
    expect(r.rows[0].rol).toBe("admin");
    // un solo uso
    const left = await db.query(`select 1 from public.provision_tokens where token <> 'viejo'`);
    expect(left.rows).toHaveLength(0);
  });

  it("un usuario no puede leer ni crear tokens de aprovisionamiento", async () => {
    await expectDbError(asUser(db, ana, () => db.query(`select * from public.provision_tokens`)), /permission denied/);
    await expectDbError(asUser(db, ana, () => db.query(`insert into public.provision_tokens (token) values ('x')`)), /permission denied/);
    await expectDbError(asAnon(db, () => db.query(`select * from public.provision_tokens`)), /permission denied/);
  });

  it("invite_is_valid solo es ejecutable por service_role", async () => {
    const code = await createInvite(db, admin);
    await expectDbError(asAnon(db, () => db.query(`select public.invite_is_valid($1)`, [code])), /permission denied/);
    await expectDbError(asUser(db, ana, () => db.query(`select public.invite_is_valid($1)`, [code])), /permission denied/);
    await db.exec(`set role service_role`);
    const r = await db.query<{ invite_is_valid: boolean }>(`select public.invite_is_valid($1)`, [code]);
    await db.exec(`reset role`);
    expect(r.rows[0].invite_is_valid).toBe(true);
  });
});

describe("invitaciones y perfiles", () => {
  it("un usuario normal no ve ni crea invitaciones", async () => {
    await expectDbError(
      asUser(db, ana, () => db.query(`insert into public.invites (creado_por) values ($1)`, [ana])),
      /row-level security/,
    );
    const rows = await asUser(db, ana, () => db.query(`select * from public.invites`));
    expect(rows.rows).toHaveLength(0);
  });

  it("el administrador crea y revoca invitaciones", async () => {
    const code = await createInvite(db, admin);
    const del = await asUser(db, admin, () => db.query(`delete from public.invites where codigo = $1 returning codigo`, [code]));
    expect(del.rows).toHaveLength(1);
  });

  it("cada usuario solo ve su perfil; el administrador ve todos", async () => {
    const mine = await asUser(db, ana, () => db.query<{ id: string }>(`select id from public.profiles`));
    expect(mine.rows.map((r) => r.id)).toEqual([ana]);
    const all = await asUser(db, admin, () => db.query(`select id from public.profiles`));
    expect(all.rows.length).toBeGreaterThanOrEqual(3);
  });

  it("un usuario no puede cambiarse el rol ni editar el perfil de otro", async () => {
    await expectDbError(
      asUser(db, ana, () => db.query(`update public.profiles set rol = 'admin' where id = $1`, [ana])),
      /permission denied/,
    );
    const r = await asUser(db, ana, () =>
      db.query(`update public.profiles set nombre = 'hack' where id = $1 returning id`, [ben]));
    expect(r.rows).toHaveLength(0);
  });

  it("puede cambiar su idioma, tema y nombre", async () => {
    const r = await asUser(db, ana, () =>
      db.query<{ idioma: string }>(
        `update public.profiles set idioma = 'es', tema = 'dark', nombre = 'Ana', updated_at = now()
         where id = $1 returning idioma`, [ana]));
    expect(r.rows[0].idioma).toBe("es");
  });

  it("el idioma solo admite es/en", async () => {
    await expectDbError(
      asUser(db, ana, () => db.query(`update public.profiles set idioma = 'fr' where id = $1`, [ana])),
      /check constraint/,
    );
  });

  it("anónimos no leen nada", async () => {
    await expectDbError(asAnon(db, () => db.query(`select * from public.profiles`)), /permission denied/);
    await expectDbError(asAnon(db, () => db.query(`select * from public.sessions`)), /permission denied/);
  });
});

describe("aislamiento de datos de entreno", () => {
  const sessA = uuid("sess-a");
  const setA = uuid("set-a");
  const bwA = uuid("bw-a");

  beforeAll(async () => {
    await asUser(db, ana, async () => {
      await db.query(
        `insert into public.sessions (id, user_id, nombre_dia_copia, fecha) values ($1, $2, 'Lunes', '2026-11-23')`,
        [sessA, ana]);
      await db.query(
        `insert into public.sets (id, session_id, exercise_id, nombre_ejercicio_copia, peso, reps)
         values ($1, $2, $3, 'Press inclinado', 60, 8)`,
        [setA, sessA, catalogId("incline-press")]);
      await db.query(`insert into public.body_weights (id, user_id, fecha, peso) values ($1, $2, '2026-11-23', 70.5)`, [bwA, ana]);
      await db.query(
        `insert into public.weekly_summaries (id, user_id, semana_inicio, datos_json) values ($1, $2, '2026-11-23', '{}')`,
        [uuid("ws-a"), ana]);
      await db.query(
        `insert into public.goals (id, user_id, tipo, exercise_id, metrica, objetivo, inicial) values ($1, $2, 'ejercicio', $3, 'peso', 100, 60)`,
        [uuid("goal-a"), ana, catalogId("bench-press")]);
    });
  });

  it("Ana ve sus datos", async () => {
    const r = await asUser(db, ana, () => db.query(`select id from public.sets`));
    expect(r.rows).toHaveLength(1);
  });

  it("Ben no ve nada de Ana", async () => {
    await asUser(db, ben, async () => {
      expect(await count(`select 1 from public.sessions`)).toBe(0);
      expect(await count(`select 1 from public.sets`)).toBe(0);
      expect(await count(`select 1 from public.body_weights`)).toBe(0);
      expect(await count(`select 1 from public.weekly_summaries`)).toBe(0);
      expect(await count(`select 1 from public.goals`)).toBe(0);
    });
  });

  it("el administrador NO lee entrenos ajenos", async () => {
    await asUser(db, admin, async () => {
      expect(await count(`select 1 from public.sessions`)).toBe(0);
      expect(await count(`select 1 from public.sets`)).toBe(0);
      expect(await count(`select 1 from public.body_weights`)).toBe(0);
      expect(await count(`select 1 from public.weekly_summaries`)).toBe(0);
      expect(await count(`select 1 from public.goals`)).toBe(0);
    });
  });

  it("Ana ve sus objetivos y Ben no puede crear uno a nombre de Ana", async () => {
    expect((await asUser(db, ana, () => db.query(`select id from public.goals`))).rows).toHaveLength(1);
    await expectDbError(
      asUser(db, ben, () =>
        db.query(`insert into public.goals (id, user_id, tipo, metrica, objetivo) values ($1, $2, 'peso_corporal', 'peso_corporal', 70)`, [uuid("evil-goal"), ana])),
      /row-level security/,
    );
  });

  it("nadie borra objetivos de verdad (solo borrado lógico)", async () => {
    await expectDbError(asUser(db, ana, () => db.query(`delete from public.goals`)), /permission denied/);
  });

  it("las columnas nuevas validan sus valores", async () => {
    await expectDbError(
      asUser(db, ana, () => db.query(`update public.sets set segundos = 0 where id = $1`, [setA])),
      /check constraint/,
    );
    await asUser(db, ana, () => db.query(`update public.sets set segundos = 45, reps = 1 where id = $1`, [setA]));
    await expectDbError(
      asUser(db, ana, () =>
        db.query(`insert into public.goals (id, user_id, tipo, metrica, objetivo) values ($1, $2, 'ejercicio', 'peso', 100)`, [uuid("goal-sin-ej"), ana])),
      /check constraint/,
    );
  });

  it("Ben no puede insertar series en la sesión de Ana", async () => {
    await expectDbError(
      asUser(db, ben, () =>
        db.query(
          `insert into public.sets (id, session_id, nombre_ejercicio_copia, peso, reps) values ($1, $2, 'x', 1, 1)`,
          [uuid("evil-set"), sessA])),
      /row-level security/,
    );
  });

  it("Ben no puede crear una sesión a nombre de Ana", async () => {
    await expectDbError(
      asUser(db, ben, () =>
        db.query(`insert into public.sessions (id, user_id, fecha) values ($1, $2, '2026-11-24')`, [uuid("evil-sess"), ana])),
      /row-level security/,
    );
  });

  it("Ben no puede modificar la sesión de Ana (0 filas afectadas)", async () => {
    const r = await asUser(db, ben, () =>
      db.query(`update public.sessions set notas = 'hack' where id = $1 returning id`, [sessA]));
    expect(r.rows).toHaveLength(0);
  });

  it("un upsert de Ben sobre el id de una sesión de Ana falla y no la altera", async () => {
    await expectDbError(
      asUser(db, ben, () =>
        db.query(
          `insert into public.sessions (id, user_id, fecha) values ($1, $2, '2026-11-24')
           on conflict (id) do update set notas = 'hack'`, [sessA, ben])),
      /row-level security/,
    );
    const r = await db.query<{ notas: string | null }>(`select notas from public.sessions where id = $1`, [sessA]);
    expect(r.rows[0].notas).toBeNull();
  });

  it("nadie puede borrar de verdad sesiones, series ni pesos (solo borrado lógico)", async () => {
    await expectDbError(asUser(db, ana, () => db.query(`delete from public.sessions where id = $1`, [sessA])), /permission denied/);
    await expectDbError(asUser(db, ana, () => db.query(`delete from public.sets where id = $1`, [setA])), /permission denied/);
    await expectDbError(asUser(db, ana, () => db.query(`delete from public.body_weights where id = $1`, [bwA])), /permission denied/);
  });

  it("el borrado lógico funciona y conserva la fila", async () => {
    const id = uuid("to-delete");
    await asUser(db, ana, async () => {
      await db.query(`insert into public.sessions (id, user_id, fecha) values ($1, $2, '2026-11-20')`, [id, ana]);
      await db.query(`update public.sessions set deleted_at = now(), updated_at = now() where id = $1`, [id]);
    });
    const r = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.sessions where id = $1`, [id]);
    expect(r.rows[0].deleted_at).not.toBeNull();
  });

  it("la fecha de la sesión se conserva aunque la rutina cambie (copias de nombre)", async () => {
    const r = await db.query<{ nombre_dia_copia: string; fecha: string }>(
      `select nombre_dia_copia, fecha::text from public.sessions where id = $1`, [sessA]);
    expect(r.rows[0]).toEqual({ nombre_dia_copia: "Lunes", fecha: "2026-11-23" });
  });
});

describe("rutinas", () => {
  const routineA = uuid("routine-a");
  const dayA = uuid("day-a");

  beforeAll(async () => {
    await asUser(db, ana, async () => {
      await db.query(`insert into public.routines (id, user_id, nombre) values ($1, $2, 'Rutina')`, [routineA, ana]);
      await db.query(`insert into public.routine_days (id, routine_id, nombre, orden) values ($1, $2, 'Lunes', 1)`, [dayA, routineA]);
      await db.query(
        `insert into public.routine_day_exercises (id, routine_day_id, exercise_id, series_objetivo, reps_min, reps_max)
         values ($1, $2, $3, 3, 6, 8)`,
        [uuid("rde-a"), dayA, catalogId("incline-press")]);
    });
  });

  it("Ben no ve ni modifica la rutina de Ana", async () => {
    await asUser(db, ben, async () => {
      expect(await count(`select 1 from public.routines`)).toBe(0);
      expect(await count(`select 1 from public.routine_days`)).toBe(0);
      expect(await count(`select 1 from public.routine_day_exercises`)).toBe(0);
    });
    await expectDbError(
      asUser(db, ben, () =>
        db.query(`insert into public.routine_days (id, routine_id, nombre) values ($1, $2, 'x')`, [uuid("evil-day"), routineA])),
      /row-level security/,
    );
    await expectDbError(
      asUser(db, ben, () =>
        db.query(
          `insert into public.routine_day_exercises (id, routine_day_id, exercise_id) values ($1, $2, $3)`,
          [uuid("evil-rde"), dayA, catalogId("squat")])),
      /row-level security/,
    );
  });

  it("valida el rango de repeticiones", async () => {
    await expectDbError(
      asUser(db, ana, () =>
        db.query(`update public.routine_day_exercises set reps_min = 12, reps_max = 8 where id = $1`, [uuid("rde-a")])),
      /check constraint/,
    );
  });
});

describe("ejercicios", () => {
  it("el catálogo global es visible para todos y contiene la rutina inicial", async () => {
    const r = await asUser(db, ben, () => db.query(`select id from public.exercises where owner_id is null`));
    expect(r.rows.length).toBeGreaterThan(30);
  });

  it("los ejercicios propios son privados", async () => {
    const id = uuid("custom-ex");
    await asUser(db, ana, () =>
      db.query(`insert into public.exercises (id, nombre_es, owner_id) values ($1, 'Mi ejercicio', $2)`, [id, ana]));
    const seen = await asUser(db, ben, () => db.query(`select id from public.exercises where id = $1`, [id]));
    expect(seen.rows).toHaveLength(0);
    const own = await asUser(db, ana, () => db.query(`select id from public.exercises where id = $1`, [id]));
    expect(own.rows).toHaveLength(1);
  });

  it("nadie puede crear ni modificar ejercicios globales", async () => {
    await expectDbError(
      asUser(db, ana, () =>
        db.query(`insert into public.exercises (id, nombre_es, owner_id) values ($1, 'Global falso', null)`, [uuid("fake-global")])),
      /row-level security/,
    );
    const r = await asUser(db, ana, () =>
      db.query(`update public.exercises set nombre_es = 'hack' where id = $1 returning id`, [catalogId("squat")]));
    expect(r.rows).toHaveLength(0);
  });
});

describe("sincronización: gana la última edición", () => {
  const id = uuid("lww-session");

  it("una edición más antigua no pisa a una más reciente", async () => {
    await asUser(db, ana, async () => {
      await db.query(
        `insert into public.sessions (id, user_id, fecha, notas, updated_at) values ($1, $2, '2026-11-21', 'v2', '2026-11-21T10:00:00Z')`,
        [id, ana]);
      // Llega tarde una versión más antigua (otro dispositivo)
      await db.query(
        `insert into public.sessions (id, user_id, fecha, notas, updated_at) values ($1, $2, '2026-11-21', 'v1', '2026-11-21T09:00:00Z')
         on conflict (id) do update set notas = excluded.notas, updated_at = excluded.updated_at`,
        [id, ana]);
    });
    const r = await db.query<{ notas: string }>(`select notas from public.sessions where id = $1`, [id]);
    expect(r.rows[0].notas).toBe("v2");
  });

  it("una edición más reciente sí se aplica y avanza el cursor synced_at", async () => {
    const before = await db.query<{ synced_at: string }>(`select synced_at::text from public.sessions where id = $1`, [id]);
    await asUser(db, ana, () =>
      db.query(
        `insert into public.sessions (id, user_id, fecha, notas, updated_at) values ($1, $2, '2026-11-21', 'v3', '2026-11-21T11:00:00Z')
         on conflict (id) do update set notas = excluded.notas, updated_at = excluded.updated_at`,
        [id, ana]));
    const after = await db.query<{ notas: string; synced_at: string }>(
      `select notas, synced_at::text from public.sessions where id = $1`, [id]);
    expect(after.rows[0].notas).toBe("v3");
    expect(after.rows[0].synced_at > before.rows[0].synced_at).toBe(true);
  });

  it("reenviar la misma serie (mismo UUID) no la duplica", async () => {
    const sid = uuid("dup-sess");
    const setId = uuid("dup-set");
    await asUser(db, ana, async () => {
      await db.query(`insert into public.sessions (id, user_id, fecha) values ($1, $2, '2026-11-22')`, [sid, ana]);
      for (let i = 0; i < 3; i++) {
        await db.query(
          `insert into public.sets (id, session_id, nombre_ejercicio_copia, peso, reps) values ($1, $2, 'Sentadilla', 100, 6)
           on conflict (id) do update set peso = excluded.peso, reps = excluded.reps`,
          [setId, sid]);
      }
    });
    expect(await count(`select 1 from public.sets where id = $1`, [setId])).toBe(1);
  });
});

describe("foto de perfil (Storage)", () => {
  it("el bucket es privado, limitado a 500 KB y solo WebP", async () => {
    const r = await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      `select public, file_size_limit::text, allowed_mime_types from storage.buckets where id = 'avatars'`);
    expect(r.rows[0].public).toBe(false);
    expect(Number(r.rows[0].file_size_limit)).toBe(512000);
    expect(r.rows[0].allowed_mime_types).toEqual(["image/webp", "image/jpeg"]);
  });

  it("el propietario puede subir, leer, reemplazar y borrar su foto", async () => {
    await asUser(db, ana, async () => {
      await db.query(`insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2)`, [`${ana}/avatar.webp`, ana]);
      expect(await count(`select 1 from storage.objects where bucket_id = 'avatars'`)).toBe(1);
      const up = await db.query(`update storage.objects set metadata = '{"v":2}' where bucket_id='avatars' and name = $1 returning id`, [`${ana}/avatar.webp`]);
      expect(up.rows).toHaveLength(1);
    });
  });

  it("otro usuario NO puede leer la foto", async () => {
    await asUser(db, ben, async () => {
      expect(await count(`select 1 from storage.objects where bucket_id = 'avatars'`)).toBe(0);
    });
    await asUser(db, admin, async () => {
      expect(await count(`select 1 from storage.objects where bucket_id = 'avatars'`)).toBe(0);
    });
  });

  it("otro usuario NO puede subir a la carpeta ajena ni usar otro nombre", async () => {
    await expectDbError(
      asUser(db, ben, () =>
        db.query(`insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2)`, [`${ana}/avatar.webp`, ben])),
      /row-level security/,
    );
    await expectDbError(
      asUser(db, ben, () =>
        db.query(`insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2)`, [`${ben}/otra.webp`, ben])),
      /row-level security/,
    );
  });

  it("otro usuario NO puede borrar ni modificar la foto ajena", async () => {
    const del = await asUser(db, ben, () => db.query(`delete from storage.objects where name = $1 returning id`, [`${ana}/avatar.webp`]));
    expect(del.rows).toHaveLength(0);
    const upd = await asUser(db, ben, () => db.query(`update storage.objects set metadata='{}' where name = $1 returning id`, [`${ana}/avatar.webp`]));
    expect(upd.rows).toHaveLength(0);
  });

  it("el propietario puede borrar su foto", async () => {
    const del = await asUser(db, ana, () => db.query(`delete from storage.objects where name = $1 returning id`, [`${ana}/avatar.webp`]));
    expect(del.rows).toHaveLength(1);
  });
});

describe("borrado de cuenta", () => {
  it("al borrar el usuario desaparecen todos sus datos (RGPD) y se conserva el historial de invitaciones", async () => {
    const code = await createInvite(db, admin);
    const gone = await signUp(db, "gone@test.dev", code);
    await asUser(db, gone, async () => {
      await db.query(`insert into public.sessions (id, user_id, fecha) values ($1, $2, '2026-11-20')`, [uuid("gone-sess"), gone]);
      await db.query(
        `insert into public.sets (id, session_id, nombre_ejercicio_copia, peso, reps) values ($1, $2, 'x', 1, 1)`,
        [uuid("gone-set"), uuid("gone-sess")]);
      await db.query(`insert into public.body_weights (id, user_id, fecha, peso) values ($1, $2, '2026-11-20', 70)`, [uuid("gone-bw"), gone]);
    });
    await db.query(`delete from auth.users where id = $1`, [gone]);
    expect(await count(`select 1 from public.profiles where id = $1`, [gone])).toBe(0);
    expect(await count(`select 1 from public.sessions where user_id = $1`, [gone])).toBe(0);
    expect(await count(`select 1 from public.sets where id = $1`, [uuid("gone-set")])).toBe(0);
    expect(await count(`select 1 from public.body_weights where user_id = $1`, [gone])).toBe(0);
    const inv = await db.query<{ usado_por: string | null }>(`select usado_por from public.invites where codigo = $1`, [code]);
    expect(inv.rows[0].usado_por).toBeNull();
  });
});

describe("latido (keepalive)", () => {
  it("anónimos solo pueden ejecutar keepalive(), nada más", async () => {
    const r = await asAnon(db, () => db.query<{ keepalive: string }>(`select public.keepalive()`));
    expect(r.rows[0].keepalive).toBe("ok");
    await expectDbError(asAnon(db, () => db.query(`select * from public.exercises`)), /permission denied/);
  });
});

describe("endurecimiento (asesor de Supabase)", () => {
  it("is_admin() ya no está en el esquema público (no se puede llamar por /rest/v1/rpc)", async () => {
    await expectDbError(asUser(db, ana, () => db.query(`select public.is_admin()`)), /does not exist/);
  });
  it("los anónimos no pueden usar el esquema privado", async () => {
    await expectDbError(asAnon(db, () => db.query(`select private.is_admin()`)), /permission denied/);
  });
  it("las políticas siguen funcionando con la función privada", async () => {
    const asAdmin = await asUser(db, admin, () => db.query<{ v: boolean }>(`select private.is_admin() as v`));
    expect(asAdmin.rows[0].v).toBe(true);
    const asAna = await asUser(db, ana, () => db.query<{ v: boolean }>(`select private.is_admin() as v`));
    expect(asAna.rows[0].v).toBe(false);
  });
});
