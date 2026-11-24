"use client";

import { Segmented } from "./ui";
import { useLocale } from "@/i18n/provider";
import type { Locale } from "@/i18n/config";

/** Selector ES/EN visible. `onPick` permite guardar además en el perfil (Ajustes, onboarding). */
export function LanguagePicker({ onPick, label }: { onPick?: (l: Locale) => void; label: string }) {
  const { locale, setLocale } = useLocale();
  return (
    <Segmented<Locale>
      label={label}
      value={locale}
      onChange={(l) => {
        setLocale(l);
        onPick?.(l);
      }}
      options={[
        { value: "es", label: "Español" },
        { value: "en", label: "English" },
      ]}
    />
  );
}
