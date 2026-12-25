begin;

create table if not exists public.question_image_assets (
  id uuid primary key default gen_random_uuid(),
  batch_id text not null,
  question_key text not null,
  question_number integer not null check (question_number > 0),
  role text not null check (role in ('question','stimulus','option_a','option_b','option_c','option_d','explanation')),
  option_id text,
  filename text not null,
  source_label text,
  storage_bucket text not null default 'Question Image' check (storage_bucket = 'Question Image'),
  storage_path text not null,
  width integer,
  height integer,
  content_type text not null default 'image/png',
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (batch_id, filename)
);

create index if not exists question_image_assets_question_key_idx
  on public.question_image_assets (batch_id, question_key);
create index if not exists question_image_assets_filename_idx
  on public.question_image_assets (filename);

alter table public.question_image_assets enable row level security;

drop policy if exists "Question image mappings: admin read" on public.question_image_assets;
create policy "Question image mappings: admin read"
  on public.question_image_assets for select to authenticated
  using (public.is_mockmaster_admin());

drop policy if exists "Question image mappings: admin insert" on public.question_image_assets;
create policy "Question image mappings: admin insert"
  on public.question_image_assets for insert to authenticated
  with check (public.is_mockmaster_admin());

drop policy if exists "Question image mappings: admin update" on public.question_image_assets;
create policy "Question image mappings: admin update"
  on public.question_image_assets for update to authenticated
  using (public.is_mockmaster_admin())
  with check (public.is_mockmaster_admin());

drop policy if exists "Question image mappings: admin delete" on public.question_image_assets;
create policy "Question image mappings: admin delete"
  on public.question_image_assets for delete to authenticated
  using (public.is_mockmaster_admin());

commit;
