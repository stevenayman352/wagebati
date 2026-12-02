begin;

-- The project is on Supabase Pro, so the per-object ceiling can be set well
-- above the Free plan's hard 50 MB. The app currently uses 2 GB, which is
-- enough for student videos and keeps storage use predictable. Keep this value
-- in sync with `lib/file-rules.ts` -> `PLATFORM_MAX_BYTES`.
--
-- REQUIRED ONE-TIME DASHBOARD STEP (SQL cannot do it):
--   Storage -> Settings -> Global file size limit = 2 GB
-- Bucket limits above the global limit are ignored, and the upload then fails
-- with "The object exceeded the maximum allowed size".

update storage.buckets
set file_size_limit = 2147483648,
    allowed_mime_types = array['video/mp4','video/quicktime','image/jpeg','image/png','image/webp','audio/mpeg']
where id in ('submissions', 'message-media', 'support-media');

-- Re-assert that the metadata tables do not carry an older, lower ceiling.
-- The earlier migration only knew about the two conversation/submission checks.
alter table public.messages
  drop constraint if exists messages_file_size_check;

alter table public.submissions
  drop constraint if exists submissions_video_size_check;

-- Support chat still had an explicit 250 MB checker, and its column was an
-- `integer` (which cannot hold 2 GB at all). Widen it before dropping the cap.
alter table public.support_messages
  alter column file_size type bigint,
  drop constraint if exists support_messages_file_size_check;

commit;
