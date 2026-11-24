"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { LanguagePicker } from "@/components/LanguagePicker";

const SECTIONS = ["who", "data", "purpose", "where", "retention", "rights", "photo", "cookies", "security", "contact"] as const;

/** Política de privacidad (pública, ES/EN). */
export default function PrivacyPage() {
  const t = useTranslations("privacy");
  return (
    <div className="pt-safe pb-safe mx-auto max-w-2xl px-5 py-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link href="/today" className="inline-flex h-11 items-center gap-2 rounded-xl px-2 font-semibold text-accent-ink">
          <ArrowLeft size={20} /> {t("back")}
        </Link>
        <div className="w-44">
          <LanguagePicker label={t("language")} />
        </div>
      </div>
      <h1 className="text-3xl font-extrabold tracking-tight">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted">{t("updated")}</p>
      <div className="mt-6 space-y-6">
        {SECTIONS.map((s) => (
          <section key={s}>
            <h2 className="text-lg font-bold">{t(`${s}.title`)}</h2>
            <p className="mt-1.5 leading-relaxed text-fg/90">{t(`${s}.body`)}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
