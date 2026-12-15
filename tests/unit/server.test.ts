import { describe, expect, it, beforeEach } from "vitest";
import { AVATAR_MAX_BYTES, isWebp, validateAvatar } from "@/lib/server/avatar";
import { rateLimit, resetRateLimits, clientIp } from "@/lib/server/rateLimit";
import { loginSchema, registerSchema } from "@/lib/schemas";
import { cropRect } from "@/lib/avatarClient";
import { toCsv } from "@/lib/export";

/** Un WebP mínimo válido a nivel de cabecera (RIFF....WEBP). */
function fakeWebp(size = 200): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x45, 0x42, 0x50], 8);
  return b;
}

describe("foto de perfil: validación en servidor", () => {
  it("acepta un WebP válido de tamaño razonable", () => {
    expect(validateAvatar(fakeWebp(40_000), "image/webp")).toEqual({ ok: true, mime: "image/webp" });
  });
  it("rechaza un archivo demasiado grande (>500 KB)", () => {
    expect(validateAvatar(fakeWebp(AVATAR_MAX_BYTES + 1), "image/webp")).toEqual({ ok: false, reason: "too_large" });
    expect(validateAvatar(fakeWebp(AVATAR_MAX_BYTES), "image/webp")).toEqual({ ok: true, mime: "image/webp" });
  });
  it("rechaza un tipo falso: un PNG o un EXE declarado como WebP", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0]);
    expect(validateAvatar(png, "image/webp")).toEqual({ ok: false, reason: "bad_type" });
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff]);
    expect(validateAvatar(exe, "image/webp")).toEqual({ ok: false, reason: "bad_type" });
  });
  it("rechaza un WebP real declarado con otro tipo MIME", () => {
    expect(validateAvatar(fakeWebp(), "image/png")).toEqual({ ok: false, reason: "mime_mismatch" });
  });
  it("acepta también JPEG real, y lo rechaza si se declara como otra cosa", () => {
    const jpg = new Uint8Array(2000);
    jpg.set([0xff, 0xd8, 0xff, 0xe0]);
    expect(validateAvatar(jpg, "image/jpeg")).toEqual({ ok: true, mime: "image/jpeg" });
    expect(validateAvatar(jpg, "image/webp")).toEqual({ ok: false, reason: "mime_mismatch" });
  });
  it("rechaza vacío y cabeceras truncadas", () => {
    expect(validateAvatar(new Uint8Array(0), "image/webp")).toEqual({ ok: false, reason: "empty" });
    expect(isWebp(new Uint8Array([0x52, 0x49, 0x46]))).toBe(false);
  });
});

describe("límite de peticiones", () => {
  beforeEach(() => resetRateLimits());
  it("permite N y bloquea la siguiente con Retry-After", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 60_000, 1000).ok).toBe(true);
    const r = rateLimit("k", 3, 60_000, 2000);
    expect(r.ok).toBe(false);
    expect(r.retryAfterSec).toBe(59);
  });
  it("la ventana se reinicia y las claves son independientes", () => {
    for (let i = 0; i < 4; i++) rateLimit("a", 3, 1000, 0);
    expect(rateLimit("a", 3, 1000, 1500).ok).toBe(true);
    expect(rateLimit("b", 3, 1000, 0).ok).toBe(true);
  });
  it("toma la IP del primer valor de x-forwarded-for", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe("validación con Zod", () => {
  const ok = { email: " Ana@Test.dev ", password: "12345678", nombre: " Ana ", invite: "abc123def456", idioma: "en", consent: true };
  it("normaliza correo, nombre y código", () => {
    const r = registerSchema.parse(ok);
    expect(r).toMatchObject({ email: "ana@test.dev", nombre: "Ana", invite: "ABC123DEF456", idioma: "en" });
  });
  it.each([
    [{ ...ok, password: "1234567" }],
    [{ ...ok, email: "no-es-un-correo" }],
    [{ ...ok, consent: false }],
    [{ ...ok, invite: "x" }],
    [{ ...ok, invite: "abc 123;drop" }],
    [{ ...ok, nombre: "" }],
    [{ ...ok, idioma: "fr" }],
  ])("rechaza entradas inválidas", (input) => {
    expect(registerSchema.safeParse(input).success).toBe(false);
  });
  it("login exige correo y contraseña", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });
});

describe("recorte de la foto", () => {
  it("sin zoom recorta el cuadrado central", () => {
    expect(cropRect(1000, 600, { zoom: 1, ox: 0, oy: 0 })).toEqual({ sx: 200, sy: 0, size: 600 });
  });
  it("con zoom 2 el recorte es la mitad y nunca se sale de la imagen", () => {
    const r = cropRect(1000, 600, { zoom: 2, ox: 5, oy: -5 });
    expect(r.size).toBe(300);
    expect(r.sx).toBeGreaterThanOrEqual(0);
    expect(r.sx + r.size).toBeLessThanOrEqual(1000);
    expect(r.sy + r.size).toBeLessThanOrEqual(600);
  });
});

describe("exportación CSV", () => {
  it("escapa comas, comillas y saltos de línea y añade BOM", () => {
    const csv = toCsv([{ a: 'dice "hola", ok', b: "x\ny", c: 1.5 }], ["a", "b", "c"]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"dice ""hola"", ok"');
    expect(csv).toContain('"x\ny"');
    expect(csv).toContain(",1.5\r\n");
  });
  it("neutraliza fórmulas (=, +, -, @) para que Excel no las ejecute", () => {
    const csv = toCsv([{ n: "=HYPERLINK(\"http://x\")" }, { n: "-5" }], ["n"]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("\r\n-5\r\n"); // los números negativos se respetan
  });
});
