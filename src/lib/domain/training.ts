import { addDays, diffDays, weekStart, weekdayIndex } from "./dates.ts";
import { round1, round2 } from "./numbers.ts";

/** Una serie "limpia" para cálculos (sin borradas). */
export interface SetLite {
  peso: number;
  reps: number;
  lado?: "I" | "D" | null;
  orden?: number;
  /** Serie por tiempo: duración en segundos (reps = 1). No cuenta para volumen ni 1RM. */
  segundos?: number | null;
}

export const isTimedSet = (s: Pick<SetLite, "segundos">): boolean => (s.segundos ?? 0) > 0;

/** 1RM estimado. Epley hasta 12 reps; por encima la estimación no es fiable → null. */
export function estimate1RM(peso: number, reps: number): number | null {
  if (peso <= 0 || reps <= 0 || reps > 12) return null;
  if (reps === 1) return peso;
  return round1(peso * (1 + reps / 30));
}

export function setVolume(s: SetLite): number {
  return isTimedSet(s) ? 0 : s.peso * s.reps;
}

export function totalVolume(sets: SetLite[]): number {
  return Math.round(sets.reduce((a, s) => a + setVolume(s), 0));
}

export function maxWeight(sets: SetLite[]): number {
  return sets.reduce((m, s) => (s.reps > 0 ? Math.max(m, s.peso) : m), 0);
}

export function best1RM(sets: SetLite[]): number {
  return sets.reduce((m, s) => (isTimedSet(s) ? m : Math.max(m, estimate1RM(s.peso, s.reps) ?? 0)), 0);
}

export function maxSeconds(sets: SetLite[]): number {
  return sets.reduce((m, s) => Math.max(m, s.segundos ?? 0), 0);
}

/** Incremento sugerido de peso: pasos pequeños para cargas ligeras (polea, laterales). */
export function weightIncrement(peso: number): number {
  if (peso < 10) return 0.5;
  if (peso < 25) return 1;
  if (peso < 60) return 2.5;
  return 2.5;
}

export interface ProgressionInput {
  /** Series de la última sesión con este ejercicio (todas las del ejercicio, ambos lados) */
  lastSets: SetLite[];
  seriesObjetivo: number;
  repsMin: number;
  repsMax: number;
  unilateral?: boolean;
}

export type ProgressionAdvice =
  | { kind: "increase"; peso: number; from: number }
  | { kind: "keep"; peso: number }
  | { kind: "none" };

/**
 * Doble progresión: cuando en TODAS las series de trabajo (al peso más alto usado) se alcanza el tope
 * del rango de repeticiones, se sugiere subir peso. Si no, mantener ese peso.
 */
export function doubleProgression(i: ProgressionInput): ProgressionAdvice {
  const sets = i.lastSets.filter((s) => s.reps > 0);
  if (!sets.length) return { kind: "none" };
  const top = Math.max(...sets.map((s) => s.peso));
  const working = sets.filter((s) => s.peso === top);
  const needed = i.seriesObjetivo * (i.unilateral ? 2 : 1);
  const allAtTop = working.length >= needed && working.every((s) => s.reps >= i.repsMax);
  if (allAtTop) {
    return { kind: "increase", from: top, peso: round2(top + weightIncrement(top)) };
  }
  return { kind: "keep", peso: top };
}

/* ------------------------------------------------------------------ Récords */

export interface RecordBest {
  peso: number;
  e1rm: number;
  volumen: number;
  segundos: number;
}

export function bestsOf(sets: SetLite[]): RecordBest {
  return {
    peso: maxWeight(sets.filter((s) => !isTimedSet(s))),
    e1rm: best1RM(sets),
    volumen: sets.reduce((m, s) => Math.max(m, setVolume(s)), 0),
    segundos: maxSeconds(sets),
  };
}

export type RecordKind = "peso" | "e1rm" | "volumen" | "segundos";

/**
 * ¿Esta serie bate algún récord previo? `previous` son las series de sesiones ANTERIORES (y de
 * esta sesión antes de la actual). Sin historial previo no hay récord (la primera vez no cuenta).
 */
export function detectRecords(previous: SetLite[], candidate: SetLite): RecordKind[] {
  const prev = previous.filter((s) => s.reps > 0);
  if (!prev.length || candidate.reps <= 0) return [];
  if (isTimedSet(candidate)) {
    // Por tiempo: récord si dura más que nunca (con el mismo peso o más).
    const best = maxSeconds(prev.filter((s) => s.peso <= candidate.peso));
    return best > 0 && (candidate.segundos ?? 0) > best ? ["segundos"] : [];
  }
  if (candidate.peso <= 0) return [];
  const b = bestsOf(prev);
  const out: RecordKind[] = [];
  if (candidate.peso > b.peso) out.push("peso");
  const e = estimate1RM(candidate.peso, candidate.reps);
  if (e !== null && e > b.e1rm) out.push("e1rm");
  if (candidate.peso * candidate.reps > b.volumen && !out.includes("peso")) out.push("volumen");
  return out;
}

/* ------------------------------------------------------------- Día sugerido */

export interface DayLite {
  id: string;
  orden: number;
  /** Nombre del día en la rutina ("Miércoles · Pierna"); si empieza por un día de la semana, manda. */
  nombre?: string;
}

const WEEKDAYS: string[][] = [
  ["lunes", "lun", "monday", "mon"],
  ["martes", "mar", "tuesday", "tue", "tues"],
  ["miercoles", "mie", "mier", "wednesday", "wed"],
  ["jueves", "jue", "thursday", "thu", "thur", "thurs"],
  ["viernes", "vie", "friday", "fri"],
  ["sabado", "sab", "saturday", "sat"],
  ["domingo", "dom", "sunday", "sun"],
];

/** 0 = lunes … 6 = domingo si el nombre del día EMPIEZA por un día de la semana (ES/EN); si no, null. */
export function weekdayOfName(nombre: string | undefined): number | null {
  if (!nombre) return null;
  const first = nombre
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .split(/[^a-z]+/)[0];
  const i = WEEKDAYS.findIndex((names) => names.includes(first));
  return i >= 0 ? i : null;
}

export interface SessionLite {
  fecha: string;
  routine_day_id: string | null;
}

/**
 * Día sugerido para `today`:
 *  1. Si ya hay una sesión hoy de un día de la rutina → ese día (se está retomando).
 *  2. Si algún día de la rutina se llama como el día de la semana de hoy ("Miércoles · Pierna"
 *     un miércoles) → ese día, aunque no se haya entrenado en varios días. Así la rutina no se
 *     desincroniza del calendario al saltarse entrenos.
 *  3. Si no (fin de semana, o días sin nombre de día de la semana), el siguiente en la rotación después del último día entrenado que aún no se haya
 *     hecho esta semana. Si ya se hicieron todos esta semana, se empieza otra vuelta.
 *  4. Sin historial → el primer día.
 */
export function suggestDay(days: DayLite[], sessions: SessionLite[], today: string): string | null {
  const ordered = [...days].sort((a, b) => a.orden - b.orden);
  if (!ordered.length) return null;
  const ids = new Set(ordered.map((d) => d.id));
  const relevant = sessions
    .filter((s) => s.routine_day_id && ids.has(s.routine_day_id) && s.fecha <= today)
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));

  const todays = relevant.filter((s) => s.fecha === today);
  if (todays.length) return todays[todays.length - 1].routine_day_id;

  const byWeekday = ordered.find((d) => weekdayOfName(d.nombre) === weekdayIndex(today));
  if (byWeekday) return byWeekday.id;

  if (!relevant.length) return ordered[0].id;

  const last = relevant[relevant.length - 1];
  const lastIdx = ordered.findIndex((d) => d.id === last.routine_day_id);
  const ws = weekStart(today);
  const doneThisWeek = new Set(relevant.filter((s) => s.fecha >= ws).map((s) => s.routine_day_id));

  // Si la última sesión es de una semana anterior y hace mucho, la rotación continúa igualmente
  // desde el último día; pero si pasaron más de 14 días, se vuelve al principio.
  if (diffDays(today, last.fecha) > 14) return ordered[0].id;

  for (let step = 1; step <= ordered.length; step++) {
    const cand = ordered[(lastIdx + step) % ordered.length];
    if (!doneThisWeek.has(cand.id)) return cand.id;
  }
  return ordered[(lastIdx + 1) % ordered.length].id;
}

/** Semanas (lunes) entre dos fechas, inclusive, para listados. */
export function weeksBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let w = weekStart(from);
  const end = weekStart(to);
  while (w <= end) {
    out.push(w);
    w = addDays(w, 7);
  }
  return out;
}
