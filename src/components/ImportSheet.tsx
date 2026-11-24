"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useApp } from "./AppProvider";
import { Button, Sheet, useToast } from "./ui";
import { useLocale } from "@/i18n/provider";
import { commitImport, previewImport, type ImportPreview } from "@/lib/data/importer";
import { parseCsv, parseImport, type ParsedImport } from "@/lib/import";
import { formatDate } from "@/lib/domain/dates";

/** Importar entrenos desde un CSV (Excel → Guardar como CSV). Muestra una vista previa antes de escribir. */
export function ImportSheet({ file, onClose }: { file: File | null; onClose: () => void }) {
  const t = useTranslations("import");
  const { db, userId } = useApp();
  const { locale, tag } = useLocale();
  const toast = useToast();
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setParsed(null);
    setPreview(null);
    setError(null);
    if (!file) return;
    (async () => {
      try {
        if (file.size > 5 * 1024 * 1024) throw new Error("big");
        const p = parseImport(parseCsv(await file.text()), userId);
        setParsed(p);
        if (!p.missing.length && p.sessions.length) setPreview(await previewImport(db, p));
      } catch {
        setError("read");
      }
    })();
  }, [file, db, userId]);

  async function go() {
    if (!parsed) return;
    setBusy(true);
    const r = await commitImport(db, userId, parsed, locale);
    setBusy(false);
    toast(t("done", { sessions: r.sessions, sets: r.sets }));
    onClose();
  }

  const noRows = parsed && !parsed.missing.length && parsed.sessions.length === 0;
  return (
    <Sheet
      open={!!file}
      onClose={onClose}
      title={t("title")}
      footer={
        <Button size="lg" full disabled={!preview || busy} onClick={go}>
          {busy ? t("importing") : t("confirm")}
        </Button>
      }
    >
      <div className="space-y-3 pb-3">
        {!parsed && !error && <p className="text-muted">{t("reading")}</p>}
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger">{t("readError")}</p>}
        {parsed && parsed.missing.length > 0 && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {t("missing", { cols: parsed.missing.join(", ") })}
          </p>
        )}
        {noRows && <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2 text-sm font-medium text-warn-ink">{t("noRows")}</p>}
        {preview && (
          <>
            <ul className="space-y-1.5 rounded-2xl bg-surface-2 p-4 text-[0.95rem]">
              <li>{t("sessions", { count: preview.sessions })}</li>
              <li>{t("sets", { count: preview.sets })}</li>
              {preview.from && preview.to && (
                <li>{t("range", { from: formatDate(preview.from, tag, { dateStyle: "medium" }), to: formatDate(preview.to, tag, { dateStyle: "medium" }) })}</li>
              )}
              <li>{t("matched", { count: preview.exercisesMatched })}</li>
              {preview.exercisesNew.length > 0 && <li>{t("created", { count: preview.exercisesNew.length, names: preview.exercisesNew.slice(0, 6).join(", ") })}</li>}
            </ul>
            {parsed && parsed.skipped.length > 0 && <p className="text-sm text-muted">{t("skipped", { count: parsed.skipped.length })}</p>}
            <p className="text-sm text-muted">{t("safe")}</p>
          </>
        )}
        <p className="text-xs text-muted">{t("format")}</p>
      </div>
    </Sheet>
  );
}
