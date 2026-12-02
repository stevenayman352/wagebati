"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { checkAccountCodeAction } from "@/app/actions/admin";
import type { CodeCheckResult } from "@/lib/types";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

const DEBOUNCE_MS = 450;

/**
 * Code input that asks the server, while typing, whether the code is free.
 * Works uncontrolled (give it `name` for form submission) or controlled
 * (`value` + `onChange`). The check only runs after the admin edits the value.
 */
export function CodeCheckInput({
  id,
  name,
  placeholder,
  className,
  disabled,
  value: controlledValue,
  onChange
}: {
  id?: string;
  name?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  value?: string;
  onChange?: (value: string) => void;
}) {
  const [internalValue, setInternalValue] = useState("");
  const [result, setResult] = useState<CodeCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const dirtyRef = useRef(false);
  const requestRef = useRef(0);

  const value = controlledValue ?? internalValue;

  useEffect(() => {
    if (!dirtyRef.current) return;

    const code = value.trim().toLowerCase();
    if (!code) return;

    const timer = setTimeout(() => {
      const requestId = ++requestRef.current;
      startTransition(async () => {
        try {
          const response = await checkAccountCodeAction(code);
          if (requestId !== requestRef.current) return;
          setResult(response);
        } catch {
          if (requestId !== requestRef.current) return;
          setResult({ valid: true, available: false, message: "تعذر التحقق من الكود، حاول مجددًا." });
        } finally {
          if (requestId === requestRef.current) setChecking(false);
        }
      });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [value]);

  const handleChange = (next: string) => {
    dirtyRef.current = true;
    requestRef.current += 1;
    if (onChange) onChange(next);
    if (controlledValue === undefined) setInternalValue(next);

    if (!next.trim()) {
      setResult(null);
      setChecking(false);
    } else {
      setChecking(true);
    }
  };

  return (
    <div className="grid gap-1.5">
      <Input
        id={id}
        name={name}
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        placeholder={placeholder}
        dir="ltr"
        className={`text-center ${className ?? ""}`}
        disabled={disabled}
        autoComplete="off"
      />
      {checking ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> جار التحقق من الكود...
        </p>
      ) : result ? (
        <p
          className={`flex items-center gap-1.5 text-xs ${
            result.available ? "text-success" : "text-destructive"
          }`}
        >
          {result.available ? (
            <CheckCircle2 className="size-3.5" />
          ) : (
            <AlertCircle className="size-3.5" />
          )}
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
