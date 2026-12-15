import { isResponse, json, limited, requireUser, sameOrigin } from "@/lib/server/auth";
import { AVATAR_MAX_BYTES, validateAvatar } from "@/lib/server/avatar";

const BUCKET = "avatars";

/** Sube/reemplaza la foto de perfil (WebP 512×512 ya recortado en el cliente). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const ctx = await requireUser();
  if (isResponse(ctx)) return ctx;
  const rl = limited(req, "avatar", 10, 10 * 60 * 1000, ctx.user.id);
  if (rl) return rl;

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > AVATAR_MAX_BYTES + 4096) return json({ error: "too_large" }, 413);

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return json({ error: "invalid_input" }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const v = validateAvatar(bytes, file.type);
  if (!v.ok) return json({ error: v.reason }, v.reason === "too_large" ? 413 : 400);

  // El nombre se mantiene (lo exige la política de Storage); el tipo real va en contentType.
  const path = `${ctx.user.id}/avatar.webp`;
  const up = await ctx.supabase.storage.from(BUCKET).upload(path, bytes, {
    upsert: true,
    contentType: v.mime,
    cacheControl: "3600",
  });
  if (up.error) return json({ error: "upload_failed" }, 500);

  // Un solo archivo por usuario: limpia cualquier otro que hubiera en su carpeta.
  const list = await ctx.supabase.storage.from(BUCKET).list(ctx.user.id);
  const extra = (list.data ?? []).filter((f) => f.name !== "avatar.webp").map((f) => `${ctx.user.id}/${f.name}`);
  if (extra.length) await ctx.supabase.storage.from(BUCKET).remove(extra);

  const now = new Date().toISOString();
  const { error } = await ctx.supabase.from("profiles").update({ avatar_path: path, updated_at: now }).eq("id", ctx.user.id);
  if (error) return json({ error: "profile_update_failed" }, 500);
  return json({ ok: true, avatar_path: path, updated_at: now });
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const ctx = await requireUser();
  if (isResponse(ctx)) return ctx;
  const rl = limited(req, "avatar", 10, 10 * 60 * 1000, ctx.user.id);
  if (rl) return rl;
  await ctx.supabase.storage.from(BUCKET).remove([`${ctx.user.id}/avatar.webp`]);
  const now = new Date().toISOString();
  await ctx.supabase.from("profiles").update({ avatar_path: null, updated_at: now }).eq("id", ctx.user.id);
  return json({ ok: true, updated_at: now });
}
