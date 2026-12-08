"use client";

import { cn } from "@/lib/utils";
import { externalHref, splitLinkifiedText } from "@/lib/linkify";

export function LinkifiedText({
  text,
  className,
  linkClassName
}: {
  text: string;
  className?: string;
  linkClassName?: string;
  returnTo?: string;
}) {
  const parts = splitLinkifiedText(text);
  if (parts.length === 0 || !parts.some((p) => p.type === "link")) return <span className={className}>{text}</span>;

  return (
    <span className={className}>
      {parts.map((part, i) =>
        part.type === "link" && part.href ? (
          <a
            key={i}
            href={externalHref(part.href)}
            target="_blank"
            rel="noopener noreferrer"
            className={cn("text-sky-500 underline underline-offset-2 break-all [overflow-wrap:anywhere]", linkClassName)}
          >
            {part.value}
          </a>
        ) : (
          <span key={i}>{part.value}</span>
        )
      )}
    </span>
  );
}
