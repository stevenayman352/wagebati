"use client";

import { PLATFORM_MAX_BYTES, SAFE_UPLOAD_BYTES, UPLOADABLE_VIDEO_MIMES } from "@/lib/file-rules";

const IMAGE_MAX_DIM = 1280;
const IMAGE_JPEG_QUALITY = 0.75;
const IMAGE_TARGET_BYTES = 200 * 1024;
const IMAGE_MIN_QUALITY = 0.4;
const VIDEO_MAX_DIM = 540;
const VIDEO_FPS_CAP = 24;
const VIDEO_AUDIO_KBPS = 64;
const VIDEO_MIN_BITRATE_KBPS = 1;
const VIDEO_MAX_BITRATE_KBPS = 1200;
/** How many times an overshooting encode is retried at a lower bitrate. */
const VIDEO_MAX_COMPRESS_ATTEMPTS = 3;
/**
 * ffmpeg.wasm has to hold the whole source in WebAssembly memory. Pulling a
 * multi-hundred-megabyte phone video in can crash the tab on mobile, so files
 * above this size are uploaded as-is when storage already accepts their type.
 * They are still inside the configured ceiling, so the upload succeeds.
 */
const MAX_COMPRESS_INPUT_BYTES = 900 * 1024 * 1024;
/**
 * No size floor for video any more: every source that is worth transcoding goes
 * through ffmpeg. Small files usually come back untouched because the encoder
 * only replaces them when it produces something smaller.
 */
const VIDEO_MIN_BYTES_TO_COMPRESS = 0;

export type CompressProgress = {
  stage: "image" | "video" | "none";
  pct: number;
};

export type CompressionStatus = "compressed" | "skipped" | "failed" | "not_applicable";

export type CompressResult = {
  file: File;
  originalSize: number;
  status: CompressionStatus;
};

export async function compressImageFile(file: File, onProgress?: (p: CompressProgress) => void): Promise<CompressResult> {
  const originalSize = file.size;
  try {
    if (!("createImageBitmap" in window)) return { file, originalSize, status: "skipped" };

    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_MAX_DIM / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return { file, originalSize, status: "skipped" };
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    let blob: Blob | null = null;
    let quality = IMAGE_JPEG_QUALITY;
    while (blob === null || blob.size > IMAGE_TARGET_BYTES) {
      blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      if (quality <= IMAGE_MIN_QUALITY) break;
      quality = Math.max(IMAGE_MIN_QUALITY, quality - 0.1);
    }
    if (!blob) return { file, originalSize, status: "failed" };

    const out = new Blob([blob], { type: "image/jpeg" });
    if (out.size >= file.size) return { file, originalSize, status: "skipped" };

    onProgress?.({ stage: "image", pct: 100 });
    const baseName = file.name.replace(/\.[^.]+$/, "");
    return {
      file: new File([out], `${baseName}.jpg`, { type: "image/jpeg", lastModified: Date.now() }),
      originalSize,
      status: "compressed"
    };
  } catch {
    return { file, originalSize, status: "failed" };
  }
}

export type VideoResult = CompressResult & { skipped?: boolean };

function probeDurationSeconds(file: File, timeoutMs = 8000): Promise<number> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      resolve(value);
    };

    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    el.preload = "metadata";
    el.muted = true;
    el.onloadedmetadata = () => finish(Number.isFinite(el.duration) ? el.duration : 0);
    el.onerror = () => finish(0);
    setTimeout(() => finish(0), timeoutMs);
    el.src = url;
  });
}

/**
 * Picks an audio bitrate that leaves most of the byte budget for video. Long
 * clips get lower-quality audio rather than pushing the whole file over the
 * compression target; dialogue is still intelligible at 32 kbps mono.
 */
function planAudioKbps(durationSeconds: number, targetBytes: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return VIDEO_AUDIO_KBPS;
  const budgetKbps = (targetBytes * 8) / durationSeconds / 1000;
  return Math.max(32, Math.min(VIDEO_AUDIO_KBPS, Math.floor(budgetKbps * 0.25)));
}

/**
 * Picks a video bitrate that aims to land the encode under `targetBytes` for
 * this clip's length. Screen recordings of a static screen compress extremely
 * well, so most clips stay comfortably inside the target. If the first pass
 * still overshoots, `compressVideoFile` retries from the measured size instead
 * of trusting this estimate.
 */
function planVideoBitrateKbps(durationSeconds: number, targetBytes: number, audioKbps: number): number {
  const audioBits = audioKbps * 1000;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return VIDEO_MAX_BITRATE_KBPS;
  const budgetBits = targetBytes * 8 - audioBits * durationSeconds;
  const kbps = Math.floor(budgetBits / durationSeconds / 1000);
  if (!Number.isFinite(kbps)) return VIDEO_MAX_BITRATE_KBPS;
  return Math.max(VIDEO_MIN_BITRATE_KBPS, Math.min(VIDEO_MAX_BITRATE_KBPS, kbps));
}

/**
 * Transcodes a video in the browser with ffmpeg.wasm: H.264/AAC MP4 at up to
 * 720p / 30fps, with the bitrate derived from the clip duration so the encode
 * aims to fit under `SAFE_UPLOAD_BYTES`. Compression is an optimisation rather
 * than a hard gate: if ffmpeg fails, or the result is still above the target,
 * the caller can still upload it up to `PLATFORM_MAX_BYTES`.
 *
 * Audio is re-encoded to AAC rather than stream-copied. A `copy` of the source
 * track fails outright on the containers Android screen recorders produce,
 * which used to throw and fall through to the untouched original file.
 *
 * The ffmpeg instance is always terminated. Leaving a 30 MB wasm core plus a
 * decoded frame buffer alive made each later attempt in the same page more
 * likely to run out of memory, so the failure appeared intermittently.
 */
export async function compressVideoFile(file: File, onProgress?: (p: CompressProgress) => void): Promise<VideoResult> {
  const originalSize = file.size;
  if (file.size < VIDEO_MIN_BYTES_TO_COMPRESS) {
    return { file, originalSize, status: "skipped", skipped: true };
  }

  // Never pull a huge MP4/MOV into wasm memory on a phone when it already fits
  // under the ceiling. Storage accepts its type, so send it untouched. Files
  // over the ceiling still get a compression attempt because that is the only
  // way they can become uploadable.
  const storableMime = (UPLOADABLE_VIDEO_MIMES as readonly string[]).includes((file.type || "").toLowerCase());
  if (file.size > MAX_COMPRESS_INPUT_BYTES && file.size <= PLATFORM_MAX_BYTES && storableMime) {
    return { file, originalSize, status: "skipped", skipped: true };
  }

  const ffmpegRef = { current: null as { terminate: () => void } | null };

  try {
    const duration = await probeDurationSeconds(file);
    const audioKbps = planAudioKbps(duration, SAFE_UPLOAD_BYTES);

    const [{ FFmpeg }, { fetchFile }] = await Promise.all([
      import("@ffmpeg/ffmpeg"),
      import("@ffmpeg/util")
    ]);

    const ffmpeg = new FFmpeg();
    ffmpegRef.current = ffmpeg;
    ffmpeg.on("progress", ({ progress }) => {
      const pct = Math.max(0, Math.min(1, progress));
      onProgress?.({ stage: "video", pct: Math.round(pct * 100) });
    });

    const base = `${location.origin}/ffmpeg`;
    await ffmpeg.load({
      coreURL: `${base}/ffmpeg-core.js`,
      wasmURL: `${base}/ffmpeg-core.wasm`,
      classWorkerURL: `${base}/ffmpeg-worker.js`
    });

    const inputName = "input";
    const outputName = "output.mp4";
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    const encode = async (bitrateKbps: number): Promise<Blob | null> => {
      const ret = await ffmpeg.exec([
        "-i", inputName,
        "-c:a", "aac",
        "-b:a", `${audioKbps}k`,
        "-ac", audioKbps <= 48 ? "1" : "2",
        "-c:v", "libx264",
        "-profile:v", "main",
        "-preset", "ultrafast",
        "-b:v", `${bitrateKbps}k`,
        "-maxrate", `${bitrateKbps}k`,
        "-bufsize", `${bitrateKbps * 2}k`,
        "-vf", `scale=min(${VIDEO_MAX_DIM},iw):-2`,
        "-r", String(VIDEO_FPS_CAP),
        "-movflags", "+faststart",
        "-pix_fmt", "yuv420p",
        outputName
      ]);
      if (ret !== 0) return null;
      const data = await ffmpeg.readFile(outputName);
      return new Blob([new Uint8Array(data as Uint8Array<ArrayBufferLike>)], { type: "video/mp4" });
    };

    let kbps = planVideoBitrateKbps(duration, SAFE_UPLOAD_BYTES, audioKbps);
    let blob = await encode(kbps);

    // An overshooting pass is retried from the measured output size, not from
    // another estimate. The loop is bounded so a pathological input cannot keep
    // the CPU busy indefinitely; the last result is still uploadable when it is
    // under the much larger platform ceiling.
    for (let attempt = 1; attempt < VIDEO_MAX_COMPRESS_ATTEMPTS; attempt++) {
      if (!blob || blob.size <= SAFE_UPLOAD_BYTES) break;
      const nextKbps = Math.max(
        VIDEO_MIN_BITRATE_KBPS,
        Math.floor((kbps * SAFE_UPLOAD_BYTES) / blob.size * 0.85)
      );
      if (nextKbps >= kbps) break;
      kbps = nextKbps;
      await ffmpeg.deleteFile(outputName).catch(() => {});
      blob = await encode(kbps);
    }

    await ffmpeg.deleteFile(inputName).catch(() => {});

    if (!blob) return { file, originalSize, status: "failed", skipped: true };

    // Keep the original only when it is both smaller and still inside the
    // ceiling. An original over the ceiling must never win just because the
    // encoder happened to produce something even larger.
    const originalTooBig = file.size > PLATFORM_MAX_BYTES;
    if (blob.size >= file.size && !originalTooBig) {
      return { file, originalSize, status: "skipped", skipped: true };
    }

    onProgress?.({ stage: "video", pct: 100 });
    const baseName = file.name.replace(/\.[^.]+$/, "") || "video";
    return {
      file: new File([blob], `${baseName}.mp4`, { type: "video/mp4", lastModified: Date.now() }),
      originalSize,
      status: "compressed"
    };
  } catch {
    return { file, originalSize, status: "failed", skipped: true };
  } finally {
    try {
      ffmpegRef.current?.terminate();
    } catch {
      /* already gone */
    }
  }
}
