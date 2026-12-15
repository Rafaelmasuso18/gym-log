import type { GymDB } from "./db.ts";
import { isAuthError, pendingCount, syncOnce, type Remote } from "./sync.ts";
import { SYNC_TABLES } from "./types.ts";

export type SyncStatus = "idle" | "syncing" | "offline" | "error";

export interface SyncState {
  status: SyncStatus;
  pending: number;
  lastSyncAt: string | null;
  error: string | null;
}

const PUSH_DEBOUNCE_MS = 1200;
const POLL_MS = 60_000;

/**
 * Orquesta la sincronización: sube enseguida tras cada cambio (iOS puede vaciar IndexedDB si la
 * app queda mucho tiempo sin usarse, así que se sincroniza pronto), al recuperar conexión, al volver
 * a la app y cada minuto mientras está visible.
 */
export class SyncManager {
  private state: SyncState = { status: "idle", pending: 0, lastSyncAt: null, error: null };
  private listeners = new Set<(s: SyncState) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private again = false;
  private stopped = false;
  private offHooks: (() => void)[] = [];

  constructor(
    private db: GymDB,
    private remote: Remote,
    private userId: string,
    private refreshSession?: () => Promise<void>,
    /** Se ejecuta antes de sincronizar si cambiaron sesiones o series (p. ej. regenerar `activity`). */
    private beforeSync?: () => Promise<void>,
  ) {}

  private derivedStale = true;

  getState = (): SyncState => this.state;

  subscribe = (fn: (s: SyncState) => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l(this.state));
  }

  start(): void {
    this.stopped = false;
    const schedule = () => this.schedule();
    for (const t of SYNC_TABLES) {
      const table = this.db.table(t);
      const marks = t === "sessions" || t === "sets";
      const onChange = () => {
        if (marks) this.derivedStale = true;
        schedule();
      };
      table.hook("creating", onChange);
      table.hook("updating", onChange);
      this.offHooks.push(() => {
        table.hook("creating").unsubscribe(onChange);
        table.hook("updating").unsubscribe(onChange);
      });
    }
    const profileChange = () => schedule();
    this.db.profile.hook("updating", profileChange);
    this.offHooks.push(() => this.db.profile.hook("updating").unsubscribe(profileChange));

    if (typeof window !== "undefined") {
      const onOnline = () => this.trigger();
      const onVisible = () => {
        if (document.visibilityState === "visible") this.trigger();
      };
      const onHide = () => {
        if (document.visibilityState === "hidden") this.trigger();
      };
      window.addEventListener("online", onOnline);
      document.addEventListener("visibilitychange", onVisible);
      document.addEventListener("visibilitychange", onHide);
      window.addEventListener("pagehide", onHide);
      this.offHooks.push(() => {
        window.removeEventListener("online", onOnline);
        document.removeEventListener("visibilitychange", onVisible);
        document.removeEventListener("visibilitychange", onHide);
        window.removeEventListener("pagehide", onHide);
      });
    }
    this.poll = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") void this.trigger();
    }, POLL_MS);
    void this.trigger();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.poll) clearInterval(this.poll);
    this.offHooks.forEach((f) => f());
    this.offHooks = [];
    this.listeners.clear();
  }

  private schedule(): void {
    if (this.stopped) return;
    void this.refreshPending();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.trigger(), PUSH_DEBOUNCE_MS);
  }

  private async refreshPending() {
    try {
      this.set({ pending: await pendingCount(this.db) });
    } catch {
      /* base cerrada */
    }
  }

  async trigger(): Promise<void> {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.set({ status: "offline", pending: await pendingCount(this.db).catch(() => 0) });
      return;
    }
    this.running = true;
    this.set({ status: "syncing" });
    try {
      if (this.beforeSync && this.derivedStale) {
        this.derivedStale = false;
        await this.beforeSync().catch(() => {
          this.derivedStale = true;
        });
      }
      let res = await syncOnce(this.db, this.remote, this.userId);
      if (res.error && isAuthError(res.error) && this.refreshSession) {
        await this.refreshSession();
        res = await syncOnce(this.db, this.remote, this.userId);
      }
      const pending = await pendingCount(this.db);
      if (res.error) {
        const offline = /fetch|network|offline/i.test(res.error.message);
        this.set({ status: offline ? "offline" : "error", error: res.error.message, pending });
      } else {
        this.set({ status: "idle", error: null, pending, lastSyncAt: new Date().toISOString() });
      }
    } catch (e) {
      this.set({ status: "error", error: (e as Error).message });
    } finally {
      this.running = false;
      if (this.again && !this.stopped) {
        this.again = false;
        void this.trigger();
      }
    }
  }
}
