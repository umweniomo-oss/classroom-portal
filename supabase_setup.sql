-- CLASSROOM PORTAL: run this whole file once in Supabase > SQL Editor

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null default 'student' check (role in ('student','teacher')),
  class_name text,
  created_at timestamptz default now()
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subject text not null check (subject in ('Mathematics','Physics')),
  class_name text,
  instructions text,
  deadline timestamptz,
  is_open boolean not null default true,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz default now()
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  file_path text not null,
  submitted_at timestamptz default now(),
  score numeric check (score is null or (score >= 0 and score <= 100)),
  remark text,
  graded_at timestamptz,
  unique (assignment_id, student_id)
);

create or replace function public.is_teacher()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'teacher');
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, class_name, role)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data->>'full_name',''), 'Student'),
          new.raw_user_meta_data->>'class_name',
          'student');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.assignments enable row level security;
alter table public.submissions enable row level security;

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_teacher());

drop policy if exists "assignments read" on public.assignments;
create policy "assignments read" on public.assignments for select to authenticated using (true);
drop policy if exists "assignments insert" on public.assignments;
create policy "assignments insert" on public.assignments for insert to authenticated with check (public.is_teacher());
drop policy if exists "assignments update" on public.assignments;
create policy "assignments update" on public.assignments for update to authenticated using (public.is_teacher()) with check (public.is_teacher());
drop policy if exists "assignments delete" on public.assignments;
create policy "assignments delete" on public.assignments for delete to authenticated using (public.is_teacher());

drop policy if exists "submissions read" on public.submissions;
create policy "submissions read" on public.submissions for select to authenticated
  using (student_id = auth.uid() or public.is_teacher());
drop policy if exists "submissions insert" on public.submissions;
create policy "submissions insert" on public.submissions for insert to authenticated
  with check (
    student_id = auth.uid() and score is null and remark is null
    and exists (select 1 from public.assignments a
                where a.id = assignment_id and a.is_open
                and (a.deadline is null or a.deadline > now()))
  );
drop policy if exists "submissions update" on public.submissions;
create policy "submissions update" on public.submissions for update to authenticated
  using (public.is_teacher()) with check (public.is_teacher());
drop policy if exists "submissions delete" on public.submissions;
create policy "submissions delete" on public.submissions for delete to authenticated using (public.is_teacher());

insert into storage.buckets (id, name, public) values ('submissions','submissions',false)
on conflict (id) do nothing;

drop policy if exists "files upload" on storage.objects;
create policy "files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'submissions' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "files read" on storage.objects;
create policy "files read" on storage.objects for select to authenticated
  using (bucket_id = 'submissions' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_teacher()));
drop policy if exists "files delete" on storage.objects;
create policy "files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'submissions' and public.is_teacher());

-- TO MAKE A TEACHER (after that person has signed up), run this with their email:
-- update public.profiles set role = 'teacher' where id = (select id from auth.users where email = 'teacher@example.com');
