import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActivityDetail } from "./data/types.ts";

/**
 * Amistades: todo pasa por funciones de la base de datos que comprueban la amistad y la
 * privacidad de cada uno (ver migración 20261217000013_friends.sql). Necesita conexión.
 */

export type SendResult = "sent" | "accepted" | "already" | "not_found" | "self" | "rate_limited";

export interface FriendEntry {
  friendship_id: string;
  user_id: string;
  nombre: string;
  avatar_path: string | null;
  estado: "pendiente" | "aceptada" | "bloqueada";
  entrante: boolean;
  desde: string;
}

export interface FeedItem {
  id: string;
  user_id: string;
  nombre: string;
  avatar_path: string | null;
  mio: boolean;
  fecha: string;
  titulo: string | null;
  duracion_min: number | null;
  series: number;
  volumen: number | null;
  records: number;
  detalle: ActivityDetail[] | null;
  reacciones: number;
  reaccionado: boolean;
  created_at: string;
}

export interface RankingRow {
  user_id: string;
  nombre: string;
  avatar_path: string | null;
  mio: boolean;
  dias: number;
  entrenos: number;
  volumen: number | null;
}

export interface InboxItem {
  id: string;
  de: string;
  nombre_de: string;
  nombre: string;
  datos: unknown;
  created_at: string;
}

export interface Privacy {
  compartir_actividad: boolean;
  compartir_pesos: boolean;
  compartir_ranking: boolean;
}

async function call<T>(sb: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Lo que usa la pantalla de Amigos. En la app real va al servidor; en el modo demo, a datos de ejemplo. */
export interface SocialApi {
  send(code: string): Promise<SendResult>;
  respond(friendshipId: string, accept: boolean): Promise<void>;
  remove(otherId: string): Promise<void>;
  block(otherId: string): Promise<void>;
  resetCode(): Promise<string>;
  list(): Promise<FriendEntry[]>;
  feed(desde: string): Promise<FeedItem[]>;
  ranking(desde: string, hasta: string): Promise<RankingRow[]>;
  react(activityId: string): Promise<boolean>;
  sendRoutine(toUser: string, name: string, payload: unknown): Promise<void>;
  inbox(): Promise<InboxItem[]>;
  dismissRoutine(id: string): Promise<void>;
  setPrivacy(patch: Partial<Privacy>): Promise<void>;
  avatarUrls(paths: string[]): Promise<Map<string, string>>;
}

export function supabaseSocial(sb: SupabaseClient, userId: string): SocialApi {
  return {
    send: (code) => call<SendResult>(sb, "friend_send", { code: normalizeCode(code) }),
    respond: (fid, accept) => call<void>(sb, "friend_respond", { fid, accept }),
    remove: (other) => call<void>(sb, "friend_remove", { other }),
    block: (other) => call<void>(sb, "friend_block", { other }),
    resetCode: () => call<string>(sb, "friend_code_reset"),
    list: () => call<FriendEntry[]>(sb, "friend_list").then((r) => r ?? []),
    feed: (desde) => call<FeedItem[]>(sb, "friend_feed", { desde }).then((r) => (r ?? []).map((x) => ({ ...x, volumen: num(x.volumen) }))),
    ranking: (desde, hasta) =>
      call<RankingRow[]>(sb, "friend_ranking", { desde, hasta }).then((r) => (r ?? []).map((x) => ({ ...x, volumen: num(x.volumen) }))),
    react: (aid) => call<boolean>(sb, "react_toggle", { aid }),
    sendRoutine: (toUser, name, payload) => call<void>(sb, "routine_send", { to_user: toUser, routine_name: name, payload }),
    inbox: () => call<InboxItem[]>(sb, "routine_inbox").then((r) => r ?? []),
    dismissRoutine: (sid) => call<void>(sb, "routine_dismiss", { sid }),
    async setPrivacy(patch) {
      const { error } = await sb.from("profiles").update(patch).eq("id", userId);
      if (error) throw new Error(error.message);
    },
    async avatarUrls(paths) {
      const unique = [...new Set(paths.filter(Boolean))];
      const out = new Map<string, string>();
      if (!unique.length) return out;
      const { data } = await sb.storage.from("avatars").createSignedUrls(unique, 3600);
      for (const d of data ?? []) if (d.path && d.signedUrl) out.set(d.path, d.signedUrl);
      return out;
    },
  };
}

/** "abcd-1234 ef" → "ABCD1234EF" */
export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 10);
}

/** Muestra el código en dos bloques para leerlo mejor: "ABCDE 12345". */
export function prettyCode(code: string): string {
  return code.length === 10 ? `${code.slice(0, 5)} ${code.slice(5)}` : code;
}

/** Enlace para invitar: abre la app en Amigos con el código ya puesto. */
export function inviteLink(origin: string, code: string): string {
  return `${origin}/friends?code=${encodeURIComponent(code)}`;
}
