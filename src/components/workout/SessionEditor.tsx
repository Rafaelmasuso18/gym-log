"use client";

import { Check, Copy, Minus, Plus, Trophy, TrendingUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../AppProvider";
import { AccentScope, Card, Chip, cx, useToast } from "../ui";
import { useRest } from "./rest";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { findSession, lastFromIndex, loadHistoryIndex, saveSetValues, setsOfSession, type DayContext, type ExerciseHistoryEntry } from "@/lib/data/repo";
import type { SetRow, Side } from "@/lib/data/types";
import type { MuscleGroup } from "@/lib/domain/catalog";
import { formatWeight, parseDecimal, toInputString } from "@/lib/domain/numbers";
import { detectRecords, doubleProgression, totalVolume, weightIncrement, type RecordKind } from "@/lib/domain/training";

export interface PlanExercise {
  key: string;
  exerciseId: string | null;
  name: string;
  group: MuscleGroup;
  unilateral: boolean;
  position: number;
  series: number;
  repsMin: number;
  repsMax: number;
  notas: string | null;
}

interface Ref {
  peso: number;
  reps: number;
}

/* --------------------------------------------------------------- Campo numérico con +/- */
function NumField({
  value,
  onChange,
  onCommit,
  step,
  placeholder,
  label,
  mode,
  startFrom,
}: {
  value: string;
  onChange: (v: string) => void;
  onCommit: (v: string) => void;
  step: number;
  placeholder: string;
  label: string;
  mode: "decimal" | "numeric";
  startFrom?: number;
}) {
  const { tag } = useLocale();
  const bump = (dir: 1 | -1) => {
    const cur = parseDecimal(value) ?? startFrom ?? 0;
    const next = Math.max(0, Math.round((cur + dir * step) * 100) / 100);
    const s = toInputString(next, tag);
    onChange(s);
    onCommit(s);
  };
  return (
    <div className="flex items-center rounded-2xl bg-surface-2">
      <button type="button" aria-label={`${label} −`} onClick={() => bump(-1)} className="flex size-10 shrink-0 items-center justify-center rounded-2xl text-muted active:scale-90 active:bg-border">
        <Minus size={16} />
      </button>
      <input
        aria-label={label}
        inputMode={mode}
        enterKeyHint="next"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onCommit(e.target.value)}
        className="h-11 w-full min-w-0 bg-transparent text-center text-lg font-bold tabular-nums outline-none placeholder:font-medium placeholder:text-muted/60 focus:rounded-xl focus:ring-2 focus:ring-accent-line"
      />
      <button type="button" aria-label={`${label} +`} onClick={() => bump(1)} className="flex size-10 shrink-0 items-center justify-center rounded-2xl text-muted active:scale-90 active:bg-border">
        <Plus size={16} />
      </button>
    </div>
  );
}

/* --------------------------------------------------------------- Fila de serie */
function SetRowView({
  serie,
  set,
  reference,
  prev,
  records,
  onSave,
  onDone,
  sideLabel,
}: {
  serie: number;
  lado: Side | null;
  set: SetRow | undefined;
  reference: Ref | null;
  prev: Ref | null;
  records: RecordKind[];
  onSave: (peso: number | null, reps: number | null) => void;
  onDone: () => void;
  sideLabel?: string;
}) {
  const t = useTranslations("today");
  const { tag } = useLocale();
  const [peso, setPeso] = useState(set ? toInputString(set.peso, tag) : "");
  const [reps, setReps] = useState(set && set.reps > 0 ? String(set.reps) : "");
  const focused = useRef(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ peso, reps });
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    latest.current = { peso, reps };
    onSaveRef.current = onSave;
  });
  const repsInput = useRef<HTMLDivElement>(null);

  // Si los datos cambian desde fuera (sincronización, otra pestaña) y no se está escribiendo, se refleja.
  useEffect(() => {
    if (focused.current) return;
    setPeso(set ? toInputString(set.peso, tag) : "");
    setReps(set && set.reps > 0 ? String(set.reps) : "");
  }, [set?.peso, set?.reps, set?.updated_at, tag]); // eslint-disable-line react-hooks/exhaustive-deps

  const flush = (p: string, r: string) => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
    const pv = parseDecimal(p);
    const rv = parseDecimal(r);
    onSaveRef.current(pv, rv === null ? null : Math.round(rv));
  };
  const schedule = (p: string, r: string) => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => flush(p, r), 450);
  };
  // Nunca se pierde lo escrito: al desmontar o salir de la pantalla se guarda lo pendiente.
  useEffect(
    () => () => {
      if (pending.current) flush(latest.current.peso, latest.current.reps);
    },
    [],
  );

  const done = !!set && set.reps > 0;
  const stepW = weightIncrement(parseDecimal(peso) ?? reference?.peso ?? 20);
  const source = prev ?? reference;

  function fillFrom(src: Ref) {
    const p = toInputString(src.peso, tag);
    const r = String(src.reps);
    setPeso(p);
    setReps(r);
    flush(p, r);
  }

  function complete() {
    const rv = parseDecimal(reps);
    if (rv === null || rv <= 0) {
      if (source) {
        fillFrom(source);
        onDone();
      } else {
        repsInput.current?.querySelector("input")?.focus();
      }
      return;
    }
    flush(peso, reps);
    onDone();
  }

  return (
    <div className={cx("rounded-2xl px-1.5 py-1.5 transition-colors", done && "bg-accent-soft/60")}>
      <div className="flex items-center gap-1.5">
        <span className={cx("flex w-7 shrink-0 flex-col items-center text-xs font-bold", done ? "text-accent-ink" : "text-muted")}>
          {serie}
          {sideLabel && <span className="text-[0.65rem] font-extrabold uppercase">{sideLabel}</span>}
        </span>
        <div className="min-w-0 flex-[1.15]">
          <NumField
            label={`${t("weight")} ${serie}${sideLabel ? " " + sideLabel : ""}`}
            mode="decimal"
            value={peso}
            placeholder={source ? toInputString(source.peso, tag) : "kg"}
            step={stepW}
            startFrom={source?.peso}
            onChange={(v) => {
              focused.current = true;
              setPeso(v);
              schedule(v, latest.current.reps);
            }}
            onCommit={(v) => {
              focused.current = false;
              setPeso(v);
              flush(v, latest.current.reps);
            }}
          />
        </div>
        <div className="min-w-0 flex-1" ref={repsInput}>
          <NumField
            label={`${t("reps")} ${serie}${sideLabel ? " " + sideLabel : ""}`}
            mode="numeric"
            value={reps}
            placeholder={source ? String(source.reps) : "reps"}
            step={1}
            startFrom={source?.reps}
            onChange={(v) => {
              focused.current = true;
              setReps(v);
              schedule(latest.current.peso, v);
            }}
            onCommit={(v) => {
              focused.current = false;
              setReps(v);
              flush(latest.current.peso, v);
            }}
          />
        </div>
        <button
          type="button"
          aria-label={t("completeSet", { n: serie })}
          aria-pressed={done}
          onClick={complete}
          className={cx(
            "flex size-11 shrink-0 items-center justify-center rounded-2xl transition active:scale-90",
            done ? "bg-accent text-white" : "bg-surface-2 text-muted hover:text-fg",
          )}
        >
          <Check size={22} strokeWidth={3} />
        </button>
      </div>
      <div className="mt-1 flex min-h-5 items-center gap-2 pl-9 text-xs text-muted">
        {reference ? (
          <span>
            {t("lastTime")}: <b className="font-semibold text-fg">{formatWeight(reference.peso, tag)} × {reference.reps}</b>
          </span>
        ) : (
          <span>{t("noHistory")}</span>
        )}
        {!done && prev && (
          <button type="button" onClick={() => fillFrom(prev)} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-semibold text-accent-ink active:bg-accent-soft">
            <Copy size={12} /> {t("copyPrev")}
          </button>
        )}
        {records.length > 0 && (
          <Chip tone="warn" className="ml-auto">
            <Trophy size={12} /> {t("record")}
          </Chip>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Tarjeta de ejercicio */
function ExerciseCard({
  plan,
  fecha,
  day,
  sets,
  history,
  sessionId,
  extraRemovable,
  onRemoveExtra,
}: {
  plan: PlanExercise;
  fecha: string;
  day: DayContext;
  sets: SetRow[];
  history: ExerciseHistoryEntry[] | undefined;
  sessionId: string | undefined;
  extraRemovable?: boolean;
  onRemoveExtra?: () => void;
}) {
  const t = useTranslations("today");
  const tg = useTranslations("groups");
  const { db, userId } = useApp();
  const { tag } = useLocale();
  const rest = useRest();
  const toast = useToast();
  const [extraRows, setExtraRows] = useState(0);

  const last = useMemo(() => lastFromIndex(history, fecha, sessionId), [history, fecha, sessionId]);

  const prevSets = useMemo(() => {
    const out: { peso: number; reps: number }[] = [];
    for (const h of history ?? []) {
      if (h.sessionId === sessionId) continue;
      if (h.fecha > fecha) continue;
      for (const s of h.sets) out.push({ peso: s.peso, reps: s.reps });
    }
    return out;
  }, [history, sessionId, fecha]);

  const maxSerie = sets.reduce((m, s) => Math.max(m, s.orden), 0);
  const rows = Math.max(plan.series + extraRows, maxSerie, 1);
  const sides: (Side | null)[] = plan.unilateral ? ["I", "D"] : [null];
  const doneCount = sets.filter((s) => s.reps > 0).length;
  const totalTarget = plan.series * sides.length;

  const advice = useMemo(
    () => (last ? doubleProgression({ lastSets: last.sets, seriesObjetivo: plan.series, repsMin: plan.repsMin, repsMax: plan.repsMax, unilateral: plan.unilateral }) : { kind: "none" as const }),
    [last, plan],
  );

  const [announced] = useState(() => new Set<string>());

  async function save(serie: number, lado: Side | null, peso: number | null, reps: number | null) {
    const row = await saveSetValues(db, {
      userId,
      fecha,
      day,
      exerciseId: plan.exerciseId,
      exerciseName: plan.name,
      exercisePosition: plan.position,
      serie,
      lado,
      peso,
      reps,
    });
    if (row && row.reps > 0) {
      const rec = detectRecords(prevSets, { peso: row.peso, reps: row.reps });
      const key = `${row.id}:${rec.join()}`;
      if (rec.length && !announced.has(key)) {
        announced.add(key);
        toast(`🏆 ${t("newRecord", { name: plan.name })}`);
      }
    }
  }

  function refFor(serie: number, lado: Side | null): Ref | null {
    if (!last?.sets.length) return null;
    const exact = last.sets.find((s) => s.orden === serie && (s.lado ?? null) === lado && s.reps > 0);
    const any = [...last.sets].reverse().find((s) => (s.lado ?? null) === lado && s.reps > 0);
    const s = exact ?? any;
    return s ? { peso: s.peso, reps: s.reps } : null;
  }

  function prevFor(serie: number, lado: Side | null): Ref | null {
    const p = sets
      .filter((s) => s.orden < serie && (s.lado ?? null) === lado && s.reps > 0)
      .sort((a, b) => b.orden - a.orden)[0];
    return p ? { peso: p.peso, reps: p.reps } : null;
  }

  return (
    <Card className="p-3.5" role="group" aria-label={plan.name}>
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 className="text-[1.05rem] font-bold leading-snug">{plan.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Chip tone="neutral">{tg(plan.group)}</Chip>
            <Chip>
              {plan.series} × {plan.repsMin === plan.repsMax ? plan.repsMin : `${plan.repsMin}–${plan.repsMax}`}
              {plan.unilateral ? ` · ${t("perSide")}` : ""}
            </Chip>
          </div>
        </div>
        <span className={cx("shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums", doneCount >= totalTarget ? "bg-accent text-white" : "bg-surface-2 text-muted")}>
          {doneCount}/{totalTarget}
        </span>
      </div>
      {plan.notas && <p className="mt-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted">{plan.notas}</p>}
      {advice.kind === "increase" && (
        <p className="mt-2 flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2 text-sm font-semibold text-success">
          <TrendingUp size={16} /> {t("progressUp", { weight: formatWeight(advice.peso, tag) })}
        </p>
      )}
      {advice.kind === "keep" && last && (
        <p className="mt-2 px-1 text-xs text-muted">{t("progressKeep", { weight: formatWeight(advice.peso, tag), max: plan.repsMax })}</p>
      )}

      <div className="mt-2 space-y-1">
        {Array.from({ length: rows }, (_, i) => i + 1).flatMap((serie) =>
          sides.map((lado) => {
            const set = sets.find((s) => s.orden === serie && (s.lado ?? null) === lado);
            const rec = set && set.reps > 0 ? detectRecords(prevSets, { peso: set.peso, reps: set.reps }) : [];
            return (
              <SetRowView
                key={`${serie}-${lado ?? "x"}`}
                serie={serie}
                lado={lado}
                set={set}
                reference={refFor(serie, lado)}
                prev={prevFor(serie, lado)}
                records={rec}
                sideLabel={lado ? t(lado === "I" ? "sideL" : "sideR") : undefined}
                onSave={(p, r) => void save(serie, lado, p, r)}
                onDone={() => rest.start()}
              />
            );
          }),
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 px-1">
        <button type="button" onClick={() => setExtraRows((n) => n + 1)} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-accent-ink active:bg-accent-soft">
          <Plus size={16} /> {t("addSet")}
        </button>
        <div className="flex items-center gap-1">
          {rows > 1 && maxSerie < rows && (
            <button type="button" onClick={() => setExtraRows((n) => n - 1)} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-muted active:bg-surface-2">
              <Minus size={16} /> {t("removeSet")}
            </button>
          )}
          {extraRemovable && (
            <button type="button" onClick={onRemoveExtra} className="h-10 rounded-xl px-3 text-sm font-semibold text-danger active:bg-danger-soft">
              {t("removeExercise")}
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- Editor de sesión */
export function SessionEditor({
  fecha,
  day,
  accent,
  plan,
  extraKeys,
  onRemoveExtra,
  children,
}: {
  fecha: string;
  day: DayContext;
  accent: string | null;
  plan: PlanExercise[];
  extraKeys?: Set<string>;
  onRemoveExtra?: (key: string) => void;
  children?: React.ReactNode;
}) {
  const { db } = useApp();
  const session = useLive(() => findSession(db, fecha, day.id), [fecha, day.id]);
  const setsLive = useLive(() => (session ? setsOfSession(db, session.id) : []), [session?.id]);
  const sets = useMemo(() => setsLive ?? [], [setsLive]);

  const index = useLive(() => loadHistoryIndex(db), []);

  const byExercise = useMemo(() => {
    const m = new Map<string, SetRow[]>();
    for (const s of sets) {
      const k = s.exercise_id ?? `n:${s.nombre_ejercicio_copia}`;
      (m.get(k) ?? m.set(k, []).get(k)!).push(s);
    }
    return m;
  }, [sets]);

  return (
    <AccentScope accent={accent} className="space-y-3">
      {plan.map((p) => (
        <ExerciseCard
          key={p.key}
          plan={p}
          fecha={fecha}
          day={day}
          sets={byExercise.get(p.exerciseId ?? `n:${p.name}`) ?? []}
          history={p.exerciseId ? index?.get(p.exerciseId) : undefined}
          sessionId={session?.id}
          extraRemovable={extraKeys?.has(p.key) && !(byExercise.get(p.exerciseId ?? `n:${p.name}`)?.length)}
          onRemoveExtra={() => onRemoveExtra?.(p.key)}
        />
      ))}
      {children}
    </AccentScope>
  );
}

export function sessionStats(sets: SetRow[]) {
  const done = sets.filter((s) => s.reps > 0);
  return { sets: done.length, volume: totalVolume(done), exercises: new Set(done.map((s) => s.exercise_id ?? s.nombre_ejercicio_copia)).size };
}

