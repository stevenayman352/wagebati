-- Allow teachers to edit title/instructions of published assignments.
-- max_grade, class_id, and status remain frozen after publish.
create or replace function public.guard_published_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'published' and (
    new.max_grade is distinct from old.max_grade
    or new.class_id is distinct from old.class_id
    or new.status is distinct from 'published'
  ) then
    raise exception 'لا يمكن تعديل هذا الحقل بعد نشر الواجب';
  end if;
  return new;
end;
$$;
