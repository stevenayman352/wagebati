"use server";

import { revalidatePath, updateTag } from "next/cache";
import { getCurrentProfile } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sanitizeActionErrorMessage } from "@/lib/action-error";
import type { ActionState } from "@/lib/types";

function invalidateNotificationCaches(role: string, userId: string) {
  updateTag(`notifications:${userId}`);
  if (role === "admin") updateTag(`admin-home:${userId}`);
  else if (role === "teacher") updateTag(`teacher-dashboard:${userId}`);
  else updateTag(`student-dashboard:${userId}`);
}

export async function markNotificationReadAction(formData: FormData) {
  const profile = await getCurrentProfile();
  if (!profile) return;
  const id = formData.get("notificationId");
  if (typeof id !== "string" || !id) return;

  const supabase = await createSupabaseServerClient();
  await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("id", id)
    .eq("user_id", profile.id);

  invalidateNotificationCaches(profile.role, profile.id);
  revalidatePath("/notifications");
  revalidatePath(profile.role === "admin" ? "/admin" : profile.role === "teacher" ? "/teacher" : "/student");
}

export async function markAllNotificationsReadAction(_: ActionState, formData: FormData): Promise<ActionState> {
  void formData;
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "╪║┘è╪▒ ┘à╪╡╪▒╪ص." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", profile.id)
    .eq("is_read", false);

  if (error) return { ok: false, message: sanitizeActionErrorMessage("notifications.markAllRead", error, "╪ز╪╣╪░╪▒ ╪ز╪ص╪»┘è╪س ╪د┘╪ح╪┤╪╣╪د╪▒╪د╪ز.") };
  invalidateNotificationCaches(profile.role, profile.id);
  revalidatePath("/notifications");
  revalidatePath(profile.role === "admin" ? "/admin" : profile.role === "teacher" ? "/teacher" : "/student");
  return { ok: true, message: "" };
}
