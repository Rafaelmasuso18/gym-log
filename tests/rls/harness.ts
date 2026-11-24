import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");

export async function createDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(root, "tests", "rls", "stubs.sql"), "utf8"));
  const dir = join(root, "supabase", "migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, f), "utf8"));
  }
  return db;
}

export type Db = PGlite;

/** Ejecuta `fn` con el rol `authenticated` y el uid indicado (como haría PostgREST). */
export async function asUser<T>(db: Db, uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

/** Sin sesión (clave anónima). */
export async function asAnon<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role;`);
  }
}

/** Crea una cuenta sin invitación con un token de aprovisionamiento (como hace la service_role). */
export async function provision(db: Db, email: string, rol: "user" | "admin", nombre = "Prov"): Promise<string> {
  const token = "tok-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  await db.query(`insert into public.provision_tokens (token, rol) values ($1, $2)`, [token, rol]);
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('provision_token', $2::text, 'nombre', $3::text)) returning id`,
    [email, token, nombre],
  );
  return r.rows[0].id;
}

export async function createAdmin(db: Db, email = "admin@test.dev"): Promise<string> {
  return provision(db, email, "admin", "Admin");
}

export async function createInvite(db: Db, adminId: string): Promise<string> {
  const r = await asUser(db, adminId, () =>
    db.query<{ codigo: string }>(`insert into public.invites (creado_por) values ($1) returning codigo`, [adminId]),
  );
  return r.rows[0].codigo;
}

/** Registro vía invitación, igual que hace GoTrue (insert en auth.users con metadatos). */
export async function signUp(db: Db, email: string, invite: string, nombre = "Test"): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data)
     values ($1, jsonb_build_object('invite', $2::text, 'nombre', $3::text, 'idioma', 'en')) returning id`,
    [email, invite, nombre],
  );
  return r.rows[0].id;
}

export async function makeUser(db: Db, adminId: string, email: string): Promise<string> {
  const code = await createInvite(db, adminId);
  return signUp(db, email, code);
}

/** Debe lanzar un error de base de datos (RLS, permisos, restricciones…). */
export async function expectDbError(p: Promise<unknown>, pattern?: RegExp): Promise<void> {
  let err: unknown = null;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  if (!err) throw new Error("Se esperaba un error de base de datos y no hubo ninguno");
  if (pattern && !pattern.test(String((err as Error).message))) {
    throw new Error(`Error inesperado: ${(err as Error).message}`);
  }
}
