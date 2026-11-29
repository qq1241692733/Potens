"use client";

import { Suspense, useCallback, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { login, fetchAuthStatus, checkIsFirstUser } from "@/lib/auth";
import {
  inheritLoginHash,
  normalizeInternalReturnPath,
} from "@/shared/auth/return-url";
import { BrandSlogan } from "@/components/auth/BrandSlogan";

function LoginPageContent() {
  const { t, i18n } = useTranslation();
  const isZh = Boolean(i18n.language?.startsWith("zh"));
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = normalizeInternalReturnPath(searchParams.get("next"));
  const resolvedNext = useCallback(
    () =>
      inheritLoginHash(
        next,
        typeof window === "undefined" ? "" : window.location.hash,
      ),
    [next],
  );

  const registered = searchParams.get("registered") === "1";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // Account cap advertised by the backend once every seat is taken: the
  // operator points new people at the shared account instead of leaving them
  // stuck on a sign-in form they can never get through.
  const [accountLimit, setAccountLimit] = useState<{
    reached: boolean;
    used: number;
    max: number;
    publicUsername: string;
    publicPassword: string;
  } | null>(null);

  useEffect(() => {
    // If already authenticated, skip login
    fetchAuthStatus().then((status) => {
      if (status?.authenticated) {
        router.replace(resolvedNext());
        return;
      }
      if (status?.user_limit_reached) {
        setAccountLimit({
          reached: true,
          used: status.user_count ?? 0,
          max: status.max_users ?? 0,
          publicUsername: status.public_account?.username ?? "",
          publicPassword: status.public_account?.password ?? "",
        });
      }
      // No users registered yet — send straight to the registration page
      checkIsFirstUser().then((first) => {
        if (first) router.replace("/register");
      });
    });
  }, [router, resolvedNext]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    const result = await login(username, password);

    if (result.ok) {
      // Fresh registrants get the beginner guide first — the default `next`
      // would drop them on a dashboard that is empty until they configure a
      // provider, which is exactly what the guide walks them through.
      const isDefaultNext = !next || next === "/";
      router.replace(
        registered && isDefaultNext ? "/help?welcome=1" : resolvedNext(),
      );
    } else {
      setError(result.error ?? t("Login failed"));
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-sm">
      {/* Logo / Title */}
      <div className="text-center mb-8">
        <img
          src="/logo.svg"
          alt="Potens"
          width={48}
          height={48}
          className="mx-auto mb-3 h-12 w-12 select-none"
          draggable={false}
        />
        <h1 className="font-serif text-2xl font-semibold text-[var(--foreground)] tracking-tight">
          Potens
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {t("Sign in to your account")}
        </p>
        <BrandSlogan />
      </div>

      {/* Registered success notice */}
      {registered && (
        <div className="mb-4 rounded-lg border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-600 dark:text-green-400">
          {t("Account created! Sign in to continue.")}
        </div>
      )}

      {/* Account cap: shown to anyone who lands here after every seat is
          taken, so the shared account is discoverable without an admin. */}
      {accountLimit?.reached && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
          <p className="font-medium">
            {isZh
              ? `账号数量已达上限（${accountLimit.used}/${accountLimit.max}）`
              : `Account limit reached (${accountLimit.used}/${accountLimit.max})`}
          </p>
          {accountLimit.publicUsername ? (
            <p className="mt-1 leading-6">
              {isZh ? "请使用公共账号登录：" : "Sign in with the shared account: "}
              <span className="font-mono font-medium">
                {accountLimit.publicUsername}
              </span>
              {accountLimit.publicPassword ? (
                <>
                  <span className="opacity-60"> / </span>
                  <span className="font-mono font-medium">
                    {accountLimit.publicPassword}
                  </span>
                </>
              ) : null}
            </p>
          ) : null}
        </div>
      )}

      {/* Card */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl shadow-sm px-8 py-8">
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Email or username */}
          <div>
            <label
              htmlFor="username"
              className="block text-sm font-medium text-[var(--foreground)] mb-1.5"
            >
              {t("Email or username")}
            </label>
            <input
              id="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border)]
                         bg-[var(--background)] text-[var(--foreground)]
                         placeholder:text-[var(--muted-foreground)]
                         focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent
                         transition-shadow text-sm"
              placeholder="you@example.com"
            />
          </div>

          {/* Password */}
          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-[var(--foreground)] mb-1.5"
            >
              {t("Password")}
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border)]
                         bg-[var(--background)] text-[var(--foreground)]
                         placeholder:text-[var(--muted-foreground)]
                         focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent
                         transition-shadow text-sm"
              placeholder="••••••••"
            />
          </div>

          {/* Error message */}
          {error && (
            <p className="text-sm text-red-500 bg-red-500/10 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg font-medium text-sm
                       bg-[var(--primary)] text-[var(--primary-foreground)]
                       hover:opacity-90 active:opacity-80
                       disabled:opacity-50 disabled:cursor-not-allowed
                       transition-opacity"
          >
            {loading ? t("Signing in…") : t("Sign in")}
          </button>
        </form>
      </div>

      {/* No "create an account" link: registration and sign-in are not linked
          from anywhere in the product, so this page is purely the admin door. */}
      <p className="mt-6 text-center text-xs">
        <Link
          href="/showcase"
          className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:underline"
        >
          {t("auth.showcaseLink", { defaultValue: "What can this platform do? →" })}
        </Link>
      </p>

      <p className="mt-3 text-center text-xs text-[var(--muted-foreground)]">
        {t("brand.tagline", { defaultValue: "Potens · 智能测试平台" })}
      </p>
    </div>
  );
}

export default function LoginPage() {
  const { t } = useTranslation();
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-sm text-center text-sm text-[var(--muted-foreground)]">
          {t("Loading sign in...")}
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
