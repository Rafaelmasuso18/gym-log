export const AVATAR_MAX_BYTES = 500 * 1024;

export type AvatarValidation = { ok: true } | { ok: false; reason: "empty" | "too_large" | "bad_type" | "mime_mismatch" };

/** ¿Los bytes son realmente un WebP? (cabecera RIFF....WEBP). No nos fiamos del tipo declarado. */
export function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const s = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return s(0, 4) === "RIFF" && s(8, 12) === "WEBP";
}

export function validateAvatar(bytes: Uint8Array, declaredType: string): AvatarValidation {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes.length > AVATAR_MAX_BYTES) return { ok: false, reason: "too_large" };
  if (!isWebp(bytes)) return { ok: false, reason: "bad_type" };
  if (declaredType !== "image/webp") return { ok: false, reason: "mime_mismatch" };
  return { ok: true };
}
