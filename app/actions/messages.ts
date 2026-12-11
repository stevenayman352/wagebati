"use server";

import { revalidatePath, updateTag } from "next/cache";
import { getCurrentProfile } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { messageSchema, uuidFormSchema } from "@/lib/validators";
import { MANUAL_UNREAD_SENTINEL } from "@/lib/conversation-unread";
import { PLATFORM_MAX_BYTES, UPLOADABLE_VIDEO_MIMES } from "@/lib/file-rules";
import { sanitizeActionErrorMessage } from "@/lib/action-error";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  buildStudentSubmissionName,
  buildStudentSubmissionStoragePath,
  submissionExtension
} from "@/lib/student-submission";
import type { ActionState } from "@/lib/types";

type AccessContext =
  | { ok: true; profile: NonNullable<Awaited<ReturnType<typeof getCurrentProfile>>>; supabase: Awaited<ReturnType<typeof createSupabaseServerClient>> }
  | { ok: false; error: string };

function invalidateUserCaches(userId: string) {
  updateTag(`conversations:${userId}`);
  updateTag(`teacher-dashboard:${userId}`);
  updateTag(`student-dashboard:${userId}`);
}

async function conversationAccess(conversationId: string): Promise<AccessContext> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, error: "غير مصرح." };
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!data) return { ok: false, error: "المحادثة غير متاحة." };
  return { ok: true, profile, supabase };
}

async function validateReplyTarget(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  conversationId: string,
  replyToMessageId: string | null | undefined
): Promise<string | null> {
  if (!replyToMessageId) return null;
  const { data } = await supabase
    .from("messages")
    .select("id")
    .eq("id", replyToMessageId)
    .eq("conversation_id", conversationId)
    .maybeSingle();
  if (!data) return "الرسالة التي تريد الرد عليها غير متاحة.";
  return null;
}

/**
 * Renames a student's just-uploaded video/voice object from its temporary UUID
 * name to the student's code. The `message-media/{conversationId}/` prefix is
 * kept because the storage RLS policy parses it.
 *
 * Returns null when the caller should keep the original path (teacher/admin
 * sender, malformed path, unsupported extension, or a failed move) — sending
 * the message still succeeds, it just is not code-named.
 */
async function renameStudentSubmission(input: {
  conversationId: string;
  studentId: string;
  code: string;
  storagePath: string;
  fileName: string | null | undefined;
  mimeType: string;
}): Promise<{
  storagePath: string;
  fileName: string;
  restore: () => Promise<void>;
} | null> {
  const prefix = `message-media/${input.conversationId}/`;
  if (!input.storagePath.startsWith(prefix)) return null;
  if (input.code.trim() === "") return null;
  const extension = submissionExtension(input.fileName, input.mimeType);
  if (!extension) return null;

  const admin = createSupabaseAdminClient();
  const bucket = admin.storage.from("message-media");

  // A collision (another file already sits on the derived name) or a transient
  // storage error both retry with a fresh number; gaps in the sequence are
  // allowed, reusing a name is not.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: number, error } = await admin.rpc("next_student_submission_number", {
      p_student: input.studentId
    });
    if (error || typeof number !== "number") return null;

    const fileName = `${buildStudentSubmissionName(input.code, number)}.${extension}`;
    const storagePath = buildStudentSubmissionStoragePath(
      input.conversationId,
      input.code,
      number,
      extension
    );
    const { error: moveError } = await bucket.move(input.storagePath, storagePath);
    if (!moveError) {
      return {
        storagePath,
        fileName,
        restore: async () => {
          await bucket.move(storagePath, input.storagePath);
        }
      };
    }
  }
  return null;
}

export async function sendTextMessageAction(state: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = messageSchema.safeParse({
    conversationId: formData.get("conversationId"),
    kind: "text",
    body: formData.get("body"),
    replyToMessageId: formData.get("replyToMessageId") || null
  });
  if (!parsed.success || parsed.data.body.trim() === "") {
    return { ok: false, message: "اكتب رسالة أولًا." };
  }

  const ctx = await conversationAccess(parsed.data.conversationId);
  if (!ctx.ok) return { ok: false, message: ctx.error };
  const replyError = await validateReplyTarget(ctx.supabase, parsed.data.conversationId, parsed.data.replyToMessageId);
  if (replyError) return { ok: false, message: replyError };

  const { error } = await ctx.supabase.from("messages").insert({
    conversation_id: parsed.data.conversationId,
    sender_id: ctx.profile.id,
    sender_role: ctx.profile.role,
    kind: "text",
    body: parsed.data.body.trim(),
    reply_to_message_id: parsed.data.replyToMessageId ?? null
  });

  if (error) {
    return {
      ok: false,
      message: error.message.includes("can_post_message")
        ? "المحادثة مغلقة."
        : sanitizeActionErrorMessage("messages.sendText", error, "تعذر إرسال الرسالة.")
    };
  }
  invalidateUserCaches(ctx.profile.id);
  return { ok: true, message: "" };
}

export async function sendImageMessageAction(state: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = messageSchema.safeParse({
    conversationId: formData.get("conversationId"),
    kind: "image",
    body: "",
    storagePath: formData.get("storagePath"),
    fileName: formData.get("fileName"),
    mimeType: formData.get("mimeType"),
    fileSize: formData.get("fileSize"),
    originalFileSize: formData.get("originalFileSize"),
    compressionStatus: formData.get("compressionStatus"),
    replyToMessageId: formData.get("replyToMessageId") || null
  });
  if (!parsed.success) return { ok: false, message: "صورة غير صالحة (JPG/PNG/WebP حتى 10MB)." };
  if (parsed.data.kind !== "image") return { ok: false, message: "نوع رسالة غير صالح." };
  if (!parsed.data.storagePath) return { ok: false, message: "صورة غير صالحة (JPG/PNG/WebP حتى 10MB)." };

  const ctx = await conversationAccess(parsed.data.conversationId);
  if (!ctx.ok) return { ok: false, message: ctx.error };
  const replyError = await validateReplyTarget(ctx.supabase, parsed.data.conversationId, parsed.data.replyToMessageId);
  if (replyError) return { ok: false, message: replyError };

  const { error } = await ctx.supabase.from("messages").insert({
    conversation_id: parsed.data.conversationId,
    sender_id: ctx.profile.id,
    sender_role: ctx.profile.role,
    kind: "image",
    body: "",
    storage_path: parsed.data.storagePath,
    file_name: parsed.data.fileName,
    mime_type: parsed.data.mimeType,
    file_size: parsed.data.fileSize,
    original_file_size: parsed.data.originalFileSize ?? parsed.data.fileSize ?? null,
    compression_status: parsed.data.compressionStatus ?? "unknown",
    reply_to_message_id: parsed.data.replyToMessageId ?? null
  });

  if (error) {
    return {
      ok: false,
      message: error.message.includes("can_post_message")
        ? "المحادثة مغلقة."
        : sanitizeActionErrorMessage("messages.sendImage", error, "تعذر إرسال الصورة.")
    };
  }
  invalidateUserCaches(ctx.profile.id);
  revalidatePath("/teacher");
  return { ok: true, message: "" };
}

export async function sendVideoMessageAction(state: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = messageSchema.safeParse({
    conversationId: formData.get("conversationId"),
    kind: "video",
    body: "",
    storagePath: formData.get("storagePath"),
    fileName: formData.get("fileName"),
    mimeType: formData.get("mimeType"),
    fileSize: formData.get("fileSize"),
    originalFileSize: formData.get("originalFileSize"),
    compressionStatus: formData.get("compressionStatus"),
    replyToMessageId: formData.get("replyToMessageId") || null
  });
  if (!parsed.success || parsed.data.kind !== "video" || !parsed.data.mimeType || !parsed.data.storagePath) {
    return { ok: false, message: "فيديو غير صالح." };
  }
  if (!(UPLOADABLE_VIDEO_MIMES as readonly string[]).includes(parsed.data.mimeType)) {
    return { ok: false, message: "تعذر حفظ الفيديو. أعد المحاولة." };
  }
  if ((parsed.data.fileSize ?? 0) > PLATFORM_MAX_BYTES) return { ok: false, message: "حجم الفيديو أكبر من الحد المسموح." };

  const ctx = await conversationAccess(parsed.data.conversationId);
  if (!ctx.ok) return { ok: false, message: ctx.error };
  const replyError = await validateReplyTarget(ctx.supabase, parsed.data.conversationId, parsed.data.replyToMessageId);
  if (replyError) return { ok: false, message: replyError };

  const renamed =
    ctx.profile.role === "student"
      ? await renameStudentSubmission({
          conversationId: parsed.data.conversationId,
          studentId: ctx.profile.id,
          code: ctx.profile.code,
          storagePath: parsed.data.storagePath,
          fileName: parsed.data.fileName,
          mimeType: parsed.data.mimeType
        })
      : null;

  const { error } = await ctx.supabase.from("messages").insert({
    conversation_id: parsed.data.conversationId,
    sender_id: ctx.profile.id,
    sender_role: ctx.profile.role,
    kind: "video",
    body: "",
    storage_path: renamed?.storagePath ?? parsed.data.storagePath,
    file_name: renamed?.fileName ?? parsed.data.fileName,
    mime_type: parsed.data.mimeType,
    file_size: parsed.data.fileSize,
    original_file_size: parsed.data.originalFileSize ?? parsed.data.fileSize ?? null,
    compression_status: parsed.data.compressionStatus ?? "unknown",
    reply_to_message_id: parsed.data.replyToMessageId ?? null
  });

  if (error) {
    await renamed?.restore();
    return {
      ok: false,
      message: error.message.includes("can_post_message")
        ? "المحادثة مغلقة."
        : sanitizeActionErrorMessage("messages.sendVideo", error, "تعذر إرسال الفيديو.")
    };
  }
  invalidateUserCaches(ctx.profile.id);
  revalidatePath("/teacher");
  return { ok: true, message: "" };
}

export async function sendVoiceMessageAction(state: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = messageSchema.safeParse({
    conversationId: formData.get("conversationId"),
    kind: "voice",
    body: "",
    storagePath: formData.get("storagePath"),
    fileName: formData.get("fileName"),
    mimeType: formData.get("mimeType"),
    fileSize: formData.get("fileSize"),
    originalFileSize: formData.get("originalFileSize"),
    durationSeconds: formData.get("durationSeconds"),
    replyToMessageId: formData.get("replyToMessageId") || null
  });
  if (!parsed.success || parsed.data.kind !== "voice" || !parsed.data.storagePath) {
    return { ok: false, message: "تسجيل صوتي غير صالح." };
  }
  if (parsed.data.mimeType !== "audio/mpeg") return { ok: false, message: "التسجيل يجب أن يكون MP3." };
  if ((parsed.data.fileSize ?? 0) > 10485760) return { ok: false, message: "التسجيل أكبر من 10MB." };

  const ctx = await conversationAccess(parsed.data.conversationId);
  if (!ctx.ok) return { ok: false, message: ctx.error };
  const replyError = await validateReplyTarget(ctx.supabase, parsed.data.conversationId, parsed.data.replyToMessageId);
  if (replyError) return { ok: false, message: replyError };

  const renamed =
    ctx.profile.role === "student"
      ? await renameStudentSubmission({
          conversationId: parsed.data.conversationId,
          studentId: ctx.profile.id,
          code: ctx.profile.code,
          storagePath: parsed.data.storagePath,
          fileName: parsed.data.fileName,
          mimeType: parsed.data.mimeType
        })
      : null;

  const { error } = await ctx.supabase.from("messages").insert({
    conversation_id: parsed.data.conversationId,
    sender_id: ctx.profile.id,
    sender_role: ctx.profile.role,
    kind: "voice",
    body: "",
    storage_path: renamed?.storagePath ?? parsed.data.storagePath,
    file_name: renamed?.fileName ?? parsed.data.fileName,
    mime_type: parsed.data.mimeType,
    file_size: parsed.data.fileSize,
    original_file_size: parsed.data.originalFileSize ?? parsed.data.fileSize ?? null,
    compression_status: "not_applicable",
    duration_seconds: parsed.data.durationSeconds,
    reply_to_message_id: parsed.data.replyToMessageId ?? null
  });

  if (error) {
    await renamed?.restore();
    return {
      ok: false,
      message: error.message.includes("can_post_message")
        ? "المحادثة مغلقة."
        : sanitizeActionErrorMessage("messages.sendVoice", error, "تعذر إرسال التسجيل الصوتي.")
    };
  }
  invalidateUserCaches(ctx.profile.id);
  revalidatePath("/teacher");
  return { ok: true, message: "" };
}

export async function deleteMessageAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "غير مصرح." };
  const parsed = uuidFormSchema.safeParse({ id: formData.get("messageId") });
  if (!parsed.success) return { ok: false, message: "رسالة غير صالحة." };

  const supabase = await createSupabaseServerClient();
  const { data: message, error: msgError } = await supabase
    .from("messages")
    .select("id, conversation_id, sender_id, deleted_at")
    .eq("id", parsed.data.id)
    .maybeSingle();
  if (msgError || !message) return { ok: false, message: "الرسالة غير موجودة." };
  if (message.sender_id !== profile.id) return { ok: false, message: "يمكنك حذف رسائلك فقط." };
  if (message.deleted_at) return { ok: true, message: "" };

  const { error } = await supabase
    .from("messages")
    .update({ deleted_at: new Date().toISOString(), deleted_by: profile.id, body: "", storage_path: null, file_name: null, mime_type: null, file_size: null, duration_seconds: null })
    .eq("id", parsed.data.id)
    .eq("sender_id", profile.id);
  if (error) return { ok: false, message: sanitizeActionErrorMessage("messages.delete", error, "تعذر حذف الرسالة.") };

  invalidateUserCaches(profile.id);
  revalidatePath("/teacher");
  revalidatePath("/student");
  return { ok: true, message: "" };
}

export async function setConversationUnreadAction(
  conversationId: string,
  unread: boolean
): Promise<void> {
  const profile = await getCurrentProfile();
  if (!profile) return;
  const parsed = uuidFormSchema.safeParse({ id: conversationId });
  if (!parsed.success) return;

  const supabase = await createSupabaseServerClient();
  // RLS answers whether this user may see the conversation at all.
  const { data: conversation } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", parsed.data.id)
    .maybeSingle();
  if (!conversation) return;

  await supabase.from("conversation_reads").upsert(
    {
      conversation_id: parsed.data.id,
      user_id: profile.id,
      last_read_at: unread ? MANUAL_UNREAD_SENTINEL : new Date().toISOString()
    },
    { onConflict: "conversation_id,user_id" }
  );

  updateTag(`conversations:${profile.id}`);
  // Expire the client RSC entry for the conversation lists so going back does
  // not replay the previous unread marker.
  revalidatePath("/teacher/assignments/[id]", "page");
  revalidatePath("/teacher/classes/[id]/students/[studentId]", "page");
}

export async function markConversationReadAction(formData: FormData) {
  const profile = await getCurrentProfile();
  if (!profile) return;
  const parsed = uuidFormSchema.safeParse({ id: formData.get("conversationId") });
  if (!parsed.success) return;

  const supabase = await createSupabaseServerClient();
  await supabase
    .from("conversation_reads")
    .upsert(
      { conversation_id: parsed.data.id, user_id: profile.id, last_read_at: new Date().toISOString() },
      { onConflict: "conversation_id,user_id" }
    );
  updateTag(`conversations:${profile.id}`);
  // Deliberately no `revalidatePath("/teacher")` here. A read marker is written
  // to `conversation_reads`, and nothing under /teacher reads that table, so
  // revalidating the route could only discard a cached dashboard whose output
  // is identical before and after. It did cost a full recompute of
  // `loadTeacherDashboard` (seven queries plus the render) on the teacher's next
  // visit — fired three times per conversation opened and once more per
  // incoming message, all of them redundant. Sending a message still
  // revalidates, because that genuinely changes the dashboard.
}