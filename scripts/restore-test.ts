// Prueba de restauración de una copia de seguridad, sin tocar producción:
//   node scripts/restore-test.ts <carpeta-dump>
// Crea un Postgres vacío en memoria (PGlite), aplica las migraciones del repositorio, carga los datos
// del volcado (cuentas y public) y comprueba que cada tabla tiene las mismas filas que el volcado y
// que las relaciones (series → sesiones → usuarios) son coherentes. Si falla, la copia no sirve.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2] ?? "dump";
const root = fileURLToPath(new URL("../", import.meta.url));

interface Block {
  table: string;
  columns: string[];
  rows: (string | null)[][];
}

/** Lee los bloques `COPY tabla (cols) FROM stdin;` en formato texto de Postgres. */
function parseCopy(sql: string): Block[] {
  const out: Block[] = [];
  const re = /^COPY ([\w."]+) \(([^)]*)\) FROM stdin;\r?\n([\s\S]*?)^\\\.\r?$/gm;
  const unescape = (v: string): string | null =>
    v === "\\N"
      ? null
      : v.replace(/\\(.)/g, (_, c: string) => ({ t: "\t", n: "\n", r: "\r", b: "\b", f: "\f", v: "\v", "\\": "\\" })[c] ?? c);
  for (const m of sql.matchAll(re)) {
    out.push({
      table: m[1].replace(/"/g, ""),
      columns: m[2].split(",").map((c) => c.trim().replace(/"/g, "")),
      rows: m[3]
        .split(/\r?\n/)
        .filter((l) => l.length > 0)
        .map((l) => l.split("\t").map(unescape)),
    });
  }
  return out;
}

const db = new PGlite();
await db.exec(readFileSync(join(root, "tests", "rls", "stubs.sql"), "utf8"));
const migrations = join(root, "supabase", "migrations");
for (const f of readdirSync(migrations).filter((x) => x.endsWith(".sql")).sort()) {
  await db.exec(readFileSync(join(migrations, f), "utf8"));
}
// Como en una restauración real: sin triggers (el alta de usuarios exige invitación y los triggers
// de sincronización cambiarían las marcas de tiempo).
await db.exec("set session_replication_role = replica");
// Paso 3 del README: las migraciones ya crean el catálogo global y el volcado también lo trae.
await db.exec("delete from public.exercises where owner_id is null");

const errors: string[] = [];
const expected = new Map<string, number>();

// Cuentas: el stub de auth.users solo tiene algunas columnas; se cargan id y email.
for (const b of parseCopy(readFileSync(join(dir, "auth-data.sql"), "utf8")).filter((x) => x.table === "auth.users")) {
  const iId = b.columns.indexOf("id");
  const iEmail = b.columns.indexOf("email");
  for (const r of b.rows) await db.query("insert into auth.users (id, email) values ($1, $2)", [r[iId], r[iEmail]]);
  expected.set("auth.users", b.rows.length);
}

// Datos de la app, en orden de dependencias.
const ORDER = ["profiles", "invites", "provision_tokens", "exercises", "routines", "routine_days", "routine_day_exercises", "sessions", "sets", "body_weights", "weekly_summaries", "goals"];
const blocks = parseCopy(readFileSync(join(dir, "public-data.sql"), "utf8")).filter((b) => b.table.startsWith("public."));
blocks.sort((a, b) => ORDER.indexOf(a.table.slice(7)) - ORDER.indexOf(b.table.slice(7)));
for (const b of blocks) {
  const cols = b.columns.map((c) => `"${c}"`).join(", ");
  const params = b.columns.map((_, i) => `$${i + 1}`).join(", ");
  try {
    for (const r of b.rows) await db.query(`insert into ${b.table} (${cols}) values (${params})`, r);
  } catch (e) {
    errors.push(`${b.table}: ${(e as Error).message}`);
  }
  expected.set(b.table, b.rows.length);
}

console.log("Tabla".padEnd(30), "Volcado", "Restaurado");
for (const [table, n] of expected) {
  const got = Number((await db.query<{ n: string }>(`select count(*)::text as n from ${table}`)).rows[0].n);
  console.log(table.padEnd(30), String(n).padStart(7), String(got).padStart(10));
  if (got !== n) errors.push(`${table}: ${n} en el volcado, ${got} restauradas`);
}

// Coherencia: nada huérfano.
const orphans: [string, string][] = [
  ["series sin sesión", "select count(*)::text as n from public.sets s left join public.sessions x on x.id = s.session_id where x.id is null"],
  ["sesiones sin usuario", "select count(*)::text as n from public.sessions s left join public.profiles p on p.id = s.user_id where p.id is null"],
  ["perfiles sin cuenta", "select count(*)::text as n from public.profiles p left join auth.users u on u.id = p.id where u.id is null"],
];
for (const [label, q] of orphans) {
  const n = Number((await db.query<{ n: string }>(q)).rows[0].n);
  if (n) errors.push(`${n} ${label}`);
}

if (errors.length) {
  for (const e of errors) console.error(`::error::${e}`);
  process.exit(1);
}
console.log("\nRestauración de prueba correcta: todas las filas cargan y no hay datos huérfanos.");
