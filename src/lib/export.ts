import type { GymDB } from "./data/db.ts";
import { setVolume } from "./domain/training.ts";

/** CSV estándar: comas, comillas dobles, saltos CRLF y BOM para que Excel respete los acentos. */
export function toCsv<T extends object>(rows: T[], columns: string[]): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    // Evita la inyección de fórmulas al abrir en Excel/Sheets
    const safe = /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "﻿" + [columns.join(","), ...rows.map((r) => columns.map((c) => esc((r as Record<string, unknown>)[c])).join(","))].join("\r\n") + "\r\n";
}

export interface WorkoutCsvRow {
  fecha: string;
  dia: string;
  ejercicio: string;
  serie: number;
  lado: string;
  peso_kg: number;
  reps: number;
  segundos: number | null;
  rpe: number | null;
  volumen: number;
  notas_sesion: string;
}

export async function workoutRows(db: GymDB): Promise<WorkoutCsvRow[]> {
  const sessions = (await db.sessions.toArray()).filter((s) => !s.deleted_at);
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const sets = (await db.sets.toArray()).filter((s) => !s.deleted_at && byId.has(s.session_id));
  return sets
    .map((s) => {
      const se = byId.get(s.session_id)!;
      return {
        fecha: se.fecha,
        dia: se.nombre_dia_copia ?? "",
        ejercicio: s.nombre_ejercicio_copia,
        serie: s.orden,
        lado: s.lado === "I" ? "izquierdo" : s.lado === "D" ? "derecho" : "",
        peso_kg: s.peso,
        reps: s.reps,
        segundos: s.segundos ?? null,
        rpe: s.rpe,
        volumen: Math.round(setVolume({ peso: s.peso, reps: s.reps, segundos: s.segundos }) * 100) / 100,
        notas_sesion: se.notas ?? "",
        _o: s.orden_ejercicio,
      };
    })
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a._o - b._o || a.serie - b.serie)
    .map(({ _o, ...r }) => (void _o, r));
}

export const WORKOUT_COLUMNS = ["fecha", "dia", "ejercicio", "serie", "lado", "peso_kg", "reps", "segundos", "rpe", "volumen", "notas_sesion"];

export async function workoutsCsv(db: GymDB): Promise<string> {
  return toCsv(await workoutRows(db), WORKOUT_COLUMNS);
}

export async function bodyWeightCsv(db: GymDB): Promise<string> {
  const rows = (await db.body_weights.toArray()).filter((r) => !r.deleted_at).sort((a, b) => a.fecha.localeCompare(b.fecha));
  return toCsv(rows.map((r) => ({ fecha: r.fecha, peso_kg: r.peso })), ["fecha", "peso_kg"]);
}

const strip = <T extends { _dirty?: unknown }>(r: T): Omit<T, "_dirty"> => {
  const { _dirty: _d, ...rest } = r;
  void _d;
  return rest;
};

/** Todos los datos del usuario (RGPD: portabilidad), incluida la foto de perfil en base64. */
export async function fullExport(db: GymDB, userId: string, avatar?: { mime: string; base64: string } | null) {
  const live = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => !r.deleted_at);
  const profile = await db.profile.get(userId);
  return {
    app: "gym-log",
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: profile ? strip(profile) : null,
    avatar: avatar ?? null,
    routines: live(await db.routines.toArray()).map(strip),
    routine_days: live(await db.routine_days.toArray()).map(strip),
    routine_day_exercises: live(await db.routine_day_exercises.toArray()).map(strip),
    custom_exercises: live(await db.exercises.toArray()).filter((e) => e.owner_id === userId).map(strip),
    sessions: live(await db.sessions.toArray()).map(strip),
    sets: live(await db.sets.toArray()).map(strip),
    body_weights: live(await db.body_weights.toArray()).map(strip),
    weekly_summaries: live(await db.weekly_summaries.toArray()).map(strip),
    goals: live(await db.goals.toArray()).map(strip),
  };
}

/** Descarga un archivo; en iPhone usa la hoja de compartir si está disponible (Guardar en Archivos). */
export async function saveFile(name: string, mime: string, content: string | Blob): Promise<void> {
  const blob = content instanceof Blob ? content : new Blob([content], { type: `${mime};charset=utf-8` });
  try {
    const file = new File([blob], name, { type: mime });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return;
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
