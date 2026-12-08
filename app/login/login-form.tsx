"use client";

import { useTransition } from "react";
import Link from "next/link";
import { signInAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { BrandLogo } from "@/components/brand-logo";
import { ChevronLeft, LifeBuoy, LogIn } from "lucide-react";

export function LoginForm({
  configured,
  errorText
}: {
  configured: boolean;
  errorText: string | null;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <main className="relative min-h-dvh overflow-hidden bg-background" dir="rtl">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(70rem 45rem at 85% -10%, oklch(0.5 0.2 262 / 0.16), transparent 65%), radial-gradient(36rem 24rem at 10% 15%, oklch(0.72 0.12 80 / 0.1), transparent 70%), linear-gradient(180deg, oklch(0.99 0.003 245), oklch(0.975 0.008 245))"
        }}
      />
      <div aria-hidden className="pointer-events-none absolute -start-24 top-24 size-72 rounded-full bg-cyan/10 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute end-[-6rem] bottom-10 size-80 rounded-full bg-primary/10 blur-3xl" />

      <div className="relative mx-auto grid min-h-dvh w-full max-w-6xl items-center gap-8 px-5 py-8 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:px-8 lg:py-10">
        <section className="mx-auto flex w-full max-w-md flex-col justify-center lg:max-w-none lg:pe-8">
          <div
            className="rounded-[2rem] border border-border/60 bg-card/55 p-6 shadow-[0_20px_60px_-30px_oklch(0.25_0.03_258/0.35)] backdrop-blur-sm sm:p-8"
            style={{ animation: "page-in 0.4s ease-out both", animationDelay: "40ms" }}
          >
            <div className="flex items-center gap-4">
              <BrandLogo className="size-20 rounded-[26px] shadow-raise ring-1 ring-border/60 sm:size-24" priority />
              <div>
                <p className="text-sm font-medium text-muted-foreground">منصة متابعة الواجبات</p>
                <h1 className="mt-1 font-amiri text-4xl font-bold leading-tight sm:text-5xl">
                  واجباتي
                </h1>
              </div>
            </div>

            <p className="mt-8 max-w-xl text-[1.6rem] font-extrabold leading-snug tracking-tight text-foreground sm:text-[2rem]">
              كل ما يحتاجه الطالب والمدرس في مكان واحد.
            </p>
            <p className="mt-3 max-w-lg text-sm leading-7 text-muted-foreground sm:text-[0.95rem]">
              تابع الواجبات، استلم التسليمات، وابقَ على تواصل واضح وسريع داخل منصة بسيطة وسهلة الاستخدام.
            </p>

            <div className="mt-8 grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {[
                { title: "متابعة واضحة", text: "حالة كل واجب تظهر بشكل مباشر." },
                { title: "تواصل أسرع", text: "رسائل وملاحظات في نفس المكان." },
                { title: "تجربة سهلة", text: "واجهة مرتبة تعمل بسلاسة على الهاتف." }
              ].map((item) => (
                <div key={item.title} className="rounded-2xl border border-border/60 bg-background/70 px-4 py-3">
                  <p className="text-sm font-bold text-foreground">{item.title}</p>
                  <p className="mt-1 text-xs leading-6 text-muted-foreground">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-md">
          <div
            className="rounded-[2rem] border border-border/70 bg-card/96 p-6 shadow-[0_24px_70px_-30px_oklch(0.25_0.03_258/0.45)] backdrop-blur-sm sm:p-8"
            style={{ animation: "slide-up 0.35s ease-out both", animationDelay: "110ms" }}
          >
            <div className="mb-6 space-y-1.5">
              <p className="text-sm font-medium text-primary">تسجيل الدخول</p>
              <h2 className="text-2xl font-extrabold tracking-tight">مرحبًا بعودتك</h2>
              <p className="text-sm leading-6 text-muted-foreground">أدخل كود الحساب وكلمة المرور للمتابعة إلى حسابك.</p>
            </div>

            <form
              action={(formData) => {
                startTransition(async () => {
                  await signInAction(formData);
                });
              }}
              className="grid gap-4"
            >
              <div className="grid gap-2">
                <Label htmlFor="code">كود الحساب</Label>
                <Input
                  id="code"
                  name="code"
                  placeholder="مثال: 4821"
                  autoComplete="username"
                  required
                  dir="ltr"
                  disabled={pending}
                  className="h-12 text-center text-base tracking-[0.28em]"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="password">كلمة المرور</Label>
                <PasswordInput
                  id="password"
                  name="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="h-12 text-center"
                  disabled={pending}
                  required
                />
              </div>

              {!configured ? (
                <p className="rounded-xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                  أضف مفاتيح Supabase في ملف .env ثم أعد تشغيل الخادم.
                </p>
              ) : null}
              {errorText ? (
                <p role="alert" className="animate-pop rounded-xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                  {errorText}
                </p>
              ) : null}

              <Button type="submit" size="lg" disabled={!configured || pending} className="mt-1 min-h-12 w-full gap-2 text-[0.95rem]">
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
            className="group mt-4 flex items-center gap-3 rounded-2xl border border-border/70 bg-card/70 p-4 text-start shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:bg-card hover:shadow-raise focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/35"
            style={{ animation: "slide-up 0.35s ease-out both", animationDelay: "190ms" }}
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/10">
              <LifeBuoy className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-foreground">هل تحتاج إلى مساعدة؟</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">تواصل مع فريق الدعم لحل المشكلة بسرعة.</span>
            </span>
            <ChevronLeft className="size-5 shrink-0 text-primary transition-transform duration-200 group-hover:-translate-x-1" />
          </Link>
        </section>
      </div>
    </main>
  );
}