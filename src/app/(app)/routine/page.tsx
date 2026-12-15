"use client";

import { Check, ChevronDown, Copy, Link2, ListChecks, Minus, Pencil, Plus, Timer, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { ExercisePicker } from "@/components/ExercisePicker";
import { Page, PageHeader } from "@/components/Shell";
import { DragHandle, SortableList } from "@/components/Sortable";
import { AccentScope, Button, Card, Chip, ConfirmSheet, EmptyState, IconButton, Input, Sheet, Skeleton, cx, useToast } from "@/components/ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import {
  activateRoutine, addDay, addExerciseToDay, createRoutineFromTemplate, deleteDay, deleteRoutine, duplicateDay, duplicateRoutine, equipmentOf, exerciseName,
  getActiveRoutine, isTimedExercise, listDayExercises, listDays, listRoutines, removeDayExercise, renameRoutine, reorderDayExercises, reorderDays, updateDay,
  updateDayExercise,
} from "@/lib/data/repo";
import { setMeta } from "@/lib/data/db";
import type { ExerciseRow, RoutineDayExerciseRow, RoutineDayRow, RoutineRow } from "@/lib/data/types";
import { EQUIPMENT, type Equipment } from "@/lib/domain/catalog";
import { formatClock } from "@/components/workout/rest";
import { supersetLetter } from "@/components/workout/SessionEditor";
import { ACCENTS, INITIAL_TEMPLATE } from "@/lib/domain/templates";

export default function RoutinePage() {
  const t = useTranslations("routine");
  const { db, userId } = useApp();
  const { locale } = useLocale();
  const toast = useToast();
  const routine = useLive(() => getActiveRoutine(db), []);
  const days = useLive(() => (routine ? listDays(db, routine.id) : []), [routine?.id]);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [editDay, setEditDay] = useState<RoutineDayRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RoutineDayRow | null>(null);
  const [newDay, setNewDay] = useState(false);
  const [routinesOpen, setRoutinesOpen] = useState(false);

  async function startFromTemplate(template: boolean) {
    await createRoutineFromTemplate(db, userId, template ? INITIAL_TEMPLATE : null, locale, t("defaultName"));
    await setMeta(db, "onboarded", true);
  }

  if (routine === undefined || days === undefined) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Page>
          <Skeleton className="h-32" />
        </Page>
      </>
    );
  }

  if (!routine) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Page>
          <EmptyState
            illustration="routine"
            title={t("noRoutineTitle")}
            body={t("noRoutineBody")}
            action={
              <div className="flex flex-col gap-3">
                <Button onClick={() => startFromTemplate(true)}>{t("useTemplate")}</Button>
                <Button variant="secondary" onClick={() => startFromTemplate(false)}>
                  {t("startEmpty")}
                </Button>
              </div>
            }
          />
        </Page>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t("title")}
        right={
          <Button size="sm" onClick={() => setNewDay(true)}>
            <Plus size={16} /> {t("addDay")}
          </Button>
        }
      />
      <Page>
        <button
          type="button"
          onClick={() => setRoutinesOpen(true)}
          className="mb-3 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 text-left shadow-card active:scale-[0.99]"
        >
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-muted">{t("activeRoutine")}</span>
            <span className="block truncate text-lg font-bold">{routine.nombre}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-accent-ink">
            <ListChecks size={18} /> {t("myRoutines")}
          </span>
        </button>
        <p className="mb-3 text-sm text-muted">{t("pastSafe")}</p>
        {days.length === 0 ? (
          <EmptyState illustration="routine" title={t("noDaysTitle")} body={t("noDaysBody")} action={<Button onClick={() => setNewDay(true)}>{t("addDay")}</Button>} />
        ) : (
          <SortableList items={days} onReorder={(ids) => reorderDays(db, ids)} className="space-y-3">
            {(d, { handle }) => (
              <DayCard
                day={d}
                handle={handle}
                open={openDay === d.id}
                onToggle={() => setOpenDay(openDay === d.id ? null : d.id)}
                onEdit={() => setEditDay(d)}
                onDuplicate={async () => {
                  const copy = await duplicateDay(db, d.id, t("copySuffix"));
                  setOpenDay(copy.id);
                  toast(t("duplicated"));
                }}
                onDelete={() => setConfirmDelete(d)}
              />
            )}
          </SortableList>
        )}
      </Page>

      <DaySheet
        open={newDay || !!editDay}
        day={editDay}
        onClose={() => {
          setNewDay(false);
          setEditDay(null);
        }}
        onSave={async (nombre, color) => {
          if (editDay) await updateDay(db, editDay.id, { nombre, color });
          else {
            const d = await addDay(db, routine.id, nombre, color);
            setOpenDay(d.id);
          }
        }}
      />
      <RoutinesSheet open={routinesOpen} onClose={() => setRoutinesOpen(false)} activeId={routine.id} />
      <ConfirmSheet
        open={!!confirmDelete}
        title={t("deleteDayTitle")}
        message={t("deleteDayBody", { name: confirmDelete?.nombre ?? "" })}
        confirmLabel={t("delete")}
        danger
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) await deleteDay(db, confirmDelete.id);
          toast(t("deleted"));
        }}
      />
    </>
  );
}

/* ---------------------------------------------------------------- Día */
function DayCard({
  day,
  handle,
  open,
  onToggle,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  day: RoutineDayRow;
  handle: Parameters<typeof DragHandle>[0]["handle"];
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("routine");
  const { db } = useApp();
  const { locale } = useLocale();
  const rdes = useLive(() => listDayExercises(db, day.id), [day.id]) ?? [];
  const exercises = useLive(() => db.exercises.toArray(), []) ?? [];
  const [editRde, setEditRde] = useState<RoutineDayExerciseRow | null>(null);
  const [picker, setPicker] = useState(false);
  const exMap = new Map(exercises.map((e) => [e.id, e]));

  return (
    <AccentScope accent={day.color}>
      <Card className="overflow-hidden p-0">
        <div className="flex items-stretch">
          <div className="w-2 shrink-0 bg-accent" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 py-2 pl-2 pr-1">
              <DragHandle handle={handle} label={t("dragDay")} />
              <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl text-left active:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-bold">{day.nombre}</span>
                  <span className="block text-sm text-muted">{t("exerciseCount", { count: rdes.length })}</span>
                </span>
                <ChevronDown size={20} className={cx("shrink-0 text-muted transition-transform", open && "rotate-180")} />
              </button>
            </div>

            {open && (
              <div className="animate-fade border-t border-border px-2 pb-3 pt-2">
                <SortableList items={rdes} onReorder={(ids) => reorderDayExercises(db, ids)} className="space-y-1.5">
                  {(r, { handle: h }) => {
                    const ex = exMap.get(r.exercise_id);
                    const uni = r.unilateral ?? ex?.unilateral;
                    const timed = isTimedExercise(ex);
                    return (
                      <div className="flex items-center gap-1 rounded-2xl bg-surface-2/70 py-1 pl-1 pr-1">
                        <DragHandle handle={h} label={t("dragExercise")} />
                        <button type="button" onClick={() => setEditRde(r)} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl text-left active:bg-surface-2">
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              {r.superserie && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-accent px-1.5 text-xs font-extrabold text-white" title={t("supersetN", { letter: supersetLetter(r.superserie) })}>
                                  <Link2 size={11} /> {supersetLetter(r.superserie)}
                                </span>
                              )}
                              <span className="block truncate font-semibold">{ex ? exerciseName(ex, locale) : "?"}</span>
                            </span>
                            <span className="block text-sm text-muted">
                              {r.series_objetivo} × {timed ? `${r.segundos_objetivo ?? 30} s` : r.reps_min === r.reps_max ? r.reps_min : `${r.reps_min}–${r.reps_max}`}
                              {r.descanso_seg ? ` · ⏱ ${formatClock(r.descanso_seg)}` : ""}
                              {uni ? ` · ${t("perSide")}` : ""}
                              {r.notas ? ` · ${r.notas}` : ""}
                            </span>
                          </span>
                          <Pencil size={16} className="shrink-0 text-muted" />
                        </button>
                      </div>
                    );
                  }}
                </SortableList>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="soft" size="sm" onClick={() => setPicker(true)}>
                    <Plus size={16} /> {t("addExercise")}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={onEdit}>
                    <Pencil size={16} /> {t("renameColor")}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={onDuplicate}>
                    <Copy size={16} /> {t("duplicate")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onDelete} className="text-danger">
                    <Trash2 size={16} /> {t("delete")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>

      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(ex: ExerciseRow) => {
          void addExerciseToDay(db, day.id, ex.id).then((r) => setEditRde(r));
        }}
      />
      <ExerciseSheet rde={editRde} exercise={editRde ? exMap.get(editRde.exercise_id) : undefined} onClose={() => setEditRde(null)} />
    </AccentScope>
  );
}

/* ---------------------------------------------------------------- Hoja: ejercicio de la rutina */
function Stepper({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">{label}</p>
      <div className="flex items-center rounded-2xl bg-surface-2">
        <IconButton label={`${label} −`} onClick={() => onChange(Math.max(min, value - step))} className="size-12">
          <Minus size={18} />
        </IconButton>
        <span className="flex-1 text-center text-xl font-extrabold tabular-nums">{value}</span>
        <IconButton label={`${label} +`} onClick={() => onChange(Math.min(max, value + step))} className="size-12">
          <Plus size={18} />
        </IconButton>
      </div>
    </div>
  );
}

function ExerciseSheet({ rde, exercise, onClose }: { rde: RoutineDayExerciseRow | null; exercise?: ExerciseRow; onClose: () => void }) {
  const t = useTranslations("routine");
  const te = useTranslations("equipment");
  const { db } = useApp();
  const { locale } = useLocale();
  // Se lee la fila viva para que los botones +/- se reflejen al instante.
  const live = useLive(() => (rde ? db.routine_day_exercises.get(rde.id) : undefined), [rde?.id]);
  const cur = live ?? rde;
  const [note, setNote] = useState<string | null>(null);
  if (!cur) return null;
  const uni = cur.unilateral ?? exercise?.unilateral ?? false;
  const timed = isTimedExercise(exercise);
  const patch = (p: Parameters<typeof updateDayExercise>[2]) => updateDayExercise(db, cur.id, p);
  const exEquipment = equipmentOf(exercise);
  return (
    <Sheet
      open
      onClose={() => {
        setNote(null);
        onClose();
      }}
      title={exercise ? exerciseName(exercise, locale) : t("exercise")}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="ghost"
            className="text-danger"
            onClick={() => {
              void removeDayExercise(db, cur.id);
              onClose();
            }}
          >
            <Trash2 size={18} /> {t("removeFromDay")}
          </Button>
          <Button
            onClick={() => {
              if (note !== null) void patch({ notas: note.trim() || null });
              setNote(null);
              onClose();
            }}
          >
            {t("done")}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pb-3">
        <Stepper label={t("targetSets")} value={cur.series_objetivo} min={1} max={10} onChange={(v) => patch({ series_objetivo: v })} />
        {timed ? (
          <Stepper label={t("targetSeconds")} value={cur.segundos_objetivo ?? 30} min={5} max={600} step={5} onChange={(v) => patch({ segundos_objetivo: v })} />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Stepper label={t("repsMin")} value={cur.reps_min} min={1} max={50} onChange={(v) => patch({ reps_min: v })} />
            <Stepper label={t("repsMax")} value={cur.reps_max} min={1} max={50} onChange={(v) => patch({ reps_max: v })} />
          </div>
        )}
        <div className="grid gap-3">
          <label className="block">
            <span className="mb-1.5 flex items-center gap-1 text-sm font-semibold">
              <Timer size={14} /> {t("rest")}
            </span>
            <select
              value={cur.descanso_seg ?? ""}
              onChange={(e) => patch({ descanso_seg: e.target.value === "" ? null : Number(e.target.value) })}
              className="h-12 w-full rounded-2xl border border-border bg-surface-2 px-3 text-base font-semibold"
            >
              <option value="">{t("restDefault")}</option>
              {[30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map((v) => (
                <option key={v} value={v}>
                  {formatClock(v)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">{t("equipment")}</span>
            <select
              value={cur.equipo ?? ""}
              onChange={(e) => patch({ equipo: e.target.value === "" ? null : (e.target.value as Equipment) })}
              className="h-12 w-full rounded-2xl border border-border bg-surface-2 px-3 text-base font-semibold"
            >
              <option value="">{t("equipmentDefault", { name: te(exEquipment) })}</option>
              {EQUIPMENT.map((q) => (
                <option key={q} value={q}>
                  {te(q)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <p className="mb-1.5 flex items-center gap-1 text-sm font-semibold">
            <Link2 size={14} /> {t("superset")}
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("superset")}>
            {[null, 1, 2, 3, 4].map((n) => (
              <button
                key={n ?? 0}
                type="button"
                role="radio"
                aria-checked={(cur.superserie ?? null) === n}
                onClick={() => patch({ superserie: n })}
                className={cx("min-h-10 min-w-12 rounded-full px-3.5 text-sm font-bold", (cur.superserie ?? null) === n ? "bg-accent text-white" : "bg-surface-2 text-muted")}
              >
                {n === null ? t("supersetNone") : supersetLetter(n)}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted">{t("supersetHelp")}</p>
        </div>
        <label className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-3.5">
          <span>
            <span className="block font-semibold">{t("unilateral")}</span>
            <span className="block text-sm text-muted">{t("unilateralHelp")}</span>
          </span>
          <input type="checkbox" checked={uni} onChange={(e) => patch({ unilateral: e.target.checked })} className="size-6 accent-[var(--accent)]" />
        </label>
        <Input label={t("note")} value={note ?? cur.notas ?? ""} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t("notePlaceholder")} />
        <p className="text-xs text-muted">{t("pastSafeShort")}</p>
      </div>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- Hoja: crear / renombrar día */
function DaySheet({ open, day, onClose, onSave }: { open: boolean; day: RoutineDayRow | null; onClose: () => void; onSave: (nombre: string, color: string) => Promise<void> }) {
  const t = useTranslations("routine");
  const [name, setName] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const nameV = name ?? day?.nombre ?? "";
  const colorV = color ?? day?.color ?? "sky";
  const close = () => {
    setName(null);
    setColor(null);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={day ? t("renameColor") : t("addDay")}
      footer={
        <Button
          size="lg"
          full
          disabled={!nameV.trim()}
          onClick={async () => {
            await onSave(nameV.trim(), colorV);
            close();
          }}
        >
          {t("save")}
        </Button>
      }
    >
      <div className="space-y-4 pb-3">
        <Input label={t("dayName")} value={nameV} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder={t("dayNamePlaceholder")} />
        <div>
          <p className="mb-2 text-sm font-semibold">{t("color")}</p>
          <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t("color")}>
            {ACCENTS.map((a) => (
              <AccentScope key={a} accent={a}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={colorV === a}
                  aria-label={a}
                  onClick={() => setColor(a)}
                  className={cx("size-11 rounded-full bg-accent transition active:scale-90", colorV === a && "ring-4 ring-accent-line/40 ring-offset-2 ring-offset-surface")}
                />
              </AccentScope>
            ))}
          </div>
        </div>
        <Chip tone="neutral">{t("pastSafeShort")}</Chip>
      </div>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- Hoja: mis rutinas */
function RoutinesSheet({ open, onClose, activeId }: { open: boolean; onClose: () => void; activeId: string }) {
  const t = useTranslations("routine");
  const { db, userId } = useApp();
  const { locale } = useLocale();
  const toast = useToast();
  const routines = useLive(() => listRoutines(db), []) ?? [];
  const [renaming, setRenaming] = useState<RoutineRow | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmDel, setConfirmDel] = useState<RoutineRow | null>(null);

  async function create(template: boolean) {
    const r = await createRoutineFromTemplate(db, userId, template ? INITIAL_TEMPLATE : null, locale, name.trim() || t("defaultName"));
    if (name.trim()) await renameRoutine(db, r.id, name);
    setCreating(false);
    setName("");
    toast(t("routineCreated"));
    onClose();
  }

  return (
    <>
      <Sheet open={open && !renaming && !creating && !confirmDel} onClose={onClose} title={t("myRoutines")}>
        <p className="mb-3 text-sm text-muted">{t("routinesHelp")}</p>
        <ul className="space-y-2 pb-2">
          {routines.map((r) => {
            const active = r.id === activeId;
            return (
              <li key={r.id} className={cx("flex items-center gap-1 rounded-2xl border p-1.5", active ? "border-accent-line bg-accent-soft/50" : "border-border")}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={async () => {
                    if (!active) {
                      await activateRoutine(db, r.id);
                      toast(t("routineActivated", { name: r.nombre }));
                    }
                    onClose();
                  }}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 text-left active:bg-surface-2"
                >
                  <span className={cx("flex size-6 shrink-0 items-center justify-center rounded-full border-2", active ? "border-accent bg-accent text-white" : "border-border")}>{active && <Check size={14} strokeWidth={3} />}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{r.nombre}</span>
                    {active && <span className="block text-xs font-semibold text-accent-ink">{t("active")}</span>}
                  </span>
                </button>
                <IconButton
                  label={t("renameRoutine")}
                  onClick={() => {
                    setName(r.nombre);
                    setRenaming(r);
                  }}
                >
                  <Pencil size={18} />
                </IconButton>
                <IconButton
                  label={t("duplicateRoutine")}
                  onClick={async () => {
                    await duplicateRoutine(db, r.id, t("copySuffix"));
                    toast(t("routineDuplicated"));
                  }}
                >
                  <Copy size={18} />
                </IconButton>
                {routines.length > 1 && (
                  <IconButton label={t("deleteRoutine")} onClick={() => setConfirmDel(r)} className="text-danger">
                    <Trash2 size={18} />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
        <Button variant="soft" full className="mt-2" onClick={() => setCreating(true)}>
          <Plus size={18} /> {t("newRoutine")}
        </Button>
      </Sheet>

      <Sheet
        open={!!renaming}
        onClose={() => setRenaming(null)}
        title={t("renameRoutine")}
        footer={
          <Button
            size="lg"
            full
            disabled={!name.trim()}
            onClick={async () => {
              if (renaming) await renameRoutine(db, renaming.id, name);
              setRenaming(null);
            }}
          >
            {t("save")}
          </Button>
        }
      >
        <div className="pb-3">
          <Input label={t("routineName")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        </div>
      </Sheet>

      <Sheet open={creating} onClose={() => setCreating(false)} title={t("newRoutine")}>
        <div className="space-y-3 pb-3">
          <Input label={t("routineName")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t("routineNamePlaceholder")} />
          <p className="text-sm text-muted">{t("newRoutineHelp")}</p>
          <Button full onClick={() => create(true)}>
            {t("useTemplate")}
          </Button>
          <Button variant="secondary" full onClick={() => create(false)}>
            {t("startEmpty")}
          </Button>
        </div>
      </Sheet>

      <ConfirmSheet
        open={!!confirmDel}
        title={t("deleteRoutineTitle")}
        message={t("deleteRoutineBody", { name: confirmDel?.nombre ?? "" })}
        confirmLabel={t("delete")}
        danger
        onClose={() => setConfirmDel(null)}
        onConfirm={async () => {
          if (confirmDel) await deleteRoutine(db, confirmDel.id);
          toast(t("routineDeleted"));
        }}
      />
    </>
  );
}
