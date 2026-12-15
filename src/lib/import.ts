import { CATALOG, catalogId } from "./domain/catalog.ts";
import { isDateStr } from "./domain/dates.ts";
import { idFromSlug } from "./domain/ids.ts";
import { parseDecimal } from "./domain/numbers.ts";

/** Importador de entrenos desde CSV (p. ej. exportado de Excel / de otra app). Todo puro y testeado. */

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const counts = { ";": 0, ",": 0, "\t": 0 } as Record<string, number>;
  let q = false;
  for (const ch of firstLine) {
    if (ch === '"') q = !q;
    else if (!q && ch in counts) counts[ch]++;
  }
  const delim = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

const ALIASES: Record<string, string[]> = {
  fecha: ["fecha", "date", "fechaentreno", "day_date", "daydate", "workoutdate", "fechadelentreno"],
  dia: ["dia", "day", "rutina", "workout", "sesion", "session", "nombredia", "diaderutina", "routine", "entreno"],
  ejercicio: ["ejercicio", "exercise", "movimiento", "exercisename", "nombreejercicio", "nombre"],
  serie: ["serie", "set", "setnumber", "nserie", "numeroserie", "series", "setno"],
  peso: ["pesokg", "peso", "weight", "weightkg", "kg", "carga", "pesolevantado"],
  reps: ["reps", "repeticiones", "repetitions", "rep", "repeticion"],
  lado: ["lado", "side"],
  rpe: ["rpe"],
  segundos: ["segundos", "seconds", "seg", "secs", "tiempo", "time", "duracion", "duration"],
  notas: ["notas", "notes", "notassesion", "nota", "comentarios"],
};

export type Field = keyof typeof ALIASES;

export function detectColumns(header: string[]): Partial<Record<Field, number>> {
  const out: Partial<Record<Field, number>> = {};
  const h = header.map(norm);
  for (const [field, names] of Object.entries(ALIASES) as [Field, string[]][]) {
    const idx = h.findIndex((x) => names.map(norm).includes(x));
    if (idx >= 0) out[field] = idx;
  }
  return out;
}

export function parseDateLoose(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/))) {
    d = +m[1];
    mo = +m[2];
    y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // mm/dd/aaaa evidente
  } else if (/^\d{5}(\.\d+)?$/.test(s) && +s > 30000 && +s < 70000) {
    // número de serie de Excel
    const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86_400_000);
    [y, mo, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
  } else return null;
  const out = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isDateStr(out) ? out : null;
}

function parseLado(raw: string): "I" | "D" | null {
  const s = norm(raw);
  if (["i", "izq", "izquierdo", "izquierda", "l", "left"].includes(s)) return "I";
  if (["d", "der", "derecho", "derecha", "r", "right"].includes(s)) return "D";
  return null;
}

export interface ImportSet {
  id: string;
  exerciseName: string;
  serie: number;
  lado: "I" | "D" | null;
  peso: number;
  reps: number;
  rpe: number | null;
  /** Series por tiempo (reps = 1) */
  segundos: number | null;
  ordenEjercicio: number;
}

export interface ImportSession {
  id: string;
  fecha: string;
  dia: string;
  notas: string | null;
  sets: ImportSet[];
}

export interface ParsedImport {
  sessions: ImportSession[];
  columns: Partial<Record<Field, number>>;
  skipped: { row: number; reason: "no_date" | "no_exercise" | "no_reps" }[];
  missing: Field[];
}

/** Convierte las filas del CSV en sesiones y series. Los ids son deterministas: reimportar no duplica. */
export function parseImport(rows: string[][], userId: string): ParsedImport {
  const [header = [], ...body] = rows;
  const columns = detectColumns(header);
  // Hace falta reps o, para ejercicios por tiempo, segundos.
  const missing = (["fecha", "ejercicio", "reps"] as Field[]).filter((f) => columns[f] === undefined && !(f === "reps" && columns.segundos !== undefined));
  const result: ParsedImport = { sessions: [], columns, skipped: [], missing };
  if (missing.length) return result;
  const get = (r: string[], f: Field) => (columns[f] !== undefined ? (r[columns[f]!] ?? "").trim() : "");

  const sessions = new Map<string, ImportSession>();
  const counters = new Map<string, number>();
  const order = new Map<string, Map<string, number>>();
  body.forEach((r, i) => {
    const fecha = parseDateLoose(get(r, "fecha"));
    if (!fecha) return void result.skipped.push({ row: i + 2, reason: "no_date" });
    const ejercicio = get(r, "ejercicio");
    if (!ejercicio) return void result.skipped.push({ row: i + 2, reason: "no_exercise" });
    const segRaw = parseDecimal(get(r, "segundos"));
    const segundos = segRaw !== null && segRaw > 0 ? Math.min(36000, Math.round(segRaw)) : null;
    const reps = segundos ? 1 : parseDecimal(get(r, "reps"));
    if (reps === null || reps <= 0) return void result.skipped.push({ row: i + 2, reason: "no_reps" });
    const dia = get(r, "dia");
    const key = `${fecha}|${norm(dia)}`;
    let s = sessions.get(key);
    if (!s) {
      s = { id: idFromSlug(`import:${userId}:${key}`), fecha, dia, notas: get(r, "notas") || null, sets: [] };
      sessions.set(key, s);
    }
    const exOrder = order.get(key) ?? order.set(key, new Map()).get(key)!;
    if (!exOrder.has(norm(ejercicio))) exOrder.set(norm(ejercicio), exOrder.size);
    const lado = parseLado(get(r, "lado"));
    const ck = `${key}|${norm(ejercicio)}|${lado ?? ""}`;
    const given = parseDecimal(get(r, "serie"));
    const serie = given !== null && given > 0 ? Math.round(given) : (counters.get(ck) ?? 0) + 1;
    counters.set(ck, serie);
    const peso = Math.min(1000, Math.max(0, parseDecimal(get(r, "peso")) ?? 0));
    const rpe = parseDecimal(get(r, "rpe"));
    s.sets.push({
      id: idFromSlug(`import:${userId}:${key}:${norm(ejercicio)}:${serie}:${lado ?? ""}`),
      exerciseName: ejercicio.slice(0, 120),
      serie,
      lado,
      peso,
      reps: Math.min(1000, Math.round(reps)),
      rpe: rpe !== null && rpe >= 1 && rpe <= 10 ? rpe : null,
      segundos,
      ordenEjercicio: exOrder.get(norm(ejercicio))!,
    });
  });
  result.sessions = [...sessions.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  return result;
}

/** Busca el ejercicio del catálogo cuyo nombre (ES o EN) coincide con el texto importado. */
export function matchCatalog(name: string): string | null {
  const n = norm(name);
  if (!n) return null;
  const hit = CATALOG.find((e) => norm(e.es) === n || norm(e.en) === n || e.slug.replace(/-/g, "") === n);
  if (hit) return catalogId(hit.slug);
  // coincidencia flexible: uno contiene al otro (p. ej. "Press inclinado con barra")
  const partial = CATALOG.find((e) => n.length >= 6 && (norm(e.es).includes(n) || n.includes(norm(e.es)) || norm(e.en).includes(n) || n.includes(norm(e.en))));
  return partial ? catalogId(partial.slug) : null;
}
