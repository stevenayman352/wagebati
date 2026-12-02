import type { AppRole } from "@/lib/types";

export const UNDO_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type ActivityAction =
  | "account.create"
  | "account.delete"
  | "account.bulk_delete"
  | "account.import"
  | "account.toggle_active"
  | "account.reset_password"
  | "account.code.update"
  | "class.create"
  | "class.update"
  | "class.delete"
  | "class.assign"
  | "class.unassign"
  | "teacher.classes.update"
  | "students.transfer"
  | "students.transfer_import"
  | "homework.admin_delete"
  | "grade.admin_save"
  | "homework.force_close"
  | "homework.create"
  | "homework.update"
  | "grade.save"
  | "activity.undo";

export type ActivityEntityType =
  | "account"
  | "class"
  | "assignment"
  | "grade"
  | "transfer"
  | "activity_log";

export type ActivityLogRow = {
  id: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: AppRole;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string;
  description: string;
  metadata: Record<string, unknown>;
  undoable: boolean;
  undone_at: string | null;
  undone_by: string | null;
  created_at: string;
  undoner?: { full_name: string } | null;
};

export const ACTION_LABELS: Record<string, string> = {
  "account.create": "إنشاء حساب",
  "account.delete": "حذف حساب",
  "account.bulk_delete": "حذف حسابات متعددة",
  "account.import": "استيراد حسابات",
  "account.toggle_active": "تغيير حالة حساب",
  "account.reset_password": "إعادة تعيين كلمة مرور",
  "account.code.update": "تعديل كود طالب",
  "class.create": "إنشاء صف",
  "class.update": "تعديل صف",
  "class.delete": "حذف صف",
  "class.assign": "ربط مستخدم بصف",
  "class.unassign": "فك ربط مستخدم من صف",
  "teacher.classes.update": "تعديل صفوف مُدرّس",
  "students.transfer": "نقل طلاب",
  "students.transfer_import": "استيراد نقل طلاب",
  "homework.admin_delete": "حذف واجب (إدارة)",
  "grade.admin_save": "حفظ درجة (إدارة)",
  "homework.force_close": "إغلاق واجبات متأخرة",
  "homework.create": "إنشاء واجب",
  "homework.update": "تعديل واجب",
  "grade.save": "حفظ درجة",
  "activity.undo": "تراجع عن عملية"
};

export const UNDOABLE_ACTIONS = new Set<ActivityAction>([
  "account.create",
  "account.delete",
  "class.create",
  "class.delete"
]);

export function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? action;
}

export function isUndoExpired(createdAt: string | Date, now = Date.now()) {
  const created = typeof createdAt === "string" ? Date.parse(createdAt) : createdAt.getTime();
  if (Number.isNaN(created)) return true;
  return now - created > UNDO_WINDOW_MS;
}

export function canUndoLog(
  log: Pick<ActivityLogRow, "action" | "undoable" | "undone_at" | "created_at">,
  now = Date.now()
) {
  return log.undoable && !log.undone_at && !isUndoExpired(log.created_at, now);
}

export function undoWindowLabel(createdAt: string, now = Date.now()) {
  const remaining = UNDO_WINDOW_MS - (now - Date.parse(createdAt));
  if (remaining <= 0) return "انتهت مهلة التراجع";
  const days = Math.ceil(remaining / (24 * 60 * 60 * 1000));
  return `متاح التراجع لمدة ${days} يوم`;
}
