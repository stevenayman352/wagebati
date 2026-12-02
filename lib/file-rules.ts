/**
 * Storage here is Supabase-backed. The project is on the Pro plan, where the
 * project-wide per-file limit can be set well above the Free plan's 50 MB. The
 * app currently uses 2 GB, which is enough for student videos while keeping
 * storage use predictable; raise it here and in the dashboard together.
 * This value must stay in sync with:
 *   - Storage -> Settings -> Global file size limit in the dashboard
 *   - `storage.buckets.file_size_limit` (see the video-limit migration)
 * A bucket limit above the global limit is ignored, and the upload then fails
 * with "The object exceeded the maximum allowed size".
 */
export const PLATFORM_MAX_BYTES = 2 * 1024 ** 3;

/**
 * Size client-side transcoding aims for. Hitting it keeps storage usage and
 * upload time down, but it is no longer a hard gate: when a transcode cannot
 * get under this target, the encoded file is still accepted up to the much
 * higher configured ceiling.
 */
export const SAFE_UPLOAD_BYTES = 24 * 1024 * 1024;

/**
 * MIME types storage will accept on the video buckets. Anything outside this
 * list is transcoded to MP4 in the browser first, which is also what keeps
 * playback working across devices.
 */
export const UPLOADABLE_VIDEO_MIMES = ["video/mp4", "video/quicktime"] as const;

/** Container formats we accept to read. All are transcoded to MP4 before upload. */
const READABLE_VIDEO_MIMES: readonly string[] = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",
  "video/3gpp2",
  "video/x-matroska",
  "video/x-msvideo",
  "video/x-m4v",
  "video/mpeg",
  "video/ogg"
];

/** Extension fallback for platforms that hand us a file with no MIME type. */
const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|qt|webm|3gp|3g2|mkv|avi|mpg|mpeg|ogv)$/i;

export type AcceptableKind = "video" | "image" | "voice";

export const MIME_LIMITS: Record<AcceptableKind, { mimes: readonly string[]; maxBytes: number }> = {
  video: {
    mimes: READABLE_VIDEO_MIMES,
    maxBytes: PLATFORM_MAX_BYTES
  },
  image: {
    mimes: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: 10 * 1024 * 1024
  },
  voice: {
    mimes: ["audio/mpeg"],
    maxBytes: 10 * 1024 * 1024
  }
};

export const MAX_UPLOAD_BYTES = PLATFORM_MAX_BYTES;

export const allowedMimeTypes = {
  video: MIME_LIMITS.video.mimes,
  image: MIME_LIMITS.image.mimes,
  voice: MIME_LIMITS.voice.mimes
} as const;

export function messageKindFromMime(mime: string): AcceptableKind | null {
  if (MIME_LIMITS.video.mimes.includes(mime)) return "video";
  if (MIME_LIMITS.image.mimes.includes(mime)) return "image";
  if (MIME_LIMITS.voice.mimes.includes(mime)) return "voice";
  return null;
}

/**
 * Whether a picked file is a video we can work with. Falls back to the file
 * extension because some Android screen recorders and file pickers hand over a
 * Blob with an empty or generic `type`.
 */
export function isReadableVideo(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (READABLE_VIDEO_MIMES.includes(mime)) return true;
  if (mime === "" && VIDEO_EXTENSIONS.test(file.name)) return true;
  return false;
}

/** Whether a file should be transcoded. Now true for every readable video so any
 *  input, regardless of size or container, is run through the compressor. */
export function needsVideoProcessing(file: File): boolean {
  return isReadableVideo(file);
}

/** The MIME type a video should be stored under once it has been transcoded. */
export function videoUploadMime(file: File): string {
  return (UPLOADABLE_VIDEO_MIMES as readonly string[]).includes((file.type || "").toLowerCase())
    ? file.type
    : "video/mp4";
}

export type ValidationResult =
  | { ok: true; kind: AcceptableKind }
  | { ok: false; message: string };

export function validateUploadFile(file: File): ValidationResult {
  const kind = messageKindFromMime(file.type);
  if (!kind) return { ok: false, message: "نوع الملف غير مسموح." };
  const limit = MIME_LIMITS[kind].maxBytes;
  if (file.size > limit) return { ok: false, message: "حجم الملف أكبر من الحد المسموح." };
  return { ok: true, kind };
}

export function allowedMimeFor(kind: AcceptableKind): string {
  return MIME_LIMITS[kind].mimes.join(",");
}

export function maxBytesFor(kind: AcceptableKind): number {
  return MIME_LIMITS[kind].maxBytes;
}
