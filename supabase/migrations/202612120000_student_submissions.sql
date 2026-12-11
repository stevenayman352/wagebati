begin;

-- ---------------------------------------------------------------------------
-- Student video/voice submission registry
--
-- Chat media used to keep the UUID name it was uploaded under. Students'
-- homework videos and voice notes are now renamed to their code (2504012.mp4,
-- 2504012-1.mp3, …) and recorded here so the database has a durable list of
-- what was submitted, even if the message row is later hidden.
--
-- This is a new table, separate from the legacy `submissions` table.
-- ---------------------------------------------------------------------------

-- One sequence per student, shared by video and voice: the extension keeps the
-- two kinds distinct and the number stays unique across both.
create table public.student_submission_counters (
  student_id uuid primary key references public.profiles(id) on delete cascade,
  last_number integer not null default 0 check (last_number >= 0)
);

create or replace function public.next_student_submission_number(p_student uuid)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.student_submission_counters (student_id, last_number)
  values (p_student, 1)
  on conflict (student_id) do update
    set last_number = public.student_submission_counters.last_number + 1
  returning last_number;
$$;

revoke all on function public.next_student_submission_number(uuid) from public;
revoke all on function public.next_student_submission_number(uuid) from anon;
revoke all on function public.next_student_submission_number(uuid) from authenticated;
grant execute on function public.next_student_submission_number(uuid) to service_role;

create table public.student_submissions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  student_code text not null,
  student_name text not null,
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  assignment_title text not null,
  kind text not null check (kind in ('video', 'voice')),
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint,
  original_file_size bigint,
  compression_status text,
  duration_seconds integer,
  is_graded boolean not null default false,
  created_at timestamptz not null default now()
);

comment on table public.student_submissions is
  'Registry of student video/voice homework messages, named by student code. Not the legacy submissions table.';

create index student_submissions_conversation_idx on public.student_submissions (conversation_id);
create index student_submissions_assignment_idx on public.student_submissions (assignment_id);
create index student_submissions_student_idx on public.student_submissions (student_id);
create index student_submissions_pending_idx on public.student_submissions (is_graded) where is_graded = false;

-- The message row is the source of truth: a video/voice message inserted by a
-- student creates exactly one registry row. Do nothing if it is already there.
create or replace function public.record_student_submission()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_id uuid;
  v_student_code text;
  v_student_name text;
  v_assignment_id uuid;
  v_assignment_title text;
  v_is_graded boolean;
begin
  if new.sender_role <> 'student' or new.kind not in ('video', 'voice') or new.storage_path is null then
    return new;
  end if;

  select c.student_id, p.code, p.full_name, a.id, a.title
    into v_student_id, v_student_code, v_student_name, v_assignment_id, v_assignment_title
  from public.conversations c
  join public.profiles p on p.id = c.student_id
  join public.assignments a on a.id = c.assignment_id
  where c.id = new.conversation_id;

  if v_student_id is null then
    return new;
  end if;

  select exists (
    select 1 from public.grades g where g.conversation_id = new.conversation_id
  ) into v_is_graded;

  insert into public.student_submissions (
    message_id,
    conversation_id,
    student_id,
    student_code,
    student_name,
    assignment_id,
    assignment_title,
    kind,
    storage_path,
    file_name,
    mime_type,
    file_size,
    original_file_size,
    compression_status,
    duration_seconds,
    is_graded
  ) values (
    new.id,
    new.conversation_id,
    v_student_id,
    v_student_code,
    v_student_name,
    v_assignment_id,
    v_assignment_title,
    new.kind,
    new.storage_path,
    coalesce(new.file_name, v_student_code),
    coalesce(new.mime_type, ''),
    new.file_size,
    new.original_file_size,
    new.compression_status,
    new.duration_seconds,
    v_is_graded
  )
  on conflict (message_id) do nothing;

  return new;
end;
$$;

drop trigger if exists record_student_submission on public.messages;
create trigger record_student_submission
  after insert on public.messages
  for each row execute function public.record_student_submission();

-- Keep is_graded in sync when a teacher grades (or the grade is removed).
create or replace function public.sync_student_submission_graded()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    update public.student_submissions
    set is_graded = false
    where conversation_id = old.conversation_id;
    return old;
  end if;

  update public.student_submissions
  set is_graded = true
  where conversation_id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists sync_student_submission_graded on public.grades;
create trigger sync_student_submission_graded
  after insert or update or delete on public.grades
  for each row execute function public.sync_student_submission_graded();

alter table public.student_submission_counters enable row level security;
alter table public.student_submissions enable row level security;

create policy "student_submissions readable"
  on public.student_submissions
  for select
  using (public.is_admin() or public.can_access_conversation(conversation_id));

-- ---------------------------------------------------------------------------
-- Reconcile: drop registry rows whose object is gone and mark the message so
-- the status scan stops counting it. `storage_path` itself is kept: the
-- messages_check constraint requires it for video/voice rows.
-- ---------------------------------------------------------------------------
create or replace function public.reconcile_student_submission_storage()
returns integer
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_deleted integer := 0;
begin
  with missing as (
    delete from public.student_submissions ss
    where not exists (
      select 1
      from storage.objects o
      where o.bucket_id = 'message-media'
        and o.name = ss.storage_path
    )
    returning ss.message_id
  ),
  marked as (
    update public.messages m
    set deleted_from_storage_at = now()
    where m.id in (select message_id from missing)
      and m.deleted_from_storage_at is null
    returning m.id
  )
  select count(*) into v_deleted from missing;

  return v_deleted;
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'student-submissions-reconcile';
    perform cron.schedule(
      'student-submissions-reconcile',
      '0 21 * * 5',
      $cron$select public.reconcile_student_submission_storage();$cron$
    );
  end if;
end;
$$;

commit;
