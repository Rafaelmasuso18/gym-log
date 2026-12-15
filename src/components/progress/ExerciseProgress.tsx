"use client";

import { ChevronDown, Trophy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useApp } from "../AppProvider";
import { LineChart } from "../charts/LineChart";
import { Card, Chip, EmptyState, Input, Segmented, Sheet, cx } from "../ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { exerciseHistory, exerciseName, isTimedExercise } from "@/lib/data/repo";
import { formatDate } from "@/lib/domain/dates";
import { formatWeight } from "@/lib/domain/numbers";
import { filterRange, isStalled, isTimedHistory, metricSeries, recordTimeline, sessionMetrics, type Metric } from "@/lib/domain/progress";

export function ExerciseProgress() {
  const t = useTranslations("progress");
  const tg = useTranslations("groups");
  const { db, today } = useApp();
  const { tag, locale } = useLocale();
  const [exId, setExId] = useState<string | null>(null);
  const [metricSel, setMetric] = useState<Metric>("peso");
  const [range, setRange] = useState<"8w" | "6m" | "all">("6m");
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState("");

  // Ejercicios con historial, el más reciente primero
  const trained = useLive(async () => {
    const sets = (await db.sets.toArray()).filter((s) => !s.deleted_at && s.reps > 0 && s.exercise_id);
    const sessions = new Map((await db.sessions.toArray()).filter((s) => !s.deleted_at).map((s) => [s.id, s.fecha]));
    const last = new Map<string, string>();
    for (const s of sets) {
      const f = sessions.get(s.session_id);
      if (f && (!last.has(s.exercise_id!) || f > last.get(s.exercise_id!)!)) last.set(s.exercise_id!, f);
    }
    const all = await db.exercises.toArray();
    return all.filter((e) => last.has(e.id)).map((e) => ({ ex: e, last: last.get(e.id)! })).sort((a, b) => b.last.localeCompare(a.last));
  }, []);

  const current = exId ?? trained?.[0]?.ex.id ?? null;
  const currentEx = trained?.find((x) => x.ex.id === current)?.ex;
  const history = useLive(() => (current ? exerciseHistory(db, current) : []), [current]);

  const entries = useMemo(() => (history ?? []).map((h) => ({ fecha: h.fecha, sets: h.sets.map((s) => ({ peso: s.peso, reps: s.reps, lado: s.lado, orden: s.orden, segundos: s.segundos ?? null })) })), [history]);
  const timed = isTimedExercise(currentEx) || isTimedHistory(entries);
  const metric: Metric = timed ? "segundos" : metricSel === "segundos" ? "peso" : metricSel;
  const points = useMemo(() => filterRange(metricSeries(entries, metric), range, today), [entries, metric, range, today]);
  const records = useMemo(() => recordTimeline(entries).reverse(), [entries]);
  const stalled = useMemo(() => isStalled(entries), [entries]);

  if (trained === undefined) return null;
  if (!trained.length) {
    return <EmptyState illustration="chart" title={t("emptyTitle")} body={t("emptyBody")} />;
  }

  const best = {
    peso: Math.max(0, ...entries.map((e) => sessionMetrics(e.sets).peso)),
    e1rm: Math.max(0, ...entries.map((e) => sessionMetrics(e.sets).e1rm)),
    segundos: Math.max(0, ...entries.map((e) => sessionMetrics(e.sets).segundos)),
  };
  const bestPesoDate = entries.find((e) => sessionMetrics(e.sets).peso === best.peso)?.fecha;
  const fmt = (v: number) => (metric === "segundos" ? `${Math.round(v)} s` : metric === "volumen" ? formatWeight(Math.round(v), tag) : formatWeight(v, tag));
  const lastEntries = [...entries].reverse().slice(0, 5);

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => setPick(true)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 text-left shadow-card active:scale-[0.99]">
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-muted">{t("exercise")}</span>
          <span className="block truncate text-lg font-bold">{currentEx ? exerciseName(currentEx, locale) : "—"}</span>
        </span>
        <ChevronDown className="shrink-0 text-muted" />
      </button>

      {!timed && <Segmented<Metric> label={t("metric")} value={metric} onChange={setMetric} options={[{ value: "peso", label: t("maxWeight") }, { value: "volumen", label: t("volume") }, { value: "e1rm", label: t("e1rm") }]} />}

      <Card>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-bold">{metric === "segundos" ? t("maxTime") : metric === "peso" ? t("maxWeight") : metric === "volumen" ? t("volumeFull") : t("e1rmFull")}</h3>
          <Segmented<"8w" | "6m" | "all"> label={t("range")} value={range} onChange={setRange} className="w-48" options={[{ value: "8w", label: t("range8w") }, { value: "6m", label: t("range6m") }, { value: "all", label: t("rangeAll") }]} />
        </div>
        {points.length >= 1 ? (
          <LineChart
            series={[{ label: t("metric"), points }]}
            format={fmt}
            formatX={(d) => formatDate(d, tag, { day: "numeric", month: "short" })}
            ariaLabel={t("chartLabel", { name: currentEx ? exerciseName(currentEx, locale) : "", count: points.length })}
          />
        ) : (
          <p className="py-10 text-center text-muted">{t("noData")}</p>
        )}
        {metric === "e1rm" && <p className="mt-2 text-xs text-muted">{t("e1rmNote")}</p>}
      </Card>

      <div className="grid grid-cols-2 gap-3">
        {timed && (
          <Card>
            <p className="text-xs font-semibold text-muted">{t("prTime")}</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums">{best.segundos ? `${best.segundos} s` : "–"}</p>
            <p className="text-xs text-muted">{t("sessionsCount", { count: entries.length })}</p>
          </Card>
        )}
        <Card className={cx(timed && "hidden")}>
          <p className="text-xs font-semibold text-muted">{t("prWeight")}</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">{best.peso ? `${formatWeight(best.peso, tag)} kg` : "–"}</p>
          {bestPesoDate && <p className="text-xs text-muted">{formatDate(bestPesoDate, tag, { dateStyle: "medium" })}</p>}
        </Card>
        <Card className={cx(timed && "hidden")}>
          <p className="text-xs font-semibold text-muted">{t("pr1rm")}</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">{best.e1rm ? `${formatWeight(best.e1rm, tag)} kg` : "–"}</p>
          <p className="text-xs text-muted">{t("sessionsCount", { count: entries.length })}</p>
        </Card>
      </div>

      {stalled && (
        <p className="rounded-2xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn-ink">{t("stalled")}</p>
      )}

      <Card>
        <h3 className="mb-2 flex items-center gap-2 font-bold">
          <Trophy size={18} className="text-warn-ink" /> {t("records")}
        </h3>
        {records.length === 0 ? (
          <p className="text-sm text-muted">{t("noRecords")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {records.slice(0, 6).map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2.5">
                <span>
                  <span className="block font-semibold">
                    {r.kind === "segundos" ? `${t("recordTime")}: ${r.value} s` : `${r.kind === "peso" ? t("recordWeight") : t("recordE1rm")}: ${formatWeight(r.value, tag)} kg`}
                  </span>
                  {r.kind !== "segundos" && (
                    <span className="block text-sm text-muted">
                      {formatWeight(r.peso, tag)} × {r.reps}
                    </span>
                  )}
                </span>
                <Chip tone="neutral">{formatDate(r.fecha, tag, { day: "numeric", month: "short", year: "2-digit" })}</Chip>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h3 className="mb-2 font-bold">{t("recentSessions")}</h3>
        <ul className="divide-y divide-border">
          {lastEntries.map((e) => (
            <li key={e.fecha} className="py-2.5">
              <p className="text-sm font-semibold text-muted">{formatDate(e.fecha, tag, { weekday: "short", day: "numeric", month: "short" })}</p>
              <p className="mt-0.5 tabular-nums">
                {e.sets
                  .filter((s) => s.reps > 0)
                  .map((s) => (s.segundos ? `${s.peso > 0 ? `${formatWeight(s.peso, tag)}kg·` : ""}${s.segundos}s` : `${formatWeight(s.peso, tag)}×${s.reps}`) + (s.lado ? s.lado : ""))
                  .join("  ·  ")}
              </p>
            </li>
          ))}
        </ul>
      </Card>

      <Sheet open={pick} onClose={() => setPick(false)} title={t("chooseExercise")}>
        <Input aria-label={t("search")} placeholder={t("search")} value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="mt-3 divide-y divide-border pb-2">
          {trained
            .filter((x) => exerciseName(x.ex, locale).toLowerCase().includes(q.toLowerCase()))
            .map(({ ex, last }) => (
              <li key={ex.id}>
                <button
                  type="button"
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-1 text-left active:bg-surface-2"
                  onClick={() => {
                    setExId(ex.id);
                    setPick(false);
                  }}
                >
                  <span>
                    <span className="block font-semibold">{exerciseName(ex, locale)}</span>
                    <span className="block text-xs text-muted">
                      {tg(ex.grupo_muscular)} · {formatDate(last, tag, { day: "numeric", month: "short" })}
                    </span>
                  </span>
                </button>
              </li>
            ))}
        </ul>
      </Sheet>
    </div>
  );
}
