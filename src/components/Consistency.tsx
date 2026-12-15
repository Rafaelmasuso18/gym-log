"use client";

import { Flame } from "lucide-react";
import { useTranslations } from "next-intl";
import { useApp } from "./AppProvider";
import { Card, cx } from "./ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { getActiveRoutine, listDays } from "@/lib/data/repo";
import { heatmap, streak } from "@/lib/domain/consistency";
import { formatDate } from "@/lib/domain/dates";

const LEVEL_CLASS = ["bg-surface-2", "bg-accent-line/30", "bg-accent-line/55", "bg-accent-line/80", "bg-accent"];

/** Racha de semanas cumpliendo el plan + mapa de calor de los últimos 6 meses. */
export function Consistency({ onSelect, selected }: { onSelect: (fecha: string) => void; selected: string }) {
  const t = useTranslations("consistency");
  const { db, today } = useApp();
  const { tag } = useLocale();

  const data = useLive(async () => {
    const [sessions, sets, routine] = await Promise.all([db.sessions.toArray(), db.sets.toArray(), getActiveRoutine(db)]);
    const planned = routine ? (await listDays(db, routine.id)).length : 0;
    const live = new Map(sessions.filter((s) => !s.deleted_at).map((s) => [s.id, s.fecha]));
    const setsBySession = new Map<string, number>();
    for (const s of sets) if (!s.deleted_at && s.reps > 0 && live.has(s.session_id)) setsBySession.set(s.session_id, (setsBySession.get(s.session_id) ?? 0) + 1);
    const dates: string[] = [];
    const byDate = new Map<string, number>();
    for (const [id, n] of setsBySession) {
      const f = live.get(id)!;
      dates.push(f);
      byDate.set(f, (byDate.get(f) ?? 0) + n);
    }
    return { info: streak(dates, planned, today), grid: heatmap(byDate, today, 26) };
  }, [today]);

  if (!data) return null;
  const { info, grid } = data;
  const months = grid.map((col, i) => {
    const first = col[0].fecha;
    const prev = i > 0 ? grid[i - 1][0].fecha : null;
    return !prev || first.slice(5, 7) !== prev.slice(5, 7) ? formatDate(first, tag, { month: "short" }) : "";
  });

  return (
    <Card className="mb-4">
      <div className="flex items-center gap-3">
        <span className={cx("flex size-12 shrink-0 items-center justify-center rounded-2xl", info.current > 0 ? "bg-warn-soft text-warn-ink" : "bg-surface-2 text-muted")}>
          <Flame size={26} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-2xl font-extrabold leading-none tabular-nums">{t("weeks", { count: info.current })}</p>
          <p className="mt-1 text-sm text-muted">{t("streakHelp", { target: info.target })}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xs font-semibold text-muted">{t("thisWeek")}</p>
          <p className="text-lg font-extrabold tabular-nums">
            {info.thisWeek}
            <span className="text-sm text-muted">/{info.target}</span>
          </p>
          <p className="text-xs text-muted">{t("best", { count: info.best })}</p>
        </div>
      </div>

      <div className="mt-4" role="group" aria-label={t("heatmap")}>
        <div className="flex gap-[3px] text-[0.6rem] font-semibold text-muted" aria-hidden>
          {months.map((m, i) => (
            <span key={i} className="w-full min-w-0 overflow-visible whitespace-nowrap">
              {m}
            </span>
          ))}
        </div>
        <div className="mt-1 flex gap-[3px]">
          {grid.map((col, i) => (
            <div key={i} className="flex w-full min-w-0 flex-col gap-[3px]">
              {col.map((c) => (
                <button
                  key={c.fecha}
                  type="button"
                  disabled={c.future}
                  onClick={() => onSelect(c.fecha)}
                  aria-label={`${formatDate(c.fecha, tag, { dateStyle: "medium" })}: ${t("sets", { count: c.sets })}`}
                  className={cx(
                    "aspect-square w-full rounded-[3px]",
                    c.future ? "opacity-0" : LEVEL_CLASS[c.level],
                    c.fecha === selected && "ring-2 ring-fg ring-offset-1 ring-offset-surface",
                  )}
                />
              ))}
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-end gap-1 text-[0.65rem] text-muted" aria-hidden>
          {t("less")}
          {LEVEL_CLASS.map((c, i) => (
            <span key={i} className={cx("size-2.5 rounded-[2px]", c)} />
          ))}
          {t("more")}
        </div>
      </div>
    </Card>
  );
}
