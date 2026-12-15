"use client";

import { useApp } from "../AppProvider";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { equipmentOf, exerciseName, exercisesMap, isTimedExercise, listDayExercises, setsOfSession } from "@/lib/data/repo";
import type { ExerciseRow } from "@/lib/data/types";
import type { PlanExercise } from "./SessionEditor";

/** Ejercicio añadido sobre la marcha a una sesión (fuera de la rutina). */
export function planFromExercise(ex: ExerciseRow, locale: string, position: number): PlanExercise {
  const timed = isTimedExercise(ex);
  return {
    key: `extra-${ex.id}`,
    exerciseId: ex.id,
    name: exerciseName(ex, locale),
    group: ex.grupo_muscular,
    unilateral: ex.unilateral,
    position,
    series: 3,
    repsMin: 8,
    repsMax: 12,
    notas: null,
    restSec: null,
    superset: null,
    timed,
    targetSec: timed ? 30 : null,
    equipment: equipmentOf(ex),
  };
}

/** Plan de un día de la rutina → lista de ejercicios con sus objetivos. */
export function useDayPlan(dayId: string | null | undefined): PlanExercise[] | undefined {
  const { db } = useApp();
  const { locale } = useLocale();
  return useLive(async () => {
    if (!dayId) return [];
    const rdes = await listDayExercises(db, dayId);
    const exs = await exercisesMap(db);
    return rdes.map<PlanExercise>((r) => {
      const ex = exs.get(r.exercise_id);
      return {
        key: r.id,
        exerciseId: r.exercise_id,
        name: ex ? exerciseName(ex, locale) : "?",
        group: ex?.grupo_muscular ?? "other",
        unilateral: r.unilateral ?? !!ex?.unilateral,
        position: r.orden,
        series: r.series_objetivo,
        repsMin: r.reps_min,
        repsMax: r.reps_max,
        notas: r.notas,
        restSec: r.descanso_seg ?? null,
        superset: r.superserie ?? null,
        timed: isTimedExercise(ex),
        targetSec: r.segundos_objetivo ?? null,
        equipment: equipmentOf(ex, r),
      };
    });
  }, [dayId, locale]);
}

/**
 * Plan de una sesión YA registrada (historial): primero lo que realmente se hizo (con el nombre
 * guardado en la sesión, aunque la rutina haya cambiado), y los objetivos de la rutina actual solo
 * como referencia si el ejercicio sigue existiendo.
 */
export function useSessionPlan(sessionId: string | undefined, dayId: string | null): PlanExercise[] | undefined {
  const { db } = useApp();
  const { locale } = useLocale();
  return useLive(async () => {
    if (!sessionId) return [];
    const sets = await setsOfSession(db, sessionId);
    const rdes = dayId ? await listDayExercises(db, dayId) : [];
    const exs = await exercisesMap(db);
    const byEx = new Map<string, PlanExercise>();
    for (const s of sets) {
      const key = s.exercise_id ?? `n:${s.nombre_ejercicio_copia}`;
      if (byEx.has(key)) {
        const p = byEx.get(key)!;
        p.series = Math.max(p.series, s.orden);
        continue;
      }
      const ex = s.exercise_id ? exs.get(s.exercise_id) : undefined;
      const rde = rdes.find((r) => r.exercise_id === s.exercise_id);
      byEx.set(key, {
        key,
        exerciseId: s.exercise_id,
        name: ex ? exerciseName(ex, locale) : s.nombre_ejercicio_copia,
        group: ex?.grupo_muscular ?? "other",
        unilateral: ex ? !!ex.unilateral : sets.some((x) => x.exercise_id === s.exercise_id && x.lado),
        position: s.orden_ejercicio,
        series: Math.max(rde?.series_objetivo ?? 1, s.orden),
        repsMin: rde?.reps_min ?? 1,
        repsMax: rde?.reps_max ?? 100,
        notas: null,
        restSec: rde?.descanso_seg ?? null,
        superset: null,
        timed: ex ? isTimedExercise(ex) : sets.some((x) => x.exercise_id === s.exercise_id && (x.segundos ?? 0) > 0),
        targetSec: rde?.segundos_objetivo ?? null,
        equipment: equipmentOf(ex, rde),
      });
    }
    return [...byEx.values()].sort((a, b) => a.position - b.position);
  }, [sessionId, dayId, locale]);
}
