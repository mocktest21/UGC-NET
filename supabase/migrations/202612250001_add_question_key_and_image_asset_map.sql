-- Preserve extractor question keys on imported question records.
begin;
alter table public.questions
  add column if not exists question_key text;

create table if not exists public.question_image_assets (
 id uuid primary key default gen_random_uuid(),
 batch_id text,
 question_key text not null,
 question_number integer,
 role text not null check (role in ('question','prompt','stimulus','option','explanation')),
 option_id text,
 filename text not null,
 source_label text,
 storage_bucket text not null default 'Question Image',
 storage_path text not null,
 width integer,
 height integer,
 content_type text default 'image/png',
 uploaded_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);

create index if not exists question_image_assets_key_idx on public.question_image_assets(question_key);
alter table public.question_image_assets enable row level security;
drop policy if exists question_image_assets_admin_all on public.question_image_assets;
create policy question_image_assets_admin_all on public.question_image_assets
 for all to authenticated using (public.is_mockmaster_admin()) with check (public.is_mockmaster_admin());

create unique index if not exists questions_question_key_uidx
  on public.questions(question_key)
  where question_key is not null;

create or replace function public.admin_create_question(
  p_question jsonb,
  p_version jsonb,
  p_answer_key jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_question_id uuid;
  v_version_id uuid;
  v_user_id uuid := auth.uid();
  v_type public.question_type;
begin
  if not public.is_mockmaster_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  v_type := (p_question->>'question_type')::public.question_type;
  if p_question->>'exam_id' is null or p_question->>'paper_id' is null
     or p_question->>'subject_id' is null or coalesce(p_version->'prompt'->'stem'->>'text','') = '' then
    raise exception 'Exam, paper, subject and question text are required';
  end if;
  if jsonb_typeof(coalesce(p_version->'options','[]'::jsonb)) <> 'array'
     or jsonb_typeof(p_answer_key) <> 'object' then
    raise exception 'Invalid options or answer key structure';
  end if;

  insert into public.questions(
    exam_id,paper_id,subject_id,unit_id,topic_id,question_type,difficulty,
    language_code,source_label,source_year,source_type,tags,status,created_by,updated_by,question_key
  ) values (
    (p_question->>'exam_id')::uuid,
    (p_question->>'paper_id')::uuid,
    (p_question->>'subject_id')::uuid,
    nullif(p_question->>'unit_id','')::uuid,
    nullif(p_question->>'topic_id','')::uuid,
    v_type,
    nullif(p_question->>'difficulty','')::public.difficulty_level,
    coalesce(nullif(p_question->>'language_code',''),'en'),
    nullif(p_question->>'source_label',''),
    nullif(p_question->>'source_year','')::integer,
    coalesce(nullif(p_question->>'source_type',''),'admin_created'),
    array(select jsonb_array_elements_text(coalesce(p_question->'tags','[]'::jsonb))),
    'draft',v_user_id,v_user_id,
    nullif(p_question->>'question_key','')
  ) returning id into v_question_id;

  insert into public.question_versions(
    question_id,version_number,question_type,prompt,options,stimulus,explanation,
    default_marks,default_negative_marks,created_by
  ) values (
    v_question_id,1,v_type,
    coalesce(p_version->'prompt','{}'::jsonb),
    coalesce(p_version->'options','[]'::jsonb),
    p_version->'stimulus',
    p_version->'explanation',
    coalesce(nullif(p_version->>'default_marks','')::numeric,2),
    coalesce(nullif(p_version->>'default_negative_marks','')::numeric,0),
    v_user_id
  ) returning id into v_version_id;

  insert into public.question_version_answer_keys(question_version_id,answer_key,evaluation_rules)
  values(v_version_id,p_answer_key,coalesce(p_version->'evaluation_rules','{}'::jsonb));

  insert into public.question_answer_keys(question_id,current_version_id,answer_key,evaluation_rules,updated_by)
  values(v_question_id,v_version_id,p_answer_key,coalesce(p_version->'evaluation_rules','{}'::jsonb),v_user_id);

  return v_question_id;
end;
$$;
commit;
