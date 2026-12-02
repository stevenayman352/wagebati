import { AdminLayout } from "@/components/admin-layout";
import { AdminSection } from "@/components/admin-section";
import { ActivityLogList } from "@/components/admin/activity-log-list";
import { loadActivityLogs } from "@/lib/activity-log-server";
import { requireSession } from "@/lib/auth";
import { History } from "lucide-react";

export default async function AdminActivityPage() {
  const { profile } = await requireSession(["admin"]);
  const logs = await loadActivityLogs(300);

  return (
    <AdminLayout profile={profile} title="سجل العمليات" subtitle="متابعة والتراجع عن عمليات الإدارة والمُدرّسين">
      <AdminSection
        icon={History}
        title="سجل العمليات"
        subtitle="يُسجَّل هنا كل إجراء إداري، مع إنشاء الواجبات وتعديلها والدرجات من المُدرّسين. يمكن التراجع عن حذف/إنشاء الحسابات والصفوف خلال 7 أيام."
      >
        <ActivityLogList logs={logs} />
      </AdminSection>
    </AdminLayout>
  );
}
