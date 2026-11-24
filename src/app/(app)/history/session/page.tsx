"use client";

import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { ExercisePicker } from "@/components/ExercisePicker";
import { Page, PageHeader } from "@/components/Shell";
import { SessionEditor, sessionStats, type PlanExercise } from "@/components/workout/SessionEditor";
import { useSessionPlan } from "@/components/workout/plan";
import { AccentScope, Button, Card, ConfirmSheet, EmptyState, IconButton, Sheet, Skeleton, useToast } from "@/components/ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { deleteSession, exerciseName, listSessions, restoreSession, setsOfSession, updateSessionDate, updateSessionNotes } from "@/lib/data/repo";
import type { ExerciseRow } from "@/lib/data/types";
import { formatDate } from "@/lib/domain/dates";
import { formatWeight } from "@/lib/domain/numbers";

export default function SessionPage() {
  return (
    <Suspense fallback={<Page><Skeleton className="mt-6 h-64" /></Page>}>
      <SessionInner />
    </Suspense>
  );
}

function SessionInner() {
  const t = useTranslations("history");
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id") ?? "";
  const { db, today } = useApp();
  const { tag, locale } = useLocale();
  const toast = useToast();
  const session = useLive(() => db.sessions.get(id), [id]);
  const all = useLive(() => listSessions(db), []);
  const sets = useLive(() => setsOfSession(db, id), [id]) ?? [];
  const basePlan = useSessionPlan(session && !session.deleted_at ? session.id : undefined, session?.routine_day_id ?? null);
  const [extras, setExtras] = useState<PlanExercise[]>([]);
  const [picker, setPicker] = useState(false);
  const [dateSheet, setDateSheet] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const idx = all && session ? all.findIndex((s) => s.id === session.id) : -1;
  const prev = all && idx > 0 ? all[idx - 1] : null;
  const next = all && idx >= 0 && idx < all.length - 1 ? all[idx + 1] : null;
  const plan = useMemo(() => [...(basePlan ?? []), ...extras], [basePlan, extras]);
  const stats = sessionStats(sets);

  if (session === undefined || all === undefined) {
    return (
      <Page>
        <Skeleton className="mt-6 h-64" />
      </Page>
    );
  }
  if (!session || session.deleted_at) {
    return (
      <>
        <PageHeader title={t("title")} />
        <Page>
          <EmptyState illustration="calendar" title={t("notFound")} action={<Link href="/history"><Button>{t("backToCalendar")}</Button></Link>} />
        </Page>
      </>
    );
  }

  const go = (sid: string) => router.replace(`/history/session?id=${sid}`);

  return (
    <AccentScope accent={session.color_dia_copia ?? "indigo"}>
      <PageHeader
        title={session.nombre_dia_copia ?? t("session")}
        subtitle={formatDate(session.fecha, tag, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        right={
          <Link href="/history" aria-label={t("backToCalendar")}>
            <IconButton label={t("backToCalendar")} variant="secondary">
              <ArrowLeft size={20} />
            </IconButton>
          </Link>
        }
      >
        <div className="flex items-center justify-between gap-2">
          <Button variant="secondary" size="sm" disabled={!prev} onClick={() => prev && go(prev.id)}>
            <ChevronLeft size={16} /> {t("prev")}
          </Button>
          <span className="text-xs font-semibold text-muted">
            {stats.sets} {t("setsShort")} · {formatWeight(stats.volume, tag)} kg
          </span>
          <Button variant="secondary" size="sm" disabled={!next} onClick={() => next && go(next.id)}>
            {t("next")} <ChevronRight size={16} />
          </Button>
        </div>
      </PageHeader>

      <Page>
        <p className="mb-3 rounded-2xl bg-accent-soft px-4 py-2.5 text-sm font-medium text-accent-ink">{t("editHint")}</p>
        {basePlan && (
          <SessionEditor
            fecha={session.fecha}
            day={{ id: session.routine_day_id, nombre: session.nombre_dia_copia, color: session.color_dia_copia }}
            accent={session.color_dia_copia}
            plan={plan}
            extraKeys={new Set(extras.map((e) => e.key))}
            onRemoveExtra={(k) => setExtras((x) => x.filter((e) => e.key !== k))}
          >
            <Button variant="soft" full onClick={() => setPicker(true)}>
              <Plus size={18} /> {t("addExercise")}
            </Button>
            <Card>
              <label htmlFor="notes" className="mb-2 block text-sm font-bold">
                {t("notes")}
              </label>
              <textarea
                id="notes"
                key={session.id}
                defaultValue={session.notas ?? ""}
                onBlur={(e) => updateSessionNotes(db, session.id, e.target.value)}
                rows={3}
                className="w-full resize-none rounded-2xl border border-border bg-surface-2 p-3 outline-none focus:border-accent-line focus:ring-4 focus:ring-accent-soft"
              />
            </Card>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setDateSheet(true)}>
                <CalendarDays size={18} /> {t("changeDate")}
              </Button>
              <Button variant="ghost" className="text-danger" onClick={() => setConfirmDel(true)}>
                <Trash2 size={18} /> {t("deleteSession")}
              </Button>
            </div>
          </SessionEditor>
        )}
      </Page>

      <Sheet open={dateSheet} onClose={() => setDateSheet(false)} title={t("changeDate")}>
        <input
          type="date"
          aria-label={t("changeDate")}
          value={session.fecha}
          max={today}
          onChange={async (e) => {
            if (!e.target.value) return;
            await updateSessionDate(db, session.id, e.target.value);
            setDateSheet(false);
          }}
          className="h-14 w-full rounded-field border border-border bg-surface-2 px-4 text-lg font-semibold"
        />
      </Sheet>
      <ConfirmSheet
        open={confirmDel}
        title={t("deleteSession")}
        message={t("deleteSessionBody")}
        confirmLabel={t("delete")}
        danger
        onClose={() => setConfirmDel(false)}
        onConfirm={async () => {
          await deleteSession(db, session.id);
          toast(t("deleted"), { label: t("undo"), run: () => void restoreSession(db, session.id) });
          router.replace("/history");
        }}
      />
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
              position: 100 + (basePlan?.length ?? 0) + x.length,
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
