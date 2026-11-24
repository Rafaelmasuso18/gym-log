import type { SupabaseClient } from "@supabase/supabase-js";
import type { Remote, RemoteError, Row } from "./sync.ts";

const toErr = (e: { message: string; code?: string; status?: number } | null): RemoteError | null =>
  e ? { message: e.message, code: e.code, status: (e as { status?: number }).status } : null;

/** Implementación de `Remote` sobre supabase-js (RLS garantiza que solo se ve y toca lo propio). */
export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async upsert(table, rows) {
      const { error } = await sb.from(table).upsert(rows as Row[], { onConflict: "id" });
      return { error: toErr(error) };
    },
    async pull(table, since, limit) {
      let q = sb.from(table).select("*").order("synced_at", { ascending: true }).limit(limit);
      if (since) q = q.gt("synced_at", since);
      const { data, error } = await q;
      return { rows: (data ?? []) as (Row & { synced_at: string })[], error: toErr(error) };
    },
    async pullProfile() {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) return { row: null, error: { message: "no session", status: 401 } };
      const { data, error } = await sb.from("profiles").select("*").eq("id", u.user.id).maybeSingle();
      if (data) delete (data as Record<string, unknown>).synced_at;
      return { row: data, error: toErr(error) };
    },
    async pushProfile(patch) {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) return { error: { message: "no session", status: 401 } };
      const { error } = await sb.from("profiles").update(patch).eq("id", u.user.id);
      return { error: toErr(error) };
    },
  };
}
