import { idFromSlug } from "./ids.ts";

export type MuscleGroup =
  | "chest"
  | "back"
  | "shoulders"
  | "biceps"
  | "triceps"
  | "quads"
  | "hamstrings"
  | "glutes"
  | "calves"
  | "abs"
  | "other";

export const MUSCLE_GROUPS: MuscleGroup[] = [
  "chest",
  "back",
  "shoulders",
  "biceps",
  "triceps",
  "quads",
  "hamstrings",
  "glutes",
  "calves",
  "abs",
  "other",
];

/** Material con el que se hace el ejercicio. Barra y máquina de discos usan la calculadora de discos. */
export type Equipment = "barra" | "mancuernas" | "polea" | "maquina_discos" | "maquina" | "peso_corporal" | "otro";
export const EQUIPMENT: Equipment[] = ["barra", "mancuernas", "polea", "maquina_discos", "maquina", "peso_corporal", "otro"];

/** "reps" = series por repeticiones; "tiempo" = series por segundos (plancha, isométricos). */
export type Measure = "reps" | "tiempo";

export interface CatalogExercise {
  slug: string;
  es: string;
  en: string;
  group: MuscleGroup;
  unilateral?: boolean;
  equipment: Equipment;
  timed?: boolean;
}

/**
 * Catálogo global de ejercicios (visible para todos). Los ids son deterministas a partir del slug,
 * así el cliente y la migración SQL (`supabase/migrations/*_exercises_seed.sql`, generada con
 * `npm run gen:exercises`) coinciden sin consultar al servidor.
 */
export const CATALOG: CatalogExercise[] = [
  // Pecho
  { slug: "incline-press", es: "Press inclinado", en: "Incline press", group: "chest", equipment: "barra" },
  { slug: "bench-press", es: "Press de banca", en: "Bench press", group: "chest", equipment: "barra" },
  { slug: "dumbbell-press", es: "Press con mancuernas", en: "Dumbbell press", group: "chest", equipment: "mancuernas" },
  { slug: "chest-fly", es: "Aperturas", en: "Chest fly", group: "chest", equipment: "mancuernas" },
  { slug: "cable-crossover", es: "Cruces en polea", en: "Cable crossover", group: "chest", equipment: "polea" },
  { slug: "push-up", es: "Flexiones", en: "Push-ups", group: "chest", equipment: "peso_corporal" },
  // Espalda
  { slug: "lat-pulldown", es: "Jalón con barra", en: "Lat pulldown (bar)", group: "back", equipment: "polea" },
  { slug: "close-grip-pulldown", es: "Jalón cerrado", en: "Close-grip pulldown", group: "back", equipment: "polea" },
  { slug: "low-cable-row-bar", es: "Remo con barra en polea baja", en: "Low cable row (bar)", group: "back", equipment: "polea" },
  { slug: "neutral-grip-cable-row", es: "Remo en polea baja con agarre neutro", en: "Neutral-grip low cable row", group: "back", equipment: "polea" },
  { slug: "kelso-shrug", es: "Kelso shrugs", en: "Kelso shrugs", group: "back", equipment: "barra" },
  { slug: "barbell-row", es: "Remo con barra", en: "Barbell row", group: "back", equipment: "barra" },
  { slug: "pull-up", es: "Dominadas", en: "Pull-ups", group: "back", equipment: "peso_corporal" },
  { slug: "deadlift", es: "Peso muerto", en: "Deadlift", group: "back", equipment: "barra" },
  { slug: "dumbbell-row", es: "Remo con mancuerna", en: "Dumbbell row", group: "back", unilateral: true, equipment: "mancuernas" },
  // Hombro
  { slug: "overhead-press", es: "Press militar", en: "Overhead press", group: "shoulders", equipment: "barra" },
  { slug: "cable-lateral-raise", es: "Elevaciones laterales en polea", en: "Cable lateral raise", group: "shoulders", equipment: "polea" },
  { slug: "dumbbell-lateral-raise", es: "Elevaciones laterales con mancuernas", en: "Dumbbell lateral raise", group: "shoulders", equipment: "mancuernas" },
  { slug: "rear-delt-fly", es: "Hombro posterior", en: "Rear delt fly", group: "shoulders", equipment: "maquina" },
  { slug: "face-pull", es: "Face pull", en: "Face pull", group: "shoulders", equipment: "polea" },
  // Bíceps
  { slug: "cable-curl", es: "Curl en polea", en: "Cable curl", group: "biceps", equipment: "polea" },
  { slug: "bayesian-curl", es: "Curl bayesian", en: "Bayesian curl", group: "biceps", equipment: "polea" },
  { slug: "hammer-curl", es: "Curl martillo", en: "Hammer curl", group: "biceps", equipment: "mancuernas" },
  { slug: "barbell-curl", es: "Curl con barra", en: "Barbell curl", group: "biceps", equipment: "barra" },
  { slug: "preacher-curl", es: "Curl predicador", en: "Preacher curl", group: "biceps", equipment: "barra" },
  // Tríceps
  { slug: "triceps-rope-extension", es: "Extensión de tríceps con cuerda", en: "Triceps rope extension", group: "triceps", unilateral: true, equipment: "polea" },
  { slug: "dips", es: "Fondos", en: "Dips", group: "triceps", equipment: "peso_corporal" },
  { slug: "skull-crusher", es: "Press francés", en: "Skull crusher", group: "triceps", equipment: "barra" },
  { slug: "triceps-pushdown", es: "Extensión de tríceps en polea (barra)", en: "Triceps pushdown (bar)", group: "triceps", equipment: "polea" },
  { slug: "overhead-triceps-extension", es: "Extensión de tríceps sobre la cabeza", en: "Overhead triceps extension", group: "triceps", equipment: "polea" },
  // Cuádriceps / pierna
  { slug: "squat", es: "Sentadilla", en: "Squat", group: "quads", equipment: "barra" },
  { slug: "leg-extension", es: "Extensión de cuádriceps", en: "Leg extension", group: "quads", unilateral: true, equipment: "maquina" },
  { slug: "leg-press", es: "Prensa de piernas", en: "Leg press", group: "quads", equipment: "maquina_discos" },
  { slug: "lunge", es: "Zancadas", en: "Lunges", group: "quads", unilateral: true, equipment: "mancuernas" },
  { slug: "bulgarian-split-squat", es: "Sentadilla búlgara", en: "Bulgarian split squat", group: "quads", unilateral: true, equipment: "mancuernas" },
  // Femoral / glúteo
  { slug: "romanian-deadlift", es: "Peso muerto rumano", en: "Romanian deadlift", group: "hamstrings", equipment: "barra" },
  { slug: "seated-leg-curl", es: "Curl femoral sentado", en: "Seated leg curl", group: "hamstrings", equipment: "maquina" },
  { slug: "lying-leg-curl", es: "Curl femoral tumbado", en: "Lying leg curl", group: "hamstrings", equipment: "maquina" },
  { slug: "hip-thrust", es: "Hip thrust", en: "Hip thrust", group: "glutes", equipment: "barra" },
  { slug: "hip-abduction", es: "Abductores", en: "Hip abduction", group: "glutes", equipment: "maquina" },
  // Gemelo
  { slug: "standing-calf-raise", es: "Gemelo de pie", en: "Standing calf raise", group: "calves", equipment: "maquina" },
  { slug: "seated-calf-raise", es: "Gemelo sentado", en: "Seated calf raise", group: "calves", equipment: "maquina_discos" },
  // Abdomen
  { slug: "crunch", es: "Abdominales", en: "Crunches", group: "abs", equipment: "peso_corporal" },
  { slug: "cable-crunch", es: "Crunch en polea", en: "Cable crunch", group: "abs", equipment: "polea" },
  { slug: "hanging-leg-raise", es: "Elevación de piernas colgado", en: "Hanging leg raise", group: "abs", equipment: "peso_corporal" },
  { slug: "plank", es: "Plancha", en: "Plank", group: "abs", equipment: "peso_corporal", timed: true },
  { slug: "side-plank", es: "Plancha lateral", en: "Side plank", group: "abs", unilateral: true, equipment: "peso_corporal", timed: true },
  { slug: "dead-hang", es: "Colgarse de la barra", en: "Dead hang", group: "back", equipment: "peso_corporal", timed: true },
];

export interface GlobalExerciseRow {
  id: string;
  nombre_es: string;
  nombre_en: string;
  grupo_muscular: MuscleGroup;
  unilateral: boolean;
  equipo: Equipment;
  medida: Measure;
  owner_id: null;
}

export function catalogId(slug: string): string {
  return idFromSlug(`exercise:${slug}`);
}

export function globalExercises(): GlobalExerciseRow[] {
  return CATALOG.map((e) => ({
    id: catalogId(e.slug),
    nombre_es: e.es,
    nombre_en: e.en,
    grupo_muscular: e.group,
    unilateral: !!e.unilateral,
    equipo: e.equipment,
    medida: e.timed ? "tiempo" : "reps",
    owner_id: null,
  }));
}

/**
 * SQL de la migración de semilla (idempotente). Lo genera `scripts/gen-exercises-sql.ts` en la migración
 * de semilla MÁS RECIENTE (las antiguas ya aplicadas no se tocan).
 */
export function exercisesSeedSql(): string {
  const esc = (s: string) => s.replace(/'/g, "''");
  const rows = globalExercises()
    .map(
      (e) =>
        `  ('${e.id}', '${esc(e.nombre_es)}', '${esc(e.nombre_en)}', '${e.grupo_muscular}', ${e.unilateral}, '${e.equipo}', '${e.medida}', null)`,
    )
    .join(",\n");
  return `-- GENERADO por \`npm run gen:exercises\` desde src/lib/domain/catalog.ts. No editar a mano.
insert into public.exercises (id, nombre_es, nombre_en, grupo_muscular, unilateral, equipo, medida, owner_id)
values
${rows}
on conflict (id) do update set
  nombre_es = excluded.nombre_es,
  nombre_en = excluded.nombre_en,
  grupo_muscular = excluded.grupo_muscular,
  unilateral = excluded.unilateral,
  equipo = excluded.equipo,
  medida = excluded.medida;
`;
}
