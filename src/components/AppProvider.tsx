"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { liveQuery } from "dexie";
import { IS_DEMO } from "@/lib/env";
import { closeAndDelete, getMeta, openDb, setMeta, type GymDB } from "@/lib/data/db";
import { ensureCatalog, getActiveRoutine, updateProfileLocal } from "@/lib/data/repo";
import { seedDemo } from "@/lib/data/demoSeed";
import { reconcileActivity } from "@/lib/data/activity";
import { SyncManager, type SyncState } from "@/lib/data/syncManager";
import { supabaseRemote } from "@/lib/data/supabaseRemote";
import { syncOnce } from "@/lib/data/sync";
import { refreshSummaries } from "@/lib/data/summary";
import type { ProfileRow } from "@/lib/data/types";
import { getSupabase } from "@/lib/supabase/browser";
import { intlTag, isLocale, LOCALE_CHOSEN_AT_KEY, type Locale } from "@/i18n/config";
import { useLocale } from "@/i18n/provider";
import { todayStr } from "@/lib/domain/dates";

export type Theme = "system" | "light" | "dark";

interface AppCtx {
  demo: boolean;
  userId: string;
  db: GymDB;
  profile: ProfileRow | null;
  sync: SyncManager | null;
  /** Sin conexión de red según el navegador. */
  offline: boolean;
  today: string;
  setLanguage: (l: Locale) => void;
  setTheme: (t: Theme) => void;
  signOut: () => Promise<void>;
  wipeLocalAndSignOut: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp fuera de AppProvider");
  return c;
}

const THEME_KEY = "gym-theme";
const LAST_USER_KEY = "gym-last-user";

export function applyTheme(t: Theme) {
  const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute("content", dark ? "#090c12" : "#f4f5f8");
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    /* ignorar */
  }
}

/** Fecha de "hoy" que se actualiza sola al cambiar el día (o al volver a la app tras la medianoche). */
function useToday(): string {
  const [today, setToday] = useState(() => todayStr());
  useEffect(() => {
    const tick = () => setToday((t) => {
      const n = todayStr();
      return n === t ? t : n;
    });
    const id = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return today;
}

function useOffline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => !navigator.onLine,
    () => false,
  );
}

export function useSyncState(): SyncState {
  const { sync } = useApp();
  const [s, setS] = useState<SyncState>(sync?.getState() ?? { status: "idle", pending: 0, lastSyncAt: null, error: null });
  useEffect(() => {
    if (!sync) return;
    setS(sync.getState());
    return sync.subscribe(setS);
  }, [sync]);
  return s;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const { locale, setLocale } = useLocale();
  const [boot, setBoot] = useState<{ userId: string; db: GymDB; sync: SyncManager | null } | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const offline = useOffline();
  const today = useToday();
  const bootedRef = useRef(false);
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  });

  /* ---------- arranque: sesión → base local → sincronización ---------- */
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    let cancelled = false;

    (async () => {
      let userId: string | null = null;
      let manager: SyncManager | null = null;

      if (IS_DEMO) {
        userId = "demo";
      } else {
        const sb = getSupabase();
        try {
          const { data } = await sb.auth.getSession();
          userId = data.session?.user.id ?? null;
        } catch {
          userId = null;
        }
        if (!userId) {
          // Sin red no se puede refrescar el token: se permite el acceso con el último usuario conocido.
          try {
            const last = localStorage.getItem(LAST_USER_KEY);
            if (last && !navigator.onLine) userId = last;
          } catch {
            /* ignorar */
          }
        }
        if (!userId) {
          router.replace("/login");
          return;
        }
        try {
          localStorage.setItem(LAST_USER_KEY, userId);
        } catch {
          /* ignorar */
        }
      }

      const db = openDb(userId);
      await ensureCatalog(db);

      if (!IS_DEMO) {
        const sb = getSupabase();
        const remote = supabaseRemote(sb);
        const hasProfile = !!(await db.profile.get(userId));
        if (!hasProfile && navigator.onLine) {
          // Primer arranque en este dispositivo: se descarga todo antes de pintar.
          await Promise.race([syncOnce(db, remote, userId), new Promise((r) => setTimeout(r, 9000))]).catch(() => undefined);
        }
        if (!(await db.profile.get(userId))) {
          const { data } = await sb.auth.getUser().catch(() => ({ data: { user: null } }));
          const meta = (data.user?.user_metadata ?? {}) as Record<string, string>;
          await db.profile.put({
            id: userId, email: data.user?.email ?? null, nombre: meta.nombre ?? "", idioma: isLocale(meta.idioma) ? meta.idioma : localeRef.current,
            tema: "system", avatar_path: null, rol: "user", consentimiento_en: null, creado_en: new Date().toISOString(),
            updated_at: new Date().toISOString(), _dirty: 0,
          });
        }
        manager = new SyncManager(
          db,
          remote,
          userId,
          async () => {
            await sb.auth.refreshSession().catch(() => undefined);
          },
          // Antes de subir: resumen de los entrenos para los amigos (solo escribe lo que cambió).
          () => reconcileActivity(db, userId, todayStr(), localeRef.current, intlTag(localeRef.current)).then(() => undefined),
        );
        manager.start();
        sb.auth.onAuthStateChange((event) => {
          if (event === "SIGNED_OUT") {
            try {
              localStorage.removeItem(LAST_USER_KEY);
            } catch {
              /* ignorar */
            }
            router.replace("/login");
          }
        });
      } else {
        if (!(await db.profile.get(userId))) {
          await db.profile.put({
            id: userId, email: null, nombre: "Demo", idioma: localeRef.current, tema: "system", avatar_path: null, rol: "admin",
            consentimiento_en: null, creado_en: new Date().toISOString(), updated_at: new Date().toISOString(), _dirty: 0,
          });
        }
        if (process.env.NEXT_PUBLIC_DEMO_SEED === "1" && !(await getMeta(db, "demoSeeded"))) {
          await seedDemo(db, userId, todayStr(), localeRef.current);
        }
      }
      if (IS_DEMO) {
        // Utilidad de desarrollo/tests: rellenar con datos de ejemplo desde la consola.
        (window as unknown as { __gym?: unknown }).__gym = { seed: () => seedDemo(db, userId, todayStr(), localeRef.current), db };
      }
      if (!cancelled) setBoot({ userId, db, sync: manager });
      // Resumen semanal automático "al abrir la app" (reglas deterministas, sin IA). Se hace en un
      // momento tranquilo para no competir con el primer pintado.
      const uid = userId;
      setTimeout(() => void refreshSummaries(db, uid, todayStr()).catch(() => undefined), 4000);
    })().catch((e) => console.error("boot", e));

    return () => {
      cancelled = true;
    };
  }, [router]);

  /* ---------- perfil en vivo + idioma/tema ---------- */
  useEffect(() => {
    if (!boot) return;
    const sub = liveQuery(() => boot.db.profile.get(boot.userId)).subscribe({
      next: (p) => setProfile(p ?? null),
      error: () => undefined,
    });
    return () => sub.unsubscribe();
  }, [boot]);

  useEffect(() => {
    if (!profile) return;
    if (profile.idioma !== localeRef.current && boot) {
      // Gana la elección más reciente: la de este dispositivo (hora guardada al elegir) o la del
      // perfil (p. ej. cambiada en otro móvil). Antes, si se recargaba justo después de elegir,
      // el perfil aún no guardado devolvía el idioma anterior.
      let chosenAt: string | null = null;
      try {
        chosenAt = localStorage.getItem(LOCALE_CHOSEN_AT_KEY);
      } catch {
        /* ignorar */
      }
      if (chosenAt && chosenAt >= profile.updated_at) {
        void updateProfileLocal(boot.db, boot.userId, { idioma: localeRef.current });
      } else if (isLocale(profile.idioma)) {
        setLocale(profile.idioma, { explicit: false });
      }
    }
    applyTheme(profile.tema);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.idioma, profile?.tema]);

  useEffect(() => {
    if (!profile || profile.tema !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [profile]);

  /* ---------- onboarding ---------- */
  useEffect(() => {
    if (!boot) return;
    if (pathname === "/onboarding") return;
    (async () => {
      const done = await getMeta<boolean>(boot.db, "onboarded");
      if (done) return;
      const r = await getActiveRoutine(boot.db);
      if (r) {
        await setMeta(boot.db, "onboarded", true);
        return;
      }
      // Con el servidor aún sin consultar, esperamos a la primera sincronización antes de decidir.
      router.replace("/onboarding");
    })();
  }, [boot, pathname, router]);

  /* ---------- acciones ---------- */
  const setLanguage = useCallback(
    (l: Locale) => {
      setLocale(l);
      if (boot) void updateProfileLocal(boot.db, boot.userId, { idioma: l });
    },
    [boot, setLocale],
  );

  const setTheme = useCallback(
    (th: Theme) => {
      applyTheme(th);
      if (boot) void updateProfileLocal(boot.db, boot.userId, { tema: th });
    },
    [boot],
  );

  const signOut = useCallback(async () => {
    if (boot?.sync) await boot.sync.trigger().catch(() => undefined); // última subida antes de salir
    boot?.sync?.stop();
    if (!IS_DEMO) await getSupabase().auth.signOut().catch(() => undefined);
    try {
      localStorage.removeItem(LAST_USER_KEY);
    } catch {
      /* ignorar */
    }
    router.replace("/login");
  }, [boot, router]);

  const wipeLocalAndSignOut = useCallback(async () => {
    boot?.sync?.stop();
    if (!IS_DEMO) await getSupabase().auth.signOut().catch(() => undefined);
    if (boot) await closeAndDelete(boot.userId);
    try {
      localStorage.removeItem(LAST_USER_KEY);
    } catch {
      /* ignorar */
    }
    router.replace(IS_DEMO ? "/onboarding" : "/login");
    if (IS_DEMO) location.reload();
  }, [boot, router]);

  const value = useMemo<AppCtx | null>(
    () =>
      boot
        ? {
            demo: IS_DEMO, userId: boot.userId, db: boot.db, profile, sync: boot.sync, offline, today,
            setLanguage, setTheme, signOut, wipeLocalAndSignOut,
          }
        : null,
    [boot, profile, offline, today, setLanguage, setTheme, signOut, wipeLocalAndSignOut],
  );

  if (!value) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-bg" role="status" aria-label={t("loading")}>
        <div className="size-12 animate-spin rounded-full border-4 border-border border-t-accent-line motion-reduce:animate-none" />
        <p className="text-sm text-muted">{t("loading")}</p>
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
