"use client";

import { useEffect } from "react";
import { BUILD_ID } from "@/lib/env";

/** Registra el service worker (solo en producción) y pide precalentar las pantallas principales. */
export function ServiceWorker({ warm }: { warm?: boolean }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    let cancelled = false;
    (async () => {
      try {
        const reg = await navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(BUILD_ID)}`, { scope: "/", updateViaCache: "none" });
        if (warm) {
          const ready = await navigator.serviceWorker.ready;
          const send = () => (ready.active ?? reg.active)?.postMessage({ type: "WARM" });
          if (!cancelled) setTimeout(send, 2500);
        }
        // Pide persistencia para que iOS/Android no vacíen IndexedDB con facilidad.
        void navigator.storage?.persist?.();
      } catch {
        /* sin SW la app sigue funcionando online */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [warm]);
  return null;
}
