import { createAdminClient } from "@/lib/supabase/server";
import { isResponse, json, limited, requireUser, sameOrigin } from "@/lib/server/auth";
import { z } from "zod";

const bodySchema = z.object({ confirm: z.literal("DELETE") });

/** Borra la cuenta del usuario: foto de perfil, todos sus datos (en cascada) y el usuario de Auth. */
export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const ctx = await requireUser();
  if (isResponse(ctx)) return ctx;
  const rl = limited(req, "account-delete", 3, 60 * 60 * 1000, ctx.user.id);
  if (rl) return rl;
  if (!bodySchema.safeParse(await req.json().catch(() => null)).success) return json({ error: "invalid_input" }, 400);

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return json({ error: "not_configured" }, 503);
  }
  await admin.storage.from("avatars").remove([`${ctx.user.id}/avatar.webp`]);
  const { error } = await admin.auth.admin.deleteUser(ctx.user.id);
  if (error) return json({ error: "delete_failed" }, 500);
  return json({ ok: true });
}
