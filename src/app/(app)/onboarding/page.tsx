"use client";

import { ArrowRight, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Logo } from "@/components/Logo";
import { AccentScope, Button, Card } from "@/components/ui";
import { setMeta } from "@/lib/data/db";
import { createRoutineFromTemplate, getActiveRoutine } from "@/lib/data/repo";
import { useLocale } from "@/i18n/provider";
import { INITIAL_TEMPLATE } from "@/lib/domain/templates";
import { useEffect } from "react";

export default function OnboardingPage() {
  const t = useTranslations("onboarding");
  const router = useRouter();
  const { db, userId, setLanguage, demo } = useApp();
  const { locale } = useLocale();
  const [busy, setBusy] = useState(false);

  // Si ya hay rutina (p. ej. recién sincronizada desde otro dispositivo) no hace falta elegir.
  useEffect(() => {
    void getActiveRoutine(db).then(async (r) => {
      if (r) {
        await setMeta(db, "onboarded", true);
        router.replace("/today");
      }
    });
  }, [db, router]);

  async function choose(template: boolean) {
    setBusy(true);
    await createRoutineFromTemplate(db, userId, template ? INITIAL_TEMPLATE : null, locale, t("emptyName"));
    await setMeta(db, "onboarded", true);
    router.replace(template ? "/today" : "/routine");
  }

  return (
    <div className="pt-safe pb-safe mx-auto flex min-h-dvh max-w-md flex-col px-5 py-8">
      <div className="flex flex-col items-center text-center">
        <Logo size={64} />
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight">{t("title")}</h1>
        <p className="mt-1.5 text-muted">{t("subtitle")}</p>
      </div>

      <div className="mt-6">
        <LanguagePicker label={t("language")} onPick={(l) => setLanguage(l)} />
      </div>

      <Card className="mt-6 p-0">
        <button type="button" disabled={busy} onClick={() => choose(true)} className="flex w-full flex-col gap-3 rounded-card p-4 text-left active:bg-surface-2">
          <span className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-lg font-bold">
              <Sparkles size={20} className="text-accent-line" /> {t("template")}
            </span>
            <ArrowRight size={20} className="text-muted" />
          </span>
          <span className="text-sm text-muted">{t("templateBody")}</span>
          <span className="flex flex-wrap gap-1.5">
            {INITIAL_TEMPLATE.dias.map((d, i) => (
              <AccentScope key={i} accent={d.color}>
                <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent-ink">{(locale === "es" ? d.nombre.es : d.nombre.en).split("·")[0].trim()}</span>
              </AccentScope>
            ))}
          </span>
        </button>
      </Card>
      <Button variant="secondary" size="lg" full className="mt-3" disabled={busy} onClick={() => choose(false)}>
        {t("scratch")}
      </Button>
      {demo && <p className="mt-6 text-center text-sm text-muted">{t("demoNote")}</p>}
    </div>
  );
}
