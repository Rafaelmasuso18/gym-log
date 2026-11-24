"use client";

import { CalendarDays, Clock, Flag, Plus, Star } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import { ExercisePicker } from "@/components/ExercisePicker";
import { Page, PageHeader } from "@/components/Shell";
import { AccentScope, Button, Card, EmptyState, IconButton, Sheet, Skeleton, cx } from "@/components/ui";
import { RestProvider, useWakeLock } from "@/components/workout/rest";
import { SessionEditor, sessionStats, type PlanExercise } from "@/components/workout/SessionEditor";
import { useDayPlan } from "@/components/workout/plan";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { findOngoingSession, findSession, getActiveRoutine, exerciseName, listDays, listSessions, setsOfSession, updateSessionNotes } from "@/lib/data/repo";
import { getMeta } from "@/lib/data/db";
import { formatDate, formatWeekday, isDateStr } from "@/lib/domain/dates";
import { formatWeight } from "@/lib/domain/numbers";
import { suggestDay } from "@/lib/domain/training";
import type { ExerciseRow } from "@/lib/data/types";

export default function TodayPage() {
  const t = useTranslations("today");
  const { db } = useApp();
  const restSeconds = useLive(async () => (await getMeta<number>(db, "restSeconds")) ?? 90, []) ?? 90;
  return (
    <RestProvider defaultSeconds={restSeconds}>
      <Suspense fallback={<Page><Skeleton className="mt-6 h-40" /></Page>}>
        <TodayInner />
      </Suspense>
      <span className="sr-only">{t("title")}</span>
    </RestProvider>
  );
}

function TodayInner() {
  const t = useTranslations("today");
  const { db, today } = useApp();
  const { tag, locale } = useLocale();

  const routine = useLive(() => getActiveRoutine(db), []);
  const days = useLive(() => (routine ? listDays(db, routine.id) : []), [routine?.id]);
  const sessions = useLive(() => listSessions(db), []);
  const ongoing = useLive(() => findOngoingSession(db, today), [today]);
  const wakeLockOn = useLive(async () => (await getMeta<boolean>(db, "wakeLock")) ?? true, []) ?? true;

  const sp = useSearchParams();
  const [manualDate, setManualDate] = useState<string | null>(() => {
    const d = sp.get("d");
    return d && isDateStr(d) && d <= today && d !== today ? d : null;
  });
  const [manualDay, setManualDay] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const [dateSheet, setDateSheet] = useState(false);
  const [finishSheet, setFinishSheet] = useState(false);
  const [picker, setPicker] = useState(false);
  const [extras, setExtras] = useState<PlanExercise[]>([]);

  const fecha = manualDate ?? ongoing?.fecha ?? today;
  const continuing = !manualDate && ongoing && ongoing.fecha !== today;

  const suggested = useMemo(() => {
    if (!days || !sessions) return null;
    return suggestDay(days, sessions.filter((s) => s.fecha < fecha || s.fecha === fecha), fecha);
  }, [days, sessions, fecha]);

  const dayId = manualDay ?? (continuing ? ongoing!.routine_day_id : suggested);
  const day = days?.find((d) => d.id === dayId) ?? null;
  const basePlan = useDayPlan(day?.id);
  const plan = useMemo(() => [...(basePlan ?? []), ...extras], [basePlan, extras]);

  const session = useLive(() => (day ? findSession(db, fecha, day.id) : undefined), [day?.id, fecha]);
  const sets = useLive(() => (session ? setsOfSession(db, session.id) : []), [session?.id]) ?? [];
  const stats = sessionStats(sets);
  const targetSets = (basePlan ?? []).reduce((a, p) => a + p.series * (p.unilateral ? 2 : 1), 0);
  useWakeLock(!!day && wakeLockOn && fecha === today);

  // Al cambiar de día se limpian los ejercicios extra de esa sesión
  useEffect(() => setExtras([]), [day?.id, fecha]);

  if (!routine || !days || !sessions) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Page>
          <Skeleton className="h-40" />
        </Page>
      </>
    );
  }

  if (!days.length) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Page>
          <EmptyState
            illustration="routine"
            title={t("emptyRoutineTitle")}
            body={t("emptyRoutineBody")}
            action={
              <Link href="/routine">
                <Button>{t("goToRoutine")}</Button>
              </Link>
            }
          />
        </Page>
      </>
    );
  }

  const dateLabel = formatDate(fecha, tag, { weekday: "long", day: "numeric", month: "long" });
  const elapsedMin = session?.inicio ? Math.max(1, Math.round((((session.fin ? new Date(session.fin).getTime() : nowMs)) - new Date(session.inicio).getTime()) / 60000)) : null;
  const pct = targetSets ? Math.min(100, Math.round((stats.sets / targetSets) * 100)) : 0;

  return (
    <AccentScope accent={day?.color ?? "indigo"}>
      <PageHeader
        title={fecha === today ? t("title") : formatWeekday(fecha, tag)}
        subtitle={dateLabel}
        right={
          <IconButton label={t("otherDate")} variant="secondary" onClick={() => setDateSheet(true)}>
            <CalendarDays size={20} />
          </IconButton>
        }
      >
        <div role="tablist" aria-label={t("chooseDay")} className="scroll-hide -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {days.map((d) => {
            const selected = d.id === dayId;
            return (
              <AccentScope key={d.id} accent={d.color} className="shrink-0">
                <button
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setManualDay(d.id === suggested && !continuing ? null : d.id)}
                  className={cx(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition active:scale-95",
                    selected ? "bg-accent text-white shadow-sm" : "bg-accent-soft text-accent-ink",
                  )}
                >
                  {d.id === suggested && <Star size={13} fill="currentColor" aria-label={t("suggested")} />}
                  {d.nombre.split("·")[0].trim()}
                </button>
              </AccentScope>
            );
          })}
        </div>
      </PageHeader>

      <Page>
        {fecha !== today && !continuing && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn-ink">
            <span>{t("loggingPast", { date: formatDate(fecha, tag, { dateStyle: "long" }) })}</span>
            <button className="shrink-0 font-bold underline underline-offset-2" onClick={() => setManualDate(null)}>
              {t("backToToday")}
            </button>
          </div>
        )}
        {continuing && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-sm font-semibold text-accent-ink">
            <span>{t("continuingYesterday")}</span>
            <button className="shrink-0 font-bold underline underline-offset-2" onClick={() => setManualDate(today)}>
              {t("startNewToday")}
            </button>
          </div>
        )}

        {day && (
          <div className="relative mb-4 overflow-hidden rounded-card bg-accent p-5 text-white shadow-float">
            <div className="pointer-events-none absolute -right-8 -top-8 size-36 rounded-full bg-white/10" />
            <div className="pointer-events-none absolute -bottom-10 right-10 size-24 rounded-full bg-white/10" />
            <p className="text-sm font-semibold text-white/80">{day.id === suggested ? t("suggestedDay") : t("selectedDay")}</p>
            <h2 className="mt-0.5 text-2xl font-extrabold leading-tight">{day.nombre}</h2>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <Stat label={t("statSets")} value={`${stats.sets}/${targetSets}`} />
              <Stat label={t("statVolume")} value={`${formatWeight(stats.volume, tag)} kg`} />
              <Stat label={t("statTime")} value={elapsedMin ? `${elapsedMin} min` : "–"} icon={<Clock size={12} />} />
            </div>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/25" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("progress")}>
              <div className="h-full rounded-full bg-white transition-all duration-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        {day && basePlan && (
          <SessionEditor
            fecha={fecha}
            day={{ id: day.id, nombre: day.nombre, color: day.color }}
            accent={day.color}
            plan={plan}
            extraKeys={new Set(extras.map((e) => e.key))}
            onRemoveExtra={(k) => setExtras((x) => x.filter((e) => e.key !== k))}
          >
            <Button variant="soft" full onClick={() => setPicker(true)}>
              <Plus size={18} /> {t("addExercise")}
            </Button>
            <Card>
              <label htmlFor="session-notes" className="mb-2 block text-sm font-bold">
                {t("notes")}
              </label>
              <textarea
                id="session-notes"
                key={session?.id ?? "none"}
                defaultValue={session?.notas ?? ""}
                disabled={!session}
                placeholder={session ? t("notesPlaceholder") : t("notesDisabled")}
                onBlur={(e) => session && updateSessionNotes(db, session.id, e.target.value)}
                rows={3}
                className="w-full resize-none rounded-2xl border border-border bg-surface-2 p-3 text-base outline-none focus:border-accent-line focus:ring-4 focus:ring-accent-soft disabled:opacity-60"
              />
            </Card>
            <Button size="lg" full onClick={() => setFinishSheet(true)} disabled={!stats.sets}>
              <Flag size={20} /> {t("finish")}
            </Button>
          </SessionEditor>
        )}
        {!basePlan && <Skeleton className="h-64" />}
      </Page>

      <Sheet open={dateSheet} onClose={() => setDateSheet(false)} title={t("otherDate")}>
        <p className="mb-3 text-sm text-muted">{t("otherDateHelp")}</p>
        <input
          type="date"
          aria-label={t("otherDate")}
          value={fecha}
          max={today}
          onChange={(e) => {
            if (!e.target.value) return;
            setManualDate(e.target.value === today ? null : e.target.value);
            setDateSheet(false);
          }}
          className="h-14 w-full rounded-field border border-border bg-surface-2 px-4 text-lg font-semibold"
        />
      </Sheet>

      <FinishSheet open={finishSheet} onClose={() => setFinishSheet(false)} dayName={day?.nombre ?? ""} stats={stats} minutes={elapsedMin} sessionId={session?.id} />

      <ExercisePicker
        open={picker}
        onClose={() => setPicker(false)}
        onPick={(ex: ExerciseRow) =>
          setExtras((x) => [
            ...x,
            {
              key: `extra-${ex.id}`,
              exerciseId: ex.id,
              name: exerciseName(ex, locale),
              group: ex.grupo_muscular,
              unilateral: ex.unilateral,
              position: 100 + x.length,
              series: 3,
              repsMin: 8,
              repsMax: 12,
              notas: null,
            },
          ])
        }
      />
    </AccentScope>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-white/15 px-2 py-2">
      <p className="flex items-center justify-center gap-1 text-[0.7rem] font-semibold uppercase tracking-wide text-white/80">
        {icon}
        {label}
      </p>
      <p className="mt-0.5 text-lg font-extrabold tabular-nums">{value}</p>
    </div>
  );
}

function FinishSheet({ open, onClose, dayName, stats, minutes, sessionId }: { open: boolean; onClose: () => void; dayName: string; stats: { sets: number; volume: number; exercises: number }; minutes: number | null; sessionId?: string }) {
  const t = useTranslations("today");
  const { db } = useApp();
  const { tag } = useLocale();
  async function finish() {
    if (sessionId) await db.sessions.update(sessionId, { fin: new Date().toISOString(), updated_at: new Date().toISOString(), _dirty: 1 });
    onClose();
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("finishTitle")}
      footer={
        <Button size="lg" full onClick={finish}>
          {t("finishConfirm")}
        </Button>
      }
    >
      <p className="mb-3 text-muted">{dayName}</p>
      <div className="grid grid-cols-2 gap-3 pb-3">
        <Card className="text-center">
          <p className="text-3xl font-extrabold tabular-nums">{stats.sets}</p>
          <p className="text-sm text-muted">{t("statSets")}</p>
        </Card>
        <Card className="text-center">
          <p className="text-3xl font-extrabold tabular-nums">{formatWeight(stats.volume, tag)}</p>
          <p className="text-sm text-muted">{t("statVolume")} (kg)</p>
        </Card>
        <Card className="text-center">
          <p className="text-3xl font-extrabold tabular-nums">{stats.exercises}</p>
          <p className="text-sm text-muted">{t("exercises")}</p>
        </Card>
        <Card className="text-center">
          <p className="text-3xl font-extrabold tabular-nums">{minutes ?? "–"}</p>
          <p className="text-sm text-muted">min</p>
        </Card>
      </div>
    </Sheet>
  );
}
