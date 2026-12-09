import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export type UploadHandle = {
  done: Promise<void>;
  cancel: () => void;
};

function translateUploadError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("mime") || lower.includes("not supported") || lower.includes("content type")) {
    return "نوع الملف غير مدعوم على الخادم (فيديو MP4/MOV، صور JPG/PNG/WebP).";
  }
  if (lower.includes("size") || lower.includes("too large") || lower.includes("exceeds") || lower.includes("limit")) {
    return "حجم الملف أكبر من الحد المسموح.";
  }
  if (
    (lower.includes("exp") && lower.includes("claim")) ||
    lower.includes("jwt expired") ||
    (lower.includes("jwt") && lower.includes("expired")) ||
    lower.includes("timestamp check failed")
  ) {
    return "انتهت الجلسة. حدّث الصفحة ثم أعد المحاولة.";
  }
  if (lower.includes("permission") || lower.includes("policy") || lower.includes("forbidden") || lower.includes("access")) {
    return "غير مصرح لك برفع هذا الملف.";
  }
  return ["فشل الرفع.", "يبدو أن شيئًا ما لم يعمل.", ""].some((f) => f === raw)
    ? raw
    : `${raw} — تحقق من إعدادات التخزين.`;
}

/**
 * Shared XHR body for both upload flavours. `resolveAuth` returns the headers to
 * send, or throws to abort — which is how a missing session is rejected before
 * any bytes go out.
 */
function startUpload(
  file: File,
  resolveAuth: () => Promise<Record<string, string>>,
  onProgress?: (percent: number) => void
): UploadHandle {
  let resolveDone: () => void = () => {};
  let rejectDone: (reason: Error) => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const run = (async () => {
    let headers: Record<string, string>;
    try {
      headers = await resolveAuth();
    } catch (error) {
      rejectDone(error instanceof Error ? error : new Error("تعذر الاتصال بالخادم."));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", headers.__url as string);
    for (const [key, value] of Object.entries(headers)) {
      if (key === "__url") continue;
      xhr.setRequestHeader(key, value);
    }
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.setRequestHeader("x-upsert", "false");

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolveDone();
        return;
      }
      let message = "فشل الرفع.";
      try {
        const json = JSON.parse(xhr.responseText);
        message = json.message ?? json.error ?? message;
      } catch {
        /* ignore */
      }
      rejectDone(new Error(translateUploadError(message)));
    };
    xhr.onerror = () => rejectDone(new Error("تعذر الاتصال بالخادم."));
    xhr.onabort = () => rejectDone(new Error("أُلغي الرفع."));

    xhr.send(file);
    return xhr;
  })();

  return {
    done,
    cancel() {
      void run.then((xhr) => {
        if (xhr) xhr.abort();
      });
    }
  };
}

/**
 * Uploads with the caller's session. This is the path every signed-in user takes
 * for assignment messages and support messages.
 */
export function uploadWithProgress(
  file: File,
  path: string,
  opts: { bucket: string; onProgress?: (percent: number) => void }
): UploadHandle {
  const host = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  return startUpload(
    file,
    async () => {
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase.auth.getSession();
      let session = data.session;
      const expiresAt = session?.expires_at ? session.expires_at * 1000 : 0;
      if (!session?.access_token || expiresAt <= Date.now() + 30_000) {
        const refreshed = await supabase.auth.refreshSession();
        session = refreshed.data.session ?? session;
      }
      const token = session?.access_token;
      if (!token) throw new Error("انتهت الجلسة. حدّث الصفحة ثم سجّل الدخول مرة أخرى.");
      return {
        __url: `${host}/storage/v1/object/${opts.bucket}/${path}`,
        apikey: anon,
        Authorization: `Bearer ${token}`
      };
    },
    opts.onProgress
  );
}

/**
 * Uploads to a Supabase *signed upload URL* instead of the object endpoint.
 *
 * A guest has no session, so `uploadWithProgress` cannot serve them — it
 * hard-requires an access token. A signed upload target is issued by the server
 * once the guest's capability token checks out, and carries its own short-lived
 * `signedToken` in place of a session. That keeps large videos flowing
 * browser -> storage directly, with the same XHR progress reporting, and without
 * the file ever passing through the Next server.
 */
export function uploadToSignedUrl(
  file: File,
  signedUrl: string,
  signedToken: string,
  opts: { onProgress?: (percent: number) => void } = {}
): UploadHandle {
  return startUpload(
    file,
    async () => ({ __url: signedUrl, Authorization: `Bearer ${signedToken}` }),
    opts.onProgress
  );
}
