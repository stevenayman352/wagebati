const UNSAFE_CODE_CHARS = /[/\\\u0000-\u001f]/g;

/**
 * `{code}` for the first submission, then `{code}-1`, `{code}-2`, …
 * The number is a single sequence per student shared by video and voice; the
 * extension keeps the two kinds apart (`code.mp4`, `code-1.mp3`).
 */
export function buildStudentSubmissionName(code: string, number: number): string {
  const safeCode = code.trim().replace(UNSAFE_CODE_CHARS, "_");
  if (!safeCode) throw new Error("student code is required");
  if (!Number.isInteger(number) || number < 1) {
    throw new Error("submission number must be a positive integer");
  }
  return number === 1 ? safeCode : `${safeCode}-${number - 1}`;
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3"
};

const ALLOWED_EXTENSIONS = new Set(Object.values(EXTENSION_BY_MIME));

/**
 * The extension the stored object keeps. Prefers the uploaded file's own
 * extension when it is one we accept, otherwise falls back to the MIME type
 * (some pickers hand over a file with no extension).
 */
export function submissionExtension(
  fileName: string | null | undefined,
  mimeType: string
): string | null {
  const fromName = fileName?.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase();
  if (fromName && ALLOWED_EXTENSIONS.has(fromName)) return fromName;
  return EXTENSION_BY_MIME[mimeType.toLowerCase()] ?? null;
}

/**
 * Keeps the `message-media/{conversationId}/` prefix intact — the storage RLS
 * policy parses it — and only changes the last path segment.
 */
export function buildStudentSubmissionStoragePath(
  conversationId: string,
  code: string,
  number: number,
  extension: string
): string {
  return `message-media/${conversationId}/${buildStudentSubmissionName(code, number)}.${extension}`;
}
