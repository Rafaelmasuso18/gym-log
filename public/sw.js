/* Service worker de Gym Log.
 * - Archivos versionados de Next (/_next/static): caché primero (son inmutables).
 * - Navegaciones: red primero (4 s) y, si falla, la última copia guardada → la app abre sin conexión.
 * - Iconos/fuentes: stale-while-revalidate.
 * - /api y Supabase: nunca se cachean.
 * La versión llega en la URL de registro (?v=BUILD_ID): cada despliegue instala un SW nuevo y limpia lo viejo. */
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const STATIC = `gym-static-${VERSION}`;
const PAGES = `gym-pages-${VERSION}`;
const KEEP = [STATIC, PAGES, "gym-assets"];
const ROUTES = ["/today", "/routine", "/history", "/progress", "/friends", "/settings"];

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("gym-") && !KEEP.includes(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(request, timeoutMs) {
  const cache = await caches.open(PAGES);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(request, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok && !res.redirected && res.type === "basic") cache.put(request, res.clone());
    return res;
  } catch {
    // ignoreVary: Next responde con "Vary: rsc, …"; la copia guardada vale igual para la navegación.
    const opts = { ignoreSearch: true, ignoreVary: true };
    const hit = (await cache.match(request, opts)) || (await cache.match(new URL(request.url).pathname, opts)) || (await cache.match("/today", opts));
    if (hit) return hit;
    return new Response("<h1>Sin conexión / Offline</h1>", { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
}

async function cacheFirst(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  const net = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit || Response.error());
  return hit || net;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase y demás: sin interceptar
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, 4000));
    return;
  }
  // Peticiones RSC de Next (navegación suave): si fallan, Next hace una navegación completa que sí servimos.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return;
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest)$/.test(url.pathname) || url.pathname.startsWith("/icons/")) {
    event.respondWith(staleWhileRevalidate(request, "gym-assets"));
  }
});

/* Precalentado: tras iniciar sesión la app pide guardar las pantallas principales y sus scripts,
 * para que la primera vez sin conexión también funcione. */
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "WARM") return;
  event.waitUntil(
    (async () => {
      const pages = await caches.open(PAGES);
      const statics = await caches.open(STATIC);
      for (const route of ROUTES) {
        try {
          const res = await fetch(route, { credentials: "same-origin" });
          if (!res.ok || res.redirected) continue;
          await pages.put(route, res.clone());
          const html = await res.text();
          const assets = new Set(html.match(/\/_next\/static\/[^"'\\) ]+/g) || []);
          await Promise.all(
            [...assets].map(async (a) => {
              if (await statics.match(a)) return;
              try {
                const r = await fetch(a);
                if (r.ok) await statics.put(a, r);
              } catch {
                /* ignorar */
              }
            }),
          );
        } catch {
          /* sin red: se reintenta en el próximo arranque */
        }
      }
    })(),
  );
});
