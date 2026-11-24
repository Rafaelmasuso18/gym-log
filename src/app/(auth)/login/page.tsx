"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Input } from "@/components/ui";
import { LanguagePicker } from "@/components/LanguagePicker";
import { Logo } from "@/components/Logo";
import { LANG_TOUCHED_KEY } from "@/components/AppProvider";
import { loginSchema } from "@/lib/schemas";
import { getSupabase } from "@/lib/supabase/browser";
import { IS_DEMO } from "@/lib/env";

export default function LoginPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = loginSchema.safeParse({ email: email.trim(), password });
    if (!parsed.success) return setError(t("errors.invalidCredentials"));
    setBusy(true);
    const { error } = await getSupabase().auth.signInWithPassword({ email: parsed.data.email, password });
    setBusy(false);
    if (error) {
      setError(/fetch|network/i.test(error.message) ? t("errors.network") : t("errors.invalidCredentials"));
      return;
    }
    router.replace("/today");
  }

  if (IS_DEMO) return <p className="text-center text-muted">Demo</p>;

  return (
    <>
      <div className="mb-8 flex flex-col items-center text-center">
        <Logo size={72} />
        <h1 className="mt-5 text-3xl font-extrabold tracking-tight">{t("loginTitle")}</h1>
        <p className="mt-1.5 text-muted">{t("loginSubtitle")}</p>
      </div>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input label={t("email")} type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Input label={t("password")} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" full disabled={busy}>
          {busy ? t("signingIn") : t("signIn")}
        </Button>
      </form>
      <p className="mt-6 text-center text-muted">
        {t("noAccount")}{" "}
        <Link href="/register" className="font-bold text-accent-ink underline underline-offset-4">
          {t("registerLink")}
        </Link>
      </p>
      <div className="mt-8">
        <LanguagePicker label={t("language")} onPick={() => sessionStorage.setItem(LANG_TOUCHED_KEY, "1")} />
      </div>
      <p className="mt-6 text-center text-sm">
        <Link href="/privacy" className="text-muted underline underline-offset-4">
          {t("privacy")}
        </Link>
      </p>
    </>
  );
}
