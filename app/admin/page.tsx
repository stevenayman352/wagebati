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
import { UserPlus, FolderKanban, FileSpreadsheet } from "lucide-react";

async function loadAdminHome(profileId: string, sessionToken: string) {
  "use cache";
  cacheTag(`admin-home:${profileId}`);
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });

  const supabase = createSupabaseTokenClient(sessionToken);

  const [classesRes] = await Promise.all([
    supabase
      .from("classes")
      .select("id, name, grade_label")
      .order("created_at", { ascending: false })
  ]);

  return {
    classes: (classesRes.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string }))
  };
}

export default async function AdminHomePage() {
  const { profile, accessToken } = await requireSession(["admin"]);

  const { classes } = await loadAdminHome(profile.id, accessToken);

  return (
    <AdminLayout
      profile={profile}
      title={profile.full_name?.trim().split(/\s+/).slice(0, 2).join(" ") ? `أهلًا ${profile.full_name.trim().split(/\s+/).slice(0, 2).join(" ")}` : "لوحة الإدارة"}
      subtitle="الرئيسية"
    >
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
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
