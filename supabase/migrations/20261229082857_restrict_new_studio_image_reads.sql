
-- Only new Studio paths are tightened. Legacy file access is unchanged.
create or replace function public.can_read_studio_question_image(p_path text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();qid uuid;ref jsonb;
begin
 if actor is null then return false;end if;
 if public.is_mockmaster_admin() then return true;end if;
 if p_path is null or p_path !~ '^studio/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' then return false;end if;
 begin qid:=split_part(p_path,'/',2)::uuid;exception when invalid_text_representation then return false;end;
 ref:=jsonb_build_object('assets',jsonb_build_array(jsonb_build_object('storage_bucket','Question Image','storage_path',p_path)));
 return exists(
  select 1 from public.question_versions v
  join public.questions q on q.id=v.question_id
  left join public.question_answer_keys k on k.question_id=q.id
  where v.question_id=qid
  and exists(
   select 1 from public.test_questions tq join public.test_attempts a on a.test_id=tq.test_id and a.student_id=actor
   join public.tests t on t.id=a.test_id
   where tq.question_id=qid
   and (
     tq.question_version_id=v.id and (
       ((v.prompt @> ref or v.stimulus @> ref or v.options @> jsonb_build_array(ref)) and a.status in ('in_progress','submitted','auto_submitted'))
       or (v.explanation @> ref and a.status in ('submitted','auto_submitted') and t.show_solutions
           and (t.mode='practice' or (a.result_published_at is not null and a.result_published_at<=now() and
             (t.result_visibility in ('immediate','after_submission') or (t.result_visibility='after_window' and t.ends_at is not null and t.ends_at<=now())))))
     )
     or (
       k.current_version_id=v.id and q.status='approved'
       and (v.prompt @> ref or v.stimulus @> ref or v.options @> jsonb_build_array(ref) or v.explanation @> ref)
       and a.status in ('submitted','auto_submitted') and t.show_solutions
       and (t.mode='practice' or (a.result_published_at is not null and a.result_published_at<=now() and
        (t.result_visibility in ('immediate','after_submission') or (t.result_visibility='after_window' and t.ends_at is not null and t.ends_at<=now()))))
     )
   )
  )
 );
end $$;
revoke all on function public.can_read_studio_question_image(text) from public,anon;
grant execute on function public.can_read_studio_question_image(text) to authenticated;
create policy "Studio image authorized reads" on storage.objects as restrictive for select to authenticated
using (bucket_id<>'Question Image' or name not like 'studio/%' or public.can_read_studio_question_image(name));
