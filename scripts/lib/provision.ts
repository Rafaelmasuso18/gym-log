import type { SupabaseClient } from "@supabase/supabase-js";

/** Crea una cuenta sin invitación: token de un solo uso (solo la service_role puede crearlo) + createUser. */
export async function provisionUser(
  admin: SupabaseClient,
  o: { email: string; password: string; nombre: string; rol: "user" | "admin" },
) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  const t = await admin.from("provision_tokens").insert({ token, rol: o.rol });
  if (t.error) return { data: null, error: t.error };
  const res = await admin.auth.admin.createUser({
    email: o.email,
    password: o.password,
    email_confirm: true,
    user_metadata: { nombre: o.nombre, idioma: "es", provision_token: token },
  });
  await admin.from("provision_tokens").delete().eq("token", token); // por si no se llegó a consumir
  return res;
}
