"use server";

import { redirect } from "next/navigation";
import { updateTag } from "next/cache";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseConfig } from "@/lib/supabase/config";
import { dashboardPath, getCurrentProfile } from "@/lib/auth";
import { purgeGuestSupportThreadsForCode } from "@/lib/support/purge";
import { GUEST_THREAD_COOKIE } from "@/lib/support/guest-session";
import type { ActionState } from "@/lib/types";

export async function signInAction(formData: FormData) {
  if (!hasSupabaseConfig()) redirect("/login?error=not_configured");

  const code = String(formData.get("code") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  const admin = createSupabaseAdminClient();
  const { data: account } = await admin
    .from("profiles")
    .select("id, role, email, is_active, must_change_password, deleted_at")
    .eq("code", code)
    .maybeSingle();

  // Fail generically so we never reveal whether a code exists.
  if (!account || !account.is_active || account.deleted_at) {
    redirect("/login?error=invalid_credentials");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: account.email,
    password
  });
  if (error) {
    redirect("/login?error=invalid_credentials");
  }

  await admin
    .from("profiles")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", account.id);

  const profile = await getCurrentProfile();
  if (!profile) redirect("/login?error=inactive");

  if (profile.must_change_password) redirect("/change-password?first=1");

  // A pre-login support thread is temporary by design: now that the visitor has
  // an account, destroy it (media and admin replies included) and let them start
  // a fresh one from /student/support. Matched on the code we just verified.
  // `code` is the submitted value and the profile carries the same verified
  // code; purgeGuestSupportThreadsForCode never throws.
  if (profile.role === "student") {
    const purged = await purgeGuestSupportThreadsForCode(code);
    // The saved pointer is dead once its thread is. Leaving it behind would make
    // /support offer "continue" for a conversation that no longer exists.
    if (purged > 0) (await cookies()).delete(GUEST_THREAD_COOKIE);
  }

  redirect(dashboardPath(profile.role));
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function changePasswordAction(formData: FormData) {
  if (!hasSupabaseConfig()) redirect("/login?error=not_configured");

  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("new") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (next.length < 8) redirect("/change-password?error=too_short");
  if (next !== confirm) redirect("/change-password?error=mismatch");

  const supabase = await createSupabaseServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user?.email) redirect("/login");

  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: current
  });
  if (verifyError) redirect("/change-password?error=wrong_current");

  const { error: updateError } = await supabase.auth.updateUser({ password: next });
  if (updateError) redirect("/change-password?error=failed");

  const admin = createSupabaseAdminClient();
  await admin
    .from("profiles")
    .update({ 
      must_change_password: false, 
      initial_password: null,
      last_login_at: new Date().toISOString() 
    })
    .eq("id", user.id);

  // The profile is cached (tagged per user). Without this the redirect below
  // would read the cached `must_change_password: true` and bounce straight back
  // to the change-password screen.
  updateTag(`profile:${user.id}`);

  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  redirect(dashboardPath(profile.role));
}

export async function verifyAdminPasswordAction(formData: FormData): Promise<ActionState> {
  const password = String(formData.get("password") ?? "");
  if (!password) return { ok: false, message: "اكتب كلمة المرور أولًا." };

  const supabase = await createSupabaseServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, message: "تعذر التحقق." };

  const { error } = await supabase.auth.signInWithPassword({ email: user.email, password });
  if (error) return { ok: false, message: "كلمة المرور غير صحيحة." };
  return { ok: true, message: "" };
}