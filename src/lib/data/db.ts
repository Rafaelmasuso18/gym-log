import Dexie, { type EntityTable } from "dexie";
import type {
  ActivityRow,
  BlobRow,
  BodyWeightRow,
  ExerciseRow,
  GoalRow,
  MetaRow,
  ProfileRow,
  RoutineDayExerciseRow,
  RoutineDayRow,
  RoutineRow,
  SessionRow,
  SetRow,
  WeeklySummaryRow,
} from "./types.ts";

/**
 * Base de datos local (IndexedDB), una por usuario. La interfaz lee SIEMPRE de aquí, así que
 * funciona sin conexión; el motor de sincronización la reconcilia con Supabase en segundo plano.
 */
export class GymDB extends Dexie {
  exercises!: EntityTable<ExerciseRow, "id">;
  routines!: EntityTable<RoutineRow, "id">;
  routine_days!: EntityTable<RoutineDayRow, "id">;
  routine_day_exercises!: EntityTable<RoutineDayExerciseRow, "id">;
  sessions!: EntityTable<SessionRow, "id">;
  sets!: EntityTable<SetRow, "id">;
  body_weights!: EntityTable<BodyWeightRow, "id">;
  weekly_summaries!: EntityTable<WeeklySummaryRow, "id">;
  goals!: EntityTable<GoalRow, "id">;
  activity!: EntityTable<ActivityRow, "id">;
  profile!: EntityTable<ProfileRow, "id">;
  meta!: EntityTable<MetaRow, "key">;
  blobs!: EntityTable<BlobRow, "key">;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      exercises: "id, owner_id, _dirty",
      routines: "id, user_id, _dirty",
      routine_days: "id, routine_id, _dirty",
      routine_day_exercises: "id, routine_day_id, _dirty",
      sessions: "id, fecha, routine_day_id, _dirty",
      sets: "id, session_id, exercise_id, _dirty",
      body_weights: "id, fecha, _dirty",
      weekly_summaries: "id, semana_inicio, _dirty",
      profile: "id",
      meta: "key",
      blobs: "key",
    });
    // v2: objetivos
    this.version(2).stores({ goals: "id, exercise_id, _dirty" });
    // v3: resumen de entrenos para los amigos
    this.version(3).stores({ activity: "id, fecha, _dirty" });
  }
}

const instances = new Map<string, GymDB>();

export function dbNameFor(userId: string): string {
  return `gymlog-${userId}`;
}

export function openDb(userId: string): GymDB {
  const name = dbNameFor(userId);
  let db = instances.get(name);
  if (!db) {
    db = new GymDB(name);
    instances.set(name, db);
  }
  return db;
}

export async function closeAndDelete(userId: string): Promise<void> {
  const name = dbNameFor(userId);
  const db = instances.get(name);
  if (db) {
    db.close();
    instances.delete(name);
  }
  await Dexie.delete(name);
}

export async function getMeta<T>(db: GymDB, key: string): Promise<T | undefined> {
  const row = await db.meta.get(key);
  return row?.value as T | undefined;
}

export async function setMeta(db: GymDB, key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}
