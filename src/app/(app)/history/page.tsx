"use client";

import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Calendar, type DayMarks } from "@/components/Calendar";
import { Consistency } from "@/components/Consistency";
import { Page, PageHeader } from "@/components/Shell";
import { sessionStats } from "@/components/workout/SessionEditor";
import { AccentScope, Button, Card, Chip, EmptyState, Skeleton } from "@/components/ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { listSessions, setsOfSession } from "@/lib/data/repo";
import { capFirst, formatDate, monthStart } from "@/lib/domain/dates";
import { formatWeight } from "@/lib/domain/numbers";

export default function HistoryPage() {
  const t = useTranslations("history");
  const { db, today } = useApp();
  const { tag } = useLocale();
  const sessions = useLive(() => listSessions(db), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [monthSel, setMonthSel] = useState<string | null>(null);

  const latest = sessions?.length ? sessions[sessions.length - 1].fecha : today;
  const sel = selected ?? latest;
  const month = monthSel ?? monthStart(sel);

  const marks = useMemo<DayMarks>(() => {
    const m: DayMarks = {};
    for (const s of sessions ?? []) (m[s.fecha] ??= []).push(s.color_dia_copia ?? "indigo");
    return m;
  }, [sessions]);

  const daySessions = (sessions ?? []).filter((s) => s.fecha === sel);

  return (
    <>
      <PageHeader title={t("title")} subtitle={sessions ? t("count", { count: sessions.length }) : undefined} />
      <Page>
        {!sessions ? (
          <Skeleton className="h-80" />
        ) : (
          <>
            <Consistency
              selected={sel}
              onSelect={(d) => {
                setSelected(d);
                setMonthSel(monthStart(d));
              }}
            />
            <Calendar
              month={month}
              onMonth={setMonthSel}
              selected={sel}
              onSelect={(d) => {
                setSelected(d);
                setMonthSel(monthStart(d));
              }}
              marks={marks}
              today={today}
              tag={tag}
            />

            <h2 className="mb-2 mt-5 text-lg font-bold">{capFirst(formatDate(sel, tag, { weekday: "long", day: "numeric", month: "long" }))}</h2>
            {daySessions.length === 0 ? (
              <Card>
                <EmptyState
                  illustration="calendar"
                  title={sessions.length ? t("noSessionDay") : t("emptyTitle")}
                  body={sessions.length ? t("noSessionDayBody") : t("emptyBody")}
                  action={
                    <Link href={`/today?d=${sel}`}>
                      <Button variant="soft">
                        <Plus size={18} /> {t("logOnDate")}
                      </Button>
                    </Link>
                  }
                />
              </Card>
            ) : (
              <div className="space-y-3">
                {daySessions.map((s) => (
                  <SessionCard key={s.id} id={s.id} name={s.nombre_dia_copia ?? "—"} color={s.color_dia_copia} minutes={s.inicio && s.fin ? Math.max(1, Math.round((+new Date(s.fin) - +new Date(s.inicio)) / 60000)) : null} />
                ))}
                <Link href={`/today?d=${sel}`} className="block">
                  <Button variant="secondary" full>
                    <Plus size={18} /> {t("logOnDate")}
                  </Button>
                </Link>
              </div>
            )}
          </>
        )}
      </Page>
    </>
  );
}

function SessionCard({ id, name, color, minutes }: { id: string; name: string; color: string | null; minutes: number | null }) {
  const t = useTranslations("history");
  const { db } = useApp();
  const { tag } = useLocale();
  const sets = useLive(() => setsOfSession(db, id), [id]) ?? [];
  const st = sessionStats(sets);
  return (
    <AccentScope accent={color}>
      <Link href={`/history/session?id=${id}`} className="block">
        <Card className="flex items-stretch gap-3 overflow-hidden p-0 active:scale-[0.99]">
          <div className="w-2 shrink-0 bg-accent" aria-hidden />
          <div className="min-w-0 flex-1 py-3.5">
            <p className="truncate text-base font-bold">{name}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Chip>{t("sets", { count: st.sets })}</Chip>
              <Chip tone="neutral">{formatWeight(st.volume, tag)} kg</Chip>
              {minutes && <Chip tone="neutral">{minutes} min</Chip>}
            </div>
          </div>
          <ChevronRight className="my-auto mr-3 shrink-0 text-muted" />
        </Card>
      </Link>
    </AccentScope>
  );
}
