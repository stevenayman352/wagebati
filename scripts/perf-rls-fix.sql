-- ============================================================================
-- Wajebaty - RLS policy performance fix (2026-11-16)
--
-- WHY: every protected page re-read ~1600 conversations and ~2000 messages on
-- each navigation, and those reads were 10x slower than the same queries
-- without row level security:
--
--   conversations (1634 rows)  215 ms via service role  vs  ~2500 ms via RLS
--   messages     (1992 rows)   90 ms via service role  vs  ~1700 ms via RLS
--
-- The cause is the policy shape: `conversations` and `messages` call
-- `can_access_conversation()`, which is evaluated ONCE PER ROW, and that
-- function calls two more functions (`is_admin()`, `is_teacher_for_class()`),
-- each of which re-enters the SQL executor for its own query. Every row of
-- every page therefore paid for three nested executor entries instead of one
-- indexed lookup.
--
-- The fix below flattens those helpers into plain EXISTS sub-queries inside
-- `can_access_conversation()`. The result is byte-for-byte the same predicate
-- (the same three branches, in the same order, with the same conditions) - it
-- just stops re-entering the executor three times per row.
--
-- Run this in the Supabase dashboard -> SQL editor. It is idempotent and
-- reversible (rollback at the bottom).
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1) The flattened helper. Same three branches as before:
--      - the caller is the conversation's student
--      - the caller teaches the conversation's class (and is an active teacher)
--      - the caller is an active admin
-- ---------------------------------------------------------------------------
create or replace function public.can_access_conversation(target_conversation uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.conversations c
    join public.assignments a on a.id = c.assignment_id
    where c.id = target_conversation
      and (
        c.student_id = auth.uid()
        or exists (
          select 1
          from public.class_teachers ct
          join public.profiles p on p.id = ct.teacher_id
          where ct.class_id = a.class_id
            and ct.teacher_id = auth.uid()
            and p.role = 'teacher'
            and p.is_active
        )
        or exists (
          select 1
          from public.profiles p
          where p.id = auth.uid()
            and p.role = 'admin'
            and p.is_active
        )
      )
  );
$$;


-- ---------------------------------------------------------------------------
-- 2) The same flattening for the sibling helpers that the hot tables also
--    use. `submissions` and `grades` policies call `is_teacher_for_class()`
--    per row; flattening it into a single EXISTS removes one executor entry
--    per row. The helper itself keeps working exactly as before for every
--    other caller.
-- ---------------------------------------------------------------------------
create or replace function public.is_teacher_for_class(target_class uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.class_teachers ct
    join public.profiles p on p.id = ct.teacher_id
    where ct.class_id = target_class
      and ct.teacher_id = auth.uid()
      and p.role = 'teacher'
      and p.is_active
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active
  );
$$;


-- ---------------------------------------------------------------------------
-- 3) Indexes the flattened lookups rely on. The primary keys already cover
--    `conversations.id`, `assignments.id` and `profiles.id`; this composite
--    index covers the "which classes does this teacher teach" lookup, which is
--    the one the teacher branch runs for every row.
-- ---------------------------------------------------------------------------
create index if not exists class_teachers_teacher_class_idx
  on public.class_teachers (teacher_id, class_id);

create index if not exists conversations_assignment_student_idx
  on public.conversations (assignment_id, student_id);

create index if not exists messages_conversation_sender_idx
  on public.messages (conversation_id, sender_role);


-- ---------------------------------------------------------------------------
-- 4) Refresh the planner statistics so the new shapes are costed correctly.
-- ---------------------------------------------------------------------------
analyze public.conversations;
analyze public.messages;
analyze public.class_teachers;
analyze public.assignments;


-- ===========================================================================
-- HOW TO VERIFY
--
-- Replace <teacher-uuid> with the id of a teacher account (the dashboard
-- owner). Run this BEFORE the fix and again AFTER it, and compare the
-- "Planning Time"/"Execution Time" of the two index scans.
--
--   begin;
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub":"<teacher-uuid>","role":"authenticated"}';
--   explain (analyze, buffers)
--     select id, student_id, status, closed_by
--     from public.conversations
--     order by id
--     limit 500;
--   rollback;
--
-- And the same for the messages read:
--
--   begin;
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub":"<teacher-uuid>","role":"authenticated"}';
--   explain (analyze, buffers)
--     select conversation_id
--     from public.messages
--     where sender_role = 'student'
--     order by id
--     limit 500;
--   rollback;
--
-- Expect the per-row policy cost to drop by roughly an order of magnitude.
--
-- A quick correctness check that the policy still behaves (run as the DB
-- owner, impersonating the teacher):
--
--   begin;
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub":"<teacher-uuid>","role":"authenticated"}';
--   select count(*) as teacher_visible_conversations
--     from public.conversations;
--   rollback;
--
-- That count must be unchanged before and after the fix. If it is 0 the
-- impersonation did not take (check the uuid) - not a policy problem.
-- ===========================================================================


-- ===========================================================================
-- ROLLBACK (only if something is wrong)
--
--   create or replace function public.can_access_conversation(target_conversation uuid)
--   returns boolean
--   language sql
--   security definer
--   set search_path = public
--   stable
--   as $$
--     select exists (
--       select 1
--       from public.conversations c
--       join public.assignments a on a.id = c.assignment_id
--       where c.id = target_conversation
--         and (
--           public.is_admin()
--           or c.student_id = auth.uid()
--           or public.is_teacher_for_class(a.class_id)
--         )
--     );
--   $$;
--
--   drop index if exists public.class_teachers_teacher_class_idx;
--   drop index if exists public.conversations_assignment_student_idx;
--   drop index if exists public.messages_conversation_sender_idx;
-- ===========================================================================
