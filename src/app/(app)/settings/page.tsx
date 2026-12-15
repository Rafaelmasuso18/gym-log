"use client";

import { Download, LogOut, RefreshCw, ShieldCheck, Trash2, Upload, UserCog } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useApp, useSyncState, type Theme } from "@/components/AppProvider";
import { AvatarButton, AvatarEditor } from "@/components/avatar";
import { ImportSheet } from "@/components/ImportSheet";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Page, PageHeader } from "@/components/Shell";
import { Button, Card, Input, Segmented, Sheet, Toggle, cx, useToast } from "@/components/ui";
import { supabaseSocial, type Privacy } from "@/lib/social";
import { getSupabase } from "@/lib/supabase/browser";
import { getMeta, setMeta } from "@/lib/data/db";
import { updateProfileLocal } from "@/lib/data/repo";
import { BUILD_ID } from "@/lib/env";
import { bodyWeightCsv, fullExport, saveFile, workoutsCsv } from "@/lib/export";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { formatWeight } from "@/lib/domain/numbers";
import { ALL_PLATES, BAR_OPTIONS, DEFAULT_PLATES, type PlateConfig } from "@/lib/domain/plates";

function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section className="mt-6 scroll-mt-24" id={id}>
      <h2 className="mb-2 px-1 text-sm font-bold uppercase tracking-wide text-muted">{title}</h2>
      <Card className="space-y-4">{children}</Card>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="font-semibold">{label}</p>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

/** Qué ven los amigos. Se guarda directamente en el servidor (necesita conexión). */
function PrivacySection() {
  const t = useTranslations("settings");
  const { db, userId, profile, offline } = useApp();
  const toast = useToast();
  async function set(key: keyof Privacy, value: boolean) {
    const prev = profile?.[key];
    await db.profile.update(userId, { [key]: value });
    try {
      await supabaseSocial(getSupabase(), userId).setPrivacy({ [key]: value });
    } catch {
      await db.profile.update(userId, { [key]: prev });
      toast(t("privacyError"));
    }
  }
  return (
    <Section title={t("privacy")} id="privacy">
      <Row label={t("shareActivity")} hint={t("shareActivityHint")}>
        <Toggle checked={profile?.compartir_actividad ?? true} onChange={(v) => set("compartir_actividad", v)} label={t("shareActivity")} />
      </Row>
      <Row label={t("shareWeights")} hint={t("shareWeightsHint")}>
        <Toggle checked={profile?.compartir_pesos ?? false} onChange={(v) => set("compartir_pesos", v)} label={t("shareWeights")} />
      </Row>
      <Row label={t("shareRanking")} hint={t("shareRankingHint")}>
        <Toggle checked={profile?.compartir_ranking ?? true} onChange={(v) => set("compartir_ranking", v)} label={t("shareRanking")} />
      </Row>
      {offline && <p className="text-sm text-muted">{t("privacyOffline")}</p>}
    </Section>
  );
}

export default function SettingsPage() {
  const t = useTranslations("settings");
  const { db, userId, profile, setLanguage, setTheme, signOut, wipeLocalAndSignOut, demo, sync, offline } = useApp();
  const { today } = useApp();
  const { locale, tag } = useLocale();
  const syncState = useSyncState();
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [delOpen, setDelOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);

  const rest = useLive(async () => (await getMeta<number>(db, "restSeconds")) ?? 90, []) ?? 90;
  const wake = useLive(async () => (await getMeta<boolean>(db, "wakeLock")) ?? true, []) ?? true;
  const trackRir = useLive(async () => (await getMeta<boolean>(db, "trackRir")) ?? false, []) ?? false;
  const plates = useLive(async () => (await getMeta<PlateConfig>(db, "plates")) ?? DEFAULT_PLATES, []) ?? DEFAULT_PLATES;

  async function exportAll() {
    let avatar: { mime: string; base64: string } | null = null;
    const stored = await db.blobs.get("avatar");
    if (stored) {
      const buf = new Uint8Array(stored.data);
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      avatar = { mime: stored.type || "image/webp", base64: btoa(bin) };
    }
    const data = await fullExport(db, userId, avatar);
    await saveFile(`gym-log-${today}.json`, "application/json", JSON.stringify(data, null, 2));
  }

  async function deleteAccount() {
    setDelBusy(true);
    setDelError(null);
    try {
      if (!demo) {
        const res = await fetch("/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
        if (!res.ok) {
          setDelError(t("deleteError"));
          return;
        }
      }
      await wipeLocalAndSignOut();
    } catch {
      setDelError(t("deleteError"));
    } finally {
      setDelBusy(false);
    }
  }

  const theme = (profile?.tema ?? "system") as Theme;

  return (
    <>
      <PageHeader title={t("title")} />
      <Page>
        <Card className="flex items-center gap-4">
          <AvatarButton onFile={setPhotoFile} />
          <div className="min-w-0 flex-1">
            <label htmlFor="display-name" className="text-xs font-semibold text-muted">
              {t("name")}
            </label>
            <input
              id="display-name"
              key={profile?.id ?? "x"}
              defaultValue={profile?.nombre ?? ""}
              maxLength={80}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (profile && v !== profile.nombre) void updateProfileLocal(db, userId, { nombre: v });
              }}
              className="h-11 w-full rounded-xl border border-transparent bg-transparent px-0 text-xl font-bold outline-none focus:border-border focus:bg-surface-2 focus:px-3"
            />
            {profile?.email && <p className="truncate text-sm text-muted">{profile.email}</p>}
          </div>
        </Card>

        <Section title={t("preferences")}>
          <div>
            <p className="mb-2 font-semibold">{t("language")}</p>
            <LanguagePicker label={t("language")} onPick={(l) => setLanguage(l)} />
          </div>
          <div>
            <p className="mb-2 font-semibold">{t("theme")}</p>
            <Segmented<Theme> label={t("theme")} value={theme} onChange={setTheme} options={[{ value: "system", label: t("themeSystem") }, { value: "light", label: t("themeLight") }, { value: "dark", label: t("themeDark") }]} />
          </div>
          <div>
            <p className="mb-2 font-semibold">{t("restTimer")}</p>
            <Segmented<string> label={t("restTimer")} value={String(rest)} onChange={(v) => setMeta(db, "restSeconds", Number(v))} options={["60", "90", "120", "180"].map((s) => ({ value: s, label: `${Number(s) / 60 >= 2 ? Number(s) / 60 + " min" : s + " s"}` }))} />
          </div>
          <Row label={t("keepAwake")} hint={t("keepAwakeHint")}>
            <Toggle checked={wake} onChange={(v) => setMeta(db, "wakeLock", v)} label={t("keepAwake")} />
          </Row>
          <Row label={t("trackRir")} hint={t("trackRirHint")}>
            <Toggle checked={trackRir} onChange={(v) => setMeta(db, "trackRir", v)} label={t("trackRir")} />
          </Row>
        </Section>

        <Section title={t("plates")} id="plates">
          <p className="text-sm text-muted">{t("platesHelp")}</p>
          <div>
            <p className="mb-2 font-semibold">{t("barWeight")}</p>
            <Segmented<string>
              label={t("barWeight")}
              value={String(plates.bar)}
              onChange={(v) => setMeta(db, "plates", { ...plates, bar: Number(v) })}
              options={BAR_OPTIONS.map((b) => ({ value: String(b), label: b === 0 ? t("noBar") : `${formatWeight(b, tag)} kg` }))}
            />
          </div>
          <div>
            <p className="mb-2 font-semibold">{t("availablePlates")}</p>
            <div className="flex flex-wrap gap-2">
              {ALL_PLATES.map((p) => {
                const on = plates.plates.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setMeta(db, "plates", { ...plates, plates: on ? plates.plates.filter((x) => x !== p) : [...plates.plates, p].sort((a, b) => b - a) })}
                    className={cx("min-h-10 min-w-14 rounded-full px-3 text-sm font-bold tabular-nums", on ? "bg-accent text-white" : "bg-surface-2 text-muted")}
                  >
                    {formatWeight(p, tag)}
                  </button>
                );
              })}
            </div>
          </div>
        </Section>

        {!demo && <PrivacySection />}

        {!demo && (
          <Section title={t("sync")}>
            <Row
              label={offline ? t("syncOffline") : syncState.status === "error" ? t("syncError") : syncState.pending > 0 ? t("syncPending", { count: syncState.pending }) : t("syncOk")}
              hint={syncState.lastSyncAt ? t("syncLast", { time: new Date(syncState.lastSyncAt).toLocaleTimeString(locale === "es" ? "es-ES" : "en-GB", { hour: "2-digit", minute: "2-digit" }) }) : undefined}
            >
              <Button variant="secondary" size="sm" onClick={() => sync?.trigger()} disabled={offline}>
                <RefreshCw size={16} /> {t("syncNow")}
              </Button>
            </Row>
          </Section>
        )}

        <Section title={t("data")}>
          <p className="text-sm text-muted">{t("exportHelp")}</p>
          <div className="grid gap-2.5">
            <Button variant="secondary" onClick={async () => saveFile(`gym-log-workouts-${today}.csv`, "text/csv", await workoutsCsv(db))}>
              <Download size={18} /> {t("exportWorkouts")}
            </Button>
            <Button variant="secondary" onClick={async () => saveFile(`gym-log-bodyweight-${today}.csv`, "text/csv", await bodyWeightCsv(db))}>
              <Download size={18} /> {t("exportWeight")}
            </Button>
            <Button variant="secondary" onClick={exportAll}>
              <Download size={18} /> {t("exportJson")}
            </Button>
            <label className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-accent-soft px-5 text-base font-semibold text-accent-ink active:brightness-95">
              <Upload size={18} /> {t("importCsv")}
              <input type="file" accept=".csv,text/csv,text/plain" className="sr-only" data-testid="import-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setImportFile(f); }} />
            </label>
          </div>
        </Section>

        <Section title={t("account")}>
          {profile?.rol === "admin" && !demo && (
            <Link href="/admin" className="block">
              <Button variant="soft" full>
                <UserCog size={18} /> {t("adminPanel")}
              </Button>
            </Link>
          )}
          <Link href="/privacy" className="block">
            <Button variant="secondary" full>
              <ShieldCheck size={18} /> {t("privacy")}
            </Button>
          </Link>
          {!demo && (
            <Button variant="secondary" full onClick={() => void signOut()}>
              <LogOut size={18} /> {t("signOut")}
            </Button>
          )}
          <Button variant="ghost" full className="text-danger" onClick={() => setDelOpen(true)}>
            <Trash2 size={18} /> {demo ? t("resetDemo") : t("deleteAccount")}
          </Button>
        </Section>

        <p className="mt-8 text-center text-xs text-muted">
          Gym Log · {BUILD_ID.slice(0, 7)} {demo ? "· demo" : ""}
        </p>
      </Page>

      <AvatarEditor file={photoFile} onClose={() => setPhotoFile(null)} />
      <ImportSheet file={importFile} onClose={() => setImportFile(null)} />

      <Sheet
        open={delOpen}
        onClose={() => setDelOpen(false)}
        title={demo ? t("resetDemo") : t("deleteAccount")}
        footer={
          <Button variant="danger" size="lg" full disabled={delBusy || confirmText.trim().toUpperCase() !== (locale === "es" ? "BORRAR" : "DELETE")} onClick={deleteAccount}>
            {delBusy ? t("deleting") : demo ? t("resetDemo") : t("deleteConfirm")}
          </Button>
        }
      >
        <div className="space-y-3 pb-3">
          <p className="text-muted">{demo ? t("resetDemoBody") : t("deleteBody")}</p>
          <Input label={t("typeToConfirm", { word: locale === "es" ? "BORRAR" : "DELETE" })} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="characters" autoCorrect="off" />
          {delError && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {delError}
            </p>
          )}
        </div>
      </Sheet>
    </>
  );
}
