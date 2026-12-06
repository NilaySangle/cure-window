create function public.cw_job_scope(job uuid,fence uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 select jsonb_build_object('account',c.account,'caseId',c.id) into result
 from cw.jobs j join cw.cases c on c.id=j.case_id
 where j.id=job and j.token=fence and j.state='leased' and j.lease_until>clock_timestamp();
 if result is null then raise exception 'expired job scope' using errcode='42501'; end if;
 return result;
end $$;
revoke all on function public.cw_job_scope(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cw_job_scope(uuid,uuid) to service_role;
