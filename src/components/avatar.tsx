"use client";

import { Camera } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useApp } from "./AppProvider";
import { Avatar, Button, Sheet, useToast } from "./ui";
import { AVATAR_SIZE, cropRect, isHeic, loadImage, normalizeImage, renderAvatar, type Crop } from "@/lib/avatarClient";
import { getSupabase } from "@/lib/supabase/browser";

/** URL local (blob) de la foto: se guarda en IndexedDB para verla sin conexión. */
export function useAvatarSrc(): string | null {
  const { db, profile, demo } = useApp();
  const [src, setSrc] = useState<string | null>(null);
  const path = profile?.avatar_path ?? null;
  const stamp = profile?.updated_at ?? "";

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    (async () => {
      const cached = await db.blobs.get("avatar");
      if (!path) {
        if (!cancelled) setSrc(null);
        return;
      }
      if (cached && !cancelled) {
        url = URL.createObjectURL(new Blob([cached.data], { type: cached.type }));
        setSrc(url);
      }
      const stale = !cached || cached.updated_at < stamp;
      if (!stale || demo || !navigator.onLine) return;
      try {
        const sb = getSupabase();
        const signed = await sb.storage.from("avatars").createSignedUrl(path, 300);
        if (!signed.data?.signedUrl) return;
        const res = await fetch(signed.data.signedUrl);
        if (!res.ok) return;
        const blob = await res.blob();
        await db.blobs.put({ key: "avatar", data: await blob.arrayBuffer(), type: blob.type || "image/webp", updated_at: stamp || new Date().toISOString() });
        if (cancelled) return;
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(blob);
        setSrc(url);
      } catch {
        /* sin conexión: se queda la copia local */
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [db, path, stamp, demo]);

  return src;
}

export function AvatarButton({ onFile }: { onFile: (f: File) => void }) {
  const t = useTranslations("settings");
  const { profile } = useApp();
  const src = useAvatarSrc();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" onClick={() => input.current?.click()} aria-label={t("changePhoto")} className="group relative shrink-0 rounded-full active:scale-95">
        <Avatar name={profile?.nombre ?? ""} src={src} size={76} />
        <span className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border-2 border-surface bg-accent text-white">
          <Camera size={15} />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        data-testid="avatar-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </>
  );
}

const PREVIEW = 260;

export function AvatarEditor({ file, onClose }: { file: File | null; onClose: () => void }) {
  const t = useTranslations("settings");
  const { db, profile, sync, demo } = useApp();
  const toast = useToast();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  });
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, ox: 0, oy: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    setImg(null);
    setError(null);
    setCrop({ zoom: 1, ox: 0, oy: 0 });
    if (!file) return;
    let url: string | null = null;
    (async () => {
      try {
        const blob = await normalizeImage(file);
        const el = await loadImage(blob);
        url = el.src;
        setImg(el);
      } catch {
        setError(isHeic(file) ? tRef.current("photoHeicError") : tRef.current("photoError"));
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);

  async function save() {
    if (!img) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await renderAvatar(img, crop);
      if (demo) {
        await db.blobs.put({ key: "avatar", data: await blob.arrayBuffer(), type: blob.type, updated_at: new Date().toISOString() });
        await db.profile.update(profile!.id, { avatar_path: "local", updated_at: new Date().toISOString() });
        onClose();
        return;
      }
      await sync?.trigger(); // que no quede nada pendiente del perfil antes de que el servidor lo toque
      const body = new FormData();
      body.append("file", new File([blob], "avatar.webp", { type: "image/webp" }));
      const res = await fetch("/api/avatar", { method: "POST", body });
      const out = (await res.json().catch(() => ({}))) as { error?: string; avatar_path?: string; updated_at?: string };
      if (!res.ok) {
        setError(out.error === "too_large" ? t("photoTooLarge") : t("photoUploadError"));
        return;
      }
      await db.blobs.put({ key: "avatar", data: await blob.arrayBuffer(), type: blob.type, updated_at: out.updated_at ?? new Date().toISOString() });
      await db.profile.update(profile!.id, { avatar_path: out.avatar_path, updated_at: out.updated_at, _dirty: 0 });
      toast(t("photoSaved"));
      onClose();
    } catch (e) {
            setError((e as Error).message === "webp_unsupported" ? t("photoWebpError") : navigator.onLine ? t("photoUploadError") : t("photoOffline"));
    } finally {
      setBusy(false);
    }
  }

  // Geometría de la vista previa: coincide con cropRect()
  let style: React.CSSProperties = {};
  if (img) {
    const { sx, sy, size } = cropRect(img.naturalWidth, img.naturalHeight, crop);
    const k = PREVIEW / size;
    style = { width: img.naturalWidth * k, height: img.naturalHeight * k, transform: `translate(${-sx * k}px, ${-sy * k}px)`, maxWidth: "none" };
  }

  return (
    <Sheet
      open={!!file}
      onClose={onClose}
      title={t("photoTitle")}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={save} disabled={!img || busy}>
            {busy ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center gap-4 pb-3">
        <div
          className="relative touch-none overflow-hidden rounded-full bg-surface-2 ring-4 ring-accent-soft"
          style={{ width: PREVIEW, height: PREVIEW }}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, ox: crop.ox, oy: crop.oy };
          }}
          onPointerMove={(e) => {
            if (!drag.current || !img) return;
            const { size } = cropRect(img.naturalWidth, img.naturalHeight, crop);
            const k = PREVIEW / size;
            const maxX = (img.naturalWidth - size) / 2 || 1;
            const maxY = (img.naturalHeight - size) / 2 || 1;
            const dx = (e.clientX - drag.current.x) / k / maxX;
            const dy = (e.clientY - drag.current.y) / k / maxY;
            setCrop((c) => ({ ...c, ox: Math.max(-1, Math.min(1, drag.current!.ox + dx)), oy: Math.max(-1, Math.min(1, drag.current!.oy + dy)) }));
          }}
          onPointerUp={() => (drag.current = null)}
        >
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={img.src} alt={t("photoPreview")} draggable={false} className="pointer-events-none absolute left-0 top-0 select-none" style={style} />
          ) : (
            <div className="flex size-full items-center justify-center text-sm text-muted">{error ? "" : t("photoLoading")}</div>
          )}
        </div>
        <div className="w-full">
          <label htmlFor="zoom" className="mb-1 block text-sm font-semibold">
            {t("zoom")}
          </label>
          <input id="zoom" type="range" min={1} max={3} step={0.01} value={crop.zoom} onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))} className="h-10 w-full accent-[var(--accent)]" disabled={!img} />
        </div>
        <p className="text-center text-xs text-muted">{t("photoHint", { size: AVATAR_SIZE })}</p>
        {error && (
          <p role="alert" className="w-full rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
