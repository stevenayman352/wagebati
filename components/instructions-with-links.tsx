"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { extractLinks, externalHref } from "@/lib/linkify";

export function InstructionsWithLinks({
  defaultValue = "",
  name = "instructions",
  id = "instructions",
  label = "التعليمات",
  required = false
}: {
  defaultValue?: string;
  name?: string;
  id?: string;
  label?: string;
  required?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  const links = extractLinks(value);

  return (
    <div className="grid gap-1.5 md:col-span-2">
      <Label htmlFor={id}>{label}</Label>
      <textarea
        id={id}
        name={name}
        required={required}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="min-h-24 rounded-lg border border-border bg-background p-2.5 text-sm"
      />
      {links.length ? (
        <div className="flex flex-wrap gap-2 rounded-lg border border-sky-200/70 bg-sky-50/70 p-2">
          {links.map((href) => (
            <a
              key={href}
              href={externalHref(href)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-1 text-sm font-medium text-sky-600 underline underline-offset-2"
            >
              <Link2 className="size-3.5 shrink-0" />
              <span dir="ltr" className="max-w-full break-all">{href}</span>
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
