-- ============================================================================
-- Migration: Security Hardening, Grade Constraints & Chat Scaffolding
-- Date: 2026-12-04
-- Purpose:
--   1. Backfill auth.users.raw_app_meta_data.role from public.profiles.role.
--   2. Remove user-editable user_metadata fallback from current_user_role()
--      and handle_new_user() to prevent privilege escalation (CWE-269).
--   3. Scope teacher RLS writes on assessments and grade_records to own courses.
--   4. Add range CHECK constraints (0..5) on course_grades.
--   5. Persist chat_threads.scaffolding for adaptive micro-tutoring.
-- ============================================================================

-- 1. Backfill app_metadata.role for all existing users from public.profiles
update auth.users u
set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', p.role::text)
from public.profiles p
where u.id = p.id
  and coalesce(u.raw_app_meta_data->>'role', '') is distinct from p.role::text;

-- 2. Harden handle_new_user(): never trust user-editable raw_user_meta_data.role
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_role public.user_role;
begin
  resolved_role :=
    case coalesce(new.raw_app_meta_data->>'role', 'student')
      when 'admin' then 'admin'::public.user_role
      when 'teacher' then 'teacher'::public.user_role
      else 'student'::public.user_role
    end;

  insert into public.profiles (id, email, full_name, role, grade_level, assigned_grade_levels, created_by)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    resolved_role,
    nullif(new.raw_user_meta_data->>'grade_level', ''),
    coalesce(
      (
        select array_agg(value::text)
        from jsonb_array_elements_text(coalesce(new.raw_user_meta_data->'assigned_grade_levels', '[]'::jsonb)) as elems(value)
      ),
      '{}'::text[]
    ),
    nullif(new.raw_user_meta_data->>'created_by', '')::uuid
  )
  on conflict (id) do update
  set email = excluded.email,
      full_name = excluded.full_name,
      role = excluded.role,
      grade_level = excluded.grade_level,
      assigned_grade_levels = excluded.assigned_grade_levels;

  return new;
end;
$$;

-- 3. Harden current_user_role(): read ONLY immutable app_metadata.role
create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    nullif(auth.jwt() -> 'app_metadata' ->> 'role', '')::public.user_role,
    'student'::public.user_role
  )
$$;

grant execute on function public.current_user_role() to anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- 4. Tighten RLS policies on assessments and grade_records to teacher's own courses
drop policy if exists "assessments_write_admin_teacher" on public.assessments;
create policy "assessments_write_admin_teacher"
on public.assessments
for insert
with check (
  (select public.current_user_role()) = 'admin'::public.user_role
  or (
    (select public.current_user_role()) = 'teacher'::public.user_role
    and exists (
      select 1
      from public.courses c
      where c.id = course_id
        and c.teacher_id = (select auth.uid())
    )
  )
);

drop policy if exists "assessments_update_admin_teacher" on public.assessments;
create policy "assessments_update_admin_teacher"
on public.assessments
for update
using (
  (select public.current_user_role()) = 'admin'::public.user_role
  or (
    (select public.current_user_role()) = 'teacher'::public.user_role
    and exists (
      select 1
      from public.courses c
      where c.id = course_id
        and c.teacher_id = (select auth.uid())
    )
  )
)
with check (
  (select public.current_user_role()) = 'admin'::public.user_role
  or (
    (select public.current_user_role()) = 'teacher'::public.user_role
    and exists (
      select 1
      from public.courses c
      where c.id = course_id
        and c.teacher_id = (select auth.uid())
    )
  )
);

drop policy if exists "grade_records_write_admin_teacher" on public.grade_records;
create policy "grade_records_write_admin_teacher"
on public.grade_records
for insert
with check (
  (select public.current_user_role()) = 'admin'::public.user_role
  or (
    (select public.current_user_role()) = 'teacher'::public.user_role
    and exists (
      select 1
      from public.assessments a
      join public.courses c on c.id = a.course_id
      where a.id = assessment_id
        and c.teacher_id = (select auth.uid())
    )
  )
);

drop policy if exists "grade_records_update_admin_teacher" on public.grade_records;
create policy "grade_records_update_admin_teacher"
on public.grade_records
for update
using (
  (select public.current_user_role()) = 'admin'::public.user_role
  or (
    (select public.current_user_role()) = 'teacher'::public.user_role
    and exists (
      select 1
      from public.assessments a
      join public.courses c on c.id = a.course_id
      where a.id = assessment_id
        and c.teacher_id = (select auth.uid())
    )
  )
)
with check (
  (select public.current_user_role()) = 'admin'::public.user_role
  or (
    (select public.current_user_role()) = 'teacher'::public.user_role
    and exists (
      select 1
      from public.assessments a
      join public.courses c on c.id = a.course_id
      where a.id = assessment_id
        and c.teacher_id = (select auth.uid())
    )
  )
);

-- 5. Add range checks (0..5) to course_grades (NOT VALID to stay safe on legacy data)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'course_grades_note_range_check'
  ) then
    alter table public.course_grades
      add constraint course_grades_note_range_check
      check (
        note_1 >= 0 and note_1 <= 5
        and note_2 >= 0 and note_2 <= 5
        and note_3 >= 0 and note_3 <= 5
        and final_grade >= 0 and final_grade <= 5
      ) not valid;
  end if;
end$$;

-- 6. Add scaffolding column to chat_threads so adaptive micro-tutoring persists
do $$
begin
  if exists (select 1 from pg_tables where schemaname = 'public' and tablename = 'chat_threads') then
    alter table public.chat_threads
      add column if not exists scaffolding text not null default 'socratico';
  end if;
end$$;
