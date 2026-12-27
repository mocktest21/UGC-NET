
-- One competitive attempt per student; practice copies never qualify.
create or replace function public.live_rank_rows(p_test_id uuid)
returns table(leaderboard_rank bigint,student_id uuid,student_name text,score numeric,max_score numeric,accuracy numeric,time_taken_seconds integer,attempt_id uuid)
language sql stable security invoker set search_path='' as $$
 select rank() over(order by a.score desc,a.accuracy desc nulls last,a.time_taken_seconds asc nulls last),
 a.student_id,coalesce(nullif(trim(p.full_name),''),'Student')::text,a.score,a.max_score,a.accuracy,a.time_taken_seconds,a.id
 from public.test_attempts a join public.tests t on t.id=a.test_id left join public.profiles p on p.id=a.student_id
 where t.id=p_test_id and t.mode='live' and t.status='published' and t.ends_at<=now()
 and a.attempt_number=1 and a.status in ('submitted','auto_submitted') and a.result_published_at<=now() and a.score is not null
 and not exists(select 1 from public.test_attempts pending where pending.test_id=t.id and pending.attempt_number=1 and (pending.status='in_progress' or (pending.status in ('submitted','auto_submitted') and (pending.result_published_at is null or pending.result_published_at>now() or pending.score is null))));
$$;
revoke all on function public.live_rank_rows(uuid) from public,anon,authenticated;

create or replace function public.student_get_live_rankings(p_test_id uuid,p_filter text default 'top',p_search text default '',p_page integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_uid uuid:=auth.uid(); v_test public.tests%rowtype; v_result jsonb; v_pending boolean;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 select * into v_test from public.tests where id=p_test_id and mode='live' and status='published';
 if not found then raise exception 'Live test not found'; end if;
 if not public.is_mockmaster_admin() and not exists(select 1 from public.student_exam_preferences p where p.student_id=v_uid and p.exam_id=v_test.exam_id) then raise exception 'This test is not available for your exam profile'; end if;
 select exists(select 1 from public.test_attempts a where a.test_id=p_test_id and a.attempt_number=1 and (a.status='in_progress' or (a.status in ('submitted','auto_submitted') and (a.result_published_at is null or a.result_published_at>now() or a.score is null)))) into v_pending;
 if v_test.ends_at is null or v_test.ends_at>now() or v_pending then return jsonb_build_object('status','pending','title',v_test.title); end if;
 with ranked as materialized (select r.leaderboard_rank as rank,r.student_name as name,r.score,r.max_score,r.accuracy,r.time_taken_seconds,r.student_id=v_uid as is_me from public.live_rank_rows(p_test_id) r),
 mine as (select * from ranked where is_me),
 filtered as (select r.* from ranked r where case when trim(coalesce(p_search,''))<>'' then strpos(lower(r.name),lower(left(trim(p_search),100)))>0 or r.rank::text=trim(p_search)
 when p_filter='me' then r.rank between (select rank-5 from mine) and (select rank+5 from mine)
 when p_filter='top' then r.rank<=20 else true end),
 page_rows as (select * from filtered order by rank,name,is_me desc limit 20 offset greatest(0,least(coalesce(p_page,0),100000))*20),
 leaders as (select * from ranked where rank<=3 order by rank,name limit 20)
 select jsonb_build_object('status','ready','title',v_test.title,'total',(select count(*) from ranked),'highest',(select max(score) from ranked),'average',(select round(avg(score),2) from ranked),'mine',(select to_jsonb(m) from mine m),
 'percentile',(select round(100.0*(select count(*) from ranked r where r.score<=m.score)/nullif((select count(*) from ranked),0),2) from mine m),
 'top',coalesce((select jsonb_agg(to_jsonb(l) order by l.rank,l.name) from leaders l),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(pr) order by pr.rank,pr.name,pr.is_me desc) from page_rows pr),'[]'::jsonb),'filtered_total',(select count(*) from filtered)) into v_result;
 return v_result;
end $$;
revoke all on function public.student_get_live_rankings(uuid,text,text,integer) from public,anon;
grant execute on function public.student_get_live_rankings(uuid,text,text,integer) to authenticated;

-- Keep legacy ranking and listing consistent with the new tie-breaking policy.
create or replace function public.student_get_live_test_leaderboard(p_test_id uuid)
returns table(leaderboard_rank bigint,student_id uuid,student_name text,score numeric,max_score numeric)
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not exists(select 1 from public.tests t where t.id=p_test_id and t.mode='live' and t.status='published' and (public.is_mockmaster_admin() or exists(select 1 from public.student_exam_preferences p where p.student_id=auth.uid() and p.exam_id=t.exam_id))) then raise exception 'Live test not available'; end if;
 return query select r.leaderboard_rank,r.student_id,r.student_name,r.score,r.max_score from public.live_rank_rows(p_test_id) r order by r.leaderboard_rank,r.student_name;
end $$;
revoke all on function public.student_get_live_test_leaderboard(uuid) from public,anon;
grant execute on function public.student_get_live_test_leaderboard(uuid) to authenticated;
