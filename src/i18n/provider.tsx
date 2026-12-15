"use client";

import { NextIntlClientProvider } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import es from "@/messages/es.json";
import en from "@/messages/en.json";
import { LOCALE_CHOSEN_AT_KEY, LOCALE_COOKIE, LOCALE_STORAGE_KEY, intlTag, isLocale, type Locale } from "./config";

const MESSAGES = { es, en } as const;

interface LocaleCtx {
  locale: Locale;
  tag: string;
  /** `explicit` (por defecto): lo eligió el usuario; se guarda la hora para que gane al perfil. */
  setLocale: (l: Locale, opts?: { explicit?: boolean }) => void;
}

const Ctx = createContext<LocaleCtx | null>(null);

export function useLocale(): LocaleCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLocale fuera de I18nProvider");
  return c;
}

function persist(l: Locale) {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, l);
  } catch {
    /* modo privado */
  }
  document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
  document.documentElement.lang = l;
}

/**
 * El idioma se resuelve en el cliente (localStorage → cookie del servidor), de modo que las páginas
 * guardadas por el service worker siguen mostrando el idioma ACTUAL aunque se cacheasen en otro.
 */
export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocale(stored) && stored !== locale) setLocaleState(stored);
      else persist(locale);
    } catch {
      /* ignorar */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setLocale = useCallback((l: Locale, opts?: { explicit?: boolean }) => {
    setLocaleState(l);
    persist(l);
    if (opts?.explicit !== false) {
      try {
        localStorage.setItem(LOCALE_CHOSEN_AT_KEY, new Date().toISOString());
      } catch {
        /* modo privado */
      }
    }
  }, []);

  const value = useMemo(() => ({ locale, tag: intlTag(locale), setLocale }), [locale, setLocale]);
  const timeZone = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";

  return (
    <Ctx.Provider value={value}>
      <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone={timeZone} onError={() => {}}>
        {children}
      </NextIntlClientProvider>
    </Ctx.Provider>
  );
}
