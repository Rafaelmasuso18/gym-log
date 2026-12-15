"use client";

import { Ban, Check, Copy, Flame, MoreHorizontal, RefreshCw, Send, Share2, Trophy, UserPlus, UserMinus, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useApp } from "@/components/AppProvider";
import { useAvatarSrc } from "@/components/avatar";
import { Page, PageHeader } from "@/components/Shell";
import { Avatar, Button, Card, Chip, ConfirmSheet, EmptyState, IconButton, Input, Segmented, Sheet, Skeleton, cx, useToast } from "@/components/ui";
import { useLocale } from "@/i18n/provider";
import { listRoutines } from "@/lib/data/repo";
import { buildSharedRoutine, importSharedRoutine, parseSharedRoutine } from "@/lib/data/routineShare";
import { streak } from "@/lib/domain/consistency";
import { addDays, capFirst, formatDate, weekStart } from "@/lib/domain/dates";
import { formatWeight } from "@/lib/domain/numbers";
import { useLive } from "@/lib/hooks";
import { inviteLink, normalizeCode, prettyCode, supabaseSocial, type FeedItem, type FriendEntry, type InboxItem, type RankingRow, type SendResult, type SocialApi } from "@/lib/social";
import { demoSocial } from "@/lib/demoSocial";
import { getSupabase } from "@/lib/supabase/browser";

type Tab = "feed" | "ranking" | "friends";

const SocialCtx = createContext<SocialApi | null>(null);
const useSocial = () => useContext(SocialCtx)!;

/** Servidor de verdad, o amigos de ejemplo en el modo demo. */
function SocialProvider({ children }: { children: ReactNode }) {
  const { demo, db, userId, today, profile } = useApp();
  const { locale, tag } = useLocale();
  const api = useMemo(
    () => (demo ? demoSocial(db, userId, today, locale, tag) : supabaseSocial(getSupabase(), userId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- un único backend por sesión de la pantalla
    [demo, db, userId],
  );
  useEffect(() => {
    if (demo && profile && !profile.codigo_amigo) void db.profile.update(userId, { codigo_amigo: "DEMO2026GL" });
  }, [demo, profile, db, userId]);
  return <SocialCtx.Provider value={api}>{children}</SocialCtx.Provider>;
}

export default function FriendsPage() {
  return (
    <Suspense>
      <SocialProvider>
        <Friends />
      </SocialProvider>
    </Suspense>
  );
}

function Friends() {
  const t = useTranslations("friends");
  const { demo, offline } = useApp();
  const [tab, setTab] = useState<Tab>("feed");

  return (
    <>
      <PageHeader title={t("title")} />
      <Page className="space-y-4">
        {demo && <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-ink">{t("demoBody")}</p>}
        {offline && !demo && <p className="rounded-2xl bg-warn-soft px-4 py-3 text-sm font-medium text-warn-ink">{t("offline")}</p>}
        <Social tab={tab} setTab={setTab} />
      </Page>
    </>
  );
}

function Social({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const t = useTranslations("friends");
  const { today, profile, offline, demo } = useApp();
  const toast = useToast();
  const api = useSocial();
  const params = useSearchParams();
  const [friends, setFriends] = useState<FriendEntry[] | null>(null);
  const [feed, setFeed] = useState<FeedItem[] | null>(null);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [avatars, setAvatars] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [initialCode, setInitialCode] = useState("");
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  // Enlace de invitación: /friends?code=XXXX abre "Añadir amigo" con el código puesto.
  useEffect(() => {
    const c = params.get("code");
    if (c) {
      setInitialCode(normalizeCode(c));
      setAddOpen(true);
    }
  }, [params]);

  useEffect(() => {
    if (offline && !demo) return;
    let alive = true;
    (async () => {
      try {
        const [f, a, i] = await Promise.all([api.list(), api.feed(addDays(today, -120)), api.inbox()]);
        if (!alive) return;
        setFriends(f);
        setFeed(a);
        setInbox(i);
        setError(false);
        const urls = await api.avatarUrls([...f.map((x) => x.avatar_path ?? ""), ...a.map((x) => x.avatar_path ?? "")]);
        if (alive) setAvatars(urls);
      } catch {
        if (alive) setError(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [api, today, offline, demo, version]);

  const incoming = (friends ?? []).filter((f) => f.estado === "pendiente" && f.entrante);

  return (
    <>
      <MyCode code={profile?.codigo_amigo} onAdd={() => setAddOpen(true)} onReset={reload} />
      <Segmented
        value={tab}
        onChange={setTab}
        label={t("title")}
        options={[
          { value: "feed", label: t("tabFeed") },
          { value: "ranking", label: t("tabRanking") },
          {
            value: "friends",
            label: (
              <span className="inline-flex items-center gap-1.5">
                {t("tabFriends")}
                {incoming.length > 0 && <span className="rounded-full bg-accent px-1.5 text-[0.7rem] font-bold text-white">{incoming.length}</span>}
              </span>
            ),
          },
        ]}
      />
      {error && (
        <Card className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-muted">{t("loadError")}</p>
          <Button size="sm" variant="secondary" onClick={reload}>
            <RefreshCw size={16} /> {t("retry")}
          </Button>
        </Card>
      )}
      {tab === "feed" && (
        <>
          {inbox.map((r) => (
            <InboxCard key={r.id} item={r} onDone={reload} />
          ))}
          <Feed items={feed} avatars={avatars} onChange={setFeed} hasFriends={(friends ?? []).some((f) => f.estado === "aceptada")} onAdd={() => setAddOpen(true)} />
        </>
      )}
      {tab === "ranking" && <Ranking today={today} avatars={avatars} />}
      {tab === "friends" && <FriendList friends={friends} feed={feed ?? []} avatars={avatars} today={today} onChange={reload} onAdd={() => setAddOpen(true)} />}
      <AddFriendSheet
        open={addOpen}
        initial={initialCode}
        onClose={() => {
          setAddOpen(false);
          setInitialCode("");
        }}
        onDone={(r) => {
          toast(t(`result.${r}`));
          if (r === "sent" || r === "accepted") {
            setAddOpen(false);
            setInitialCode("");
            reload();
            if (r === "sent") setTab("friends");
          }
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------ Mi código */
function MyCode({ code, onAdd, onReset }: { code: string | undefined; onAdd: () => void; onReset: () => void }) {
  const t = useTranslations("friends");
  const toast = useToast();
  const api = useSocial();
  const { sync, db, userId } = useApp();
  const [confirm, setConfirm] = useState(false);

  async function share() {
    if (!code) return;
    const url = inviteLink(location.origin, code);
    const text = t("inviteText", { code: prettyCode(code) });
    try {
      if (navigator.share) {
        await navigator.share({ title: "Gym Log", text, url });
        return;
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast(t("copied"));
    } catch {
      toast(prettyCode(code));
    }
  }

  async function reset() {
    try {
      const fresh = await api.resetCode();
      await db.profile.update(userId, { codigo_amigo: fresh });
      void sync?.trigger();
      toast(t("codeReset"));
      onReset();
    } catch {
      toast(t("loadError"));
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t("myCode")}</p>
          <p className="font-mono text-2xl font-extrabold tracking-widest" data-testid="friend-code">
            {code ? prettyCode(code) : "· · · · ·"}
          </p>
        </div>
        <div className="flex gap-1">
          <IconButton label={t("copy")} variant="secondary" disabled={!code} onClick={() => code && navigator.clipboard?.writeText(code).then(() => toast(t("copied")), () => undefined)}>
            <Copy size={18} />
          </IconButton>
          <IconButton label={t("resetCode")} variant="secondary" disabled={!code} onClick={() => setConfirm(true)}>
            <RefreshCw size={18} />
          </IconButton>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="soft" onClick={share} disabled={!code}>
          <Share2 size={18} /> {t("invite")}
        </Button>
        <Button onClick={onAdd} aria-label={t("add")}>
          <UserPlus size={18} /> {t("addShort")}
        </Button>
      </div>
      <ConfirmSheet open={confirm} title={t("resetCode")} message={t("resetCodeBody")} confirmLabel={t("resetCodeConfirm")} onConfirm={reset} onClose={() => setConfirm(false)} />
    </Card>
  );
}

/* ------------------------------------------------------------ Añadir */
function AddFriendSheet({ open, initial, onClose, onDone }: { open: boolean; initial: string; onClose: () => void; onDone: (r: SendResult) => void }) {
  const t = useTranslations("friends");
  const api = useSocial();
  const [code, setCode] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setCode(initial);
      setErr(null);
    }
  }, [open, initial]);

  async function submit() {
    const c = normalizeCode(code);
    if (c.length !== 10) {
      setErr(t("codeInvalid"));
      return;
    }
    setBusy(true);
    try {
      const r = await api.send(c);
      if (r === "not_found" || r === "self" || r === "rate_limited" || r === "already") setErr(t(`result.${r}`));
      else onDone(r);
    } catch {
      setErr(t("loadError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("addTitle")}
      footer={
        <Button full onClick={submit} disabled={busy || !normalizeCode(code)}>
          <Send size={18} /> {busy ? t("sending") : t("sendRequest")}
        </Button>
      }
    >
      <div className="space-y-3 pb-2">
        <p className="text-sm text-muted">{t("addBody")}</p>
        <Input
          label={t("friendCode")}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            setErr(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={14}
          placeholder="ABCDE 12345"
          className="font-mono text-lg tracking-widest"
          error={err}
          data-testid="friend-code-input"
        />
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------ Actividad */
function Feed({ items, avatars, onChange, hasFriends, onAdd }: { items: FeedItem[] | null; avatars: Map<string, string>; onChange: (f: FeedItem[]) => void; hasFriends: boolean; onAdd: () => void }) {
  const t = useTranslations("friends");
  const { tag } = useLocale();
  const api = useSocial();
  const toast = useToast();
  const myAvatar = useAvatarSrc();
  const [open, setOpen] = useState<string | null>(null);

  if (!items) return <Skeleton className="h-40" />;
  if (!hasFriends && !items.some((i) => !i.mio))
    return <EmptyState illustration="trophy" title={t("emptyTitle")} body={t("emptyBody")} action={<Button onClick={onAdd}><UserPlus size={18} /> {t("add")}</Button>} />;
  if (!items.length) return <EmptyState illustration="calendar" title={t("feedEmpty")} />;

  async function react(item: FeedItem) {
    // Optimista: se pinta al momento y se corrige si falla.
    const flip = (x: FeedItem): FeedItem => (x.id === item.id ? { ...x, reaccionado: !x.reaccionado, reacciones: x.reacciones + (x.reaccionado ? -1 : 1) } : x);
    onChange(items!.map(flip));
    try {
      await api.react(item.id);
    } catch {
      onChange(items!);
      toast(t("loadError"));
    }
  }

  return (
    <ul className="space-y-3" data-testid="feed">
      {items.slice(0, 60).map((a) => (
        <li key={a.id}>
          <Card className="space-y-3">
            <div className="flex items-center gap-3">
              <Avatar name={a.nombre} src={a.mio ? myAvatar : a.avatar_path ? avatars.get(a.avatar_path) : null} size={40} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{a.mio ? t("you") : a.nombre || "?"}</p>
                <p className="truncate text-sm text-muted">{capFirst(formatDate(a.fecha, tag, { weekday: "long", day: "numeric", month: "short" }))}</p>
              </div>
              {a.records > 0 && (
                <Chip tone="warn">
                  <Trophy size={13} /> {t("records", { count: a.records })}
                </Chip>
              )}
            </div>
            <p className="text-base">
              <span className="font-semibold">{a.titulo ?? t("workout")}</span>
              <span className="text-muted">
                {" · "}
                {[
                  a.duracion_min ? `${a.duracion_min} min` : null,
                  t("sets", { count: a.series }),
                  a.volumen !== null ? `${formatWeight(a.volumen, tag, 0)} kg` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </p>
            {a.detalle && a.detalle.length > 0 && (
              <>
                {open === a.id ? (
                  <ul className="space-y-1 rounded-2xl bg-surface-2 p-3 text-sm">
                    {a.detalle.map((d, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span className="truncate">{d.n}</span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {d.s} <span className="font-normal text-muted">· {t("sets", { count: d.c })}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <button type="button" className="text-sm font-semibold text-accent-ink" onClick={() => setOpen(a.id)}>
                    {t("showDetail")}
                  </button>
                )}
              </>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => react(a)}
                aria-pressed={a.reaccionado}
                aria-label={t("react")}
                className={cx(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95",
                  a.reaccionado ? "border-accent-line bg-accent-soft text-accent-ink" : "border-border text-muted",
                )}
              >
                <span aria-hidden>💪</span> {a.reacciones > 0 ? a.reacciones : ""}
              </button>
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------ Rutina recibida */
function InboxCard({ item, onDone }: { item: InboxItem; onDone: () => void }) {
  const t = useTranslations("friends");
  const { db, userId } = useApp();
  const { locale } = useLocale();
  const api = useSocial();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const data = useMemo(() => parseSharedRoutine(item.datos), [item.datos]);

  async function accept() {
    if (!data) return;
    setBusy(true);
    try {
      await importSharedRoutine(db, userId, item.nombre, data, locale);
      await api.dismissRoutine(item.id);
      toast(t("routineImported", { name: item.nombre }));
      onDone();
    } catch {
      toast(t("loadError"));
    } finally {
      setBusy(false);
    }
  }
  async function dismiss() {
    setBusy(true);
    try {
      await api.dismissRoutine(item.id);
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3 border-accent-line bg-accent-soft/40">
      <p className="text-base">
        {t.rich("routineReceived", { name: item.nombre_de || "?", routine: item.nombre, b: (c) => <b>{c}</b> })}
      </p>
      {data && <p className="text-sm text-muted">{t("routineDays", { count: data.dias.length })}: {data.dias.map((d) => d.nombre).join(", ")}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={dismiss} disabled={busy}>
          {t("discard")}
        </Button>
        <Button onClick={accept} disabled={busy || !data}>
          {t("saveRoutine")}
        </Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------ Ranking */
function Ranking({ today, avatars }: { today: string; avatars: Map<string, string> }) {
  const t = useTranslations("friends");
  const { tag } = useLocale();
  const api = useSocial();
  const myAvatar = useAvatarSrc();
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [metric, setMetric] = useState<"dias" | "volumen">("dias");
  const [rows, setRows] = useState<RankingRow[] | null>(null);
  const [urls, setUrls] = useState<Map<string, string>>(avatars);

  const range = useMemo(() => {
    if (period === "week") {
      const from = weekStart(today);
      return { from, to: addDays(from, 6) };
    }
    return { from: addDays(today, -29), to: today };
  }, [period, today]);

  useEffect(() => {
    let alive = true;
    setRows(null);
    api
      .ranking(range.from, range.to)
      .then(async (r) => {
        if (!alive) return;
        setRows(r);
        const missing = r.map((x) => x.avatar_path ?? "").filter((p) => p && !avatars.has(p));
        if (missing.length) {
          const more = await api.avatarUrls(missing);
          if (alive) setUrls(new Map([...avatars, ...more]));
        }
      })
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [api, range, avatars]);

  const sorted = useMemo(() => {
    if (!rows) return null;
    const val = (r: RankingRow) => (metric === "dias" ? r.dias : (r.volumen ?? -1));
    return [...rows].sort((a, b) => val(b) - val(a) || b.entrenos - a.entrenos || a.nombre.localeCompare(b.nombre));
  }, [rows, metric]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Segmented value={period} onChange={setPeriod} label={t("period")} options={[{ value: "week", label: t("thisWeek") }, { value: "month", label: t("last30") }]} />
        <Segmented value={metric} onChange={setMetric} label={t("metric")} options={[{ value: "dias", label: t("days") }, { value: "volumen", label: t("volume") }]} />
      </div>
      {!sorted ? (
        <Skeleton className="h-40" />
      ) : (
        <Card className="divide-y divide-border/70 p-0" data-testid="ranking">
          {sorted.map((r, i) => (
            <div key={r.user_id} className={cx("flex items-center gap-3 px-4 py-3", r.mio && "bg-accent-soft/40")}>
              <span className={cx("w-6 text-center text-lg font-extrabold tabular-nums", i === 0 ? "text-warn-ink" : "text-muted")}>{i + 1}</span>
              <Avatar name={r.nombre} src={r.mio ? myAvatar : r.avatar_path ? urls.get(r.avatar_path) : null} size={36} />
              <span className="min-w-0 flex-1 truncate font-semibold">{r.mio ? t("you") : r.nombre || "?"}</span>
              <span className="shrink-0 text-right font-bold tabular-nums">
                {metric === "dias" ? t("daysCount", { count: r.dias }) : r.volumen === null ? <span className="text-sm font-medium text-muted">{t("private")}</span> : `${formatWeight(r.volumen, tag, 0)} kg`}
              </span>
            </div>
          ))}
        </Card>
      )}
      <p className="text-center text-xs text-muted">{t("rankingHint")}</p>
    </div>
  );
}

/* ------------------------------------------------------------ Lista de amigos */
function FriendList({
  friends,
  feed,
  avatars,
  today,
  onChange,
  onAdd,
}: {
  friends: FriendEntry[] | null;
  feed: FeedItem[];
  avatars: Map<string, string>;
  today: string;
  onChange: () => void;
  onAdd: () => void;
}) {
  const t = useTranslations("friends");
  const api = useSocial();
  const toast = useToast();
  const [menu, setMenu] = useState<FriendEntry | null>(null);

  const stats = useMemo(() => {
    const byUser = new Map<string, string[]>();
    for (const a of feed) (byUser.get(a.user_id) ?? byUser.set(a.user_id, []).get(a.user_id)!).push(a.fecha);
    return new Map([...byUser].map(([u, dates]) => [u, streak(dates, 1, today)]));
  }, [feed, today]);

  if (!friends) return <Skeleton className="h-40" />;
  const incoming = friends.filter((f) => f.estado === "pendiente" && f.entrante);
  const outgoing = friends.filter((f) => f.estado === "pendiente" && !f.entrante);
  const accepted = friends.filter((f) => f.estado === "aceptada");
  const blocked = friends.filter((f) => f.estado === "bloqueada");

  async function act(p: Promise<unknown>, ok?: string) {
    try {
      await p;
      if (ok) toast(ok);
      onChange();
    } catch {
      toast(t("loadError"));
    }
  }
  const photo = (f: FriendEntry) => (f.avatar_path ? avatars.get(f.avatar_path) : null);

  return (
    <div className="space-y-5">
      {incoming.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted">{t("requests")}</h2>
          {incoming.map((f) => (
            <Card key={f.friendship_id} className="flex items-center gap-3">
              <Avatar name={f.nombre} src={photo(f)} size={40} />
              <span className="min-w-0 flex-1 truncate font-semibold">{f.nombre || "?"}</span>
              <IconButton label={t("decline")} variant="secondary" onClick={() => act(api.respond(f.friendship_id, false))}>
                <X size={18} />
              </IconButton>
              <IconButton label={t("accept")} variant="soft" onClick={() => act(api.respond(f.friendship_id, true), t("nowFriends", { name: f.nombre }))}>
                <Check size={18} />
              </IconButton>
            </Card>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted">{t("friendsCount", { count: accepted.length })}</h2>
        {accepted.length === 0 ? (
          <EmptyState illustration="trophy" title={t("emptyTitle")} body={t("emptyBody")} action={<Button onClick={onAdd}><UserPlus size={18} /> {t("add")}</Button>} />
        ) : (
          <Card className="divide-y divide-border/70 p-0">
            {accepted.map((f) => {
              const s = stats.get(f.user_id);
              return (
                <div key={f.friendship_id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={f.nombre} src={photo(f)} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{f.nombre || "?"}</p>
                    <p className="flex items-center gap-1 truncate text-sm text-muted">
                      {s ? (
                        <>
                          <Flame size={14} className={s.current > 0 ? "text-warn-ink" : ""} />
                          {t("streakWeeks", { count: s.current })} · {t("thisWeekCount", { count: s.thisWeek })}
                        </>
                      ) : (
                        t("noActivity")
                      )}
                    </p>
                  </div>
                  <IconButton label={t("options")} onClick={() => setMenu(f)}>
                    <MoreHorizontal size={20} />
                  </IconButton>
                </div>
              );
            })}
          </Card>
        )}
      </section>

      {outgoing.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted">{t("sentRequests")}</h2>
          <Card className="divide-y divide-border/70 p-0">
            {outgoing.map((f) => (
              <div key={f.friendship_id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={f.nombre} src={photo(f)} size={36} />
                <span className="min-w-0 flex-1 truncate">{f.nombre || "?"}</span>
                <Button size="sm" variant="secondary" onClick={() => act(api.remove(f.user_id))}>
                  {t("cancelRequest")}
                </Button>
              </div>
            ))}
          </Card>
        </section>
      )}

      {blocked.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-bold uppercase tracking-wide text-muted">{t("blocked")}</h2>
          <Card className="divide-y divide-border/70 p-0">
            {blocked.map((f) => (
              <div key={f.friendship_id} className="flex items-center gap-3 px-4 py-3">
                <Ban size={18} className="text-muted" />
                <span className="min-w-0 flex-1 truncate">{f.nombre || "?"}</span>
                <Button size="sm" variant="secondary" onClick={() => act(api.remove(f.user_id))}>
                  {t("unblock")}
                </Button>
              </div>
            ))}
          </Card>
        </section>
      )}

      <FriendMenu friend={menu} onClose={() => setMenu(null)} onChange={onChange} />
    </div>
  );
}

function FriendMenu({ friend, onClose, onChange }: { friend: FriendEntry | null; onClose: () => void; onChange: () => void }) {
  const t = useTranslations("friends");
  const { db } = useApp();
  const { locale } = useLocale();
  const api = useSocial();
  const toast = useToast();
  const routines = useLive(() => listRoutines(db), []);
  const [mode, setMode] = useState<"menu" | "routine" | "remove" | "block">("menu");
  const [busy, setBusy] = useState(false);
  const name = friend?.nombre || "?";

  useEffect(() => {
    if (friend) setMode("menu");
  }, [friend]);

  async function sendRoutine(id: string, nombre: string) {
    if (!friend) return;
    setBusy(true);
    try {
      const payload = await buildSharedRoutine(db, id, locale);
      await api.sendRoutine(friend.user_id, nombre, payload);
      toast(t("routineSent", { name }));
      onClose();
    } catch (e) {
      toast(/too_many/.test((e as Error).message) ? t("routineTooMany") : t("loadError"));
    } finally {
      setBusy(false);
    }
  }

  async function run(p: () => Promise<void>, ok: string) {
    try {
      await p();
      toast(ok);
      onClose();
      onChange();
    } catch {
      toast(t("loadError"));
    }
  }

  return (
    <>
      <Sheet open={!!friend && mode === "menu"} onClose={onClose} title={name}>
        <div className="space-y-2 pb-2">
          <Button full variant="secondary" className="justify-start" onClick={() => setMode("routine")}>
            <Send size={18} /> {t("sendRoutine")}
          </Button>
          <Button full variant="secondary" className="justify-start" onClick={() => setMode("remove")}>
            <UserMinus size={18} /> {t("remove")}
          </Button>
          <Button full variant="secondary" className="justify-start text-danger" onClick={() => setMode("block")}>
            <Ban size={18} /> {t("block")}
          </Button>
        </div>
      </Sheet>
      <Sheet open={!!friend && mode === "routine"} onClose={onClose} title={t("sendRoutineTitle", { name })}>
        <div className="space-y-2 pb-2">
          {(routines ?? []).length === 0 && <p className="text-sm text-muted">{t("noRoutines")}</p>}
          {(routines ?? []).map((r) => (
            <Button key={r.id} full variant="secondary" className="justify-between" disabled={busy} onClick={() => sendRoutine(r.id, r.nombre)}>
              <span className="truncate">{r.nombre}</span>
              <Send size={16} />
            </Button>
          ))}
        </div>
      </Sheet>
      <ConfirmSheet
        open={!!friend && mode === "remove"}
        title={t("remove")}
        message={t("removeBody", { name })}
        confirmLabel={t("remove")}
        danger
        onConfirm={() => friend && run(() => api.remove(friend.user_id), t("removed"))}
        onClose={onClose}
      />
      <ConfirmSheet
        open={!!friend && mode === "block"}
        title={t("block")}
        message={t("blockBody", { name })}
        confirmLabel={t("block")}
        danger
        onConfirm={() => friend && run(() => api.block(friend.user_id), t("blockedToast"))}
        onClose={onClose}
      />
    </>
  );
}
