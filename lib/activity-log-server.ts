import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  UNDOABLE_ACTIONS,
  type ActivityAction,
  type ActivityEntityType,
  type ActivityLogRow
} from "@/lib/activity-log";
import type { Profile } from "@/lib/types";

type LogInput = {
  action: ActivityAction;
  entityType: ActivityEntityType;
  entityId?: string | null;
  entityLabel?: string | null;
  description?: string | null;
  metadata?: Record<string, unknown>;
  undoable?: boolean;
};

export async function logActivity(actor: Pick<Profile, "id" | "full_name" | "role">, input: LogInput) {
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from("activity_logs").insert({
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      entity_label: input.entityLabel ?? "",
      description: input.description ?? "",
      metadata: input.metadata ?? {},
      undoable: Boolean(input.undoable && UNDOABLE_ACTIONS.has(input.action))
    });
    if (error) console.error("[activity-log] insert failed", error.message, input.action);
  } catch (e) {
    console.error("[activity-log] insert failed", e);
  }
}

export async function loadActivityLogs(limit = 200): Promise<ActivityLogRow[]> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("activity_logs")
    .select(
      "id, actor_id, actor_name, actor_role, action, entity_type, entity_id, entity_label, description, metadata, undoable, undone_at, undone_by, created_at, undoner:profiles!activity_logs_undone_by_fkey(full_name)"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("[activity-log] load failed", error.message);
    return [];
  }
  return (data ?? []) as unknown as ActivityLogRow[];
}
