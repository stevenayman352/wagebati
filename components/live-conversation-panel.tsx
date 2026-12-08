"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { ChatPanel } from "@/components/chat-panel";
import type { ThreadMessage } from "@/components/conversation-thread";

export function LiveConversationPanel({
  conversationId,
  dueAt,
  initialStatus,
  initial,
  signed,
  mineId,
  fill = false,
  showGrade = false,
  grade = null,
  maxGrade = 20
}: {
  conversationId: string;
  dueAt: string | null;
  initialStatus: string;
  initial: ThreadMessage[];
  signed: Record<string, string | null>;
  mineId: string;
  fill?: boolean;
  showGrade?: boolean;
  grade?: number | null;
  maxGrade?: number;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let disposed = false;
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`conv-status-${conversationId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${conversationId}` },
        (payload) => {
          const next = (payload.new as { status?: string }).status;
          if (next && !disposed) setStatus(next);
        }
      )
      .subscribe();

    // No mark-read here: `ChatPanel` -> `ConversationThread` already marks the
    // thread read once on mount and whenever the conversation changes. This
    // panel used to fire a third identical Server Action for the same view.

    const dueMs = dueAt ? new Date(dueAt).getTime() : null;
    const shouldTick = dueMs !== null && Date.now() <= dueMs;
    const timer = shouldTick
      ? setInterval(() => {
          if (disposed) return;
          const now = Date.now();
          setNowMs(now);
          if (dueMs !== null && now > dueMs && timer) clearInterval(timer);
        }, 30000)
      : null;

    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [conversationId, dueAt]);

  const dueMs = dueAt ? new Date(dueAt).getTime() : null;
  const overdue = dueMs !== null && nowMs > dueMs;
  const isClosed = status !== "active";
  const disabled = isClosed || overdue;

  return (
    <ChatPanel
      conversationId={conversationId}
      initial={initial}
      signed={signed}
      mineId={mineId}
      disabled={disabled}
      disabledLabel={isClosed ? undefined : "ط§ظ†طھظ‡ظ‰ ظ…ظˆط¹ط¯ ظ‡ط°ط§ ط§ظ„ظˆط§ط¬ط¨ ظˆظ„ط§ ظٹظ…ظƒظ† ط¥ط±ط³ط§ظ„ ط±ط³ط§ط¦ظ„ ط¬ط¯ظٹط¯ط©"}
      fill={fill}
      showGrade={showGrade}
      grade={grade}
      maxGrade={maxGrade}
    />
  );
}
