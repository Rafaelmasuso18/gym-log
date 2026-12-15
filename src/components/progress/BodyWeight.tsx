"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useApp } from "../AppProvider";
import { LineChart } from "../charts/LineChart";
import { Button, Card, EmptyState, IconButton, Input, Segmented, useToast } from "../ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { checkGoals } from "@/lib/data/goals";
import { deleteBodyWeight, listBodyWeights, upsertBodyWeight } from "@/lib/data/repo";
import { addDays, formatDate } from "@/lib/domain/dates";
import { movingAverage, weeklyTrend } from "@/lib/domain/movingAverage";
import { formatWeight, parseDecimal, toInputString } from "@/lib/domain/numbers";

export function BodyWeight() {
  const t = useTranslations("body");
  const { db, userId, today } = useApp();
  const { tag } = useLocale();
  const toast = useToast();
  const rows = useLive(() => listBodyWeights(db), []);
  const [fecha, setFecha] = useState<string | null>(null);
  const [val, setVal] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [range, setRange] = useState<"30d" | "90d" | "all">("90d");

  const date = fecha ?? today;
  const todays = rows?.find((r) => r.fecha === date);

  const all = useMemo(() => (rows ?? []).map((r) => ({ fecha: r.fecha, peso: r.peso })), [rows]);
  const avg = useMemo(() => movingAverage(all, 7), [all]);
  const from = range === "all" ? "0000-00-00" : addDays(today, range === "30d" ? -30 : -90);
  const raw = all.filter((p) => p.fecha >= from).map((p) => ({ x: p.fecha, y: p.peso }));
  const ma = avg.filter((p) => p.fecha >= from).map((p) => ({ x: p.fecha, y: p.peso }));
  const trend = weeklyTrend(all, all.length ? all[all.length - 1].fecha : today);

  async function save() {
    const n = parseDecimal(val);
    if (n === null || n < 20 || n > 400) {
      setErr(t("invalid"));
      return;
    }
    setErr(null);
    await upsertBodyWeight(db, userId, date, n);
    setVal("");
    toast(t("saved"));
    if ((await checkGoals(db, today, { body: true })).length) toast(`🎯 ${t("goalDone")}`);
  }

  return (
    <div className="space-y-4">
      <Card>
        <h3 className="mb-3 font-bold">{todays ? t("editFor") : t("addFor")} {date === today ? t("today") : formatDate(date, tag, { dateStyle: "medium" })}</h3>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <Input
              aria-label={t("weightLabel")}
              inputMode="decimal"
              placeholder={todays ? toInputString(todays.peso, tag) : "70,5"}
              value={val}
              onChange={(e) => setVal(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              error={err}
              className="text-xl font-bold"
            />
          </div>
          <Button size="md" onClick={save} className="h-12 shrink-0">
            {t("save")}
          </Button>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor="bw-date" className="text-sm font-semibold text-muted">
            {t("date")}
          </label>
          <input id="bw-date" type="date" value={date} max={today} onChange={(e) => e.target.value && setFecha(e.target.value)} className="h-11 rounded-xl border border-border bg-surface-2 px-3 font-semibold" />
        </div>
      </Card>

      {rows === undefined ? null : rows.length === 0 ? (
        <EmptyState illustration="scale" title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Card>
              <p className="text-xs font-semibold text-muted">{t("latest")}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums">{formatWeight(all[all.length - 1].peso, tag)} kg</p>
              <p className="text-xs text-muted">{formatDate(all[all.length - 1].fecha, tag, { dateStyle: "medium" })}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-muted">{t("avg7")}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums">{formatWeight(avg[avg.length - 1].peso, tag)} kg</p>
              {trend && (
                <p className={trend.delta <= 0 ? "text-xs font-semibold text-success" : "text-xs font-semibold text-warn-ink"}>
                  {trend.delta > 0 ? "+" : ""}
                  {formatWeight(trend.delta, tag)} kg {t("vsPrev")}
                </p>
              )}
            </Card>
          </div>
          <Card>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-bold">{t("chartTitle")}</h3>
              <Segmented<"30d" | "90d" | "all"> label={t("range")} value={range} onChange={setRange} className="w-52" options={[{ value: "30d", label: "30 d" }, { value: "90d", label: "90 d" }, { value: "all", label: t("all") }]} />
            </div>
            {raw.length ? (
              <LineChart
                series={[{ label: t("daily"), points: raw, kind: "dots", muted: true }, { label: t("avg7"), points: ma }]}
                format={(v) => formatWeight(v, tag)}
                formatX={(d) => formatDate(d, tag, { day: "numeric", month: "short" })}
                ariaLabel={t("chartLabel", { count: raw.length })}
                area={false}
              />
            ) : (
              <p className="py-8 text-center text-muted">{t("noRange")}</p>
            )}
            <p className="mt-2 flex items-center gap-4 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-muted/50" /> {t("daily")}</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-1 w-4 rounded-full bg-accent-line" /> {t("avg7")}</span>
            </p>
          </Card>
          <Card>
            <h3 className="mb-1 font-bold">{t("history")}</h3>
            <ul className="divide-y divide-border">
              {[...rows].reverse().slice(0, 30).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span>
                    <span className="block font-bold tabular-nums">{formatWeight(r.peso, tag)} kg</span>
                    <span className="block text-sm text-muted">{formatDate(r.fecha, tag, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span>
                  </span>
                  <IconButton
                    label={t("delete")}
                    onClick={() => {
                      void deleteBodyWeight(db, r.id);
                      toast(t("deleted"), { label: t("undo"), run: () => void upsertBodyWeight(db, userId, r.fecha, r.peso) });
                    }}
                  >
                    <Trash2 size={18} className="text-muted" />
                  </IconButton>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
