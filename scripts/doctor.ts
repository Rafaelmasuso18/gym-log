// npm run doctor            → comprobaciones de solo lectura
// npm run doctor -- --deep  → además prueba RLS de verdad con dos usuarios temporales (se borran al terminar)
import { createClient } from "@supabase/supabase-js";
import { globalExercises } from "../src/lib/domain/catalog.ts";
import { loadEnv, c } from "./lib/env.ts";
import { provisionUser } from "./lib/provision.ts";

loadEnv();
const deep = process.argv.includes("--deep");
let failures = 0;
let warnings = 0;

const ok = (m: string) => console.log(c.ok(m));
const bad = (m: string, hint?: string) => {
  failures++;
  console.log(c.fail(m));
  if (hint) console.log("   " + c.dim(hint));
};
const warn = (m: string, hint?: string) => {
  warnings++;
  console.log(c.warn(m));
  if (hint) console.log("   " + c.dim(hint));
};
const section = (t: string) => console.log("\n" + c.bold(t));

async function http(url: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  } catch {
    return null;
  }
}

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const APP = (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");

section("Variables de entorno");
for (const [k, v, req] of [
  ["NEXT_PUBLIC_SUPABASE_URL", URL_, true],
  ["NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON, true],
  ["SUPABASE_SERVICE_ROLE_KEY", SERVICE, true],
  ["APP_URL", APP, false],
] as const) {
  if (v) ok(`${k} definida`);
  else if (req) bad(`${k} no está definida`, "Cópiala de Supabase → Project Settings → API a .env.local");
  else warn(`${k} no está definida`, "Pon la URL de Vercel para comprobar también el despliegue");
}
if (URL_ && !URL_.startsWith("https://")) warn("NEXT_PUBLIC_SUPABASE_URL no usa https");
if (SERVICE && ANON && SERVICE === ANON) bad("La service_role es igual que la clave anónima");

if (URL_ && ANON) {
  section("Supabase: conectividad");
  const health = await http(`${URL_}/auth/v1/health`, { headers: { apikey: ANON } });
  if (health?.ok) ok("Auth responde");
  else bad("Auth no responde", "¿El proyecto está pausado? Reanúdalo en supabase.com/dashboard");
  const rpc = await http(`${URL_}/rest/v1/rpc/keepalive`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" }, body: "{}" });
  if (rpc?.ok) ok("API REST y función keepalive() responden (migraciones aplicadas)");
  else bad("keepalive() no responde", "Aplica las migraciones: supabase db push");

  section("Base de datos y RLS");
  const anonSessions = await http(`${URL_}/rest/v1/sessions?select=id&limit=1`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
  if (anonSessions) {
    const body = await anonSessions.text();
    if (anonSessions.status === 401 || anonSessions.status === 403 || body.trim() === "[]") ok(`Anónimo no puede leer entrenos (HTTP ${anonSessions.status})`);
    else bad("¡Un usuario anónimo puede leer 'sessions'!", "Revisa las políticas RLS (migración 20261124000003_rls.sql)");
  }
  if (SERVICE) {
    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    for (const t of ["profiles", "invites", "exercises", "routines", "routine_days", "routine_day_exercises", "sessions", "sets", "body_weights", "weekly_summaries", "goals"]) {
      const { error } = await admin.from(t).select("*", { head: true, count: "exact" }).limit(1);
      if (error) bad(`Falta la tabla ${t}: ${error.message}`);
      else ok(`Tabla ${t}`);
    }
    const { count } = await admin.from("exercises").select("*", { head: true, count: "exact" }).is("owner_id", null);
    const expected = globalExercises().length;
    if (count === expected) ok(`Catálogo global: ${count} ejercicios`);
    else warn(`Catálogo global: ${count ?? 0} en la base, ${expected} en el código`, "Ejecuta npm run gen:exercises y aplica la migración");
    const { data: bucket, error: be } = await admin.storage.getBucket("avatars");
    if (be || !bucket) bad("Falta el bucket 'avatars'", "Migración 20261124000005_storage.sql");
    else {
      if (bucket.public) bad("El bucket 'avatars' es PÚBLICO");
      else ok("Bucket 'avatars' privado");
      if (bucket.file_size_limit === 512000) ok("Límite de 500 KB en el bucket");
      else warn(`Límite del bucket: ${bucket.file_size_limit ?? "sin límite"}`);
    }
    const { data: admins } = await admin.from("profiles").select("id").eq("rol", "admin");
    if (admins?.length) ok(`${admins.length} administrador(es)`);
    else warn("Aún no hay administrador", "Ejecuta: npm run create-admin");

    if (deep) {
      section("RLS en vivo (dos usuarios temporales)");
      const mk = async (n: string) => {
        const email = `doctor-${n}-${Date.now()}@gymlog.invalid`;
        const password = `Dr-${crypto.randomUUID()}`;
        const { data, error } = await provisionUser(admin, { email, password, nombre: `doctor ${n}`, rol: "user" });
        if (error || !data) throw error ?? new Error("sin usuario");
        const c2 = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
        const { error: e2 } = await c2.auth.signInWithPassword({ email, password });
        if (e2) throw e2;
        return { id: data.user.id, client: c2 };
      };
      const created: string[] = [];
      try {
        const a = await mk("a");
        created.push(a.id);
        const b = await mk("b");
        created.push(b.id);
        const sid = crypto.randomUUID();
        const ins = await a.client.from("sessions").insert({ id: sid, user_id: a.id, fecha: "2026-01-01", nombre_dia_copia: "doctor" });
        if (ins.error) bad(`A no puede crear su sesión: ${ins.error.message}`);
        else ok("A crea su sesión");
        const seen = await b.client.from("sessions").select("id").eq("id", sid);
        if (seen.data?.length === 0) ok("B NO ve la sesión de A");
        else bad("¡B ve la sesión de A!");
        const hack = await b.client.from("sessions").update({ notas: "hack" }).eq("id", sid).select();
        if (hack.data?.length === 0) ok("B NO puede modificar la sesión de A");
        else bad("¡B modificó la sesión de A!");
        const del = await a.client.from("sessions").delete().eq("id", sid);
        if (del.error) ok("Nadie puede borrar de verdad una sesión (solo borrado lógico)");
        else bad("Se pudo borrar una sesión de forma física");
        const inv = await a.client.from("invites").select("codigo");
        if ((inv.data?.length ?? 0) === 0) ok("Un usuario normal no ve invitaciones");
        else bad("Un usuario normal ve invitaciones");
        const role = await a.client.from("profiles").update({ rol: "admin" }).eq("id", a.id);
        if (role.error) ok("Un usuario no puede darse rol de administrador");
        else bad("¡Un usuario pudo cambiar su rol!");
      } catch (e) {
        bad(`Prueba en vivo fallida: ${(e as Error).message}`);
      } finally {
        for (const id of created) await admin.auth.admin.deleteUser(id);
        ok(`Usuarios temporales eliminados (${created.length})`);
      }
    }
  } else {
    warn("Sin SUPABASE_SERVICE_ROLE_KEY se omiten las comprobaciones de tablas y bucket");
  }
}

section("Despliegue");
if (!APP) warn("APP_URL no definida: se omite");
else {
  const h = await http(`${APP}/api/health`);
  if (h?.ok) {
    const j = (await h.json()) as { build?: string; supabase?: boolean };
    ok(`App en línea (build ${String(j.build).slice(0, 7)})`);
    if (j.supabase) ok("La app tiene Supabase configurado");
    else bad("La app desplegada no tiene NEXT_PUBLIC_SUPABASE_URL", "Añade las variables en Vercel y vuelve a desplegar");
    for (const [hn, re] of [
      ["content-security-policy", /default-src 'self'/],
      ["strict-transport-security", /max-age=/],
      ["x-content-type-options", /nosniff/],
      ["x-frame-options", /DENY/],
      ["referrer-policy", /./],
    ] as const) {
      if (re.test(h.headers.get(hn) ?? "")) ok(`Cabecera ${hn}`);
      else bad(`Falta la cabecera ${hn}`);
    }
    const m = await http(`${APP}/manifest.webmanifest`);
    if (m?.ok) ok("Manifest de la PWA");
    else bad("No se encuentra el manifest");
    const sw = await http(`${APP}/sw.js`);
    if (sw?.ok) ok("Service worker");
    else bad("No se encuentra sw.js");
    const prot = await fetch(`${APP}/today`, { redirect: "manual" }).catch(() => null);
    if (prot && [301, 302, 303, 307, 308].includes(prot.status)) ok("Las rutas protegidas redirigen a /login sin sesión");
    else warn(`/today sin sesión devuelve ${prot?.status}`);
  } else bad(`No se pudo contactar con ${APP}/api/health`);
}

console.log("\n" + (failures ? c.fail(`${failures} problema(s), ${warnings} aviso(s)`) : c.ok(`Todo en orden${warnings ? ` (${warnings} aviso/s)` : ""}`)));
process.exit(failures ? 1 : 0);
