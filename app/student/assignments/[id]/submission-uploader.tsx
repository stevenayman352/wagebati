"use client";

import { useActionState, useRef, useState } from "react";
import { submitSubmissionAction } from "@/app/actions/student";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { uploadWithProgress, type UploadHandle } from "@/lib/upload";
import { VoiceRecorder } from "@/components/voice-recorder";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { maxBytesFor, allowedMimeFor, isReadableVideo, needsVideoProcessing, PLATFORM_MAX_BYTES } from "@/lib/file-rules";
import { compressImageFile, compressVideoFile, type CompressProgress } from "@/lib/compress";
import type { ActionState } from "@/lib/types";

const MAX_VOICE = maxBytesFor("voice");
const MAX_IMAGE = maxBytesFor("image");
const ALLOWED_VOICE = allowedMimeFor("voice").split(",");
const ALLOWED_IMAGE = allowedMimeFor("image").split(",");

const init: ActionState = { ok: false, message: "" };

type UploadProgress = { label: string; pct: number; handle: UploadHandle | null };

export function SubmissionUploader({ conversationId, nextAttempt }: { conversationId: string; nextAttempt: number }) {
  const [state, formAction, pending] = useActionState(submitSubmissionAction, init);
  const [mode, setMode] = useState<"video" | "voice">("video");
  const [mainFile, setMainFile] = useState<File | null>(null);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  async function uploadOne(file: File, prefix: string, label: string) {
    const ext = (file.name.split(".").pop() ?? "bin").toLowerCase();
    const path = `submissions/${conversationId}/${prefix}/${crypto.randomUUID()}.${ext}`;
    const handle = uploadWithProgress(file, path, {
      bucket: "submissions",
      onProgress: (pct) => setProgress((p) => (p ? { ...p, pct } : p))
    });
    setProgress({ label, pct: 0, handle });
    try {
      await handle.done;
    } finally {
      setProgress(null);
    }
    return path;
  }

  function cancelUpload() {
    progress?.handle?.cancel();
    setProgress(null);
  }

  async function handleSubmit() {
    setLocalError(null);
    if (!mainFile) {
      setLocalError("اختر ملف الحل أولًا.");
      return;
    }
    if (mode === "video") {
      if (!isReadableVideo(mainFile)) {
        setLocalError("الملف المختار ليس فيديو.");
        return;
      }
    } else if (!ALLOWED_VOICE.includes(mainFile.type)) {
      setLocalError("التسجيل الصوتي يجب أن يكون MP3.");
      return;
    }
    if (mode === "voice" && mainFile.size > MAX_VOICE) {
      setLocalError("حجم التسجيل أكبر من 10MB.");
      return;
    }
    const badImage = imageFiles.find((f) => !ALLOWED_IMAGE.includes(f.type) || f.size > MAX_IMAGE);
    if (badImage) {
      setLocalError("صورة غير صالحة: JPG/PNG/WebP حتى 10MB.");
      return;
    }

    try {
      const supabase = createSupabaseBrowserClient();
      const { data: rpcAttempt } = await supabase.rpc("next_attempt_number", {
        target_conversation: conversationId
      });
      const attempt = typeof rpcAttempt === "number" ? rpcAttempt : nextAttempt;

      let mainOut = mainFile;
      let mainOriginalSize = mainFile.size;
      let mainCompressionStatus: "compressed" | "skipped" | "failed" | "not_applicable" = "not_applicable";
      if (mode === "video" && needsVideoProcessing(mainFile)) {
        setProgress({ label: "جارٍ ضغط الفيديو...", pct: 0, handle: null });
        const onC: (p: CompressProgress) => void = (p) => setProgress((prev) => (prev ? { ...prev, pct: p.pct } : prev));
        const res = await compressVideoFile(mainFile, onC);
        mainOut = res.file;
        mainOriginalSize = res.originalSize;
        mainCompressionStatus = res.status;
        setProgress(null);
        if (mainOut.size > PLATFORM_MAX_BYTES) {
          setLocalError("حجم الفيديو أكبر من الحد المسموح (2GB). جرّب فيديو أقصر أو بجودة أقل.");
          return;
        }
      } else if (mode === "video") {
        mainCompressionStatus = "skipped";
      }

      setProgress({ label: "جارٍ ضغط الصور...", pct: 0, handle: null });
      const compressedImages = await Promise.all(
        imageFiles.map((img) =>
          compressImageFile(img, (p) =>
            setProgress((prev) => (prev ? { ...prev, pct: p.pct } : prev))
          )
        )
      );
      setProgress(null);

      const mainPath = await uploadOne(mainOut, `${attempt}`, mode === "video" ? "جارٍ رفع الفيديو..." : "جارٍ رفع الصوت...");

      const images: { path: string; name: string; mime: string; size: number; originalSize: number; compressionStatus: "compressed" | "skipped" | "failed" }[] = [];
      for (const res of compressedImages) {
        const p = await uploadOne(res.file, `${attempt}/images`, "جارٍ رفع صورة...");
        images.push({
          path: p,
          name: res.file.name,
          mime: res.file.type,
          size: res.file.size,
          originalSize: res.originalSize,
          compressionStatus: res.status === "not_applicable" ? "skipped" : res.status
        });
      }

      const form = formRef.current;
      const set = (name: string, value: string) => {
        (form!.elements.namedItem(name) as HTMLInputElement).value = value;
      };
      set("attempt", String(attempt));
      set(mode === "video" ? "videoPath" : "voicePath", mainPath);
      set(mode === "video" ? "videoName" : "voiceName", mainOut.name);
      set(mode === "video" ? "videoMime" : "voiceMime", mainOut.type);
      set(mode === "video" ? "videoSize" : "voiceSize", String(mainOut.size));
      set(mode === "video" ? "videoOriginalSize" : "voiceOriginalSize", String(mainOriginalSize));
      set(mode === "video" ? "videoCompressionStatus" : "voiceCompressionStatus", mainCompressionStatus);
      set("imagesJson", JSON.stringify(images));
      formRef.current!.requestSubmit();
    } catch (e) {
      setProgress(null);
      setLocalError(e instanceof Error ? e.message : "فشل رفع الملفات.");
    }
  }

  async function handleMainPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (file) setMainFile(file);
  }

  return (
    <form ref={formRef} action={formAction} className="grid gap-4">
      <input type="hidden" name="conversationId" value={conversationId} />
      <input type="hidden" name="attempt" />
      <input type="hidden" name="videoPath" />
      <input type="hidden" name="videoName" />
      <input type="hidden" name="videoMime" />
      <input type="hidden" name="videoSize" />
      <input type="hidden" name="videoOriginalSize" />
      <input type="hidden" name="videoCompressionStatus" />
      <input type="hidden" name="voicePath" />
      <input type="hidden" name="voiceName" />
      <input type="hidden" name="voiceMime" />
      <input type="hidden" name="voiceSize" />
      <input type="hidden" name="voiceOriginalSize" />
      <input type="hidden" name="voiceCompressionStatus" />
      <input type="hidden" name="imagesJson" />
      <div className="flex gap-2">
        <Button type="button" variant={mode === "video" ? "default" : "outline"} size="sm" onClick={() => { setMode("video"); setMainFile(null); }}>
          فيديو الحل
        </Button>
        <Button type="button" variant={mode === "voice" ? "default" : "outline"} size="sm" onClick={() => { setMode("voice"); setMainFile(null); }}>
          تسجيل صوتي
        </Button>
      </div>

      {mode === "voice" ? (
        <div className="grid gap-2">
          <Label>سجّل صوتك (حتى 10 دقائق)</Label>
          <VoiceRecorder onRecorded={(file) => setMainFile(file)} disabled={progress !== null} uploading={progress !== null} />
        </div>
      ) : (
        <div className="grid gap-2">
          <Label htmlFor="main-file">ملف الفيديو (أي صيغة، أي مدة)</Label>
          <input
            id="main-file"
            ref={videoInputRef}
            type="file"
            accept={allowedMimeFor("video")}
            className="block w-full max-w-full min-w-0 cursor-pointer rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm file:me-2 file:rounded-md file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:font-medium file:text-primary"
            onChange={(e) => void handleMainPick(e)}
          />
        </div>
      )}
      {mainFile ? (
        <p className="min-w-0 max-w-full truncate text-sm text-muted-foreground" dir="auto" title={mainFile.name}>
          {mainFile.name}
        </p>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor="image-files">صور توضيحية (اختياري، حتى 10 صور)</Label>
        <input
          id="image-files"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="block w-full max-w-full min-w-0 cursor-pointer rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm file:me-2 file:rounded-md file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:font-medium file:text-primary"
          onChange={(e) => setImageFiles(Array.from(e.target.files ?? []).slice(0, 10))}
        />
      </div>

      {progress ? (
        <div dir="ltr" className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
          <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="text-xs font-semibold text-primary">{progress.label}</span>
          <Progress value={progress.pct} className="h-1.5 flex-1" />
          <span className="min-w-9 text-right text-xs tabular-nums text-muted-foreground">{progress.pct}%</span>
          {progress.handle ? (
            <Button type="button" variant="ghost" size="sm" onClick={cancelUpload}>
              إلغاء
            </Button>
          ) : null}
        </div>
      ) : null}

      <Button type="button" disabled={pending || progress !== null || !mainFile} onClick={() => void handleSubmit()}>
        {progress ? "جار الرفع..." : pending ? "جار الإرسال..." : `إرسال الحل (محاولة ${nextAttempt})`}
      </Button>

      {localError ? <p className="text-sm text-destructive">{localError}</p> : null}
      {state.message ? (
        <p className={`text-sm ${state.ok ? "text-primary" : "text-destructive"}`}>{state.message}</p>
      ) : null}
    </form>
  );
}