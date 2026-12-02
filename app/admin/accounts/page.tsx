import { AdminLayout } from "@/components/admin-layout";
import { AdminSection } from "@/components/admin-section";
import { AccountsFilter } from "@/components/accounts-filter";
import { requireSession } from "@/lib/auth";
import { createSupabaseTokenClient } from "@/lib/supabase/server";
import { cacheLife, cacheTag } from "next/cache";
import { Users } from "lucide-react";

const errorMessages: Record<string, string> = {
  invalid: "طلب غير صالح.",
  self_delete: "لا يمكنك حذف حسابك الحالي.",
  delete_failed: "تعذر حذف الحساب، حاول مجددًا.",
  toggle_failed: "تعذر تحديث الحالة، حاول مجددًا."
};

type Row = {
  id: string;
  full_name: string;
  email: string;
  code: string;
  role: string;
  is_active: boolean;
  must_change_password: boolean;
  initial_password: string | null;
  created_at: string;
};

async function loadAdminAccounts(profileId: string, sessionToken: string) {
  "use cache";
  cacheTag(`accounts:${profileId}`);
  cacheLife({ stale: 300, revalidate: 60, expire: 3600 });

  const supabase = createSupabaseTokenClient(sessionToken);

  const [usersRes, classesRes, studentsRes, teachersRes] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, code, role, is_active, must_change_password, initial_password, created_at").order("created_at", { ascending: false }),
    supabase.from("classes").select("id, name, grade_label"),
    supabase.from("class_students").select("class_id, student_id"),
    supabase.from("class_teachers").select("class_id, teacher_id")
  ]);

  return {
    users: (usersRes.data ?? []) as unknown as Row[],
    classNames: (classesRes.data ?? []).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      gradeLabel: String(c.grade_label ?? "")
    })),
    studentLinks: (studentsRes.data ?? []).map((s) => ({ classId: s.class_id as string, userId: s.student_id as string })),
    teacherLinks: (teachersRes.data ?? []).map((t) => ({ classId: t.class_id as string, userId: t.teacher_id as string }))
  };
}

export default async function AdminAccountsPage({
  searchParams
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const { profile, accessToken } = await requireSession(["admin"]);

  const data = await loadAdminAccounts(profile.id, accessToken);

  const classNames = new Map<string, string>(data.classNames.map((c) => [c.id, c.name]));
  const userClasses = new Map<string, string[]>();
  const userClassIds = new Map<string, string[]>();
  const addClassLink = (links: Array<{ classId: string; userId: string }>) => {
    links.forEach((l) => {
      const name = classNames.get(l.classId);
      if (!name) return;
      const names = userClasses.get(l.userId) ?? [];
      if (!names.includes(name)) names.push(name);
      userClasses.set(l.userId, names);

      const ids = userClassIds.get(l.userId) ?? [];
      if (!ids.includes(l.classId)) ids.push(l.classId);
      userClassIds.set(l.userId, ids);
    });
  };
  addClassLink(data.studentLinks);
  addClassLink(data.teacherLinks);

  const rows = data.users.map((u) => ({
    ...u,
    classes: userClasses.get(u.id) ?? [],
    classIds: userClassIds.get(u.id) ?? []
  }));

  const errorText = params.error ? errorMessages[params.error] ?? null : null;

  return (
    <AdminLayout profile={profile} title="الحسابات" subtitle="إدارة الحسابات">
      <AdminSection icon={Users} title="الحسابات" subtitle="فعّل أو أوقف الحسابات، اعرض تفاصيلها، انقلها بين الصفوف، أو احذفها.">
        <AccountsFilter rows={rows} classes={data.classNames} errorText={errorText} />
      </AdminSection>
    </AdminLayout>
  );
}
