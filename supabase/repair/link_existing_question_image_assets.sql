-- Reconcile existing extractor image-map rows to imported questions by question_key.
-- Safe, repeatable, and does not delete questions or storage objects.
begin;

insert into public.question_image_assets (
  batch_id, question_key, question_number, role, option_id, filename,
  source_label, storage_bucket, storage_path, width, height, content_type
)
select
  nullif(i.batch_id,'')::uuid,
  i.question_key,
  i.question_number,
  i.role,
  nullif(i.option_id,''),
  i.filename,
  i.source_label,
  i.storage_bucket,
  i.storage_path,
  i.width,
  i.height,
  coalesce(i.content_type, 'image/png')
from public.question_image_assets i
where false;

-- The image-map table already contains the uploaded paths. Link matching assets
-- into the latest version JSON for prompt, stimulus and explanation roles.
with matched as (
  select q.id as question_id, v.id as version_id, i.question_key,
         i.role, i.option_id, i.storage_bucket, i.storage_path,
         i.filename, i.width, i.height
  from public.questions q
  join public.question_versions v on v.question_id = q.id
  join public.question_image_assets i on i.question_key = q.question_key
  where q.question_key is not null
    and v.version_number = (
      select max(v2.version_number) from public.question_versions v2
      where v2.question_id = q.id
    )
),
assets as (
  select version_id, role,
    jsonb_agg(jsonb_build_object(
      'type','image',
      'storage_bucket',storage_bucket,
      'storage_path',storage_path,
      'alt_text',filename,
      'width',width,
      'height',height
    ) order by filename) as refs
  from matched
  group by version_id, role
)
update public.question_versions v
set prompt = case when a.role='question'
  then jsonb_set(coalesce(v.prompt,'{}'::jsonb),'{assets}',
       coalesce(v.prompt->'assets','[]'::jsonb) || a.refs,true)
  else v.prompt end,
    explanation = case when a.role='explanation'
  then jsonb_set(coalesce(v.explanation,'{}'::jsonb),'{assets}',
       coalesce(v.explanation->'assets','[]'::jsonb) || a.refs,true)
  else v.explanation end
from assets a
where v.id=a.version_id
  and a.role in ('question','explanation');

commit;
