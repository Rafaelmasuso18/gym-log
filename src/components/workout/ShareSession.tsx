"use client";

import { Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useApp } from "../AppProvider";
import { Button, useToast } from "../ui";
import { sessionStats } from "./SessionEditor";
import { useLocale } from "@/i18n/provider";
import { exerciseName, exercisesMap, loadHistoryIndex, setsOfSession } from "@/lib/data/repo";
import { saveFile } from "@/lib/export";
import { capFirst, formatDate } from "@/lib/domain/dates";
import { formatWeight } from "@/lib/domain/numbers";
import { recordTimeline } from "@/lib/domain/progress";
import { renderShareCard } from "@/lib/shareImage";

/** Botón que genera la imagen del entreno y abre la hoja de compartir (o la descarga). */
export function ShareSessionButton({ sessionId, variant = "secondary", full }: { sessionId: string | undefined; variant?: "secondary" | "soft"; full?: boolean }) {
  const t = useTranslations("share");
  const { db } = useApp();
  const { tag, locale } = useLocale();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function share() {
    if (!sessionId) return;
    setBusy(true);
    try {
      const session = await db.sessions.get(sessionId);
      if (!session) return;
      const sets = (await setsOfSession(db, sessionId)).filter((s) => s.reps > 0);
      const [exs, index] = await Promise.all([exercisesMap(db), loadHistoryIndex(db)]);
      const st = sessionStats(sets);
      const minutes = session.inicio && session.fin ? Math.max(1, Math.round((+new Date(session.fin) - +new Date(session.inicio)) / 60000)) : null;

      // Un renglón por ejercicio, en el orden en que se hicieron: mejor serie y nº de series.
      const groups = new Map<string, typeof sets>();
      for (const s of sets) {
        const k = s.exercise_id ?? `n:${s.nombre_ejercicio_copia}`;
        (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
      }
      const exercises = [...groups.values()].map((g) => {
        const ex = g[0].exercise_id ? exs.get(g[0].exercise_id) : undefined;
        const timed = g.some((s) => (s.segundos ?? 0) > 0);
        const best = timed ? [...g].sort((a, b) => (b.segundos ?? 0) - (a.segundos ?? 0))[0] : [...g].sort((a, b) => b.peso - a.peso || b.reps - a.reps)[0];
        const main = timed ? `${best.peso > 0 ? `${formatWeight(best.peso, tag)} kg · ` : ""}${best.segundos} s` : `${formatWeight(best.peso, tag)} × ${best.reps}`;
        const entries = g[0].exercise_id ? (index.get(g[0].exercise_id) ?? []) : [];
        const record = recordTimeline(entries.map((e) => ({ fecha: e.fecha, sets: e.sets.map((s) => ({ peso: s.peso, reps: s.reps, segundos: s.segundos ?? null })) }))).some((r) => r.fecha === session.fecha);
        return { name: ex ? exerciseName(ex, locale) : g[0].nombre_ejercicio_copia, detail: `${main} · ${t("sets", { count: g.length })}`, record };
      });

      const blob = await renderShareCard({
        title: session.nombre_dia_copia ?? t("workout"),
        date: capFirst(formatDate(session.fecha, tag, { weekday: "long", day: "numeric", month: "long", year: "numeric" })),
        accent: session.color_dia_copia,
        stats: [
          { label: t("statSets"), value: String(st.sets) },
          { label: t("statVolume"), value: `${formatWeight(st.volume, tag, 0)} kg` },
          { label: t("statTime"), value: minutes ? `${minutes} min` : "–" },
        ],
        exercises,
        moreLabel: (n) => t("more", { count: n }),
        brand: "Gym Log",
      });
      await saveFile(`gym-log-${session.fecha}.png`, "image/png", blob);
    } catch {
      toast(t("error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant={variant} full={full} onClick={share} disabled={!sessionId || busy}>
      <Share2 size={18} /> {busy ? t("preparing") : t("share")}
    </Button>
  );
}
