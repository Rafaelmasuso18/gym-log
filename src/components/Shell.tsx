"use client";

import { CalendarDays, Dumbbell, ListChecks, TrendingUp, UserRound, Users, WifiOff, CloudUpload, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { useApp, useSyncState } from "./AppProvider";
import { ServiceWorker } from "./ServiceWorker";
import { cx } from "./ui";

const TABS = [
  { href: "/today", key: "today", Icon: Dumbbell },
  { href: "/routine", key: "routine", Icon: ListChecks },
  { href: "/history", key: "history", Icon: CalendarDays },
  { href: "/progress", key: "progress", Icon: TrendingUp },
  { href: "/friends", key: "friends", Icon: Users },
  { href: "/settings", key: "settings", Icon: UserRound },
] as const;

export function TabBar() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  return (
    <nav
      aria-label={t("main")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-surface/95 backdrop-blur-xl"
      style={{ paddingBottom: "var(--sab)", paddingLeft: "var(--sal)", paddingRight: "var(--sar)" }}
    >
      <ul className="mx-auto grid max-w-xl grid-cols-6">
        {TABS.map(({ href, key, Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`) || (key === "settings" && pathname.startsWith("/admin"));
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cx("flex h-[4.25rem] flex-col items-center justify-center gap-1 text-[0.66rem] font-semibold tracking-tight transition-colors", active ? "text-accent-ink" : "text-muted")}
              >
                <span className={cx("flex h-8 w-12 items-center justify-center rounded-full transition-all", active && "bg-accent-soft")}>
                  <Icon size={22} strokeWidth={active ? 2.5 : 2} />
                </span>
                {t(key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Estado de conexión/sincronización, discreto. */
export function SyncBadge() {
  const ts = useTranslations("sync");
  const { offline, demo } = useApp();
  const s = useSyncState();
  if (demo) return null;
  if (offline || s.status === "offline") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-warn-soft px-2.5 py-1 text-xs font-semibold text-warn-ink" role="status">
        <WifiOff size={13} /> {ts("offline")}
        {s.pending > 0 && <span>· {ts("pending", { count: s.pending })}</span>}
      </span>
    );
  }
  if (s.status === "error") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger" role="status" title={s.error ?? ""}>
        <TriangleAlert size={13} /> {ts("error")}
      </span>
    );
  }
  if (s.status === "syncing" || s.pending > 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent-ink" role="status">
        <CloudUpload size={13} /> {ts("syncing")}
      </span>
    );
  }
  return null;
}

export function PageHeader({ title, subtitle, right, className, children }: { title: string; subtitle?: string; right?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <header className={cx("pt-safe sticky top-0 z-30 bg-bg/95 backdrop-blur-xl", className)}>
      <div className="mx-auto flex max-w-xl items-start justify-between gap-3 px-4 pb-3 pt-4">
        <div className="min-w-0">
          <h1 className="truncate text-[1.65rem] font-extrabold leading-tight tracking-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 truncate text-sm font-medium text-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1">
          <SyncBadge />
          {right}
        </div>
      </div>
      {children && <div className="mx-auto max-w-xl px-4 pb-3">{children}</div>}
    </header>
  );
}

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <main className={cx("mx-auto max-w-xl px-4 pb-[calc(var(--tabbar-h)+var(--sab)+2rem)]", className)} style={{ paddingLeft: "max(1rem, var(--sal))", paddingRight: "max(1rem, var(--sar))" }}>
      {children}
    </main>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      {children}
      {pathname !== "/onboarding" && <TabBar />}
      <ServiceWorker warm />
    </>
  );
}
