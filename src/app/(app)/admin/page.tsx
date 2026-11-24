"use client";

import { Copy, Plus, Trash2, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Page, PageHeader } from "@/components/Shell";
import { Avatar, Button, Card, Chip, ConfirmSheet, EmptyState, IconButton, Skeleton, useToast } from "@/components/ui";
import { useLocale } from "@/i18n/provider";
import { formatDate } from "@/lib/domain/dates";
import { getSupabase } from "@/lib/supabase/browser";

interface UserRow {
  id: string;
  nombre: string;
  email: string | null;
  rol: string;
  creado_en: string;
}
interface InviteRow {
  codigo: string;
  creado_en: string;
  caduca_en: string;
  usado_por: string | null;
  usado_en: string | null;
}

/** Gestión de usuarios e invitaciones. El administrador NO puede leer los entrenos de nadie (RLS). */
export default function AdminPage() {
  const t = useTranslations("admin");
  const router = useRouter();
  const { profile, userId, demo } = useApp();
  const { tag } = useLocale();
  const toast = useToast();
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [invites, setInvites] = useState<InviteRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<UserRow | null>(null);

  const load = useCallback(async () => {
    if (demo) return;
    const sb = getSupabase();
    const [u, i] = await Promise.all([
      sb.from("profiles").select("id,nombre,email,rol,creado_en").order("creado_en", { ascending: true }),
      sb.from("invites").select("codigo,creado_en,caduca_en,usado_por,usado_en").order("creado_en", { ascending: false }),
    ]);
    if (u.error || i.error) {
      setError(t("loadError"));
      return;
    }
    setError(null);
    setUsers(u.data as UserRow[]);
    setInvites(i.data as InviteRow[]);
  }, [demo, t]);

  useEffect(() => {
    if (profile && (profile.rol !== "admin" || demo)) router.replace("/settings");
    else void load();
  }, [profile, demo, router, load]);

  async function createInvite() {
    setBusy(true);
    const { data, error } = await getSupabase().from("invites").insert({ creado_por: userId }).select("codigo").single();
    setBusy(false);
    if (error || !data) return toast(t("createError"));
    await load();
    await copy(data.codigo);
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast(t("copied", { code }));
    } catch {
      toast(code);
    }
  }

  async function revoke(code: string) {
    await getSupabase().from("invites").delete().eq("codigo", code);
    await load();
  }

  async function removeUser(u: UserRow) {
    const res = await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    toast(res.ok ? t("userDeleted") : t("userDeleteError"));
    await load();
  }

  const nameOf = (id: string | null) => users?.find((u) => u.id === id)?.nombre || users?.find((u) => u.id === id)?.email || "—";

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <Page>
        <p className="mb-4 rounded-2xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent-ink">{t("privacyNote")}</p>
        {error && <p role="alert" className="mb-3 rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger">{error}</p>}

        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-bold">{t("invites")}</h2>
          <Button size="sm" onClick={createInvite} disabled={busy}>
            <Plus size={16} /> {t("newInvite")}
          </Button>
        </div>
        {!invites ? (
          <Skeleton className="h-28" />
        ) : invites.length === 0 ? (
          <Card>
            <EmptyState illustration="routine" title={t("noInvites")} body={t("noInvitesBody")} />
          </Card>
        ) : (
          <Card className="divide-y divide-border p-0">
            {invites.map((i) => {
              const expired = new Date(i.caduca_en) < new Date();
              return (
                <div key={i.codigo} className="flex items-center gap-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-lg font-bold tracking-widest">{i.codigo}</p>
                    <p className="text-xs text-muted">
                      {i.usado_por ? t("usedBy", { name: nameOf(i.usado_por) }) : expired ? t("expired") : t("expires", { date: formatDate(i.caduca_en.slice(0, 10), tag, { dateStyle: "medium" }) })}
                    </p>
                  </div>
                  {i.usado_por ? (
                    <Chip tone="success">{t("used")}</Chip>
                  ) : (
                    <>
                      <IconButton label={t("copy")} variant="secondary" onClick={() => copy(i.codigo)}>
                        <Copy size={18} />
                      </IconButton>
                      <IconButton label={t("revoke")} onClick={() => revoke(i.codigo)}>
                        <Trash2 size={18} className="text-danger" />
                      </IconButton>
                    </>
                  )}
                </div>
              );
            })}
          </Card>
        )}

        <h2 className="mb-2 mt-8 text-lg font-bold">{t("users")}</h2>
        {!users ? (
          <Skeleton className="h-28" />
        ) : (
          <Card className="divide-y divide-border p-0">
            {users.map((u) => (
              <div key={u.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={u.nombre || u.email || "?"} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{u.nombre || "—"}</p>
                  <p className="truncate text-xs text-muted">{u.email} · {formatDate(u.creado_en.slice(0, 10), tag, { dateStyle: "medium" })}</p>
                </div>
                {u.rol === "admin" ? (
                  <Chip>{t("adminRole")}</Chip>
                ) : (
                  <IconButton label={t("deleteUser")} onClick={() => setConfirm(u)}>
                    <UserX size={20} className="text-danger" />
                  </IconButton>
                )}
              </div>
            ))}
          </Card>
        )}
      </Page>
      <ConfirmSheet
        open={!!confirm}
        title={t("deleteUser")}
        message={t("deleteUserBody", { name: confirm?.nombre || confirm?.email || "" })}
        confirmLabel={t("delete")}
        danger
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && removeUser(confirm)}
      />
    </>
  );
}
