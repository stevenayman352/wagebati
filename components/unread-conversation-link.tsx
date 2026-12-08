"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { setConversationUnreadAction } from "@/app/actions/messages";
import { cn } from "@/lib/utils";

/**
 * A single click opens the conversation; a double click toggles the manual
 * "unread" marker instead. We have to wait one double-click window before
 * navigating, otherwise the first click would leave the page and the second
 * click would never reach the row.
 */
const DOUBLE_CLICK_WINDOW_MS = 220;

export function UnreadConversationLink({
  href,
  conversationId,
  initialUnread = false,
  className,
  children
}: {
  href: string;
  conversationId?: string | null;
  initialUnread?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [unread, setUnread] = useState(initialUnread);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (clickTimer.current) clearTimeout(clickTimer.current);
    };
  }, []);

  const navigate = () => router.push(href);

  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    // Keep Ctrl/Cmd/Shift/middle-click behaving like a real link.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    if (!conversationId) {
      navigate();
      return;
    }
    if (clickTimer.current) return;
    clickTimer.current = setTimeout(() => {
      clickTimer.current = null;
      navigate();
    }, DOUBLE_CLICK_WINDOW_MS);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
    if (!conversationId) {
      navigate();
      return;
    }
    const next = !unread;
    setUnread(next);
    void setConversationUnreadAction(conversationId, next);
  };

  return (
    <Link
      href={href}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      title={conversationId ? "انقر مرتين لتبديل حالة القراءة" : undefined}
      data-unread={unread ? "true" : undefined}
      className={cn(
        "relative transition-shadow duration-300",
        unread && "ring-2 ring-sky-400/70 ring-offset-2 ring-offset-background",
        className
      )}
    >
      {children}
      {unread ? <span className="sr-only">غير مقروء</span> : null}
      {conversationId ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute -end-1 -top-1 z-20 size-3 rounded-full bg-sky-500 ring-2 ring-card transition-all duration-300",
            unread ? "scale-100 opacity-100 animate-pop" : "scale-0 opacity-0"
          )}
        />
      ) : null}
    </Link>
  );
}
