"use client";

import { Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Sheet } from "../ui";
import { useLocale } from "@/i18n/provider";
import type { Equipment } from "@/lib/domain/catalog";
import { formatWeight, parseDecimal, toInputString } from "@/lib/domain/numbers";
import { platesFor, plateColor, type PlateConfig } from "@/lib/domain/plates";

/** Calculadora de discos: qué poner a cada lado para llegar a un peso. */
export function PlateSheet({ open, onClose, equipment, initial, config, title }: { open: boolean; onClose: () => void; equipment: Equipment; initial: number | null; config: PlateConfig; title: string }) {
  const t = useTranslations("plates");
  const { tag } = useLocale();
  const [value, setValue] = useState<string | null>(null);
  const shown = value ?? (initial ? toInputString(initial, tag) : "");
  const total = parseDecimal(shown) ?? 0;
  const load = platesFor(total, equipment, config);
  const step = Math.max(1, Math.min(...config.plates.filter((p) => p > 0), 2.5) * 2);
  const bump = (d: number) => setValue(toInputString(Math.max(0, Math.round((total + d * step) * 100) / 100), tag));
  const close = () => {
    setValue(null);
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title={t("title")}>
      <div className="space-y-4 pb-3">
        <p className="text-sm font-semibold text-muted">{title}</p>
        <div className="flex items-center rounded-2xl bg-surface-2">
          <button type="button" aria-label={`${t("weight")} −`} onClick={() => bump(-1)} className="flex size-12 items-center justify-center text-muted active:scale-90">
            <Minus size={18} />
          </button>
          <input
            aria-label={t("weight")}
            inputMode="decimal"
            value={shown}
            placeholder="kg"
            onFocus={(e) => e.target.select()}
            onChange={(e) => setValue(e.target.value)}
            className="h-14 w-full min-w-0 bg-transparent text-center text-2xl font-extrabold tabular-nums outline-none"
          />
          <button type="button" aria-label={`${t("weight")} +`} onClick={() => bump(1)} className="flex size-12 items-center justify-center text-muted active:scale-90">
            <Plus size={18} />
          </button>
        </div>

        <p className="text-sm text-muted">{equipment === "barra" ? t("bar", { kg: formatWeight(config.bar, tag) }) : t("machine")}</p>

        {/* Dibujo de un lado de la barra */}
        <div className="flex h-28 items-center gap-1 rounded-2xl bg-surface-2 px-3" aria-hidden>
          <div className="h-3 w-10 rounded-l bg-zinc-400" />
          <div className="h-8 w-2 rounded bg-zinc-500" />
          {load.perSide.map((p, i) => (
            <div
              key={i}
              className="flex items-center justify-center rounded-md border border-black/20 text-[0.6rem] font-bold"
              style={{ background: plateColor(p), height: `${Math.max(34, Math.min(100, 30 + p * 2.8))}%`, width: p >= 10 ? 18 : 13, color: p >= 5 && p < 10 ? "#111" : "#fff" }}
            />
          ))}
          <div className="h-3 flex-1 rounded-r bg-zinc-400" />
        </div>

        <div className="rounded-2xl border border-border p-3.5">
          <p className="text-xs font-bold uppercase tracking-wide text-muted">{t("perSide")}</p>
          <p className="mt-1 text-xl font-extrabold tabular-nums" aria-live="polite">
            {load.perSide.length ? load.perSide.map((p) => formatWeight(p, tag)).join(" + ") : t("none")}
          </p>
          <p className="mt-1 text-sm text-muted">{t("loaded", { kg: formatWeight(load.loaded, tag) })}</p>
          {load.remainder > 0 && total > 0 && <p className="mt-1 text-sm font-semibold text-warn-ink">{t("remainder", { kg: formatWeight(load.remainder, tag) })}</p>}
        </div>

        <Link href="/settings#plates" className="block text-center text-sm font-semibold text-accent-ink underline underline-offset-2" onClick={close}>
          {t("configure")}
        </Link>
      </div>
    </Sheet>
  );
}
