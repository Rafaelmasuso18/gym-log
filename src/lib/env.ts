/**
 * Variables de entorno públicas (se incrustan en el cliente al compilar).
 * Si no hay Supabase configurado (o NEXT_PUBLIC_DEMO=1) la app funciona en MODO DEMO:
 * todo queda en este dispositivo (IndexedDB), sin cuentas ni sincronización.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const IS_DEMO = process.env.NEXT_PUBLIC_DEMO === "1" || !SUPABASE_URL || !SUPABASE_ANON_KEY;
export const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
