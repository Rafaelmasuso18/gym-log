import { NextResponse, type NextRequest } from "next/server";

/**
 * Rutas protegidas: sin cookie de sesión de Supabase se redirige a /login.
 * Es una barrera de experiencia; la seguridad real de los datos es RLS en la base de datos.
 * (No consulta a Supabase en cada navegación: así la app abre rápido y funciona con mala cobertura.)
 */
const PROTECTED = ["/today", "/routine", "/history", "/progress", "/friends", "/settings", "/admin", "/onboarding", "/body"];
const AUTH_PAGES = ["/login", "/register"];

const DEMO = process.env.NEXT_PUBLIC_DEMO === "1" || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function hasSession(req: NextRequest): boolean {
  return req.cookies.getAll().some((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name) && c.value.length > 10);
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/") {
    return NextResponse.redirect(new URL("/today", req.url));
  }
  if (DEMO) {
    if (AUTH_PAGES.some((p) => pathname === p)) return NextResponse.redirect(new URL("/today", req.url));
    return NextResponse.next();
  }
  const logged = hasSession(req);
  if (!logged && PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const url = new URL("/login", req.url);
    return NextResponse.redirect(url);
  }
  if (logged && AUTH_PAGES.some((p) => pathname === p)) {
    return NextResponse.redirect(new URL("/today", req.url));
  }
  return NextResponse.next();
}

// Lista explícita (no un patrón "todo menos…"): los patrones con "\." pierden la barra al compilarse y
// acababan excluyendo TODAS las rutas del proxy.
export const config = {
  matcher: ["/", "/login", "/register", "/today/:path*", "/routine/:path*", "/history/:path*", "/progress/:path*", "/friends/:path*", "/settings/:path*", "/admin/:path*", "/onboarding/:path*", "/body/:path*"],
};
