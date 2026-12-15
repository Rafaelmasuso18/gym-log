"use client";

import { CalendarClock, CheckCircle2, ChevronDown, Plus, Target, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useApp } from "../AppProvider";
import { ExercisePicker } from "../ExercisePicker";
import { Button, Card, Chip, ConfirmSheet, EmptyState, Input, Segmented, Sheet, Skeleton, cx, useToast } from "../ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { checkGoals, goalCurrent } from "@/lib/data/goals";
import { createGoal, deleteGoal, exerciseName, isTimedExercise, listGoals } from "@/lib/data/repo";
import type { ExerciseRow, GoalMetric, GoalRow } from "@/lib/data/types";
import { diffDays, formatDate } from "@/lib/domain/dates";
import { goalProgress } from "@/lib/domain/goals";
import { formatWeight, parseDecimal } from "@/lib/domain/numbers";

export function Goals() {
  const t = useTranslations("goals");
  const { db, today } = useApp();
  const { tag, locale } = useLocale();
  const [creating, setCreating] = useState(false);
  const [confirmDel, setConfirmDel] = useState<GoalRow | null>(null);

  // Al abrir: marca como conseguidos los que ya se alcanzaron (p. ej. registrados en otro dispositivo).
  useEffect(() => {
    void checkGoals(db, today).catch(() => undefined);
  }, [db, today]);

  const data = useLive(async () => {
    const goals = await listGoals(db);
    const exs = new Map((await db.exercises.toArray()).map((e) => [e.id, e]));
    return Promise.all(goals.map(async (g) => ({ g, ex: g.exercise_id ? exs.get(g.exercise_id) : undefined, current: await goalCurrent(db, g, today) })));
  }, [today]);

  const unit = (m: GoalMetric) => (m === "segundos" ? "s" : "kg");
  const metricLabel = (m: GoalMetric) => t(`metric.${m}`);

  return (
    <div className="space-y-4">
      <Button full onClick={() => setCreating(true)}>
        <Plus size={18} /> {t("new")}
      </Button>

      {!data ? (
        <Skeleton className="h-40" />
      ) : data.length === 0 ? (
        <EmptyState illustration="trophy" title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        data.map(({ g, ex, current }) => {
          const pct = goalProgress(g, current);
          const done = !!g.conseguido_en;
          const title = g.tipo === "peso_corporal" ? t("bodyWeight") : ex ? exerciseName(ex, locale) : "?";
          const left = g.fecha_limite ? diffDays(g.fecha_limite, today) : null;
          return (
            <Card key={g.id} className={cx(done && "border-success/40 bg-success-soft/40")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-bold">{title}</p>
                  <p className="text-sm font-semibold text-fg">{t("targetLine", { value: `${formatWeight(g.objetivo, tag)} ${unit(g.metrica)}`, metric: metricLabel(g.metrica).toLowerCase() })}</p>
                </div>
                <button type="button" aria-label={t("delete")} onClick={() => setConfirmDel(g)} className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted active:bg-surface-2">
                  <Trash2 size={18} />
                </button>
              </div>
              <div className="mt-3 h-3 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={title}>
                <div className={cx("h-full rounded-full transition-all", done ? "bg-success" : "bg-accent-line")} style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-muted">
                  {t("now")}: <b className="tabular-nums text-fg">{current !== null ? `${formatWeight(current, tag)} ${unit(g.metrica)}` : "–"}</b>
                  {g.inicial !== null && <span> · {t("from", { value: `${formatWeight(g.inicial, tag)} ${unit(g.metrica)}` })}</span>}
                </span>
                {done ? (
                  <Chip tone="success">
                    <CheckCircle2 size={12} /> {t("achieved", { date: formatDate(g.conseguido_en!, tag, { day: "numeric", month: "short" }) })}
                  </Chip>
                ) : left !== null ? (
                  <Chip tone={left < 0 ? "danger" : left <= 14 ? "warn" : "neutral"}>
                    <CalendarClock size={12} /> {left < 0 ? t("overdue") : t("daysLeft", { count: left })}
                  </Chip>
                ) : null}
              </div>
            </Card>
          );
        })
      )}

      <NewGoalSheet open={creating} onClose={() => setCreating(false)} />
      <ConfirmSheet
        open={!!confirmDel}
        title={t("deleteTitle")}
        message={t("deleteBody")}
        confirmLabel={t("delete")}
        danger
        onClose={() => setConfirmDel(null)}
        onConfirm={async () => {
          if (confirmDel) await deleteGoal(db, confirmDel.id);
        }}
      />
    </div>
  );
}

function NewGoalSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("goals");
  const { db, userId, today } = useApp();
  const { locale } = useLocale();
  const toast = useToast();
  const [tipo, setTipo] = useState<"ejercicio" | "peso_corporal">("ejercicio");
  const [ex, setEx] = useState<ExerciseRow | null>(null);
  const [metric, setMetric] = useState<"peso" | "e1rm">("peso");
  const [value, setValue] = useState("");
  const [deadline, setDeadline] = useState("");
  const [picker, setPicker] = useState(false);
  const timed = isTimedExercise(ex ?? undefined);
  const metrica: GoalMetric = tipo === "peso_corporal" ? "peso_corporal" : timed ? "segundos" : metric;
  const objetivo = parseDecimal(value);
  const valid = objetivo !== null && objetivo > 0 && (tipo === "peso_corporal" || !!ex);

  const reset = () => {
    setEx(null);
    setValue("");
    setDeadline("");
    setTipo("ejercicio");
    setMetric("peso");
  };

  async function save() {
    if (!valid) return;
    const draft = { tipo, exercise_id: ex?.id ?? null, metrica } as GoalRow;
    const inicial = await goalCurrent(db, draft, today);
    await createGoal(db, userId, { tipo, exerciseId: ex?.id ?? null, metrica, objetivo: objetivo!, inicial, fechaLimite: deadline || null });
    // Puede que ya esté conseguido (objetivo por debajo de la marca actual)
    await checkGoals(db, today);
    toast(t("created"));
    reset();
    onClose();
  }

  return (
    <>
      <Sheet
        open={open && !picker}
        onClose={onClose}
        title={t("new")}
        footer={
          <Button size="lg" full disabled={!valid} onClick={save}>
            <Target size={18} /> {t("save")}
          </Button>
        }
      >
        <div className="space-y-4 pb-3">
          <Segmented<"ejercicio" | "peso_corporal">
            label={t("type")}
            value={tipo}
            onChange={setTipo}
            options={[
              { value: "ejercicio", label: t("typeExercise") },
              { value: "peso_corporal", label: t("bodyWeight") },
            ]}
          />
          {tipo === "ejercicio" && (
            <>
              <button type="button" onClick={() => setPicker(true)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-surface-2 px-4 text-left active:scale-[0.99]">
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-muted">{t("exercise")}</span>
                  <span className="block truncate text-base font-bold">{ex ? exerciseName(ex, locale) : t("chooseExercise")}</span>
                </span>
                <ChevronDown className="shrink-0 text-muted" />
              </button>
              {!timed && (
                <Segmented<"peso" | "e1rm">
                  label={t("metricLabel")}
                  value={metric}
                  onChange={setMetric}
                  options={[
                    { value: "peso", label: t("metric.peso") },
                    { value: "e1rm", label: t("metric.e1rm") },
                  ]}
                />
              )}
            </>
          )}
          <Input label={t("target", { unit: metrica === "segundos" ? "s" : "kg" })} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={metrica === "segundos" ? "60" : "100"} />
          <Input label={t("deadline")} hint={t("deadlineHint")} type="date" min={today} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </div>
      </Sheet>
      <ExercisePicker open={picker} onClose={() => setPicker(false)} onPick={(e) => setEx(e)} />
    </>
  );
}
