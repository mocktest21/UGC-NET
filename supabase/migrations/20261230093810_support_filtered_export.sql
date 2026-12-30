create function support_private.excel_safe(p_value jsonb) returns jsonb language sql immutable set search_path='' as $$
 select case when jsonb_typeof(p_value)='string' and ((p_value#>>'{}') ~ '^[[:space:]]*[=+@-]' or (p_value#>>'{}') ~ '^[[:cntrl:]]') then to_jsonb(chr(39)||(p_value#>>'{}')) else p_value end
$$;
revoke all on function support_private.excel_safe(jsonb) from public,anon,authenticated;
create function public.admin_support_export(p_kind text,p_search text default null,p_status text default null,p_category text default null,p_exam_id uuid default null,p_student_id uuid default null,p_rating integer default null,p_from timestamptz default null,p_to timestamptz default null,p_page integer default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;safe_rows jsonb;
begin
 perform question_report_private.require_admin();
 result:=public.admin_support_list(p_kind,p_search,p_status,p_category,p_exam_id,p_student_id,p_rating,p_from,p_to,p_page,200);
 select coalesce(jsonb_agg(x.safe_row order by x.ordinal),'[]') into safe_rows from (
 select r.ordinal,(select jsonb_object_agg(k,support_private.excel_safe(v)) from jsonb_each(r.row_data-'attachment_path') as e(k,v)) safe_row
 from jsonb_array_elements(result->'rows') with ordinality as r(row_data,ordinal)) x;
 insert into public.admin_audit_logs(admin_id,action,entity_type,details) values(auth.uid(),'support_export',p_kind,jsonb_build_object('page',p_page,'row_count',jsonb_array_length(safe_rows)));
 return jsonb_build_object('total',result->'total','rows',safe_rows,'page_size',200);
end $$;
revoke all on function public.admin_support_export(text,text,text,text,uuid,uuid,integer,timestamptz,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.admin_support_export(text,text,text,text,uuid,uuid,integer,timestamptz,timestamptz,integer) to authenticated;

