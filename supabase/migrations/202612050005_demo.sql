-- Bounded visitor sandboxes. No historical records are copied or modified.
create table cw.demo_visitors(id uuid primary key,account uuid unique not null,site uuid not null,cap_hash text not null check(length(cap_hash)=64),created_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null,status text not null check(status in ('provisioning','active','revoked','cleaning')),bucket timestamptz,calls int not null default 0);
create table cw.demo_people(actor uuid primary key,visitor uuid not null references cw.demo_visitors,role text not null check(role in ('manager','supervisor','customer','finance')),cipher text,unique(visitor,role));
create table cw.demo_admission(id boolean primary key default true check(id),bucket timestamptz not null,hits int not null);
insert into cw.demo_admission values(true,clock_timestamp(),0);
create table cw.demo_days(day date primary key,hits int not null);
create table cw.demo_clients(hash text primary key,bucket timestamptz not null,hits int not null);
alter table cw.demo_visitors enable row level security;
alter table cw.demo_people enable row level security;
alter table cw.demo_admission enable row level security;
alter table cw.demo_days enable row level security;
alter table cw.demo_clients enable row level security;

create or replace function cw.allowed(a uuid,s uuid,roles text[]) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from cw.members m where m.actor=auth.uid() and m.account=a and m.site=s and m.active and m.role=any(roles))
 and not exists(select 1 from cw.demo_people p join cw.demo_visitors d on d.id=p.visitor where p.actor=auth.uid() and (d.status<>'active' or d.expires_at<=clock_timestamp() or d.account<>a or d.site<>s))
$$;

create function public.cw_demo_reserve(visitor uuid,cap_hash text,client_hash text,people jsonb,require_isolated boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=gen_random_uuid();s uuid:=gen_random_uuid();d cw.demo_admission;used int;current_hour timestamptz:=date_trunc('hour',clock_timestamp());today date:=(clock_timestamp() at time zone 'UTC')::date;p jsonb;
begin
 if visitor is null or length(cap_hash)<>64 or length(client_hash)<>64 or jsonb_typeof(people)<>'array' or jsonb_array_length(people)<>4 then raise exception 'invalid' using errcode='22023'; end if;
 if require_isolated and (exists(select 1 from cw.cases c where not exists(select 1 from cw.demo_visitors v where v.account=c.account)) or exists(select 1 from cw.members m where not exists(select 1 from cw.demo_people p where p.actor=m.actor))) then raise exception 'dedicated demo database required' using errcode='55000'; end if;
 select * into d from cw.demo_admission where id=true for update;
 if (select count(*) from cw.demo_visitors)>=12 or (d.bucket=current_hour and d.hits>=12) then raise exception 'capacity' using errcode='PT429'; end if;
 insert into cw.demo_days values(today,1) on conflict(day) do update set hits=cw.demo_days.hits+1 returning hits into used;
 if used>60 then raise exception 'daily capacity' using errcode='PT429'; end if;
 insert into cw.demo_clients values(client_hash,current_hour,1) on conflict(hash) do update set bucket=excluded.bucket,hits=case when cw.demo_clients.bucket=current_hour then cw.demo_clients.hits+1 else 1 end returning hits into used;
 if used>3 then raise exception 'client capacity' using errcode='PT429'; end if;
 update cw.demo_admission set bucket=current_hour,hits=case when d.bucket=current_hour then hits+1 else 1 end where id=true;
 insert into cw.demo_visitors(id,account,site,cap_hash,expires_at,status) values(visitor,a,s,cap_hash,clock_timestamp()+interval '20 minutes','provisioning');
 for p in select value from jsonb_array_elements(people) loop
  if length(p->>'cipher') not between 32 and 4096 then raise exception 'invalid vault' using errcode='22023'; end if;
  insert into cw.demo_people values((p->>'actor')::uuid,visitor,p->>'role',p->>'cipher');
 end loop;
 return jsonb_build_object('id',visitor,'expiresAt',(select expires_at from cw.demo_visitors where id=visitor));
end $$;

create function public.cw_demo_activate(visitor uuid,proof text) returns boolean language plpgsql security definer set search_path='' as $$
declare d cw.demo_visitors;r uuid:=gen_random_uuid();c uuid:=gen_random_uuid();
begin
 select * into d from cw.demo_visitors where id=visitor and cap_hash=proof and status='provisioning' and expires_at>clock_timestamp() for update;
 if d.id is null then return false; end if;
 insert into cw.members(actor,account,site,role) select actor,d.account,d.site,role from cw.demo_people where cw.demo_people.visitor=d.id;
 insert into cw.rules values(r,d.account,d.site,1,7500);
 insert into cw.cases(id,account,site,source,notice_at,raw) values(c,d.account,d.site,'demo:'||d.id::text,clock_timestamp(),'Interactive synthetic notice. A scheduled cleaning service needs rectification. Demonstration only; no external message was sent.');
 insert into cw.jobs(case_id,kind) values(c,'notice');
 insert into cw.audit(case_id,action) values(c,'demo_notice_created');
 update cw.demo_visitors set status='active' where id=d.id;
 return true;
end $$;

create function public.cw_demo_vault(visitor uuid,proof text,chosen_role text) returns jsonb language plpgsql security definer set search_path='' as $$
declare d cw.demo_visitors;p cw.demo_people;
begin
 select * into d from cw.demo_visitors where id=visitor and cap_hash=proof and status='active' and expires_at>clock_timestamp() for update;
 if d.id is null then raise exception 'expired demo' using errcode='42501'; end if;
 if d.bucket=date_trunc('minute',clock_timestamp()) and d.calls>=180 then raise exception 'rate' using errcode='PT429'; end if;
 update cw.demo_visitors set bucket=date_trunc('minute',clock_timestamp()),calls=case when d.bucket=date_trunc('minute',clock_timestamp()) then calls+1 else 1 end where id=d.id;
 select * into p from cw.demo_people where cw.demo_people.visitor=d.id and role=chosen_role;
 if p.actor is null then raise exception 'role' using errcode='42501'; end if;
 return jsonb_build_object('id',d.id,'actor',p.actor,'role',p.role,'cipher',p.cipher,'expiresAt',d.expires_at);
end $$;
create function public.cw_demo_context() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 select jsonb_build_object('id',d.id,'expiresAt',d.expires_at,'role',p.role,'active',d.status='active' and d.expires_at>clock_timestamp()) into result from cw.demo_people p join cw.demo_visitors d on d.id=p.visitor where p.actor=auth.uid();
 return result;
end $$;

-- Keep normal memberships unchanged; remove expired demos even on discovery reads.
create or replace function public.cw_workspace() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'forbidden' using errcode='42501'; end if;
 return jsonb_build_object('memberships',coalesce((select jsonb_agg(jsonb_build_object('account',m.account,'site',m.site,'role',m.role)) from cw.members m where m.actor=auth.uid() and m.active and cw.allowed(m.account,m.site,array[m.role])),'[]'::jsonb),
 'rules',coalesce((select jsonb_agg(to_jsonb(r)) from cw.rules r where cw.allowed(r.account,r.site,array['manager','supervisor','customer','finance'])),'[]'::jsonb)) || case when public.cw_demo_context() is null then '{}'::jsonb else jsonb_build_object('demo',public.cw_demo_context()) end;
end $$;

create function cw.demo_guard(action text,input jsonb) returns void language plpgsql security definer set search_path='' as $$
declare d cw.demo_visitors;
begin
 select v.* into d from cw.demo_people p join cw.demo_visitors v on v.id=p.visitor where p.actor=auth.uid();
 if d.id is null then return; end if;
 select * into d from cw.demo_visitors where id=d.id for update;
 if d.status<>'active' or d.expires_at<=clock_timestamp() then raise exception 'expired' using errcode='42501'; end if;
 if d.bucket=date_trunc('minute',clock_timestamp()) and d.calls>=180 then raise exception 'rate' using errcode='PT429'; end if;
 update cw.demo_visitors set bucket=date_trunc('minute',clock_timestamp()),calls=case when d.bucket=date_trunc('minute',clock_timestamp()) then calls+1 else 1 end where id=d.id;
 if action='intake' then
  if (input->>'account')::uuid<>d.account or (input->>'site')::uuid<>d.site then raise exception 'scope' using errcode='42501'; end if;
  if (select count(*) from cw.cases where account=d.account)>=3 and not exists(select 1 from cw.cases where account=d.account and source=input->>'source') then raise exception 'case limit' using errcode='PT429'; end if;
 else
  if not exists(select 1 from cw.cases where id=(input->>'caseId')::uuid and account=d.account and site=d.site) then raise exception 'scope' using errcode='42501'; end if;
  if action='submit' and (select count(*) from cw.evidence where case_id=(input->>'caseId')::uuid)>=8 and not exists(select 1 from cw.evidence where case_id=(input->>'caseId')::uuid and actor=auth.uid() and idem=(input->>'key')::uuid) then raise exception 'evidence limit' using errcode='PT429'; end if;
  if (action in ('submit','publish','reopen') or (action='decide' and input->>'decision'='correct')) and (select revision from cw.cases where id=(input->>'caseId')::uuid)>=12 then raise exception 'revision limit' using errcode='PT429'; end if;
 end if;
end $$;
-- Preserve the existing command budget and inner transaction behavior.
create or replace function public.cw_command(action text,input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare member uuid:=auth.uid();current_bucket timestamptz:=date_trunc('minute',clock_timestamp());used int;
begin
 if member is null then raise exception 'forbidden' using errcode='42501'; end if;
 if input is null or jsonb_typeof(input)<>'object' or octet_length(input::text)>16000 then raise exception 'invalid input' using errcode='22023'; end if;
 perform cw.demo_guard(action,input);
 insert into cw.request_budget(actor,bucket,hits) values(member,current_bucket,1) on conflict(actor) do update set bucket=excluded.bucket,hits=case when cw.request_budget.bucket=excluded.bucket then cw.request_budget.hits+1 else 1 end returning hits into used;
 if used>120 then raise exception 'rate limit' using errcode='PT429'; end if;
 return cw.cw_command_inner(action,input);
end $$;

-- Reuse existing fenced completion. Never calls a model or a provider.
create function public.cw_demo_work(visitor uuid) returns int language plpgsql security definer set search_path='' as $$
declare d cw.demo_visitors;j cw.jobs;done int:=0;
begin
 select * into d from cw.demo_visitors where id=visitor and status='active' and expires_at>clock_timestamp();
 if d.id is null then return 0; end if;
 for j in select v.* from cw.jobs v join cw.cases c on c.id=v.case_id where c.account=d.account and v.expires>clock_timestamp() and v.available<=clock_timestamp() and v.attempts<3 and (v.state='queued' or (v.state='leased' and v.lease_until<=clock_timestamp())) order by v.available,v.id limit 2 for update of v skip locked loop
  update cw.jobs set state='leased',attempts=attempts+1,token=gen_random_uuid(),lease_until=clock_timestamp()+interval '15 seconds' where id=j.id returning * into j;
  if public.cw_finish(j.id,j.token,'{"mode":"manual","reason":"demo_no_external_calls"}'::jsonb,false) then done:=done+1;end if;
 end loop;
 return done;
end $$;

-- A database backstop prevents paid demo investigations even with a misconfigured worker.
create or replace function public.cw_reserve_model(job uuid,fence uuid,daily_limit int) returns boolean language plpgsql security definer set search_path='' as $$
declare j cw.jobs; used int; utc_day date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 if daily_limit is null or daily_limit not between 1 and 1000 then return false; end if;
 select * into j from cw.jobs where id=job and token=fence and state='leased' and kind='notice' and lease_until>clock_timestamp() for update;
 if j.id is null then return false; end if;
 if exists(select 1 from cw.cases c join cw.demo_visitors d on d.account=c.account where c.id=j.case_id) then return false; end if;
 if exists(select 1 from cw.model_reservations v where v.job=j.id and v.attempt=j.attempts) then return false; end if;
 insert into cw.model_budget(day,runs) values(utc_day,0) on conflict do nothing;
 update cw.model_budget set runs=runs+1 where day=utc_day and runs<daily_limit returning runs into used;
 if used is null then return false; end if;
 insert into cw.model_reservations(job,attempt) values(j.id,j.attempts);
 return true;
end $$;
create function public.cw_demo_revoke(visitor uuid,proof text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update cw.demo_visitors set status='revoked',expires_at=least(expires_at,clock_timestamp()) where id=visitor and cap_hash=proof;
 return found;
end $$;
create function public.cw_demo_cleanup_prepare() returns jsonb language plpgsql security definer set search_path='' as $$
declare d cw.demo_visitors;result jsonb;
begin
 for d in select * from cw.demo_visitors where status='cleaning' or (status='revoked' and created_at<clock_timestamp()-interval '2 minutes') or (status='active' and expires_at<=clock_timestamp()) or (status='provisioning' and created_at<clock_timestamp()-interval '2 minutes') order by created_at limit 2 for update skip locked loop
  update cw.demo_visitors set status='cleaning' where id=d.id;
  update cw.demo_people set cipher=null where cw.demo_people.visitor=d.id;
  delete from cw.job_events where case_id in(select id from cw.cases where account=d.account);
  delete from cw.model_reservations where job in(select j.id from cw.jobs j join cw.cases c on c.id=j.case_id where c.account=d.account);
  delete from cw.senders where case_id in(select id from cw.cases where account=d.account);
  delete from cw.messages where case_id in(select id from cw.cases where account=d.account);
  delete from cw.receipts where case_id in(select id from cw.cases where account=d.account);
  delete from cw.audit where case_id in(select id from cw.cases where account=d.account);
  delete from cw.jobs where case_id in(select id from cw.cases where account=d.account);
  delete from cw.evidence where case_id in(select id from cw.cases where account=d.account);
  delete from cw.cases where account=d.account;
  delete from cw.rules where account=d.account;
  delete from cw.request_budget where actor in(select actor from cw.demo_people where cw.demo_people.visitor=d.id);
  delete from cw.members where account=d.account;
 end loop;
 select coalesce(jsonb_agg(jsonb_build_object('actor',p.actor,'visitor',p.visitor,'role',p.role)),'[]'::jsonb) into result from (select p.* from cw.demo_people p join cw.demo_visitors v on v.id=p.visitor where v.status='cleaning' order by v.created_at,p.actor limit 4) p;
 delete from cw.demo_clients where bucket<clock_timestamp()-interval '2 hours';
 delete from cw.demo_days where day<(clock_timestamp() at time zone 'UTC')::date-2;
 return result;
end $$;
create function public.cw_demo_cleanup_ack(person uuid) returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 delete from cw.demo_people p using cw.demo_visitors d where p.actor=person and p.visitor=d.id and d.status='cleaning' returning p.visitor into target;
 if target is not null and not exists(select 1 from cw.demo_people where visitor=target) then delete from cw.demo_visitors where id=target;end if;
end $$;
revoke all on function cw.demo_guard(text,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.cw_demo_reserve(uuid,text,text,jsonb,boolean),public.cw_demo_activate(uuid,text),public.cw_demo_vault(uuid,text,text),public.cw_demo_work(uuid),public.cw_demo_revoke(uuid,text),public.cw_demo_cleanup_prepare(),public.cw_demo_cleanup_ack(uuid) from public,anon,authenticated;
grant execute on function public.cw_demo_reserve(uuid,text,text,jsonb,boolean),public.cw_demo_activate(uuid,text),public.cw_demo_vault(uuid,text,text),public.cw_demo_work(uuid),public.cw_demo_revoke(uuid,text),public.cw_demo_cleanup_prepare(),public.cw_demo_cleanup_ack(uuid) to service_role;
revoke all on function public.cw_demo_context() from public,anon,service_role;
grant execute on function public.cw_demo_context() to authenticated;
create function public.cw_demo_revoke_all() returns int language plpgsql security definer set search_path='' as $$
declare affected int;
begin
 update cw.demo_visitors set status='revoked',expires_at=least(expires_at,clock_timestamp()) where status in ('active','provisioning');
 get diagnostics affected=row_count;return affected;
end $$;
revoke all on function public.cw_demo_revoke_all() from public,anon,authenticated;
grant execute on function public.cw_demo_revoke_all() to service_role;
