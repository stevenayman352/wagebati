begin;

create or replace function public.notify_after_message()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_assignment_id uuid;
  v_assignment_title text;
  v_due_at timestamptz;
  v_class_name text;
  v_student_user uuid;
  v_student_name text;
  v_conv_status text;
  v_conv_closed_by uuid;
  v_max_grade numeric;
  v_grade numeric;
  v_has_grade boolean := false;
  v_has_submission boolean := false;
  v_has_student_message boolean := false;
  v_activity boolean := false;
  v_due_passed boolean := false;
  v_status_label text;
  v_body text;
  v_preview text;
begin
  select c.student_id, c.status, c.closed_by, c.assignment_id,
         a.title, a.due_at, a.max_grade, cl.name, p.full_name
    into v_student_user, v_conv_status, v_conv_closed_by, v_assignment_id,
         v_assignment_title, v_due_at, v_max_grade, v_class_name, v_student_name
  from public.conversations c
  join public.assignments a on a.id = c.assignment_id
  left join public.classes cl on cl.id = a.class_id
  left join public.profiles p on p.id = c.student_id
  where c.id = new.conversation_id;

  v_preview := case
    when new.kind = 'text' then left(coalesce(new.body, ''), 120)
    when new.kind = 'voice' then 'رسالة صوتية'
    when new.kind = 'image' then 'صورة'
    when new.kind = 'video' then 'فيديو'
    else 'رسالة'
  end;

  if new.sender_id = v_student_user then
    select g.grade into v_grade
    from public.grades g
    where g.conversation_id = new.conversation_id
    limit 1;
    v_has_grade := v_grade is not null;

    select exists (
      select 1 from public.submissions s
      where s.conversation_id = new.conversation_id
    ) into v_has_submission;

    select exists (
      select 1 from public.messages m
      where m.conversation_id = new.conversation_id
        and m.sender_id = v_student_user
    ) into v_has_student_message;

    v_activity := v_has_grade or v_has_submission or v_has_student_message;
    v_due_passed := v_due_at is not null and v_due_at < now();

    if v_conv_status = 'closed' then
      if v_has_grade or v_conv_closed_by is not null then
        v_status_label := 'مكتمل';
      elsif v_activity then
        v_status_label := 'في انتظار التقييم';
      else
        v_status_label := 'لم يتم تسليم الواجب';
      end if;
    elsif v_has_grade then
      v_status_label := 'تم التقييم';
    elsif v_due_passed then
      if v_activity then
        v_status_label := 'في انتظار التقييم';
      else
        v_status_label := 'لم يتم تسليم الواجب';
      end if;
    else
      if v_activity then
        v_status_label := 'تحت المراجعة';
      else
        v_status_label := 'لم يسلم بعد';
      end if;
    end if;

    v_body := 'الطالب: ' || coalesce(v_student_name, 'طالب')
      || E'\nالصف: ' || coalesce(v_class_name, '-')
      || E'\nالواجب: ' || coalesce(v_assignment_title, '-')
      || E'\nالحالة: ' || v_status_label
      || case when v_has_grade then E'\nالدرجة: ' || trim(to_char(v_grade, 'FM999990.##')) || '/' || trim(to_char(coalesce(v_max_grade, 0), 'FM999990.##')) else '' end
      || case when coalesce(v_preview, '') <> '' then E'\nالرسالة: ' || v_preview else '' end;

    insert into public.notifications (user_id, type, title, body, href, assignment_id, conversation_id)
    select ct.teacher_id, 'message',
           'رسالة من ' || coalesce(v_student_name, 'طالب'),
           v_body,
           '/teacher/conversations/' || new.conversation_id,
           v_assignment_id,
           new.conversation_id
    from public.class_teachers ct
    join public.assignments a on a.class_id = ct.class_id
    where a.id = v_assignment_id
    on conflict do nothing;
  else
    insert into public.notifications (user_id, type, title, body, href, assignment_id, conversation_id)
    values (
      v_student_user,
      'message',
      'رسالة جديدة من المدرس',
      v_preview,
      '/student/assignments/' || new.conversation_id,
      v_assignment_id,
      new.conversation_id
    );
  end if;

  return new;
end;
$function$;

commit;

npm run build 
npm start
