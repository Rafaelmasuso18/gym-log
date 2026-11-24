import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createUserClient, supabaseConfigured } from "../supabase/server.ts";
import { clientIp, rateLimit } from "./rateLimit.ts";

export interface AuthedContext {
  supabase: SupabaseClient;
  user: User;
}

export function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** Aplica el límite de peticiones. Devuelve una respuesta 429 si se supera. */
export function limited(req: Request, bucket: string, limit: number, windowMs: number, userId?: string): NextResponse | null {
  const r = rateLimit(`${bucket}:${userId ?? clientIp(req.headers)}`, limit, windowMs);
  if (r.ok) return null;
  return json({ error: "rate_limited" }, 429, { "Retry-After": String(r.retryAfterSec) });
}

/** Exige sesión válida (se valida con el servidor de Auth, no solo con la cookie). */
export async function requireUser(): Promise<AuthedContext | NextResponse> {
  if (!supabaseConfigured()) return json({ error: "not_configured" }, 503);
  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return json({ error: "unauthorized" }, 401);
  return { supabase, user: data.user };
}

export function isResponse(x: AuthedContext | NextResponse): x is NextResponse {
  return x instanceof NextResponse;
}

/** Comprueba el origen en peticiones que modifican datos (defensa extra contra CSRF). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // llamadas no-navegador (scripts); las cookies SameSite=Lax ya protegen
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}
