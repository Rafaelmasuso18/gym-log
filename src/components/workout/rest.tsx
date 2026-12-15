"use client";

import { Plus, Minus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconButton, cx } from "../ui";

/**
 * Temporizador de descanso. Guarda la MARCA DE TIEMPO de fin (no una cuenta atrás), así que sigue
 * siendo exacto con la pantalla bloqueada o la app en segundo plano: al volver se recalcula.
 * (iOS no permite vibrar desde una web; se avisa con sonido y pantalla al volver.)
 */
const KEY = "gym-rest";

interface RestState {
  endsAt: number | null;
  total: number;
}

interface RestCtx {
  start: (seconds?: number) => void;
  stop: () => void;
  defaultSeconds: number;
}

const Ctx = createContext<RestCtx | null>(null);
export const useRest = () => useContext(Ctx) ?? { start: () => {}, stop: () => {}, defaultSeconds: 90 };

export function beep() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const play = (at: number, f: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.28);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + 0.3);
    };
    play(0, 880);
    play(0.32, 1175);
    setTimeout(() => ctx.close().catch(() => undefined), 1200);
  } catch {
    /* sin audio */
  }
}

export function RestProvider({ defaultSeconds, children }: { defaultSeconds: number; children: ReactNode }) {
  const [state, setState] = useState<RestState>({ endsAt: null, total: defaultSeconds });
  const [now, setNow] = useState(() => Date.now());
  const [finished, setFinished] = useState(false);
  const notified = useRef(false);

  // Recupera un descanso en curso tras recargar
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw) as RestState;
        if (s.endsAt && s.endsAt > Date.now() - 60_000) setState(s);
      }
    } catch {
      /* ignorar */
    }
  }, []);

  const persist = (s: RestState) => {
    setState(s);
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* ignorar */
    }
  };

  const start = useCallback(
    (seconds?: number) => {
      const total = seconds ?? defaultSeconds;
      notified.current = false;
      setFinished(false);
      setNow(Date.now());
      persist({ endsAt: Date.now() + total * 1000, total });
    },
    [defaultSeconds],
  );

  const stop = useCallback(() => {
    notified.current = true;
    setFinished(false);
    persist({ endsAt: null, total: defaultSeconds });
  }, [defaultSeconds]);

  useEffect(() => {
    if (!state.endsAt) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [state.endsAt]);

  const remaining = state.endsAt ? Math.max(0, Math.ceil((state.endsAt - now) / 1000)) : 0;

  useEffect(() => {
    if (state.endsAt && remaining === 0 && !notified.current) {
      notified.current = true;
      setFinished(true);
      if (document.visibilityState === "visible") beep();
    }
  }, [remaining, state.endsAt]);

  const value = useMemo(() => ({ start, stop, defaultSeconds }), [start, stop, defaultSeconds]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {state.endsAt && (
        <RestBar
          remaining={remaining}
          total={state.total}
          finished={finished || remaining === 0}
          onAdjust={(d) => {
            notified.current = false;
            setFinished(false);
            persist({ endsAt: state.endsAt! + d * 1000, total: Math.max(15, state.total + d) });
          }}
          onClose={stop}
        />
      )}
    </Ctx.Provider>
  );
}

export function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function RestBar({ remaining, total, finished, onAdjust, onClose }: { remaining: number; total: number; finished: boolean; onAdjust: (d: number) => void; onClose: () => void }) {
  const t = useTranslations("today");
  const pct = finished ? 100 : Math.min(100, Math.max(0, ((total - remaining) / total) * 100));
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabbar-h)+var(--sab)+0.6rem)] z-40 flex justify-center px-3">
      <div
        role="timer"
        aria-live="off"
        className={cx(
          "pointer-events-auto flex w-full max-w-md animate-pop items-center gap-3 rounded-[1.4rem] border px-3.5 py-2.5 shadow-float backdrop-blur-xl",
          finished ? "border-success/40 bg-success-soft" : "border-border bg-surface/95",
        )}
      >
        <svg viewBox="0 0 48 48" className="size-12 shrink-0 -rotate-90" aria-hidden>
          <circle cx="24" cy="24" r={r} fill="none" stroke="var(--border)" strokeWidth="5" />
          <circle cx="24" cy="24" r={r} fill="none" stroke={finished ? "var(--success)" : "var(--accent-line)"} strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * pct) / 100} style={{ transition: "stroke-dashoffset 0.3s linear" }} />
        </svg>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-muted">{finished ? t("restDone") : t("rest")}</p>
          <p className={cx("text-2xl font-extrabold leading-none tabular-nums", finished && "text-success")}>{finished ? "0:00" : formatClock(remaining)}</p>
        </div>
        {!finished && (
          <>
            <IconButton label="-15 s" variant="secondary" onClick={() => onAdjust(-15)} className="size-10">
              <Minus size={18} />
            </IconButton>
            <IconButton label="+15 s" variant="secondary" onClick={() => onAdjust(15)} className="size-10">
              <Plus size={18} />
            </IconButton>
          </>
        )}
        <IconButton label={t("restSkip")} variant="soft" onClick={onClose} className="size-10">
          <X size={18} />
        </IconButton>
      </div>
    </div>
  );
}

/** Mantiene la pantalla encendida durante el entreno (Wake Lock API; se vuelve a pedir al volver a la app). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        if (document.visibilityState !== "visible" || cancelled) return;
        lock = await navigator.wakeLock.request("screen");
      } catch {
        /* denegado o no disponible */
      }
    };
    void request();
    const onVis = () => {
      if (document.visibilityState === "visible") void request();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

