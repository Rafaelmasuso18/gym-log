"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { IconButton, cx } from "./ui";
import { addDays, addMonths, daysInMonth, formatMonth, formatWeekday, weekdayIndex } from "@/lib/domain/dates";

export interface DayMarks {
  [fecha: string]: string[]; // acentos de las sesiones de ese día
}

const DOT: Record<string, string> = {
  rose: "#e11d48", orange: "#ea580c", amber: "#d97706", emerald: "#059669", teal: "#0d9488",
  sky: "#0284c7", indigo: "#4f46e5", violet: "#7c3aed", fuchsia: "#c026d3",
};

export function Calendar({
  month,
  onMonth,
  selected,
  onSelect,
  marks,
  today,
  tag,
}: {
  month: string; // YYYY-MM-01
  onMonth: (m: string) => void;
  selected: string;
  onSelect: (d: string) => void;
  marks: DayMarks;
  today: string;
  tag: string;
}) {
  const t = useTranslations("history");
  const lead = weekdayIndex(month);
  const total = daysInMonth(month);
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: total }, (_, i) => addDays(month, i))];
  while (cells.length % 7) cells.push(null);
  const heads = Array.from({ length: 7 }, (_, i) => formatWeekday(addDays("2026-11-23", i), tag, "short"));

  return (
    <div className="rounded-card border border-border/70 bg-surface p-3 shadow-card">
      <div className="mb-2 flex items-center justify-between">
        <IconButton label={t("prevMonth")} onClick={() => onMonth(addMonths(month, -1))}>
          <ChevronLeft size={22} />
        </IconButton>
        <h2 className="text-base font-bold" aria-live="polite">
          {formatMonth(month, tag)}
        </h2>
        <IconButton label={t("nextMonth")} onClick={() => onMonth(addMonths(month, 1))}>
          <ChevronRight size={22} />
        </IconButton>
      </div>
      <div className="grid grid-cols-7 text-center text-xs font-semibold uppercase text-muted">
        {heads.map((h, i) => (
          <span key={i} className="py-1">
            {h.slice(0, 3)}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((d, i) =>
          d ? (
            <button
              key={d}
              type="button"
              onClick={() => onSelect(d)}
              aria-label={`${d}${marks[d]?.length ? " ✓" : ""}`}
              aria-pressed={d === selected}
              className={cx(
                "mx-auto flex h-12 w-11 flex-col items-center justify-center gap-0.5 rounded-2xl text-[0.95rem] font-semibold tabular-nums transition active:scale-90",
                d === selected ? "bg-accent text-white" : d === today ? "bg-accent-soft text-accent-ink" : "text-fg hover:bg-surface-2",
              )}
            >
              {Number(d.slice(8))}
              <span className="flex h-1.5 gap-0.5">
                {(marks[d] ?? []).slice(0, 3).map((c, k) => (
                  <span key={k} className="size-1.5 rounded-full" style={{ background: d === selected ? "#fff" : (DOT[c] ?? "var(--accent-line)") }} />
                ))}
              </span>
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
    </div>
  );
}
