"use client";

import { Check, Copy, Disc3, Link2, Minus, Pause, Play, Plus, Timer, Trophy, TrendingUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../AppProvider";
import { AccentScope, Card, Chip, cx, useToast } from "../ui";
import { PlateSheet } from "./PlateSheet";
import { beep, formatClock, useRest } from "./rest";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { getMeta } from "@/lib/data/db";
import { checkGoals } from "@/lib/data/goals";
import { findSession, lastFromIndex, loadHistoryIndex, saveSetValues, setsOfSession, type DayContext, type ExerciseHistoryEntry } from "@/lib/data/repo";
import type { SetRow, Side } from "@/lib/data/types";
import type { Equipment, MuscleGroup } from "@/lib/domain/catalog";
import { formatWeight, parseDecimal, toInputString } from "@/lib/domain/numbers";
import { DEFAULT_PLATES, usesPlates, type PlateConfig } from "@/lib/domain/plates";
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
  /** Descanso propio (s); null = el de Ajustes */
  restSec: number | null;
  /** Superserie 1..9; null = ninguna */
  superset: number | null;
  /** Series por tiempo (segundos) en vez de repeticiones */
  timed: boolean;
  targetSec: number | null;
  equipment: Equipment;
}

interface Ref {
  peso: number;
  reps: number;
  segundos?: number | null;
}

export const supersetLetter = (n: number) => String.fromCharCode(64 + n);

/** Preferencias de registro (guardadas en el dispositivo). */
interface Prefs {
  trackRir: boolean;
  plates: PlateConfig;
}
const PrefsCtx = createContext<Prefs>({ trackRir: false, plates: DEFAULT_PLATES });

/** RIR (repeticiones en reserva) ↔ RPE: RPE = 10 − RIR. "4+" se guarda como RPE 6. */
const RIR_OPTIONS = [
  { rpe: 10, label: "0" },
  { rpe: 9, label: "1" },
  { rpe: 8, label: "2" },
  { rpe: 7, label: "3" },
  { rpe: 6, label: "4+" },
];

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

/** "60 × 8" o, por tiempo, "45 s" / "10 kg · 45 s". */
function formatRef(r: Ref, timed: boolean, tag: string): string {
  if (timed) return `${r.peso > 0 ? `${formatWeight(r.peso, tag)} kg · ` : ""}${r.segundos ?? 0} s`;
  return `${formatWeight(r.peso, tag)} × ${r.reps}`;
}

/* --------------------------------------------------------------- Fila de serie */
function SetRowView({
  serie,
  set,
  reference,
  prev,
  records,
  onSave,
  onRpe,
  onDone,
  sideLabel,
  timed,
  targetSec,
}: {
  serie: number;
  lado: Side | null;
  set: SetRow | undefined;
  reference: Ref | null;
  prev: Ref | null;
  records: RecordKind[];
  /** Guarda peso y el segundo campo (repeticiones, o segundos si `timed`) */
  onSave: (peso: number | null, second: number | null) => void;
  onRpe: (rpe: number | null) => void;
  onDone: () => void;
  sideLabel?: string;
  timed: boolean;
  targetSec: number | null;
}) {
  const t = useTranslations("today");
  const { tag } = useLocale();
  const { trackRir } = useContext(PrefsCtx);
  const secondOf = (s: SetRow | undefined) => (s && s.reps > 0 ? String(timed ? (s.segundos ?? "") : s.reps) : "");
  const [peso, setPeso] = useState(set ? toInputString(set.peso, tag) : "");
  const [reps, setReps] = useState(secondOf(set));
  const focused = useRef(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ peso, reps });
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    latest.current = { peso, reps };
    onSaveRef.current = onSave;
  });
  const repsInput = useRef<HTMLDivElement>(null);

  // Cronómetro de las series por tiempo (cuenta hacia arriba; pita al llegar al objetivo)
  const [runningSince, setRunningSince] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const beeped = useRef(false);
  useEffect(() => {
    if (runningSince === null) return;
    const id = setInterval(() => setTick(Date.now()), 250);
    return () => clearInterval(id);
  }, [runningSince]);
  const elapsed = runningSince !== null ? Math.max(0, Math.floor((tick - runningSince) / 1000)) : 0;
  useEffect(() => {
    if (runningSince !== null && targetSec && elapsed >= targetSec && !beeped.current) {
      beeped.current = true;
      beep();
    }
  }, [elapsed, runningSince, targetSec]);

  // Si los datos cambian desde fuera (sincronización, otra pestaña) y no se está escribiendo, se refleja.
  useEffect(() => {
    if (focused.current) return;
    setPeso(set ? toInputString(set.peso, tag) : "");
    setReps(secondOf(set));
  }, [set?.peso, set?.reps, set?.segundos, set?.updated_at, tag]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const secondOfRef = (r: Ref) => String(timed ? (r.segundos ?? "") : r.reps);

  function fillFrom(src: Ref) {
    const p = toInputString(src.peso, tag);
    const r = secondOfRef(src);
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

  function toggleStopwatch() {
    if (runningSince === null) {
      beeped.current = false;
      setTick(Date.now());
      setRunningSince(Date.now());
      return;
    }
    const secs = Math.max(1, elapsed);
    setRunningSince(null);
    const r = String(secs);
    setReps(r);
    flush(latest.current.peso, r);
    onDone();
  }

  const rirValue = set?.rpe ?? null;
  const rirKnown = rirValue === null || RIR_OPTIONS.some((o) => o.rpe === rirValue);

  return (
    <div className={cx("rounded-2xl px-1.5 py-1.5 transition-colors", done && "bg-accent-soft/60")}>
      <div className="flex items-center gap-1.5">
        <span className={cx("flex w-7 shrink-0 flex-col items-center text-xs font-bold", done ? "text-accent-ink" : "text-muted")}>
          {serie}
          {sideLabel && <span className="text-[0.65rem] font-extrabold uppercase">{sideLabel}</span>}
        </span>
        <div className={cx("min-w-0", timed ? "flex-1" : "flex-[1.15]")}>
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
            label={`${timed ? t("seconds") : t("reps")} ${serie}${sideLabel ? " " + sideLabel : ""}`}
            mode="numeric"
            value={runningSince !== null ? String(elapsed) : reps}
            placeholder={source ? secondOfRef(source) || (timed ? "s" : "reps") : timed ? (targetSec ? String(targetSec) : "s") : "reps"}
            step={timed ? 5 : 1}
            startFrom={timed ? (source?.segundos ?? targetSec ?? undefined) : source?.reps}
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
      <div className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 pl-9 text-xs text-muted">
        {reference ? (
          <span>
            {t("lastTime")}: <b className="font-semibold text-fg">{formatRef(reference, timed, tag)}</b>
          </span>
        ) : (
          <span>{t("noHistory")}</span>
        )}
        {timed && !done && (
          <button
            type="button"
            onClick={toggleStopwatch}
            aria-pressed={runningSince !== null}
            className={cx("inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-bold", runningSince !== null ? "bg-accent text-white" : "text-accent-ink active:bg-accent-soft")}
          >
            {runningSince !== null ? <Pause size={12} /> : <Play size={12} />} {runningSince !== null ? `${t("stop")} ${formatClock(elapsed)}` : t("stopwatch")}
          </button>
        )}
        {!done && prev && runningSince === null && (
          <button type="button" onClick={() => fillFrom(prev)} className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-semibold text-accent-ink active:bg-accent-soft">
            <Copy size={12} /> {t("copyPrev")}
          </button>
        )}
        {done && trackRir && (
          <select
            aria-label={t("rirLabel", { n: serie })}
            value={rirValue === null ? "" : String(rirValue)}
            onChange={(e) => onRpe(e.target.value === "" ? null : Number(e.target.value))}
            className={cx("h-7 rounded-lg border-0 px-1.5 text-xs font-bold", rirValue === null ? "bg-surface-2 text-muted" : "bg-accent text-white")}
          >
            <option value="">{t("rir")} –</option>
            {RIR_OPTIONS.map((o) => (
              <option key={o.rpe} value={o.rpe}>
                {t("rir")} {o.label}
              </option>
            ))}
            {!rirKnown && <option value={String(rirValue)}>RPE {formatWeight(rirValue!, tag)}</option>}
          </select>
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
  afterSet,
}: {
  plan: PlanExercise;
  fecha: string;
  day: DayContext;
  sets: SetRow[];
  history: ExerciseHistoryEntry[] | undefined;
  sessionId: string | undefined;
  extraRemovable?: boolean;
  onRemoveExtra?: () => void;
  /** Qué hacer al completar una serie (descanso, o pasar al siguiente de la superserie) */
  afterSet: () => void;
}) {
  const t = useTranslations("today");
  const tg = useTranslations("groups");
  const te = useTranslations("equipment");
  const { db, userId, today } = useApp();
  const { tag } = useLocale();
  const { plates } = useContext(PrefsCtx);
  const toast = useToast();
  const [extraRows, setExtraRows] = useState(0);
  const [plateOpen, setPlateOpen] = useState(false);

  const last = useMemo(() => lastFromIndex(history, fecha, sessionId), [history, fecha, sessionId]);

  const prevSets = useMemo(() => {
    const out: Ref[] = [];
    for (const h of history ?? []) {
      if (h.sessionId === sessionId) continue;
      if (h.fecha > fecha) continue;
      for (const s of h.sets) out.push({ peso: s.peso, reps: s.reps, segundos: s.segundos ?? null });
    }
    return out;
  }, [history, sessionId, fecha]);

  const maxSerie = sets.reduce((m, s) => Math.max(m, s.orden), 0);
  const rows = Math.max(plan.series + extraRows, maxSerie, 1);
  const sides: (Side | null)[] = plan.unilateral ? ["I", "D"] : [null];
  const doneCount = sets.filter((s) => s.reps > 0).length;
  const totalTarget = plan.series * sides.length;

  const advice = useMemo(
    () =>
      last && !plan.timed
        ? doubleProgression({ lastSets: last.sets, seriesObjetivo: plan.series, repsMin: plan.repsMin, repsMax: plan.repsMax, unilateral: plan.unilateral })
        : { kind: "none" as const },
    [last, plan],
  );

  const [announced] = useState(() => new Set<string>());

  async function save(serie: number, lado: Side | null, peso: number | null, second: number | null, rpe?: number | null) {
    const timedVals = plan.timed ? { reps: second && second > 0 ? 1 : null, segundos: second && second > 0 ? second : null } : { reps: second };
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
      ...timedVals,
      ...(rpe !== undefined ? { rpe } : {}),
    });
    if (row && row.reps > 0) {
      const rec = detectRecords(prevSets, { peso: row.peso, reps: row.reps, segundos: row.segundos ?? null });
      const key = `${row.id}:${rec.join()}`;
      if (rec.length && !announced.has(key)) {
        announced.add(key);
        toast(`🏆 ${t("newRecord", { name: plan.name })}`);
      }
      if (plan.exerciseId) {
        for (const g of await checkGoals(db, today, { exerciseId: plan.exerciseId })) {
          void g;
          toast(`🎯 ${t("goalDone", { name: plan.name })}`);
        }
      }
    }
  }

  function refFor(serie: number, lado: Side | null): Ref | null {
    if (!last?.sets.length) return null;
    const exact = last.sets.find((s) => s.orden === serie && (s.lado ?? null) === lado && s.reps > 0);
    const any = [...last.sets].reverse().find((s) => (s.lado ?? null) === lado && s.reps > 0);
    const s = exact ?? any;
    return s ? { peso: s.peso, reps: s.reps, segundos: s.segundos ?? null } : null;
  }

  function prevFor(serie: number, lado: Side | null): Ref | null {
    const p = sets
      .filter((s) => s.orden < serie && (s.lado ?? null) === lado && s.reps > 0)
      .sort((a, b) => b.orden - a.orden)[0];
    return p ? { peso: p.peso, reps: p.reps, segundos: p.segundos ?? null } : null;
  }

  // Peso para la calculadora: la última serie de hoy con peso, o la de la última vez.
  const plateWeight = [...sets].reverse().find((s) => s.peso > 0)?.peso ?? last?.sets.find((s) => s.peso > 0)?.peso ?? null;
  const target = plan.timed ? `${plan.targetSec ?? "–"} s` : plan.repsMin === plan.repsMax ? plan.repsMin : `${plan.repsMin}–${plan.repsMax}`;

  return (
    <Card className="p-3.5" role="group" aria-label={plan.name}>
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 className="text-[1.05rem] font-bold leading-snug">{plan.name}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Chip tone="neutral">{tg(plan.group)}</Chip>
            <Chip>
              {plan.series} × {target}
              {plan.unilateral ? ` · ${t("perSide")}` : ""}
            </Chip>
            {plan.equipment !== "otro" && <Chip tone="neutral">{te(plan.equipment)}</Chip>}
            {plan.restSec && (
              <Chip tone="neutral">
                <Timer size={12} /> {formatClock(plan.restSec)}
              </Chip>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className={cx("rounded-full px-2.5 py-1 text-xs font-bold tabular-nums", doneCount >= totalTarget ? "bg-accent text-white" : "bg-surface-2 text-muted")}>
            {doneCount}/{totalTarget}
          </span>
          {usesPlates(plan.equipment) && (
            <button type="button" onClick={() => setPlateOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-xl bg-surface-2 px-2.5 text-xs font-bold text-accent-ink active:scale-95">
              <Disc3 size={14} /> {t("plates")}
            </button>
          )}
        </div>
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
            const rec = set && set.reps > 0 ? detectRecords(prevSets, { peso: set.peso, reps: set.reps, segundos: set.segundos ?? null }) : [];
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
                timed={plan.timed}
                targetSec={plan.targetSec}
                onSave={(p, r) => void save(serie, lado, p, r)}
                onRpe={(rpe) => set && void save(serie, lado, set.peso, plan.timed ? (set.segundos ?? null) : set.reps, rpe)}
                onDone={afterSet}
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
      {usesPlates(plan.equipment) && <PlateSheet open={plateOpen} onClose={() => setPlateOpen(false)} equipment={plan.equipment} initial={plateWeight} config={plates} title={plan.name} />}
    </Card>
  );
}

/* --------------------------------------------------------------- Bloques (superseries) */
interface Block {
  superset: number | null;
  items: PlanExercise[];
}

/** Agrupa los ejercicios de una misma superserie (aunque no estén seguidos en la rutina). */
export function planBlocks(plan: PlanExercise[]): Block[] {
  const out: Block[] = [];
  const seen = new Set<number>();
  for (const p of plan) {
    if (p.superset == null) {
      out.push({ superset: null, items: [p] });
      continue;
    }
    if (seen.has(p.superset)) continue;
    seen.add(p.superset);
    const members = plan.filter((x) => x.superset === p.superset);
    out.push({ superset: members.length > 1 ? p.superset : null, items: members });
  }
  return out;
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
  const t = useTranslations("today");
  const rest = useRest();
  const toast = useToast();
  const session = useLive(() => findSession(db, fecha, day.id), [fecha, day.id]);
  const setsLive = useLive(() => (session ? setsOfSession(db, session.id) : []), [session?.id]);
  const sets = useMemo(() => setsLive ?? [], [setsLive]);
  const trackRir = useLive(async () => (await getMeta<boolean>(db, "trackRir")) ?? false, []) ?? false;
  const plates = useLive(async () => (await getMeta<PlateConfig>(db, "plates")) ?? DEFAULT_PLATES, []) ?? DEFAULT_PLATES;
  const prefs = useMemo(() => ({ trackRir, plates }), [trackRir, plates]);

  const index = useLive(() => loadHistoryIndex(db), []);

  const byExercise = useMemo(() => {
    const m = new Map<string, SetRow[]>();
    for (const s of sets) {
      const k = s.exercise_id ?? `n:${s.nombre_ejercicio_copia}`;
      (m.get(k) ?? m.set(k, []).get(k)!).push(s);
    }
    return m;
  }, [sets]);

  const blocks = useMemo(() => planBlocks(plan), [plan]);

  const card = (p: PlanExercise, block: Block) => {
    const i = block.items.indexOf(p);
    const isLast = i === block.items.length - 1;
    const groupRest = block.superset ? Math.max(0, ...block.items.map((x) => x.restSec ?? 0)) || undefined : (p.restSec ?? undefined);
    const afterSet = () => {
      if (block.superset && !isLast) toast(t("nextInSuperset", { name: block.items[i + 1].name }));
      else rest.start(groupRest);
    };
    return (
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
        afterSet={afterSet}
      />
    );
  };

  return (
    <PrefsCtx.Provider value={prefs}>
      <AccentScope accent={accent} className="space-y-3">
        {blocks.map((b) =>
          b.superset ? (
            <section key={`ss-${b.superset}`} aria-label={t("superset", { letter: supersetLetter(b.superset) })} className="space-y-2 rounded-card border-2 border-dashed border-accent-line/50 p-1.5">
              <p className="flex items-center gap-1.5 px-2 pt-1 text-xs font-bold uppercase tracking-wide text-accent-ink">
                <Link2 size={14} /> {t("superset", { letter: supersetLetter(b.superset) })}
                <span className="font-medium normal-case tracking-normal text-muted">· {t("supersetHint")}</span>
              </p>
              {b.items.map((p) => card(p, b))}
            </section>
          ) : (
            card(b.items[0], b)
          ),
        )}
        {children}
      </AccentScope>
    </PrefsCtx.Provider>
  );
}

export function sessionStats(sets: SetRow[]) {
  const done = sets.filter((s) => s.reps > 0);
  return { sets: done.length, volume: totalVolume(done), exercises: new Set(done.map((s) => s.exercise_id ?? s.nombre_ejercicio_copia)).size };
}
