import { getMeta, setMeta, type GymDB } from "./db.ts";
import { SYNC_TABLES, type ProfileRow, type SyncTable } from "./types.ts";

/**
 * Motor de sincronización offline-first.
 *  - Push: filas con `_dirty = 1` → upsert por id (UUID del cliente ⇒ sin duplicados).
 *  - El servidor ignora ediciones más antiguas que la guardada (trigger a_lww): gana la última edición.
 *  - Pull: filas con `synced_at` posterior al cursor (con solape de seguridad). Una fila local con
 *    cambios pendientes más recientes que la remota se conserva.
 */

export type Row = Record<string, unknown> & { id: string; updated_at: string };

export interface Remote {
  upsert(table: SyncTable, rows: Row[]): Promise<{ error: RemoteError | null }>;
  pull(table: SyncTable, since: string | null, limit: number): Promise<{ rows: (Row & { synced_at: string })[]; error: RemoteError | null }>;
  pullProfile(): Promise<{ row: Omit<ProfileRow, "_dirty"> | null; error: RemoteError | null }>;
  pushProfile(patch: Pick<ProfileRow, "nombre" | "idioma" | "tema" | "avatar_path" | "updated_at">): Promise<{ error: RemoteError | null }>;
}

export interface RemoteError {
  message: string;
  code?: string;
  status?: number;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  failed: number;
  error: RemoteError | null;
}

const PAGE = 1000;
const CHUNK = 200;
const OVERLAP_MS = 5000;

const norm = (iso: string | null | undefined): string | null => (iso ? new Date(iso).toISOString() : null);

function toLocal(table: SyncTable, r: Row & { synced_at?: string }): Record<string, unknown> {
  const { synced_at: _s, ...rest } = r;
  void _s;
  const row: Record<string, unknown> = { ...rest };
  row.updated_at = norm(r.updated_at as string);
  row.deleted_at = norm(row.deleted_at as string | null);
  if (row.created_at) row.created_at = norm(row.created_at as string);
  if (table === "sessions") {
    row.inicio = norm(row.inicio as string | null);
    row.fin = norm(row.fin as string | null);
  }
  for (const k of ["peso", "rpe", "objetivo", "inicial", "volumen"]) if (typeof row[k] === "string") row[k] = Number(row[k]);
  row._dirty = 0;
  return row;
}

function toRemote(r: Record<string, unknown>): Row {
  const { _dirty: _d, ...rest } = r;
  void _d;
  return rest as Row;
}

export async function pushAll(db: GymDB, remote: Remote, userId: string): Promise<{ pushed: number; failed: number; error: RemoteError | null }> {
  let pushed = 0;
  let failed = 0;
  let error: RemoteError | null = null;

  for (const table of SYNC_TABLES) {
    // El catálogo global nunca se sube; solo los ejercicios propios.
    const dirty = (await db.table(table).where("_dirty").equals(1).toArray()) as Record<string, unknown>[];
    const rows = table === "exercises" ? dirty.filter((r) => r.owner_id === userId) : dirty;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      let res = await remote.upsert(table, chunk.map(toRemote));
      if (res.error) {
        error = res.error;
        if (isAuthError(res.error)) return { pushed, failed: failed + chunk.length, error };
        // Reintento fila a fila para que una fila inválida no bloquee a las demás.
        for (const r of chunk) {
          res = await remote.upsert(table, [toRemote(r)]);
          if (res.error) failed++;
          else {
            await markCleanMany(db, table, [r]);
            pushed++;
          }
        }
        continue;
      }
      await markCleanMany(db, table, chunk);
      pushed += chunk.length;
    }
  }

  const prof = await db.profile.toCollection().first();
  if (prof?._dirty) {
    const res = await remote.pushProfile({
      nombre: prof.nombre,
      idioma: prof.idioma,
      tema: prof.tema,
      avatar_path: prof.avatar_path,
      updated_at: prof.updated_at,
    });
    if (res.error) {
      error = res.error;
      failed++;
    } else {
      const cur = await db.profile.get(prof.id);
      if (cur && cur.updated_at === prof.updated_at) await db.profile.update(prof.id, { _dirty: 0 });
      pushed++;
    }
  }
  return { pushed, failed, error: failed ? error : null };
}

/** Solo se limpia la marca de las filas que no cambiaron mientras se enviaban (una sola pasada). */
async function markCleanMany(db: GymDB, table: SyncTable, sent: Record<string, unknown>[]): Promise<void> {
  if (!sent.length) return;
  await db.transaction("rw", db.table(table), async () => {
    const wanted = new Map(sent.map((r) => [r.id as string, r.updated_at as string]));
    const dirtyNow = (await db.table(table).where("_dirty").equals(1).toArray()) as Record<string, unknown>[];
    const clean = dirtyNow.filter((c) => wanted.get(c.id as string) === c.updated_at).map((c) => ({ ...c, _dirty: 0 }));
    if (clean.length) await db.table(table).bulkPut(clean);
  });
}

export async function pullAll(db: GymDB, remote: Remote): Promise<{ pulled: number; error: RemoteError | null }> {
  let pulled = 0;
  for (const table of SYNC_TABLES) {
    const key = `cursor:${table}`;
    let cursor = (await getMeta<string>(db, key)) ?? null;
    for (;;) {
      const since = cursor ? new Date(new Date(cursor).getTime() - OVERLAP_MS).toISOString() : null;
      const { rows, error } = await remote.pull(table, since, PAGE);
      if (error) return { pulled, error };
      if (!rows.length) break;
      await db.transaction("rw", db.table(table), async () => {
        // Una lectura de las filas con cambios locales pendientes y una escritura en bloque.
        const dirty = (await db.table(table).where("_dirty").equals(1).toArray()) as Record<string, unknown>[];
        const dirtyById = new Map(dirty.map((d) => [d.id as string, d]));
        const toPut: Record<string, unknown>[] = [];
        for (const r of rows) {
          const incoming = toLocal(table, r);
          const local = dirtyById.get(r.id);
          if (local && (local.updated_at as string) > (incoming.updated_at as string)) continue; // gana lo local
          toPut.push(incoming);
        }
        if (toPut.length) await db.table(table).bulkPut(toPut);
        pulled += toPut.length;
      });
      const last = new Date(rows[rows.length - 1].synced_at).toISOString();
      const advanced = !cursor || last > cursor;
      if (advanced) {
        cursor = last;
        await setMeta(db, key, cursor);
      }
      if (rows.length < PAGE || !advanced) break;
    }
  }
  const { row, error } = await remote.pullProfile();
  if (error) return { pulled, error };
  if (row) {
    const local = await db.profile.get(row.id);
    const incoming: ProfileRow = { ...row, updated_at: norm(row.updated_at)!, _dirty: 0 };
    if (!local || !local._dirty || local.updated_at <= incoming.updated_at) await db.profile.put(incoming);
  }
  return { pulled, error: null };
}

export function isAuthError(e: RemoteError | null): boolean {
  if (!e) return false;
  return e.status === 401 || e.code === "PGRST301" || e.code === "PGRST303" || /jwt/i.test(e.message);
}

export async function syncOnce(db: GymDB, remote: Remote, userId: string): Promise<SyncResult> {
  const push = await pushAll(db, remote, userId);
  if (push.error && isAuthError(push.error)) return { pushed: push.pushed, pulled: 0, failed: push.failed, error: push.error };
  const pull = await pullAll(db, remote);
  return { pushed: push.pushed, pulled: pull.pulled, failed: push.failed, error: pull.error ?? push.error };
}

export async function pendingCount(db: GymDB): Promise<number> {
  let n = 0;
  for (const table of SYNC_TABLES) n += await db.table(table).where("_dirty").equals(1).count();
  n += (await db.profile.toArray()).filter((p) => p._dirty === 1).length;
  return n;
}
