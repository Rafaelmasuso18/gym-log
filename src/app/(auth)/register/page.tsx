"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Logo } from "@/components/Logo";
import { LANG_TOUCHED_KEY } from "@/components/AppProvider";
import { registerSchema } from "@/lib/schemas";
import { getSupabase } from "@/lib/supabase/browser";
import { useLocale } from "@/i18n/provider";

export default function RegisterPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const { locale } = useLocale();
  const [form, setForm] = useState({ nombre: "", email: "", password: "", invite: "", consent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = registerSchema.safeParse({ ...form, idioma: locale });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = String(issue.path[0]);
        errs[k] = k === "password" ? t("errors.passwordShort") : k === "consent" ? t("errors.consentRequired") : k === "email" ? t("errors.emailInvalid") : t("errors.required");
      }
      setErrors(errs);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      const body = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean; session?: boolean };
      if (!res.ok) {
        const map: Record<string, string> = {
          invalid_invite: t("errors.invalidInvite"),
          email_taken: t("errors.emailTaken"),
          weak_password: t("errors.passwordShort"),
          rate_limited: t("errors.rateLimited"),
        };
        setFormError(map[body.error ?? ""] ?? t("errors.generic"));
        return;
      }
      if (!body.session) {
        const { error } = await getSupabase().auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
        if (error) {
          router.replace("/login");
          return;
        }
      }
      try {
        sessionStorage.setItem(LANG_TOUCHED_KEY, "1");
      } catch {
        /* ignorar */
      }
      router.replace("/onboarding");
    } catch {
      setFormError(t("errors.network"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-col items-center text-center">
        <Logo size={64} />
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight">{t("registerTitle")}</h1>
        <p className="mt-1.5 text-muted">{t("registerSubtitle")}</p>
      </div>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input label={t("name")} autoComplete="name" value={form.nombre} onChange={(e) => set("nombre")(e.target.value)} error={errors.nombre} required />
        <Input label={t("email")} type="email" autoComplete="email" inputMode="email" value={form.email} onChange={(e) => set("email")(e.target.value)} error={errors.email} required />
        <Input label={t("passwordNew")} type="password" autoComplete="new-password" value={form.password} onChange={(e) => set("password")(e.target.value)} hint={t("passwordHint")} error={errors.password} required />
        <Input label={t("inviteCode")} autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={form.invite} onChange={(e) => set("invite")(e.target.value)} hint={t("inviteHint")} error={errors.invite} required className="font-mono uppercase tracking-widest" />
        <label className="flex items-start gap-3 rounded-2xl bg-surface-2 p-3.5 text-sm">
          <input type="checkbox" checked={form.consent} onChange={(e) => set("consent")(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" />
          <span>
            {t("consentPre")}{" "}
            <Link href="/privacy" className="font-bold text-accent-ink underline underline-offset-2" target="_blank">
              {t("privacy")}
            </Link>
            . {t("consentPhoto")}
          </span>
        </label>
        {errors.consent && (
          <p role="alert" className="text-sm font-medium text-danger">
            {errors.consent}
          </p>
        )}
        {formError && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {formError}
          </p>
        )}
        <Button type="submit" size="lg" full disabled={busy}>
          {busy ? t("creating") : t("createAccount")}
        </Button>
      </form>
      <p className="mt-6 text-center text-muted">
        {t("haveAccount")}{" "}
        <Link href="/login" className="font-bold text-accent-ink underline underline-offset-4">
          {t("signIn")}
        </Link>
      </p>
      <div className="mt-6">
        <LanguagePicker label={t("language")} />
      </div>
    </>
  );
}
