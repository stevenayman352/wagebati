begin;

-- Grant admins teacher-equivalent access to every class (and, via existing
-- helpers/policies, every assignment/conversation/grade) while keeping teacher
-- authorization unchanged. Short-circuiting on is_admin() avoids the
-- membership join for admin requests.
create or replace function public.is_teacher_for_class(target_class uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select
    public.is_admin()
    or exists (
      select 1
      from public.class_teachers ct
      join public.profiles p on p.id = ct.teacher_id
      where ct.class_id = target_class
        and ct.teacher_id = auth.uid()
        and p.role = 'teacher'
        and p.is_active
    );
$$;

commit;
