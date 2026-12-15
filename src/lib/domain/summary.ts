import { addDays, diffDays } from "./dates.ts";
import { round1 } from "./numbers.ts";
import { isStalled, recordTimeline, type SessionSets } from "./progress.ts";
import type { MuscleGroup } from "./catalog.ts";
import { setVolume, totalVolume } from "./training.ts";
import type { WeightPoint } from "./movingAverage.ts";

/** Una serie ya resuelta con su ejercicio (para agrupar por músculo). */
export interface SummarySet {
  exerciseId: string | null;
  name: string;
  group: MuscleGroup;
  peso: number;
  reps: number;
  segundos?: number | null;
}

export interface SummarySession {
  fecha: string;
  sets: SummarySet[];
}

export interface ExerciseHistoryInput {
  exerciseId: string;
  name: string;
  entries: SessionSets[];
}

export interface SummaryInput {
  weekStart: string; // lunes
  planned: number; // días de la rutina
  sessions: SummarySession[]; // de esa semana
  previousSessions: SummarySession[]; // de la semana anterior
  histories: ExerciseHistoryInput[]; // de los ejercicios entrenados esa semana
  bodyWeights: WeightPoint[]; // todas las mediciones
  /** Hoy (para saber si la semana sigue en curso) */
  today?: string;
}

export type Assessment = "none" | "excellent" | "good" | "fair" | "low";
export type Note = "volumeUp" | "volumeDown" | "volumeSame" | "records" | "stalled" | "deload" | "weightDown" | "weightUp" | "weightStable" | "missedDays" | "allDone";

export interface WeeklySummaryData {
  version: 1;
  semana_inicio: string;
  enCurso: boolean;
  sesiones: { hechas: number; planificadas: number };
  series: number;
  volumen: { total: number; previo: number; cambioPct: number | null; porGrupo: Partial<Record<MuscleGroup, number>> };
  records: { exerciseId: string; nombre: string; kind: "peso" | "e1rm" | "segundos"; value: number; peso: number; reps: number; fecha: string }[];
  estancados: { exerciseId: string; nombre: string }[];
  peso: { media: number | null; mediaPrevia: number | null; delta: number | null; mediciones: number };
  valoracion: { nivel: Assessment; adherenciaPct: number; notas: Note[] };
}

const valid = (s: SummarySet) => s.reps > 0;

/**
 * Aviso de descarga (deload): cuando varios ejercicios a la vez llevan semanas sin mejorar, lo más
 * probable es fatiga acumulada, no falta de esfuerzo. Regla fija: ≥3 estancados y al menos un tercio
 * de los ejercicios entrenados esa semana.
 */
export function needsDeload(stalled: number, trained: number): boolean {
  return stalled >= 3 && trained > 0 && stalled / trained >= 1 / 3;
}

export function buildWeeklySummary(i: SummaryInput): WeeklySummaryData {
  const end = addDays(i.weekStart, 6);
  const prevStart = addDays(i.weekStart, -7);
  const prevEnd = addDays(i.weekStart, -1);

  const hechas = i.sessions.filter((s) => s.sets.some(valid)).length;
  const allSets = i.sessions.flatMap((s) => s.sets.filter(valid));
  const total = totalVolume(allSets);
  const previo = totalVolume(i.previousSessions.flatMap((s) => s.sets.filter(valid)));
  const porGrupo: Partial<Record<MuscleGroup, number>> = {};
  for (const s of allSets) {
    const v = Math.round(setVolume(s));
    if (v > 0) porGrupo[s.group] = (porGrupo[s.group] ?? 0) + v;
  }

  const records: WeeklySummaryData["records"] = [];
  const estancados: WeeklySummaryData["estancados"] = [];
  for (const h of i.histories) {
    for (const r of recordTimeline(h.entries)) {
      if (r.fecha >= i.weekStart && r.fecha <= end) records.push({ exerciseId: h.exerciseId, nombre: h.name, kind: r.kind, value: r.value, peso: r.peso, reps: r.reps, fecha: r.fecha });
    }
    const upTo = h.entries.filter((e) => e.fecha <= end);
    if (upTo.some((e) => e.fecha >= i.weekStart) && isStalled(upTo)) estancados.push({ exerciseId: h.exerciseId, nombre: h.name });
  }

  const avg = (from: string, to: string) => {
    const xs = i.bodyWeights.filter((p) => p.fecha >= from && p.fecha <= to);
    return xs.length ? { v: xs.reduce((a, p) => a + p.peso, 0) / xs.length, n: xs.length } : null;
  };
  const enCurso = !!i.today && i.today >= i.weekStart && i.today <= end;
  const transcurridos = enCurso ? Math.min(7, diffDays(i.today!, i.weekStart) + 1) : 7;
  // En una semana en curso solo se exige la parte del plan que ya tocaba.
  const plannedSoFar = i.planned > 0 ? Math.max(1, Math.ceil((i.planned * transcurridos) / 7)) : 0;
  const cur = avg(i.weekStart, end);
  const prev = avg(prevStart, prevEnd);
  const peso = {
    media: cur ? round1(cur.v) : null,
    mediaPrevia: prev ? round1(prev.v) : null,
    delta: cur && prev ? Math.round((cur.v - prev.v) * 100) / 100 : null,
    mediciones: cur?.n ?? 0,
  };

  const adherencia = plannedSoFar > 0 ? Math.round((Math.min(hechas, plannedSoFar) / plannedSoFar) * 100) : hechas > 0 ? 100 : 0;
  // Comparar una semana a medias con una completa engaña: solo se compara cuando ya terminó.
  const cambioPct = previo > 0 && !enCurso ? Math.round(((total - previo) / previo) * 100) : null;

  const notas: Note[] = [];
  if (i.planned > 0 && hechas >= i.planned) notas.push("allDone");
  else if (i.planned > 0 && hechas < plannedSoFar && hechas > 0) notas.push("missedDays");
  if (cambioPct !== null && hechas > 0) notas.push(cambioPct >= 5 ? "volumeUp" : cambioPct <= -10 ? "volumeDown" : "volumeSame");
  if (records.length) notas.push("records");
  if (estancados.length) notas.push("stalled");
  if (needsDeload(estancados.length, i.histories.length)) notas.push("deload");
  if (peso.delta !== null) notas.push(peso.delta <= -0.15 ? "weightDown" : peso.delta >= 0.15 ? "weightUp" : "weightStable");

  let nivel: Assessment = "none";
  if (hechas > 0) {
    if (adherencia >= 100 && (records.length > 0 || (cambioPct ?? 0) >= 0)) nivel = "excellent";
    else if (adherencia >= 80) nivel = "good";
    else if (adherencia >= 50) nivel = "fair";
    else nivel = "low";
  }

  return {
    version: 1,
    semana_inicio: i.weekStart,
    enCurso,
    sesiones: { hechas, planificadas: i.planned },
    series: allSets.length,
    volumen: { total, previo, cambioPct, porGrupo },
    records,
    estancados,
    peso,
    valoracion: { nivel, adherenciaPct: adherencia, notas },
  };
}

