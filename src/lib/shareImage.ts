/**
 * Tarjeta del entreno para compartir (WhatsApp, Instagram…). Se dibuja en un <canvas> en el propio
 * dispositivo: no se sube nada a ningún servidor.
 */

export const ACCENT_HEX: Record<string, string> = {
  rose: "#be123c",
  orange: "#c2410c",
  amber: "#b45309",
  emerald: "#047857",
  teal: "#0f766e",
  sky: "#0369a1",
  indigo: "#4338ca",
  violet: "#6d28d9",
  fuchsia: "#a21caf",
};

export interface ShareCard {
  title: string;
  date: string;
  accent: string | null;
  stats: { label: string; value: string }[];
  exercises: { name: string; detail: string; record: boolean }[];
  moreLabel: (n: number) => string;
  brand: string;
}

const W = 1080;
const MAX_ROWS = 8;

/** Alto de la tarjeta: se ajusta al número de ejercicios (sin huecos en blanco). */
export function cardHeight(exercises: number): number {
  const rows = Math.min(exercises, MAX_ROWS);
  const list = 70 + Math.max(1, rows) * 80 + (exercises > MAX_ROWS ? 60 : 0);
  return 545 + list + 120;
}
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif`;

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** Recorta el texto con "…" para que quepa en `max` píxeles. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1);
  return `${s}…`;
}

export function drawShareCard(ctx: CanvasRenderingContext2D, d: ShareCard): void {
  const accent = ACCENT_HEX[d.accent ?? ""] ?? ACCENT_HEX.indigo;
  const H = cardHeight(d.exercises.length);

  // Fondo
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, W, H);

  // Cabecera con el color del día
  ctx.fillStyle = accent;
  rr(ctx, 40, 40, W - 80, 470, 56);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.beginPath();
  ctx.arc(W - 120, 90, 190, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(W - 330, 520, 120, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `600 38px ${FONT}`;
  ctx.fillText(fit(ctx, d.date, W - 200), 100, 140);
  ctx.fillStyle = "#ffffff";
  // El título se reduce hasta caber (y solo si no cabe ni así, se recorta)
  let size = 76;
  ctx.font = `800 ${size}px ${FONT}`;
  while (size > 48 && ctx.measureText(d.title).width > W - 200) ctx.font = `800 ${(size -= 4)}px ${FONT}`;
  ctx.fillText(fit(ctx, d.title, W - 200), 100, 235);

  // Estadísticas
  const n = d.stats.length;
  const gap = 24;
  const bw = (W - 200 - gap * (n - 1)) / n;
  d.stats.forEach((s, i) => {
    const x = 100 + i * (bw + gap);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    rr(ctx, x, 300, bw, 160, 32);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = `700 28px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(s.label.toUpperCase(), x + bw / 2, 352);
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 54px ${FONT}`;
    ctx.fillText(fit(ctx, s.value, bw - 30), x + bw / 2, 425);
    ctx.textAlign = "left";
  });

  // Ejercicios
  const maxRows = MAX_ROWS;
  const rows = d.exercises.slice(0, maxRows);
  let y = 580;
  ctx.fillStyle = "#ffffff";
  rr(ctx, 40, 545, W - 80, H - 545 - 120, 48);
  ctx.fill();
  for (const e of rows) {
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 40px ${FONT}`;
    const detailW = 360;
    ctx.fillText(fit(ctx, `${e.record ? "🏆 " : ""}${e.name}`, W - 200 - detailW), 90, y + 48);
    ctx.fillStyle = "#475569";
    ctx.font = `600 36px ${FONT}`;
    ctx.textAlign = "right";
    ctx.fillText(fit(ctx, e.detail, detailW), W - 90, y + 48);
    ctx.textAlign = "left";
    y += 80;
    if (e !== rows[rows.length - 1]) {
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(90, y - 6, W - 180, 2);
    }
  }
  if (d.exercises.length > maxRows) {
    ctx.fillStyle = "#64748b";
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText(d.moreLabel(d.exercises.length - maxRows), 90, y + 44);
  }

  // Marca
  ctx.fillStyle = accent;
  ctx.font = `800 40px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText(d.brand, W / 2, H - 50);
  ctx.textAlign = "left";
}

export async function renderShareCard(d: ShareCard): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = cardHeight(d.exercises.length);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas no disponible");
  drawShareCard(ctx, d);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/png"));
}
