-- Phase 5: subject-scoped syllabus management, atomic preview/import.
create function public.admin_import_subject_syllabus(p_subject_id uuid,p_rows jsonb,p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; u public.units%rowtype; t public.topics%rowtype; v_units jsonb:='{}'; v_names jsonb:='{}'; v_topics jsonb:='{}'; v_results jsonb:='[]'; v_unit jsonb; v_no integer; v_key text; v_name text; v_topic text; v_code text; v_desc text; v_td text; v_uorder integer; v_torder integer; v_row integer:=0; v_state text; v_msg text; v_new_units int:=0; v_new_topics int:=0; v_errors int:=0; v_existing int:=0;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501';end if;
 perform 1 from public.subjects where id=p_subject_id for update;
 if not found then raise exception 'Subject not found';end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Provide syllabus rows';end if;
 if jsonb_array_length(p_rows) not between 1 and 2000 then raise exception 'Import 1 to 2000 rows per file';end if;
 -- The same subject lock is used by manual mutations. Preview repeats on commit.
 for r in select value from jsonb_array_elements(p_rows) loop
  v_row:=v_row+1;v_msg:=null;v_state:='Existing';
  begin
   v_name:=trim(coalesce(r->>'unit_name',''));v_topic:=trim(coalesce(r->>'topic_name',''));v_code:=nullif(trim(r->>'unit_code'),'');v_desc:=nullif(trim(coalesce(r->>'unit_description',r->>'description')),'');v_td:=nullif(trim(r->>'topic_description'),'');
   if coalesce(r->>'unit_number','') !~ '^[1-9][0-9]*$' then raise exception 'Unit number must be a positive integer';end if;
   v_no:=(r->>'unit_number')::integer;
   if char_length(v_name) not between 1 and 300 or char_length(v_topic)>500 or char_length(coalesce(v_code,''))>80 or char_length(coalesce(v_desc,''))>4000 or char_length(coalesce(v_td,''))>4000 then raise exception 'Missing unit name or field exceeds length limit';end if;
   v_uorder:=coalesce(nullif(r->>'unit_display_order','')::integer,nullif(r->>'display_order','')::integer,v_no);
   v_torder:=coalesce(nullif(r->>'topic_display_order','')::integer,0);
   if v_uorder<0 or v_torder<0 then raise exception 'Display order must be non-negative';end if;
   v_key:=v_no::text;
   if v_units ? v_key then
    v_unit:=v_units->v_key;
    if lower(v_unit->>'name')<>lower(v_name) or (v_code is not null and nullif(v_unit->>'code','') is not null and lower(v_unit->>'code')<>lower(v_code)) then raise exception 'Conflicting unit number, name or code in workbook';end if;
   else
    if v_names ? lower(v_name) then raise exception 'Same unit name uses different numbers';end if;
    select * into u from public.units where subject_id=p_subject_id and unit_number=v_no;
    if found then
     if lower(trim(u.name))<>lower(v_name) or (v_code is not null and u.code is not null and lower(u.code)<>lower(v_code)) then raise exception 'Unit conflicts with existing number, name or code';end if;
     v_unit:=jsonb_build_object('id',u.id,'name',u.name,'code',u.code);
    else
     if exists(select 1 from public.units where subject_id=p_subject_id and lower(trim(name))=lower(v_name)) then raise exception 'Existing unit name has a different number';end if;
     v_unit:=jsonb_build_object('id',null,'name',v_name,'code',v_code,'description',v_desc,'display_order',v_uorder,'unit_number',v_no);
     v_new_units:=v_new_units+1;v_state:='New';
    end if;
    v_units:=v_units||jsonb_build_object(v_key,v_unit);v_names:=v_names||jsonb_build_object(lower(v_name),v_key);
   end if;
   if v_topic<>'' then
    v_key:=jsonb_build_array(v_no,lower(v_topic))::text;
    if v_topics ? v_key then raise exception 'Duplicate topic row in workbook';end if;
    if v_unit->>'id' is not null and exists(select 1 from public.topics where unit_id=(v_unit->>'id')::uuid and lower(trim(name))=lower(v_topic)) then
     v_topics:=v_topics||jsonb_build_object(v_key,jsonb_build_object('existing',true));
    else
     v_topics:=v_topics||jsonb_build_object(v_key,jsonb_build_object('unit_number',v_no,'name',v_topic,'description',v_td,'display_order',v_torder,'existing',false));
     v_new_topics:=v_new_topics+1;v_state:='New';
    end if;
   else
    v_key:=jsonb_build_array(v_no,'')::text;
    if v_topics ? v_key then raise exception 'Duplicate unit-only row in workbook';end if;
    v_topics:=v_topics||jsonb_build_object(v_key,jsonb_build_object('existing',true));
   end if;
   if v_state='Existing' then v_existing:=v_existing+1;end if;
  exception when others then
   v_errors:=v_errors+1;v_state:='Conflict';v_msg:=sqlerrm;
  end;
  v_results:=v_results||jsonb_build_array(jsonb_build_object('row',v_row+1,'status',v_state,'message',v_msg));
 end loop;
 if p_apply then
  if v_errors>0 then raise exception 'Import blocked: % invalid rows. Preview again.',v_errors;end if;
  for v_key,v_unit in select key,value from jsonb_each(v_units) loop
   if v_unit->>'id' is null then
    insert into public.units(subject_id,unit_number,name,code,description,display_order) values(p_subject_id,(v_unit->>'unit_number')::integer,v_unit->>'name',v_unit->>'code',v_unit->>'description',(v_unit->>'display_order')::integer) returning * into u;
    v_units:=jsonb_set(v_units,array[v_key,'id'],to_jsonb(u.id));
   end if;
  end loop;
  for v_key,v_unit in select key,value from jsonb_each(v_topics) loop
   if not (v_unit->>'existing')::boolean then
    insert into public.topics(unit_id,name,description,display_order) values((v_units->(v_unit->>'unit_number')->>'id')::uuid,v_unit->>'name',v_unit->>'description',(v_unit->>'display_order')::integer);
   end if;
  end loop;
  insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'import_subject_syllabus','subject',p_subject_id,jsonb_build_object('new_units',v_new_units,'new_topics',v_new_topics,'rows',v_row));
 end if;
 return jsonb_build_object('rows',v_results,'new_units',v_new_units,'new_topics',v_new_topics,'existing_rows',v_existing,'errors',v_errors,'applied',p_apply);
end;$$;
revoke all on function public.admin_import_subject_syllabus(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.admin_import_subject_syllabus(uuid,jsonb,boolean) to authenticated;

create function public.admin_save_syllabus_item(p_subject_id uuid,p_kind text,p_id uuid,p_unit_id uuid,p_values jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_name text; v_no integer; v_order integer; v_code text; v_desc text; v_active boolean;
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501';end if;
 perform 1 from public.subjects where id=p_subject_id for update;
 if not found then raise exception 'Subject not found';end if;
 if p_kind not in ('unit','topic') or p_values is null or jsonb_typeof(p_values)<>'object' then raise exception 'Invalid syllabus item';end if;
 v_name:=trim(coalesce(p_values->>'name',''));v_code:=nullif(trim(p_values->>'code'),'');v_desc:=nullif(trim(p_values->>'description'),'');v_order:=coalesce((p_values->>'display_order')::integer,0);v_active:=coalesce((p_values->>'is_active')::boolean,true);
 if char_length(v_name) not between 1 and 300 or char_length(coalesce(v_code,''))>80 or char_length(coalesce(v_desc,''))>4000 or v_order<0 then raise exception 'Invalid name, code, description or display order';end if;
 if p_kind='unit' then
  v_no:=(p_values->>'unit_number')::integer;
  if v_no is null or v_no<1 then raise exception 'Positive unit number required';end if;
  if exists(select 1 from public.units where subject_id=p_subject_id and id is distinct from p_id and (unit_number=v_no or lower(trim(name))=lower(v_name))) then raise exception 'Unit number or name already exists';end if;
  if p_id is null then insert into public.units(subject_id,unit_number,name,code,description,display_order,is_active) values(p_subject_id,v_no,v_name,v_code,v_desc,v_order,v_active) returning id into v_id;
  else update public.units set unit_number=v_no,name=v_name,code=v_code,description=v_desc,display_order=v_order,is_active=v_active where id=p_id and subject_id=p_subject_id returning id into v_id;end if;
 else
  if not exists(select 1 from public.units where id=p_unit_id and subject_id=p_subject_id) then raise exception 'Unit not in selected subject';end if;
  if exists(select 1 from public.topics where unit_id=p_unit_id and id is distinct from p_id and lower(trim(name))=lower(v_name)) then raise exception 'Topic already exists';end if;
  if p_id is null then insert into public.topics(unit_id,name,description,display_order,is_active) values(p_unit_id,v_name,v_desc,v_order,v_active) returning id into v_id;
  else update public.topics set name=v_name,description=v_desc,display_order=v_order,is_active=v_active where id=p_id and unit_id=p_unit_id returning id into v_id;end if;
 end if;
 if v_id is null then raise exception 'Record not found in selected subject or unit';end if;
 insert into public.admin_audit_logs(admin_id,action,entity_type,entity_id,details) values(auth.uid(),'save_syllabus_item',p_kind,v_id,jsonb_build_object('subject_id',p_subject_id,'name',v_name,'active',v_active));
 return v_id;
end;$$;
revoke all on function public.admin_save_syllabus_item(uuid,text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_save_syllabus_item(uuid,text,uuid,uuid,jsonb) to authenticated;

create function public.admin_syllabus_question_counts(p_subject_id uuid)
returns jsonb language plpgsql security invoker stable set search_path='' as $$
begin
 if auth.uid() is null or not public.is_mockmaster_admin() then raise exception 'Administrator access required' using errcode='42501';end if;
 return jsonb_build_object('units',coalesce((select jsonb_object_agg(unit_id,n) from (select unit_id,count(*) n from public.questions where subject_id=p_subject_id and unit_id is not null group by unit_id)x),'{}'::jsonb),'topics',coalesce((select jsonb_object_agg(topic_id,n) from (select topic_id,count(*) n from public.questions where subject_id=p_subject_id and topic_id is not null group by topic_id)x),'{}'::jsonb));
end;$$;
revoke all on function public.admin_syllabus_question_counts(uuid) from public,anon,authenticated;
grant execute on function public.admin_syllabus_question_counts(uuid) to authenticated;
-- No browser role can hard-delete units or topics. Privileged draft exam cascade remains possible.
revoke delete on public.units,public.topics from public,anon,authenticated;
