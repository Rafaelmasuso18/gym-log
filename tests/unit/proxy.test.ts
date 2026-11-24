import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("@/proxy");
}
const cloud = { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k", NEXT_PUBLIC_DEMO: "" };
const req = (path: string, cookie?: string) => new NextRequest(`https://app.test${path}`, { headers: cookie ? { cookie } : {} });

describe("proxy: rutas protegidas", () => {
  it("sin sesión redirige a /login desde cualquier pantalla privada", async () => {
    const { proxy } = await load(cloud);
    for (const p of ["/today", "/routine", "/history", "/history/session", "/progress", "/settings", "/admin", "/onboarding"]) {
      const r = proxy(req(p));
      expect(r.status, p).toBe(307);
      expect(r.headers.get("location"), p).toBe("https://app.test/login");
    }
  });
  it("con cookie de sesión deja pasar y saca de /login", async () => {
    const { proxy } = await load(cloud);
    const c = "sb-abc-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0";
    expect(proxy(req("/today", c)).headers.get("location")).toBeNull();
    expect(proxy(req("/login", c)).headers.get("location")).toBe("https://app.test/today");
  });
  it("el matcher cubre TODAS las rutas protegidas (regresión: un patrón mal escapado las excluía)", async () => {
    const { config } = await load(cloud);
    const m = config.matcher as string[];
    for (const p of ["/today", "/routine", "/history", "/progress", "/settings", "/admin", "/onboarding", "/login", "/register", "/"]) {
      expect(m.some((x) => x === p || x.startsWith(`${p}/:`)), p).toBe(true);
    }
  });
  it("en modo demo no exige sesión", async () => {
    const { proxy } = await load({ NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", NEXT_PUBLIC_DEMO: "1" });
    expect(proxy(req("/today")).headers.get("location")).toBeNull();
  });
});
