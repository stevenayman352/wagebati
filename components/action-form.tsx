"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/types";

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  className?: string;
  submitLabel?: string;
};

const initialState: ActionState = { ok: false, message: "" };

export function ActionForm({ action, children, className, submitLabel = "حفظ" }: Props) {
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form action={formAction} className={className}>
      {children}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "جارٍ الحفظ..." : submitLabel}
      </Button>
      {state.message ? (
        <p
          role="status"
          aria-live="polite"
          className={`rounded-xl px-3 py-2 text-sm ${state.ok ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}