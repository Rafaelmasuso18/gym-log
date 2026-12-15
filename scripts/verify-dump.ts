// Comprueba un volcado de `supabase db dump` antes de cifrarlo y guardarlo.
//   node scripts/verify-dump.ts <carpeta>
// Falla (código 1) si falta un archivo, está vacío o no contiene las tablas clave. Imprime un
// resumen en Markdown (filas por tabla) que la Action añade al resumen del job.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "dump";
const errors: string[] = [];

function read(name: string): string {
  const p = join(dir, name);
  if (!existsSync(p)) {
    errors.push(`Falta ${name}`);
    return "";
  }
  if (statSync(p).size === 0) errors.push(`${name} está vacío`);
  return readFileSync(p, "utf8");
}

/** Cuenta las filas de cada bloque `COPY tabla (...) FROM stdin; ... \.` */
export function copyRowCounts(sql: string): Map<string, number> {
  const counts = new Map<string, number>();
  const re = /^COPY ([\w."]+) \([^)]*\) FROM stdin;\r?\n([\s\S]*?)^\\\.\r?$/gm;
  for (const m of sql.matchAll(re)) {
    const table = m[1].replace(/"/g, "");
    const rows = m[2].split(/\r?\n/).filter((l) => l.length > 0).length;
    counts.set(table, (counts.get(table) ?? 0) + rows);
  }
  return counts;
}

const schema = read("schema.sql");
const publicData = read("public-data.sql");
const authData = read("auth-data.sql");

for (const t of ["profiles", "sessions", "sets", "routines", "exercises", "body_weights"]) {
  if (schema && !new RegExp(`CREATE TABLE (IF NOT EXISTS )?"?public"?\\."?${t}"?`).test(schema)) errors.push(`El esquema no contiene public.${t}`);
}

const pub = copyRowCounts(publicData);
const auth = copyRowCounts(authData);
const KEY = ["public.profiles", "public.exercises", "public.routines", "public.sessions", "public.sets", "public.body_weights"];
for (const t of KEY) if (!pub.has(t)) errors.push(`El volcado de datos no incluye ${t}`);
if ((pub.get("public.exercises") ?? 0) === 0) errors.push("El catálogo de ejercicios está vacío: el volcado no es fiable");
if ((auth.get("auth.users") ?? 0) === 0) errors.push("No hay usuarios en auth.users: el volcado de cuentas no es fiable");
if ((auth.get("auth.users") ?? 0) !== (pub.get("public.profiles") ?? 0)) {
  errors.push(`Usuarios (${auth.get("auth.users") ?? 0}) y perfiles (${pub.get("public.profiles") ?? 0}) no coinciden`);
}

console.log("### Copia de seguridad\n");
console.log("| Tabla | Filas |\n|---|---:|");
for (const t of [...KEY, "public.routine_days", "public.routine_day_exercises", "public.weekly_summaries", "public.goals", "public.invites", "auth.users"]) {
  console.log(`| ${t} | ${(t.startsWith("auth.") ? auth : pub).get(t) ?? 0} |`);
}
if (errors.length) {
  console.log(`\n**Errores:**\n${errors.map((e) => `- ${e}`).join("\n")}`);
  for (const e of errors) console.error(`::error::${e}`);
  process.exit(1);
}
console.log("\nVolcado verificado.");
