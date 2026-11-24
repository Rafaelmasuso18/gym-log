import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { json, limited, sameOrigin } from "@/lib/server/auth";
import { registerSchema } from "@/lib/schemas";
import { createAdminClient, supabaseConfigured } from "@/lib/supabase/server";

/**
 * Registro con código de invitación.
 * 1) Zod + límite de peticiones por IP. 2) Comprobación previa de la invitación (mensaje claro).
 * 3) signUp: el trigger de la base de datos vuelve a validar y consume el código (autoridad final).
 */
export async function POST(req: Request) {
  if (!supabaseConfigured()) return json({ error: "not_configured" }, 503);
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const rl = limited(req, "register", 8, 60 * 60 * 1000);
  if (rl) return rl;

  const parsed = registerSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => String(i.path[0] ?? ""));
    return json({ error: "invalid_input", fields }, 400);
  }
  const { email, password, nombre, invite, idioma } = parsed.data;

  try {
    const admin = createAdminClient();
    const { data: valid } = await admin.rpc("invite_is_valid", { p_code: invite });
    if (valid !== true) return json({ error: "invalid_invite" }, 400);
  } catch {
    // Sin service_role configurada: se confía solo en el trigger de la base de datos.
  }

  const store = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        for (const { name, value, options } of list) store.set(name, value, options);
      },
    },
  });
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { invite, nombre, idioma, consent_at: new Date().toISOString() } },
  });
  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("already") || msg.includes("registered")) return json({ error: "email_taken" }, 409);
    if (msg.includes("password")) return json({ error: "weak_password" }, 400);
    if (msg.includes("database error")) return json({ error: "invalid_invite" }, 400);
    return json({ error: "signup_failed" }, 400);
  }
  return json({ ok: true, session: !!data.session });
}

