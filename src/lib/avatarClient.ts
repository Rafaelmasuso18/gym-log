/**
 * Foto de perfil en el cliente: HEIC → JPEG, recorte cuadrado, reescalado a 512×512 y WebP (~0,8).
 * Al volver a dibujar en un canvas se eliminan los metadatos EXIF (ubicación, cámara…).
 */
export const AVATAR_SIZE = 512;
export const AVATAR_MAX_BYTES = 500 * 1024;

export function isHeic(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

export async function normalizeImage(file: File): Promise<Blob> {
  if (!isHeic(file)) return file;
  const { default: heic2any } = await import("heic2any");
  const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
  return Array.isArray(out) ? out[0] : out;
}

export function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image_load_failed"));
    };
    img.src = url;
  });
}

export interface Crop {
  /** 1 = la imagen cubre justo el cuadrado; >1 acerca */
  zoom: number;
  /** desplazamiento en unidades del cuadrado visible (−0,5…0,5 aprox.) */
  ox: number;
  oy: number;
}

/** Rectángulo de origen (en píxeles de la imagen) para un recorte cuadrado con zoom y desplazamiento. */
export function cropRect(w: number, h: number, crop: Crop): { sx: number; sy: number; size: number } {
  const base = Math.min(w, h);
  const size = base / Math.max(1, crop.zoom);
  const maxX = (w - size) / 2;
  const maxY = (h - size) / 2;
  const cx = w / 2 - Math.max(-1, Math.min(1, crop.ox)) * maxX;
  const cy = h / 2 - Math.max(-1, Math.min(1, crop.oy)) * maxY;
  return { sx: Math.max(0, Math.min(w - size, cx - size / 2)), sy: Math.max(0, Math.min(h - size, cy - size / 2)), size };
}

export async function renderAvatar(img: HTMLImageElement, crop: Crop): Promise<Blob> {
  const { sx, sy, size } = cropRect(img.naturalWidth, img.naturalHeight, crop);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  for (const q of [0.8, 0.7, 0.55, 0.4]) {
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/webp", q));
    if (!blob) break;
    if (blob.type !== "image/webp") throw new Error("webp_unsupported");
    if (blob.size <= AVATAR_MAX_BYTES) return blob;
  }
  throw new Error("too_large");
}
