"use client";

import { useTransition } from "react";
import Link from "next/link";
import { signInAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { BrandLogo } from "@/components/brand-logo";
import { LifeBuoy, LogIn } from "lucide-react";

export function LoginForm({
  configured,
  errorText
}: {
  configured: boolean;
  errorText: string | null;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <main className="min-h-dvh bg-background px-4 py-8" dir="rtl">
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-sm flex-col justify-center">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandLogo className="size-16 rounded-2xl ring-1 ring-border/60" priority />
          <p className="mt-4 text-sm font-medium text-muted-foreground">منصة واجباتي التعليمية</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight">تسجيل الدخول</h1>
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
          <form
            action={(formData) => {
              startTransition(async () => {
                await signInAction(formData);
              });
            }}
            className="grid gap-4"
          >
            <div className="grid gap-2">
              <Label htmlFor="code">كود الدخول</Label>
              <Input
                id="code"
                name="code"
                placeholder="مثال: 4821"
                autoComplete="username"
                required
                dir="ltr"
                disabled={pending}
                className="h-11 text-center tracking-[0.2em]"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">كلمة المرور</Label>
              <PasswordInput
                id="password"
                name="password"
                autoComplete="current-password"
                placeholder="••••••••"
                className="h-11"
                disabled={pending}
                required
              />
            </div>

            {!configured ? (
              <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                إعدادات Supabase غير مكتملة.
              </p>
            ) : null}
            {errorText ? (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {errorText}
              </p>
            ) : null}

            <Button type="submit" disabled={!configured || pending} className="mt-1 h-11 w-full gap-2">
              {pending ? (
                <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <LogIn className="size-4" />
              )}
              {pending ? "جارٍ الدخول..." : "دخول"}
            </Button>
          </form>
        </div>

        <Link
          href="/support"
          className="mt-4 inline-flex items-center justify-center gap-2 self-center rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/35"
        >
          <LifeBuoy className="size-4" />
          مشكلة في الدخول؟ تواصل مع الدعم
        </Link>
      </div>
    </main>
  );
}