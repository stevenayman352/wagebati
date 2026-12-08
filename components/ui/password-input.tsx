"use client";

import * as React from "react";
import { unstable_PasswordToggleField as PasswordToggleField } from "radix-ui";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

function PasswordInput({
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "type" | "autoComplete"> & {
  autoComplete?: "current-password" | "new-password";
}) {
  return (
    <PasswordToggleField.Root>
      <span className="relative block">
        <PasswordToggleField.Input
          data-slot="input"
          dir="ltr"
          className={cn(
            "h-10 w-full min-w-0 rounded-xl border border-input bg-background/80 py-2 pl-3 pr-10 text-base shadow-[0_1px_2px_oklch(0.25_0.03_258/0.03)] transition-[border-color,box-shadow,background-color] outline-none placeholder:text-muted-foreground/80 hover:border-border/90 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted/50 disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
            className
          )}
          {...props}
        />
        <PasswordToggleField.Toggle
          aria-label="إظهار كلمة المرور"
          className="absolute right-2.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        >
          <PasswordToggleField.Icon
            visible={<EyeOff className="size-4" />}
            hidden={<Eye className="size-4" />}
          />
        </PasswordToggleField.Toggle>
      </span>
    </PasswordToggleField.Root>
  );
}

export { PasswordInput };