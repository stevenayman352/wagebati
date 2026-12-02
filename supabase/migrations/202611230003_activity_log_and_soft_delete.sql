begin;

alter table public.profiles
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

alter table public.classes
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

create index if not exists profiles_deleted_at_idx on public.profiles (deleted_at) where deleted_at is not null;
create index if not exists classes_deleted_at_idx on public.classes (deleted_at) where deleted_at is not null;

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null,
  actor_role public.app_role not null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  entity_label text not null default '',
  description text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  undoable boolean not null default false,
  undone_at timestamptz,
  undone_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists activity_logs_created_at_idx on public.activity_logs (created_at desc);
create index if not exists activity_logs_actor_id_idx on public.activity_logs (actor_id);
create index if not exists activity_logs_action_idx on public.activity_logs (action);
create index if not exists activity_logs_entity_idx on public.activity_logs (entity_type, entity_id);

alter table public.activity_logs enable row level security;

drop policy if exists "activity logs admin read" on public.activity_logs;
create policy "activity logs admin read" on public.activity_logs
for select using (public.is_admin());

-- Hide soft-deleted profiles/classes from normal reads. Service role bypasses RLS for undo.
drop policy if exists "profiles read own or managed" on public.profiles;
create policy "profiles read own or managed" on public.profiles
for select using (
  deleted_at is null and (
    id = auth.uid() or public.is_admin()
    or exists (select 1 from public.class_teachers ct join public.class_students cs on cs.class_id = ct.class_id where ct.teacher_id = auth.uid() and cs.student_id = profiles.id)
  )
);

drop policy if exists "classes visible to members" on public.classes;
create policy "classes visible to members" on public.classes
for select using (deleted_at is null and (public.is_admin() or public.is_teacher_for_class(id) or public.is_student_in_class(id)));

create or replace function public.is_teacher_for_class(target_class uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.classes c
    where c.id = target_class and c.deleted_at is null
  )
  and (
    public.is_admin()
    or exists (
      select 1
      from public.class_teachers ct
      join public.profiles p on p.id = ct.teacher_id
      where ct.class_id = target_class
        and ct.teacher_id = auth.uid()
        and p.role = 'teacher'
        and p.is_active
        and p.deleted_at is null
    )
  );
$$;

create or replace function public.is_student_in_class(target_class uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.classes c
    where c.id = target_class and c.deleted_at is null
  )
  and exists (
    select 1
    from public.class_students cs
    join public.profiles p on p.id = cs.student_id
    where cs.class_id = target_class
      and cs.student_id = auth.uid()
      and p.role = 'student'
      and p.is_active
      and p.deleted_at is null
  );
$$;

commit;
