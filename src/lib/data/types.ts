import type { MuscleGroup } from "../domain/catalog.ts";

/** Columnas comunes de las filas sincronizables. */
export interface SyncFields {
  created_at?: string;
  updated_at: string; // ISO UTC; gana la edición más reciente
  deleted_at: string | null; // borrado lógico
  _dirty: 0 | 1; // 1 = pendiente de enviar al servidor (solo local)
}

export interface ExerciseRow extends SyncFields {
  id: string;
  nombre_es: string | null;
  nombre_en: string | null;
  grupo_muscular: MuscleGroup;
  unilateral: boolean;
  owner_id: string | null;
}

export interface RoutineRow extends SyncFields {
  id: string;
  user_id: string;
  nombre: string;
  activa: boolean;
}

export interface RoutineDayRow extends SyncFields {
  id: string;
  routine_id: string;
  orden: number;
  nombre: string;
  color: string;
}

export interface RoutineDayExerciseRow extends SyncFields {
  id: string;
  routine_day_id: string;
  exercise_id: string;
  orden: number;
  series_objetivo: number;
  reps_min: number;
  reps_max: number;
  unilateral: boolean | null;
  notas: string | null;
}

export interface SessionRow extends SyncFields {
  id: string;
  user_id: string;
  routine_day_id: string | null;
  nombre_dia_copia: string | null;
  color_dia_copia: string | null;
  fecha: string; // YYYY-MM-DD
  inicio: string | null;
  fin: string | null;
  notas: string | null;
}

export type Side = "I" | "D";

export interface SetRow extends SyncFields {
  id: string;
  session_id: string;
  exercise_id: string | null;
  nombre_ejercicio_copia: string;
  orden_ejercicio: number;
  orden: number;
  peso: number;
  reps: number;
  lado: Side | null;
  rpe: number | null;
}

export interface BodyWeightRow extends SyncFields {
  id: string;
  user_id: string;
  fecha: string;
  peso: number;
}

export interface WeeklySummaryRow extends SyncFields {
  id: string;
  user_id: string;
  semana_inicio: string;
  datos_json: unknown;
}

export interface ProfileRow {
  id: string;
  email: string | null;
  nombre: string;
  idioma: "es" | "en";
  tema: "system" | "light" | "dark";
  avatar_path: string | null;
  rol: "user" | "admin";
  consentimiento_en: string | null;
  creado_en: string;
  updated_at: string;
  _dirty: 0 | 1;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface BlobRow {
  key: string;
  /** Bytes + tipo (no Blob: WebKit falla al guardar Blobs en IndexedDB en algunos contextos) */
  data: ArrayBuffer;
  type: string;
  updated_at: string;
}

export const SYNC_TABLES = [
  "exercises",
  "routines",
  "routine_days",
  "routine_day_exercises",
  "sessions",
  "sets",
  "body_weights",
  "weekly_summaries",
] as const;

export type SyncTable = (typeof SYNC_TABLES)[number];
