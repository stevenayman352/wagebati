import { ActionForm } from "@/components/action-form";
import { AdminLayout } from "@/components/admin-layout";
import { AdminSection } from "@/components/admin-section";
import { AccountClassSelector } from "@/components/account-class-selector";
import { CodeCheckInput } from "@/components/code-check-input";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { createAccountAction, createClassAction } from "@/app/actions/admin";
import { ImportAccountsForm } from "@/components/import-accounts-form";
import { requireSession } from "@/lib/auth";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { cacheLife, cacheTag } from "next/cache";
import { UserPlus, FolderKanban, FileSpreadsheet, GraduationCap, Users } from "lucide-react";

async function loadAdminHome(profileId: string, sessionToken: string) {
  "use cache";
  cacheTag(`admin-home:${profileId}`);
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });

  const supabase = createSupabaseTokenClient(sessionToken);

  const [classesRes, classesCountRes, studentsCountRes] = await Promise.all([
    supabase
      .from("classes")
      .select("id, name, grade_label")
      .order("created_at", { ascending: false }),
    supabase.from("classes").select("id", { count: "exact", head: true }),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "student").is("deleted_at", null)
  ]);

  return {
    classes: (classesRes.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    classCount: classesCountRes.count ?? 0,
    studentCount: studentsCountRes.count ?? 0
  };
}

export default async function AdminHomePage() {
  const { profile, accessToken } = await requireSession(["admin"]);

  const { classes, classCount, studentCount } = await loadAdminHome(profile.id, accessToken);

  return (
    <AdminLayout
      profile={profile}
      title={profile.full_name?.trim().split(/\s+/).slice(0, 2).join(" ") ? `أهلًا ${profile.full_name.trim().split(/\s+/).slice(0, 2).join(" ")}` : "لوحة الإدارة"}
      subtitle="الرئيسية"
    >
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">

        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
          <section className="rounded-2xl border border-border/70 bg-card p-5 shadow-card">
            <div className="flex items-center gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/10">
                <GraduationCap className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">الفصول</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums leading-none tracking-tight">{classCount}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">إجمالي الفصول في المنصة</p>
              </div>
            </div>
          </section>
          <section className="rounded-2xl border border-border/70 bg-card p-5 shadow-card">
            <div className="flex items-center gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/10">
                <Users className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">الطلاب</p>
                <p className="mt-1 text-3xl font-extrabold tabular-nums leading-none tracking-tight">{studentCount}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">إجمالي الطلاب المسجلين</p>
              </div>
            </div>
          </section>
        </div>

        <AdminSection icon={UserPlus} title="حساب جديد" subtitle="أنشئ حسابًا واربطه بصفه مباشرة.">
          <ActionForm action={createAccountAction} className="grid gap-3.5" submitLabel="إنشاء الحساب">
            <div className="grid gap-1.5">
              <Label htmlFor="fullName">الاسم الكامل</Label>
              <Input id="fullName" name="fullName" required />
            </div>

            <AccountClassSelector classes={classes} />

            <div className="grid gap-1.5">
              <Label htmlFor="code">كود الدخول</Label>
              <CodeCheckInput id="code" name="code" placeholder="تلقائي" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="password">كلمة المرور الأولية</Label>
              <PasswordInput id="password" name="password" required minLength={8} />
            </div>
          </ActionForm>
        </AdminSection>

        <AdminSection icon={FolderKanban} title="صف جديد" subtitle="أضف صفًا جديدًا لتنظيم الطلاب.">
          <ActionForm action={createClassAction} className="grid gap-3.5" submitLabel="إنشاء الصف">
            <div className="grid gap-1.5">
              <Label htmlFor="name">اسم الصف</Label>
              <Input id="name" name="name" required />
            </div>
          </ActionForm>
        </AdminSection>

        <div className="min-w-0 lg:col-span-2">
          <AdminSection
            icon={FileSpreadsheet}
            title="استيراد حسابات (إكسل)"
            subtitle="حمّل القالب، املأ بيانات الحسابات، ثم ارفع الملف. انسخ الصفوف من ورقة «الصفوف» لتجنب الأخطاء."
          >
            <ImportAccountsForm />
          </AdminSection>
        </div>
      </div>
    </AdminLayout>
  );
}
