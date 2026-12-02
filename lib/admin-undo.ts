import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

export type AccountLinkSnapshot = {
  classId: string;
  className: string;
  membership: "student" | "teacher";
};

export async function snapshotAccountLinks(admin: AdminClient, userId: string, role: string): Promise<AccountLinkSnapshot[]> {
  if (role === "student") {
    const { data } = await admin
      .from("class_students")
      .select("class_id, class:classes(name)")
      .eq("student_id", userId);
    return (data ?? []).map((row) => ({
      classId: String(row.class_id),
      className: String((row.class as unknown as { name?: string } | null)?.name ?? ""),
      membership: "student" as const
    }));
  }
  if (role === "teacher") {
    const { data } = await admin
      .from("class_teachers")
      .select("class_id, class:classes(name)")
      .eq("teacher_id", userId);
    return (data ?? []).map((row) => ({
      classId: String(row.class_id),
      className: String((row.class as unknown as { name?: string } | null)?.name ?? ""),
      membership: "teacher" as const
    }));
  }
  return [];
}

export async function removeAccountLinks(admin: AdminClient, userId: string, role: string) {
  if (role === "student") await admin.from("class_students").delete().eq("student_id", userId);
  if (role === "teacher") await admin.from("class_teachers").delete().eq("teacher_id", userId);
}

export async function restoreAccountLinks(admin: AdminClient, userId: string, links: AccountLinkSnapshot[]) {
  for (const link of links) {
    if (!link.classId) continue;
    if (link.membership === "student") {
      await admin
        .from("class_students")
        .upsert({ class_id: link.classId, student_id: userId }, { onConflict: "class_id,student_id", ignoreDuplicates: true });
    } else {
      await admin
        .from("class_teachers")
        .upsert({ class_id: link.classId, teacher_id: userId }, { onConflict: "class_id,teacher_id", ignoreDuplicates: true });
    }
  }
}

export async function softDeleteAccount(admin: AdminClient, target: { id: string; role: string }, actorId: string) {
  const { data: before } = await admin.from("profiles").select("is_active").eq("id", target.id).maybeSingle();
  const links = await snapshotAccountLinks(admin, target.id, target.role);
  await removeAccountLinks(admin, target.id, target.role);
  const { error } = await admin
    .from("profiles")
    .update({ is_active: false, deleted_at: new Date().toISOString(), deleted_by: actorId })
    .eq("id", target.id);
  if (error) throw new Error(error.message);
  try {
    await admin.auth.admin.updateUserById(target.id, { ban_duration: "876000h" });
  } catch (e) {
    console.error("[undo] ban failed", e);
  }
  return { links, wasActive: before?.is_active ?? true };
}

export async function restoreAccount(admin: AdminClient, targetId: string, metadata: Record<string, unknown>) {
  const wasActive = typeof metadata.wasActive === "boolean" ? metadata.wasActive : true;
  const { error } = await admin
    .from("profiles")
    .update({ is_active: wasActive, deleted_at: null, deleted_by: null })
    .eq("id", targetId);
  if (error) throw new Error(error.message);
  try {
    await admin.auth.admin.updateUserById(targetId, { ban_duration: "none" });
  } catch (e) {
    console.error("[undo] unban failed", e);
  }
  const links = Array.isArray(metadata.classLinks) ? (metadata.classLinks as AccountLinkSnapshot[]) : [];
  await restoreAccountLinks(admin, targetId, links);
}

export async function softDeleteClass(admin: AdminClient, classId: string, actorId: string) {
  const { data: before } = await admin.from("classes").select("is_active").eq("id", classId).maybeSingle();
  const { error } = await admin
    .from("classes")
    .update({ is_active: false, deleted_at: new Date().toISOString(), deleted_by: actorId })
    .eq("id", classId);
  if (error) throw new Error(error.message);
  return { wasActive: before?.is_active ?? true };
}

export async function restoreClass(admin: AdminClient, classId: string, metadata: Record<string, unknown>) {
  const wasActive = typeof metadata.wasActive === "boolean" ? metadata.wasActive : true;
  const { error } = await admin
    .from("classes")
    .update({ is_active: wasActive, deleted_at: null, deleted_by: null })
    .eq("id", classId);
  if (error) throw new Error(error.message);
}

export function getUndoMetadata(log: { metadata: unknown }) {
  const value = log.metadata;
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}
