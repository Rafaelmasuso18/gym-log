/**
 * Foto de perfil en el cliente: cualquier imagen que el navegador sepa abrir (JPEG, PNG, WebP, AVIF,
 * GIF, BMP, HEIC en Safari…) y, si no puede, HEIC/HEIF → JPEG con heic2any. Recorte cuadrado,
 * reescalado a 512×512 y WebP (~0,8); si el navegador no sabe generar WebP, JPEG.
 * Al volver a dibujar en un canvas se eliminan los metadatos EXIF (ubicación, cámara…).
 */
export const AVATAR_SIZE = 512;
export const AVATAR_MAX_BYTES = 500 * 1024;

/** Lo que ofrece el selector de archivos: todas las imágenes, más extensiones que algunos sistemas no etiquetan. */
export const AVATAR_ACCEPT = "image/*,.heic,.heif,.avif,.webp,.jpg,.jpeg,.png,.gif,.bmp,.tif,.tiff,.jfif";

export function isHeic(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** Abre la imagen: primero con el navegador (Safari ya abre HEIC); si falla y es HEIC, la convierte. */
export async function openImage(file: File): Promise<HTMLImageElement> {
  try {
    return await loadImage(file);
  } catch (e) {
    if (!isHeic(file)) throw e;
  }
  const { default: heic2any } = await import("heic2any");
  const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
  return loadImage(Array.isArray(out) ? out[0] : out);
}

export function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
      else {
        URL.revokeObjectURL(url);
        reject(new Error("image_load_failed"));
      }
    };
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
  // Fondo blanco: PNG/GIF con transparencia no quedan negros al pasar a JPEG.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  let type = "image/webp";
  for (const q of [0.8, 0.7, 0.55, 0.4]) {
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, type, q));
    if (!blob) break;
    if (blob.type !== type) {
      // El navegador no genera WebP (devuelve PNG): pasamos a JPEG.
      if (type === "image/jpeg") break;
      type = "image/jpeg";
      const jpg: Blob | null = await new Promise((r) => canvas.toBlob(r, type, q));
      if (!jpg || jpg.type !== type) break;
      if (jpg.size <= AVATAR_MAX_BYTES) return jpg;
      continue;
    }
    if (blob.size <= AVATAR_MAX_BYTES) return blob;
  }
  throw new Error("too_large");
}
