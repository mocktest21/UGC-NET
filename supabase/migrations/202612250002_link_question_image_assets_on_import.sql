-- Link pre-uploaded image-map rows to the immutable question version during Excel import.
-- Images remain in the private Storage bucket; only their storage references are copied.
begin;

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
  v_group_id text := nullif(trim(p_question->>'stimulus_group_id'),'');
  v_group_order integer := nullif(p_question->>'stimulus_group_order','')::integer;
  v_prompt jsonb;
  v_stimulus jsonb;
  v_explanation jsonb;
  v_options jsonb;
  v_asset record;
  v_ref jsonb;
begin
  if not public.is_mockmaster_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  v_type := (p_question->>'question_type')::public.question_type;
  if p_question->>'exam_id' is null or p_question->>'paper_id' is null
     or p_question->>'subject_id' is null
     or coalesce(p_version->'prompt'->'stem'->>'text','') = '' then
    raise exception 'Exam, paper, subject and question text are required';
  end if;
  if (v_group_id is null and v_group_order is not null)
     or (v_group_id is not null and (v_group_order is null or v_group_order < 1)) then
    raise exception 'Question group requires a group_id and a positive group_order';
  end if;
  if jsonb_typeof(coalesce(p_version->'options','[]'::jsonb)) <> 'array'
     or jsonb_typeof(p_answer_key) <> 'object' then
    raise exception 'Invalid options or answer key structure';
  end if;

  insert into public.questions(
    exam_id,paper_id,subject_id,unit_id,topic_id,question_type,difficulty,
    language_code,source_label,source_year,source_type,tags,status,created_by,updated_by,
    stimulus_group_id,stimulus_group_order,question_key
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
    'draft',v_user_id,v_user_id,v_group_id,v_group_order,
    nullif(trim(p_question->>'question_key'),'')
  ) returning id into v_question_id;

  v_prompt := coalesce(p_version->'prompt','{}'::jsonb);
  v_stimulus := p_version->'stimulus';
  v_explanation := p_version->'explanation';
  v_options := coalesce(p_version->'options','[]'::jsonb);

  -- Join only on the exact extractor key, never on question number alone.
  if nullif(trim(p_question->>'question_key'),'') is not null then
    for v_asset in
      select role, option_id, filename, source_label, storage_bucket, storage_path, width, height
      from public.question_image_assets
      where question_key = trim(p_question->>'question_key')
      order by created_at, filename
    loop
      v_ref := jsonb_build_object(
        'type','image',
        'storage_bucket',v_asset.storage_bucket,
        'storage_path',v_asset.storage_path,
        'alt_text',coalesce(nullif(v_asset.source_label,''),v_asset.filename),
        'width',v_asset.width,
        'height',v_asset.height
      );

      if v_asset.role in ('question','prompt') then
        v_prompt := jsonb_set(v_prompt, '{assets}',
          coalesce(v_prompt->'assets','[]'::jsonb) || jsonb_build_array(v_ref), true);
      elsif v_asset.role = 'stimulus' then
        v_stimulus := jsonb_set(coalesce(v_stimulus,'{}'::jsonb), '{assets}',
          coalesce(v_stimulus->'assets','[]'::jsonb) || jsonb_build_array(v_ref), true);
      elsif v_asset.role = 'explanation' then
        v_explanation := jsonb_set(coalesce(v_explanation,'{}'::jsonb), '{assets}',
          coalesce(v_explanation->'assets','[]'::jsonb) || jsonb_build_array(v_ref), true);
      elsif v_asset.role = 'option' then
        select coalesce(jsonb_agg(
          case when option_item->>'id' = v_asset.option_id then
            jsonb_set(option_item, '{assets}',
              coalesce(option_item->'assets','[]'::jsonb) || jsonb_build_array(v_ref), true)
          else option_item end
          order by option_ordinality
        ), '[]'::jsonb)
        into v_options
        from jsonb_array_elements(v_options) with ordinality as option_rows(option_item, option_ordinality);
      end if;
    end loop;
  end if;

  insert into public.question_versions(
    question_id,version_number,question_type,prompt,options,stimulus,explanation,
    default_marks,default_negative_marks,created_by
  ) values (
    v_question_id,1,v_type,v_prompt,v_options,v_stimulus,v_explanation,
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

revoke all on function public.admin_create_question(jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.admin_create_question(jsonb,jsonb,jsonb) to authenticated;

commit;
