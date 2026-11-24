// Genera los PNG de la PWA a partir de public/icons/icon.svg. Uso: node scripts/gen-icons.ts
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../public/icons/", import.meta.url));
const svg = readFileSync(dir + "icon.svg");

const sizes: [string, number, boolean][] = [
  ["icon-192.png", 192, false],
  ["icon-512.png", 512, false],
  ["apple-touch-icon.png", 180, true], // iOS aplica sus propias esquinas: fondo a sangre
  ["icon-maskable-512.png", 512, true],
];

for (const [name, size, bleed] of sizes) {
  if (!bleed) {
    await sharp(svg).resize(size, size).png().toFile(dir + name);
  } else {
    // Fondo a sangre + glifo reducido al 70% (zona segura de los iconos "maskable")
    const inner = Math.round(size * 0.72);
    const glyph = await sharp(svg).resize(inner, inner).png().toBuffer();
    await sharp({ create: { width: size, height: size, channels: 4, background: "#5b4de0" } })
      .composite([{ input: glyph, gravity: "center" }])
      .png()
      .toFile(dir + name);
  }
  console.log("ok", name);
}
