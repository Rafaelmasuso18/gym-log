"use client";

import { ChevronLeft, ChevronRight, Dumbbell, Trophy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useApp } from "../AppProvider";
import { Card, Chip, EmptyState, IconButton, Skeleton, cx } from "../ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { computeSummary } from "@/lib/data/summary";
import { addDays, formatDate, weekStart } from "@/lib/domain/dates";
import { formatWeight } from "@/lib/domain/numbers";
import type { MuscleGroup } from "@/lib/domain/catalog";

export function WeeklySummaryView() {
  const t = useTranslations("summary");
  const tg = useTranslations("groups");
  const { db, today } = useApp();
  const { tag } = useLocale();
  const current = weekStart(today);
  const [ws, setWs] = useState<string | null>(null);
  const week = ws ?? current;
  const data = useLive(() => computeSummary(db, week, today), [week, today]);
  const end = addDays(week, 6);

  const groups = data ? (Object.entries(data.volumen.porGrupo) as [MuscleGroup, number][]).sort((a, b) => b[1] - a[1]) : [];
  const maxG = Math.max(1, ...groups.map(([, v]) => v));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-2xl border border-border bg-surface px-1 shadow-card">
        <IconButton label={t("prevWeek")} onClick={() => setWs(addDays(week, -7))}>
          <ChevronLeft size={22} />
        </IconButton>
        <div className="text-center">
          <p className="text-sm font-bold">{week === current ? t("thisWeek") : t("week")}</p>
          <p className="text-xs text-muted">
            {formatDate(week, tag, { day: "numeric", month: "short" })} – {formatDate(end, tag, { day: "numeric", month: "short" })}
          </p>
        </div>
        <IconButton label={t("nextWeek")} disabled={week >= current} onClick={() => setWs(addDays(week, 7) >= current ? null : addDays(week, 7))}>
          <ChevronRight size={22} />
        </IconButton>
      </div>

      {!data ? (
        <Skeleton className="h-64" />
      ) : data.valoracion.nivel === "none" && data.peso.mediciones === 0 ? (
        <EmptyState illustration="calendar" title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <>
          <Card className="bg-accent-soft/50">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-accent-ink">
              {t("assessment.title")}
              {data.enCurso && <Chip tone="neutral">{t("inProgress")}</Chip>}
            </p>
            <p className="mt-1 text-lg font-extrabold leading-snug">{t(`assessment.level.${data.valoracion.nivel}`)}</p>
            <ul className="mt-2 space-y-1.5 text-[0.95rem] text-fg/90">
              {data.valoracion.notas.map((n) => (
                <li key={n} className={cx("flex gap-2", n === "deload" && "-mx-1 rounded-xl bg-warn-soft px-1 py-1 font-semibold text-warn-ink")}>
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent-line" />
                  <span>
                    {t(`assessment.note.${n}`, {
                      pct: Math.abs(data.volumen.cambioPct ?? 0),
                      count: data.records.length,
                      done: data.sesiones.hechas,
                      planned: data.sesiones.planificadas,
                      delta: formatWeight(Math.abs(data.peso.delta ?? 0), tag),
                      names: data.estancados.slice(0, 3).map((e) => e.nombre).join(", "),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <div className="grid grid-cols-2 gap-3">
            <Card>
              <p className="text-xs font-semibold text-muted">{t("sessions")}</p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums">
                {data.sesiones.hechas}
                <span className="text-lg font-bold text-muted">/{data.sesiones.planificadas}</span>
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={data.valoracion.adherenciaPct} aria-valuemin={0} aria-valuemax={100} aria-label={t("sessions")}>
                <div className="h-full rounded-full bg-accent-line" style={{ width: `${data.valoracion.adherenciaPct}%` }} />
              </div>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-muted">{t("volume")}</p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums">{formatWeight(data.volumen.total, tag, 0)}</p>
              <p className={cx("text-xs font-semibold", (data.volumen.cambioPct ?? 0) >= 0 ? "text-success" : "text-warn-ink")}>
                {data.volumen.cambioPct === null ? `kg · ${data.series} ${t("setsShort")}` : `${data.volumen.cambioPct > 0 ? "+" : ""}${data.volumen.cambioPct}% ${t("vsPrev")}`}
              </p>
            </Card>
          </div>

          {groups.length > 0 && (
            <Card>
              <h3 className="mb-3 flex items-center gap-2 font-bold">
                <Dumbbell size={18} className="text-accent-line" /> {t("byGroup")}
              </h3>
              <ul className="space-y-2.5">
                {groups.map(([g, v]) => (
                  <li key={g}>
                    <div className="flex justify-between text-sm">
                      <span className="font-semibold">{tg(g)}</span>
                      <span className="tabular-nums text-muted">{formatWeight(v, tag, 0)} kg</span>
                    </div>
                    <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-2">
                      <div className="h-full rounded-full bg-accent-line" style={{ width: `${(v / maxG) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {data.records.length > 0 && (
            <Card>
              <h3 className="mb-2 flex items-center gap-2 font-bold">
                <Trophy size={18} className="text-warn-ink" /> {t("newRecords")}
              </h3>
              <ul className="divide-y divide-border">
                {data.records.map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2">
                    <span className="font-semibold">{r.nombre}</span>
                    <Chip tone="warn">{r.kind === "segundos" ? `${r.value} s` : `${formatWeight(r.peso, tag)} × ${r.reps}`}</Chip>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {data.estancados.length > 0 && (
            <Card>
              <h3 className="mb-1 font-bold">{t("stalled")}</h3>
              <p className="mb-2 text-sm text-muted">{t("stalledHelp")}</p>
              <div className="flex flex-wrap gap-2">
                {data.estancados.map((e) => (
                  <Chip key={e.exerciseId} tone="neutral">
                    {e.nombre}
                  </Chip>
                ))}
              </div>
            </Card>
          )}

          {data.peso.mediciones > 0 && (
            <Card>
              <h3 className="mb-1 font-bold">{t("bodyWeight")}</h3>
              <p className="text-2xl font-extrabold tabular-nums">{data.peso.media !== null ? `${formatWeight(data.peso.media, tag)} kg` : "–"}</p>
              {data.peso.delta !== null && (
                <p className="text-sm text-muted">
                  {data.peso.delta > 0 ? "+" : ""}
                  {formatWeight(data.peso.delta, tag)} kg {t("vsPrev")}
                </p>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
