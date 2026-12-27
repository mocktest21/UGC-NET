create table public.student_notebook_revision (
 student_id uuid not null references auth.users(id) on delete cascade,
 question_id uuid not null references public.questions(id) on delete cascade,
 note text not null default '' check (char_length(note) <= 4000),
 revision_status text not null default 'pending' check (revision_status in ('pending','revised','mastered')),
 updated_at timestamptz not null default now(),
 primary key (student_id, question_id)
);
alter table public.student_notebook_revision enable row level security;
revoke all on public.student_notebook_revision from public, anon, authenticated;
grant select,insert,update,delete on public.student_notebook_revision to authenticated;
create policy notebook_revision_select on public.student_notebook_revision for select to authenticated using ((select auth.uid()) = student_id);
create policy notebook_revision_insert on public.student_notebook_revision for insert to authenticated with check ((select auth.uid()) = student_id);
create policy notebook_revision_update on public.student_notebook_revision for update to authenticated using ((select auth.uid()) = student_id) with check ((select auth.uid()) = student_id);
create policy notebook_revision_delete on public.student_notebook_revision for delete to authenticated using ((select auth.uid()) = student_id);
