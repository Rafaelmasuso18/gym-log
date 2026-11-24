// Importa a la nube los datos exportados por la app anterior (ZIP descomprimido con Registro.csv,
// Rutina.csv y PesoCorporal.csv).
//   node scripts/import-legacy.ts --dir <carpeta> --email tu@correo [--dry-run]
// Usa la service_role, escribe en la cuenta indicada y es idempotente (ids deterministas): se puede
// repetir sin duplicar. La app descarga los datos en el siguiente arranque/sincronización.
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { catalogId } from "../src/lib/domain/catalog.ts";
import { idFromSlug } from "../src/lib/domain/ids.ts";
import { INITIAL_TEMPLATE } from "../src/lib/domain/templates.ts";
import { parseCsv, parseDateLoose } from "../src/lib/import.ts";
import { loadEnv, c } from "./lib/env.ts";

loadEnv();
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const dry = process.argv.includes("--dry-run");
const dir = arg("dir");
const email = arg("email")?.toLowerCase();
if (!dir || !email) {
  console.error("Uso: node scripts/import-legacy.ts --dir <carpeta> --email <correo> [--dry-run]");
  process.exit(1);
}

/** ejercicio_id de la app anterior → slug del catálogo de Gym Log. */
const SLUG: Record<string, string> = {
  "abdominales-maquina": "crunch",
  "aperturas-maquina": "chest-fly",
  "curl-bayesian-mancuernas": "bayesian-curl",
  "curl-biceps-polea-baja": "cable-curl",
  "curl-martillo": "hammer-curl",
  "curl-femoral-sentado": "seated-leg-curl",
  "gemelo-de-pie": "standing-calf-raise",
  "hombro-posterior-contractora": "rear-delt-fly",
  "jalon-pecho-barra": "lat-pulldown",
  "jalon-pecho-cerrado": "close-grip-pulldown",
  "kelsos-rucks": "kelso-shrug",
  "elev-lateral": "dumbbell-lateral-raise",
  "elev-lateral-polea": "cable-lateral-raise",
  fondos: "dips",
  "press-inclinado-maquina": "incline-press",
  "press-militar": "overhead-press",
  "peso-muerto-rumano": "romanian-deadlift",
  "remo-barra-polea-baja": "low-cable-row-bar",
  "remo-polea-baja-neutro": "neutral-grip-cable-row",
  "sentadilla-barra": "squat",
  "extension-cuadriceps": "leg-extension",
  "extension-triceps-cuerda": "triceps-rope-extension",
  abductores: "hip-abduction",
};

function table(file: string): Record<string, string>[] {
  const [h, ...rows] = parseCsv(readFileSync(join(dir!, file), "utf8"));
  return rows.map((r) => Object.fromEntries(h.map((k, i) => [k.trim(), (r[i] ?? "").trim()])));
}
const num = (s: string) => (s === "" ? null : Number(s.replace(",", ".")));
const bool = (s: string) => /^(true|1|si|sí|yes)$/i.test(s);

const registro = table("Registro.csv");
const rutina = table("Rutina.csv");
let pesos: Record<string, string>[] = [];
try {
  pesos = table("PesoCorporal.csv");
} catch {
  /* sin peso corporal */
}

const unknown = [...new Set([...registro, ...rutina].map((r) => r.Ejercicio_id).filter((id) => id && !SLUG[id]))];
if (unknown.length) {
  console.error(c.fail("Ejercicios sin equivalencia: " + unknown.join(", ")));
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: prof, error: pe } = await sb.from("profiles").select("id,nombre").eq("email", email).maybeSingle();
if (pe || !prof) throw new Error(`No existe la cuenta ${email}`);
const uid = prof.id as string;
const now = new Date().toISOString();

/* ---- Rutina: días y ejercicios (solo si la cuenta aún no tiene rutina) ---- */
const { data: existing } = await sb.from("routines").select("id").eq("user_id", uid).is("deleted_at", null).limit(1);
let routineId = existing?.[0]?.id as string | undefined;
const dayId = new Map<string, { id: string; nombre: string; color: string }>();
const days = [...new Set(rutina.map((r) => r.Dia))];
// Si la cuenta ya tiene rutina (p. ej. la plantilla inicial) se reutilizan SUS días por nombre.
const existingDays = routineId
  ? ((await sb.from("routine_days").select("id,nombre,color").eq("routine_id", routineId).is("deleted_at", null)).data ?? [])
  : [];

const rows = {
  routines: [] as object[],
  routine_days: [] as object[],
  routine_day_exercises: [] as object[],
};
if (!routineId) {
  routineId = idFromSlug(`legacy:${uid}:routine`);
  rows.routines.push({ id: routineId, user_id: uid, nombre: "Mi rutina", activa: true, updated_at: now });
}
days.forEach((d, i) => {
  const tpl = INITIAL_TEMPLATE.dias[i];
  const nombre = tpl && d.toLowerCase().startsWith(tpl.nombre.es.split(" ")[0].toLowerCase()) ? tpl.nombre.es : d;
  const color = tpl?.color ?? "indigo";
  const mine = existingDays.find((x) => x.nombre.toLowerCase().startsWith(d.toLowerCase()));
  if (existingDays.length) {
    if (mine) dayId.set(d, { id: mine.id, nombre: mine.nombre, color: mine.color });
    return;
  }
  const id = idFromSlug(`legacy:${uid}:day:${d}`);
  dayId.set(d, { id, nombre, color });
  if (rows.routines.length) {
    rows.routine_days.push({ id, routine_id: routineId, orden: i, nombre, color, updated_at: now });
    for (const r of rutina.filter((x) => x.Dia === d)) {
      rows.routine_day_exercises.push({
        id: idFromSlug(`legacy:${uid}:rde:${d}:${r.Orden}`),
        routine_day_id: id,
        exercise_id: catalogId(SLUG[r.Ejercicio_id]),
        orden: Number(r.Orden) - 1,
        series_objetivo: Number(r.Series_objetivo),
        reps_min: Number(r.Reps_min),
        reps_max: Number(r.Reps_max),
        unilateral: bool(r.Unilateral) ? true : null,
        updated_at: now,
      });
    }
  }
});

/* ---- Sesiones y series ---- */
const sessions = new Map<string, { id: string; fecha: string; dia: string; notas: string[] }>();
const sets: object[] = [];
const order = new Map<string, Map<string, number>>();
for (const r of registro) {
  const fecha = parseDateLoose(r.Fecha);
  const reps = num(r.Reps);
  if (!fecha || !reps || reps <= 0) continue;
  const k = `${fecha}|${r.Dia}`;
  if (!sessions.has(k)) sessions.set(k, { id: idFromSlug(`legacy:${uid}:session:${k}`), fecha, dia: r.Dia, notas: [] });
  const s = sessions.get(k)!;
  if (r.Notas) s.notas.push(`${r.Ejercicio}: ${r.Notas}`);
  const ex = order.get(k) ?? order.set(k, new Map()).get(k)!;
  if (!ex.has(r.Ejercicio_id)) ex.set(r.Ejercicio_id, ex.size);
  // Mismo orden que la rutina si el ejercicio está en ella
  const rutOrden = rutina.find((x) => x.Dia === r.Dia && x.Ejercicio_id === r.Ejercicio_id)?.Orden;
  const rir = num(r.RIR);
  sets.push({
    id: idFromSlug(`legacy:${uid}:set:${k}:${r.Ejercicio_id}:${r.Serie}`),
    session_id: s.id,
    exercise_id: catalogId(SLUG[r.Ejercicio_id]),
    nombre_ejercicio_copia: r.Ejercicio,
    orden_ejercicio: rutOrden ? Number(rutOrden) - 1 : 100 + ex.get(r.Ejercicio_id)!,
    orden: Number(r.Serie) || 1,
    peso: num(r.Peso_kg) ?? 0,
    reps,
    lado: null,
    rpe: rir !== null && rir >= 0 && rir <= 9 ? 10 - rir : null,
    updated_at: now,
  });
}
const sessionRows = [...sessions.values()].map((s) => {
  const d = dayId.get(s.dia);
  const ts = registro.filter((r) => r.Fecha === s.fecha && r.Dia === s.dia).map((r) => r.Timestamp).filter(Boolean).sort();
  const toIso = (t?: string) => (t ? new Date(t.replace(" ", "T")).toISOString() : null);
  return {
    id: s.id,
    user_id: uid,
    routine_day_id: d?.id ?? null,
    nombre_dia_copia: d?.nombre ?? s.dia,
    color_dia_copia: d?.color ?? "indigo",
    fecha: s.fecha,
    inicio: toIso(ts[0]),
    fin: toIso(ts[ts.length - 1]),
    notas: s.notas.join("\n") || null,
    updated_at: now,
  };
});
const bw = pesos
  .map((p) => ({ fecha: parseDateLoose(p.Fecha), peso: num(p.Peso_kg) }))
  .filter((p): p is { fecha: string; peso: number } => !!p.fecha && !!p.peso)
  .map((p) => ({ id: idFromSlug(`bw:${uid}:${p.fecha}`), user_id: uid, fecha: p.fecha, peso: p.peso, updated_at: now }));

console.log(c.bold(`Cuenta: ${email}`));
console.log(`  Rutina: ${rows.routines.length ? `se crea (${rows.routine_days.length} días, ${rows.routine_day_exercises.length} ejercicios)` : "ya existe, no se toca"}`);
console.log(`  Entrenos: ${sessionRows.length} · Series: ${sets.length} · Pesos corporales: ${bw.length}`);
for (const s of sessionRows) console.log(`    ${s.fecha}  ${s.nombre_dia_copia}  (${sets.filter((x) => (x as { session_id: string }).session_id === s.id).length} series)`);
if (dry) {
  console.log(c.warn("Simulación (--dry-run): no se ha escrito nada."));
  process.exit(0);
}

async function put(table: string, data: object[]) {
  if (!data.length) return;
  for (let i = 0; i < data.length; i += 200) {
    const { error } = await sb.from(table).upsert(data.slice(i, i + 200), { onConflict: "id" });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  console.log(c.ok(`${table}: ${data.length}`));
}
await put("routines", rows.routines);
await put("routine_days", rows.routine_days);
await put("routine_day_exercises", rows.routine_day_exercises);
await put("sessions", sessionRows);
await put("sets", sets);
await put("body_weights", bw);
console.log(c.ok("Listo. Abre la app: los datos se descargan al sincronizar."));
