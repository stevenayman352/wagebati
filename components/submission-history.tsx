"use client";

import { useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatAppDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Mic, VideoIcon, History } from "lucide-react";

type SubmissionImage = {
  id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  sort_number: number;
};

export type Submission = {
  id: string;
  attempt_number: number;
  video_path: string | null;
  video_name: string | null;
  voice_path: string | null;
  voice_name: string | null;
  submitted_at: string;
  submission_images?: SubmissionImage[] | null;
};

function formatDate(value: string) {
  return formatAppDate(value);
}

function SubmissionVideo({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  function setPlayback(r: 1 | 1.5 | 2) {
    setRate(r);
    if (ref.current) ref.current.playbackRate = r;
  }

  return (
    <div className="mb-2">
      <video
        ref={ref}
        controls
        playsInline
        preload="metadata"
        src={src}
        className="max-h-96 w-full rounded-lg border border-border/70"
        onLoadedMetadata={() => {
          if (ref.current) ref.current.playbackRate = rate;
        }}
      />
      <div className="mt-1 flex items-center gap-1" dir="ltr">
        <span className="text-xs text-muted-foreground">Speed</span>
        {([1, 1.5, 2] as const).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setPlayback(r)}
            className={cn(
              "rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors",
              rate === r
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:bg-muted"
            )}
            aria-label={`سرعة التشغيل ${r}x`}
            aria-pressed={rate === r}
          >
            {r}x
          </button>
        ))}
      </div>
    </div>
  );
}

export function SubmissionHistory({
  submissions,
  urls
}: {
  submissions: Submission[];
  urls: Record<string, string | null>;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="shrink-0 gap-1.5 text-xs">
          <History className="size-3.5" />
          محاولاتك ({submissions.length})
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[80dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>محاولاتك ({submissions.length})</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2.5">
          {submissions.map((s) => (
            <div key={s.id} className="rounded-[var(--radius-lg)] border border-border/70 bg-card p-4 shadow-card">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-primary">
                  <span className="flex size-6 items-center justify-center rounded-full bg-primary/12 text-xs font-extrabold">{s.attempt_number}</span>
                  محاولة {s.attempt_number}
                </span>
                <span className="text-xs text-muted-foreground">{formatDate(s.submitted_at)}</span>
              </div>
              {s.video_path ? <SubmissionVideo src={urls[`video-${s.id}`] ?? ""} /> : null}
              {s.voice_path ? (
                <div className="mb-2 flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2">
                  <Mic className="size-4 shrink-0 text-primary" />
                  <span className="text-xs text-muted-foreground">تسجيل صوتي</span>
                  <audio controls src={urls[`voice-${s.id}`] ?? ""} className="h-9 flex-1" />
                </div>
              ) : null}
              {(s.submission_images ?? []).length ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                  {(s.submission_images ?? [])
                    .slice()
                    .sort((a, b) => a.sort_number - b.sort_number)
                    .map((img) => (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img key={img.id} src={urls[`img-${img.id}`] ?? ""} alt={img.file_name} className="aspect-square w-full rounded-lg border border-border/70 object-cover" />
                    ))}
                </div>
              ) : null}
              {s.video_name || s.voice_name ? (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <VideoIcon className="size-3.5" />
                  {s.video_name || s.voice_name}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}