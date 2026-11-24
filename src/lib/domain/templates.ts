import { catalogId } from "./catalog.ts";

export const ACCENTS = ["rose", "orange", "amber", "emerald", "teal", "sky", "indigo", "violet", "fuchsia"] as const;
export type Accent = (typeof ACCENTS)[number];

export interface TemplateExercise {
  slug: string;
  series: number;
  repsMin: number;
  repsMax: number;
  notas?: string;
}

export interface TemplateDay {
  nombre: { es: string; en: string };
  color: Accent;
  ejercicios: TemplateExercise[];
}

export interface RoutineTemplate {
  id: string;
  nombre: { es: string; en: string };
  dias: TemplateDay[];
}

const LEG_DAY: TemplateExercise[] = [
  { slug: "squat", series: 3, repsMin: 6, repsMax: 8 },
  { slug: "romanian-deadlift", series: 2, repsMin: 6, repsMax: 10 },
  { slug: "leg-extension", series: 2, repsMin: 10, repsMax: 12 }, // unilateral: por pierna
  { slug: "seated-leg-curl", series: 3, repsMin: 8, repsMax: 12 },
  { slug: "hip-abduction", series: 2, repsMin: 10, repsMax: 15 },
  { slug: "standing-calf-raise", series: 3, repsMin: 8, repsMax: 12 },
  { slug: "crunch", series: 3, repsMin: 10, repsMax: 15 },
];

/** Rutina inicial de Rafa (5 días). Se ofrece al registrarse; también se puede empezar desde cero. */
export const INITIAL_TEMPLATE: RoutineTemplate = {
  id: "initial",
  nombre: { es: "Mi rutina", en: "My routine" },
  dias: [
    {
      nombre: { es: "Lunes · Pecho, hombro, tríceps", en: "Monday · Chest, shoulders, triceps" },
      color: "rose",
      ejercicios: [
        { slug: "cable-lateral-raise", series: 3, repsMin: 10, repsMax: 15 },
        { slug: "incline-press", series: 3, repsMin: 6, repsMax: 8 },
        { slug: "overhead-press", series: 3, repsMin: 6, repsMax: 8 },
        { slug: "chest-fly", series: 3, repsMin: 10, repsMax: 12 },
        { slug: "triceps-rope-extension", series: 3, repsMin: 8, repsMax: 12 },
        { slug: "dips", series: 2, repsMin: 6, repsMax: 8 },
        { slug: "crunch", series: 3, repsMin: 10, repsMax: 15 },
      ],
    },
    {
      nombre: { es: "Martes · Espalda, bíceps", en: "Tuesday · Back, biceps" },
      color: "sky",
      ejercicios: [
        { slug: "lat-pulldown", series: 3, repsMin: 6, repsMax: 8 },
        { slug: "low-cable-row-bar", series: 3, repsMin: 6, repsMax: 8 },
        { slug: "kelso-shrug", series: 3, repsMin: 8, repsMax: 12 },
        { slug: "rear-delt-fly", series: 3, repsMin: 12, repsMax: 15 },
        { slug: "cable-curl", series: 3, repsMin: 8, repsMax: 12 },
        { slug: "bayesian-curl", series: 2, repsMin: 10, repsMax: 12 },
        { slug: "cable-lateral-raise", series: 3, repsMin: 12, repsMax: 15 },
      ],
    },
    {
      nombre: { es: "Miércoles · Pierna", en: "Wednesday · Legs" },
      color: "emerald",
      ejercicios: LEG_DAY.map((e) => ({ ...e })),
    },
    {
      nombre: { es: "Jueves · Torso", en: "Thursday · Upper body" },
      color: "violet",
      ejercicios: [
        { slug: "incline-press", series: 3, repsMin: 8, repsMax: 12 },
        { slug: "neutral-grip-cable-row", series: 3, repsMin: 8, repsMax: 12 },
        { slug: "close-grip-pulldown", series: 3, repsMin: 8, repsMax: 12 },
        { slug: "cable-lateral-raise", series: 3, repsMin: 12, repsMax: 15 },
        { slug: "rear-delt-fly", series: 2, repsMin: 12, repsMax: 15 },
        { slug: "hammer-curl", series: 2, repsMin: 10, repsMax: 12 },
        { slug: "triceps-rope-extension", series: 3, repsMin: 10, repsMax: 12 },
      ],
    },
    {
      nombre: { es: "Viernes · Pierna", en: "Friday · Legs" },
      color: "teal",
      ejercicios: LEG_DAY.map((e) => ({ ...e })),
    },
  ],
};

export const TEMPLATES: RoutineTemplate[] = [INITIAL_TEMPLATE];

/** Para validar plantillas: todos los slugs existen en el catálogo. */
export function templateExerciseIds(t: RoutineTemplate): string[] {
  return t.dias.flatMap((d) => d.ejercicios.map((e) => catalogId(e.slug)));
}
