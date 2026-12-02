begin;

-- Track client-side media compression so we can measure how many uploads were
-- compressed vs. stored as-is. original_file_size is the picked/recorded size
-- before compression; file_size/video_size remains the stored size.
-- compression_status: compressed | skipped | failed | not_applicable | unknown
-- "unknown" covers rows created before this migration; original size was not recorded.

alter table public.messages
  add column if not exists original_file_size bigint
    check (original_file_size is null or original_file_size > 0),
  add column if not exists compression_status text
    check (compression_status is null or compression_status in ('compressed', 'skipped', 'failed', 'not_applicable', 'unknown'));

alter table public.submissions
  add column if not exists video_original_file_size bigint
    check (video_original_file_size is null or video_original_file_size > 0),
  add column if not exists video_compression_status text
    check (video_compression_status is null or video_compression_status in ('compressed', 'skipped', 'failed', 'not_applicable', 'unknown'));

alter table public.support_messages
  add column if not exists original_file_size bigint
    check (original_file_size is null or original_file_size > 0),
  add column if not exists compression_status text
    check (compression_status is null or compression_status in ('compressed', 'skipped', 'failed', 'not_applicable', 'unknown'));

-- Best-effort baseline for existing rows: we know stored size, not original pre-compression size.
update public.messages
set original_file_size = file_size,
    compression_status = 'unknown'
where file_size is not null
  and original_file_size is null;

update public.submissions
set video_original_file_size = video_size,
    video_compression_status = 'unknown'
where video_size is not null
  and video_original_file_size is null;

update public.support_messages
set original_file_size = file_size,
    compression_status = 'unknown'
where file_size is not null
  and original_file_size is null;

commit;
