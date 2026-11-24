import { createAdminClient } from "@/lib/supabase/server";
import { isResponse, json, limited, requireUser, sameOrigin } from "@/lib/server/auth";
import { uuidParam } from "@/lib/schemas";

/** El administrador elimina a un usuario (y su foto). No puede borrarse a sí mismo ni a otros administradores. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const ctx = await requireUser();
  if (isResponse(ctx)) return ctx;
  const rl = limited(req, "admin-users", 20, 10 * 60 * 1000, ctx.user.id);
  if (rl) return rl;

  const { id } = await params;
  if (!uuidParam.safeParse(id).success) return json({ error: "invalid_input" }, 400);
  if (id === ctx.user.id) return json({ error: "cannot_delete_self" }, 400);

  // La comprobación de rol se hace con la sesión del propio usuario (RLS), no con la service_role.
  const { data: me } = await ctx.supabase.from("profiles").select("rol").eq("id", ctx.user.id).single();
  if (me?.rol !== "admin") return json({ error: "forbidden" }, 403);

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return json({ error: "not_configured" }, 503);
  }
  const { data: target } = await admin.from("profiles").select("rol").eq("id", id).maybeSingle();
  if (!target) return json({ error: "not_found" }, 404);
  if (target.rol === "admin") return json({ error: "cannot_delete_admin" }, 400);

  await admin.storage.from("avatars").remove([`${id}/avatar.webp`]);
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) return json({ error: "delete_failed" }, 500);
  return json({ ok: true });
}
