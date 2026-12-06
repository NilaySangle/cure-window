create table cw.request_budget(actor uuid primary key, bucket timestamptz not null, hits int not null);
alter table cw.request_budget enable row level security;

-- The inner command has no ordinary user grant. The public wrapper applies a
-- shared database budget to successful calls, including direct PostgREST calls.
alter function public.cw_command(text,jsonb) rename to cw_command_inner;
revoke execute on function public.cw_command_inner(text,jsonb) from authenticated;
alter function public.cw_command_inner(text,jsonb) set schema cw;

create function public.cw_command(action text,input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare member uuid:=auth.uid(); current_bucket timestamptz:=date_trunc('minute',clock_timestamp()); used int;
begin
 if member is null then raise exception 'forbidden' using errcode='42501'; end if;
 if input is null or jsonb_typeof(input)<>'object' or octet_length(input::text)>16000 then
   raise exception 'invalid input' using errcode='22023';
 end if;
 insert into cw.request_budget(actor,bucket,hits) values(member,current_bucket,1)
 on conflict(actor) do update set bucket=excluded.bucket,
 hits=case when cw.request_budget.bucket=excluded.bucket then cw.request_budget.hits+1 else 1 end
 returning hits into used;
 if used>120 then raise exception 'rate limit' using errcode='PT429'; end if;
 return cw.cw_command_inner(action,input);
end $$;
revoke all on function public.cw_command(text,jsonb) from public;
grant execute on function public.cw_command(text,jsonb) to authenticated;

create function public.cw_overview() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(v)),'[]'::jsonb) from
 (select id, account, site, notice_at, rule, cutoff, revision, state, proposal
 from cw.cases order by notice_at desc,id limit 100) v
$$;
revoke all on function public.cw_overview() from public;
grant execute on function public.cw_overview() to authenticated;

-- Supabase installations may grant public-schema functions to API roles
-- through default privileges. Remove explicit grants as well as PUBLIC.
revoke execute on function cw.cw_command_inner(text,jsonb) from anon,authenticated,service_role;
revoke execute on function public.cw_command(text,jsonb),public.cw_overview() from anon,service_role;
revoke execute on function public.cw_lease(),public.cw_tool(uuid,uuid,text),
 public.cw_finish(uuid,uuid,jsonb,boolean),public.cw_whatsapp(text,text,text,uuid,timestamptz,text)
 from anon,authenticated;
