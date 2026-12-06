create table cw.job_events (
 id bigint generated always as identity primary key,
 job uuid not null references cw.jobs,
 case_id uuid not null references cw.cases,
 state text not null,
 attempt int not null,
 observed_at timestamptz not null default clock_timestamp()
);
alter table cw.job_events enable row level security;
create function cw.record_job_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or old.state is distinct from new.state or old.attempts is distinct from new.attempts then
   insert into cw.job_events(job,case_id,state,attempt) values(new.id,new.case_id,new.state,new.attempts);
 end if;
 return new;
end $$;
revoke all on function cw.record_job_event() from public,anon,authenticated,service_role;
create trigger job_observed after insert or update on cw.jobs for each row execute function cw.record_job_event();

create function public.cw_case_activity(case_ref uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c cw.cases;
begin
 select * into c from cw.cases where id=case_ref;
 if c.id is null or not cw.allowed(c.account,c.site,array['manager']) then raise exception 'forbidden' using errcode='42501'; end if;
 return jsonb_build_object(
   'jobs',coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from cw.job_events v where v.case_id=c.id),'[]'::jsonb),
   'whatsapp',coalesce((select jsonb_agg(jsonb_build_object('receivedAt',m.receipt,'providerTime',m.sent_at) order by m.receipt) from cw.messages m where m.case_id=c.id),'[]'::jsonb),
   'overdueEvidence',(select count(*) from cw.evidence v where v.case_id=c.id and v.state in ('pending','processed') and v.receipt<clock_timestamp()-interval '30 minutes'));
end $$;
revoke all on function public.cw_case_activity(uuid) from public,anon,service_role;
grant execute on function public.cw_case_activity(uuid) to authenticated;

create table cw.model_budget(day date primary key, runs int not null);
create table cw.model_reservations(job uuid references cw.jobs, attempt int, primary key(job,attempt));
alter table cw.model_budget enable row level security;
alter table cw.model_reservations enable row level security;
create function public.cw_reserve_model(job uuid,fence uuid,daily_limit int) returns boolean language plpgsql security definer set search_path='' as $$
declare j cw.jobs; used int; utc_day date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 if daily_limit is null or daily_limit not between 1 and 1000 then return false; end if;
 select * into j from cw.jobs where id=job and token=fence and state='leased' and kind='notice' and lease_until>clock_timestamp() for update;
 if j.id is null then return false; end if;
 if exists(select 1 from cw.model_reservations v where v.job=j.id and v.attempt=j.attempts) then return false; end if;
 insert into cw.model_budget(day,runs) values(utc_day,0) on conflict do nothing;
 update cw.model_budget set runs=runs+1 where day=utc_day and runs<daily_limit returning runs into used;
 if used is null then return false; end if;
 insert into cw.model_reservations(job,attempt) values(j.id,j.attempts);
 return true;
end $$;
revoke all on function public.cw_reserve_model(uuid,uuid,int) from public,anon,authenticated;
grant execute on function public.cw_reserve_model(uuid,uuid,int) to service_role;
