export const AVATAR_MAX_BYTES = 500 * 1024;

/** Formatos que guardamos: el cliente siempre re-codifica a WebP, o a JPEG si el navegador no sabe WebP. */
export type AvatarMime = "image/webp" | "image/jpeg";

export type AvatarValidation =
  | { ok: true; mime: AvatarMime }
  | { ok: false; reason: "empty" | "too_large" | "bad_type" | "mime_mismatch" };

/** ¿Los bytes son realmente un WebP? (cabecera RIFF....WEBP). No nos fiamos del tipo declarado. */
export function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const s = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return s(0, 4) === "RIFF" && s(8, 12) === "WEBP";
}

/** ¿Los bytes son realmente un JPEG? (empieza por FF D8 FF). */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function validateAvatar(bytes: Uint8Array, declaredType: string): AvatarValidation {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes.length > AVATAR_MAX_BYTES) return { ok: false, reason: "too_large" };
  const mime: AvatarMime | null = isWebp(bytes) ? "image/webp" : isJpeg(bytes) ? "image/jpeg" : null;
  if (!mime) return { ok: false, reason: "bad_type" };
  if (declaredType !== mime) return { ok: false, reason: "mime_mismatch" };
  return { ok: true, mime };
}
