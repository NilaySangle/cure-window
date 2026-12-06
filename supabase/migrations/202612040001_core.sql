create schema cw;
revoke all on schema cw from public;
create table cw.members(actor uuid, account uuid, site uuid, role text check(role in ('manager','supervisor','customer','finance')), active boolean not null default true, primary key(actor,account,site,role));
create table cw.rules(id uuid primary key, account uuid not null, site uuid not null, minutes int not null check(minutes between 1 and 1440), pence int not null check(pence >= 0));
create table cw.cases(id uuid primary key default gen_random_uuid(), account uuid not null, site uuid not null, source text not null check(length(source)<=180), notice_at timestamptz not null, raw text not null check(length(raw)<=6000), rule uuid references cw.rules, cutoff timestamptz, revision int not null default 0, state text not null default 'intake', proposal int, unique(account,source));
create table cw.evidence(id uuid primary key default gen_random_uuid(), case_id uuid not null references cw.cases, actor uuid not null, idem uuid not null, receipt timestamptz not null, raw text not null check(length(raw) between 1 and 6000), state text not null default 'pending', excerpt text, unique(case_id,actor,idem));
create table cw.jobs(id uuid primary key default gen_random_uuid(), evidence uuid unique references cw.evidence, case_id uuid not null references cw.cases, kind text not null check(kind in ('notice','evidence')), state text not null default 'queued', attempts int not null default 0, available timestamptz not null default clock_timestamp(), expires timestamptz not null default clock_timestamp()+interval '10 minutes', lease_until timestamptz, token uuid, result jsonb);
create table cw.receipts(id uuid unique not null default gen_random_uuid(), case_id uuid references cw.cases, revision int, rule uuid not null references cw.rules, cutoff timestamptz not null, pence int not null, approver uuid not null, evidence jsonb not null, supersedes uuid references cw.receipts(id), primary key(case_id,revision));
create table cw.audit(id bigint generated always as identity primary key, case_id uuid not null references cw.cases, actor uuid, action text not null, detail text check(length(detail)<=500), at timestamptz not null default clock_timestamp());
alter table cw.members enable row level security;
alter table cw.rules enable row level security;
alter table cw.cases enable row level security;
alter table cw.evidence enable row level security;
alter table cw.jobs enable row level security;
alter table cw.receipts enable row level security;
alter table cw.audit enable row level security;
grant usage on schema cw to authenticated;
grant select(id,account,site,notice_at,rule,cutoff,revision,state,proposal) on cw.cases to authenticated;
grant select on cw.receipts to authenticated;
create function cw.allowed(a uuid,s uuid,roles text[]) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from cw.members m where m.actor=auth.uid() and m.account=a and m.site=s and m.active and m.role=any(roles))
$$;
revoke all on function cw.allowed(uuid,uuid,text[]) from public;
grant execute on function cw.allowed(uuid,uuid,text[]) to authenticated;
create policy case_scope on cw.cases for select to authenticated using(cw.allowed(account,site,array['manager','supervisor','customer','finance']));
create policy receipt_scope on cw.receipts for select to authenticated using(exists(select 1 from cw.cases c where c.id=case_id and cw.allowed(c.account,c.site,array['customer','finance','manager'])));
create function public.cw_command(action text, input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
<<command_scope>>
declare c cw.cases; e cw.evidence; r cw.rules; actor uuid:=auth.uid(); item uuid; amount int; current_receipt cw.receipts; snapshot jsonb; decision text:=input->>'decision';
begin
 if actor is null then raise exception 'forbidden' using errcode='42501'; end if;
 if action='intake' then
   if not cw.allowed((input->>'account')::uuid,(input->>'site')::uuid,array['manager']) then raise exception 'forbidden' using errcode='42501'; end if;
   insert into cw.cases(account,site,source,notice_at,raw) values((input->>'account')::uuid,(input->>'site')::uuid,input->>'source',(input->>'noticeAt')::timestamptz,input->>'text')
   on conflict(account,source) do nothing returning id into item;
   if item is null then
     select * into c from cw.cases where account=(input->>'account')::uuid and source=input->>'source';
     if c.site<>(input->>'site')::uuid or c.raw<>input->>'text' or c.notice_at<>(input->>'noticeAt')::timestamptz then raise exception 'conflict' using errcode='40001'; end if;
     return jsonb_build_object('id',c.id,'duplicate',true);
   end if;
   insert into cw.jobs(case_id,kind) values(item,'notice');
   insert into cw.audit(case_id,actor,action) values(item,actor,action);
   return jsonb_build_object('id',item);
 end if;
 select * into c from cw.cases where id=(input->>'caseId')::uuid for update;
 if c.id is null or not cw.allowed(c.account,c.site,array['manager','supervisor','customer','finance']) then raise exception 'forbidden' using errcode='42501'; end if;
 if action='read' then
   return (to_jsonb(c)-'raw'-'source') || jsonb_build_object('evidence',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'receipt',v.receipt,'excerpt',v.excerpt)) from cw.evidence v where v.case_id=c.id and v.state='verified' and v.excerpt is not null and c.state in ('review','released')),'[]'::jsonb),'receipts',case when cw.allowed(c.account,c.site,array['customer','finance','manager']) then (select coalesce(jsonb_agg(to_jsonb(v) order by v.revision),'[]'::jsonb) from cw.receipts v where v.case_id=c.id) else '[]'::jsonb end);
 end if;
 if action='diagnostics' and cw.allowed(c.account,c.site,array['manager']) then
   return jsonb_build_object('notice',c.raw,'evidence',(select jsonb_agg(to_jsonb(v)) from cw.evidence v where v.case_id=c.id),'jobs',(select jsonb_agg(to_jsonb(v)-'token') from cw.jobs v where v.case_id=c.id),'audit',(select jsonb_agg(to_jsonb(v) order by v.id) from cw.audit v where v.case_id=c.id));
 end if;
 if action='submit' and cw.allowed(c.account,c.site,array['supervisor']) then
   select * into e from cw.evidence where case_id=c.id and cw.evidence.actor=command_scope.actor and idem=(input->>'key')::uuid;
   if e.id is not null then
     if e.raw<>input->>'text' then raise exception 'conflict' using errcode='40001'; end if;
     return jsonb_build_object('id',e.id,'receipt',e.receipt,'duplicate',true);
   end if;
   if c.state not in ('open','review') then raise exception 'state' using errcode='40001'; end if;
   if (select count(*) from cw.evidence where case_id=c.id)>=30 then raise exception 'evidence capacity' using errcode='40001'; end if;
   insert into cw.evidence(case_id,actor,idem,receipt,raw) values(c.id,actor,(input->>'key')::uuid,clock_timestamp(),input->>'text') returning * into e;
   insert into cw.jobs(case_id,evidence,kind) values(c.id,e.id,'evidence');
   update cw.cases set state='open',revision=c.revision+1,proposal=null where id=c.id;
   insert into cw.audit(case_id,actor,action) values(c.id,actor,action);
   return jsonb_build_object('id',e.id,'receipt',e.receipt);
 elsif action='decide' and cw.allowed(c.account,c.site,array['customer']) and not cw.allowed(c.account,c.site,array['manager','supervisor','finance']) then
   if c.revision is distinct from (input->>'revision')::int or c.state<>'review' then raise exception 'stale' using errcode='40001'; end if;
   if decision='correct' and length(input->>'reason') between 1 and 500 then
     update cw.cases set state='open',revision=c.revision+1,proposal=null where id=c.id;
     insert into cw.audit(case_id,actor,action,detail) values(c.id,actor,'correction_requested',input->>'reason');
     return jsonb_build_object('state','open');
   elsif decision='accept' then
     select id into item from cw.receipts where case_id=c.id order by revision desc limit 1;
     select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'receipt',v.receipt,'excerpt',v.excerpt) order by v.id),'[]'::jsonb) into snapshot from cw.evidence v where v.case_id=c.id and v.state='verified';
     insert into cw.receipts(case_id,revision,rule,cutoff,pence,approver,evidence,supersedes) values(c.id,c.revision,c.rule,c.cutoff,c.proposal,actor,snapshot,item) returning * into current_receipt;
     update cw.cases set state='released' where id=c.id;
     insert into cw.audit(case_id,actor,action) values(c.id,actor,'accepted');
     return to_jsonb(current_receipt);
   end if;
 elsif cw.allowed(c.account,c.site,array['manager']) then
   if action='confirm' and c.state='intake' then
     select * into r from cw.rules where id=(input->>'ruleId')::uuid and account=c.account and site=c.site;
     if r.id is null then raise exception 'invalid rule' using errcode='22023'; end if;
     update cw.cases set rule=r.id,cutoff=c.notice_at+make_interval(mins=>r.minutes),state='open',revision=c.revision+1 where id=c.id;
   elsif action='verify' and c.state='open' then
     select * into e from cw.evidence where id=(input->>'evidenceId')::uuid and case_id=c.id for update;
     if e.id is null or e.state not in ('pending','processed') then raise exception 'invalid evidence' using errcode='22023'; end if;
     if decision='verify' and e.state='processed' and length(input->>'excerpt') between 1 and 500 and strpos(e.raw,input->>'excerpt')>0 then
       update cw.evidence set state='verified',excerpt=input->>'excerpt' where id=e.id;
     elsif decision='reject' and length(input->>'reason') between 1 and 500 then
       update cw.evidence set state='rejected' where id=e.id;
     else raise exception 'invalid evidence resolution' using errcode='22023'; end if;
   elsif action='publish' and c.state='open' and clock_timestamp()>=c.cutoff then
     if exists(select 1 from cw.evidence where case_id=c.id and state in ('pending','processed')) then raise exception 'evidence pending' using errcode='40001'; end if;
     select pence into amount from cw.rules where id=c.rule;
     if exists(select 1 from cw.evidence where case_id=c.id and state='verified' and receipt<=c.cutoff) then amount:=0; end if;
     update cw.cases set state='review',proposal=amount,revision=c.revision+1 where id=c.id;
   elsif action='reopen' and c.state='released' and length(input->>'reason') between 1 and 500 then
     update cw.cases set state='open',proposal=null,revision=c.revision+1 where id=c.id;
   else raise exception 'invalid action or state' using errcode='40001'; end if;
   insert into cw.audit(case_id,actor,action,detail) values(c.id,actor,action,input->>'reason');
   return jsonb_build_object('id',c.id);
 end if;
 raise exception 'forbidden' using errcode='42501';
end $$;
revoke all on function public.cw_command(text,jsonb) from public;
grant execute on function public.cw_command(text,jsonb) to authenticated;
create function public.cw_lease() returns jsonb language plpgsql security definer set search_path='' as $$
declare j cw.jobs; c cw.cases;
begin
 update cw.jobs set state='dead',token=null,result='{"error":"deadline_or_attempt_limit"}'::jsonb
 where state in ('queued','leased') and (expires<=clock_timestamp() or (attempts>=3 and lease_until<=clock_timestamp()));
 select * into j from cw.jobs where expires>clock_timestamp() and available<=clock_timestamp() and attempts<3 and (state='queued' or (state='leased' and lease_until<=clock_timestamp())) order by available,id limit 1 for update skip locked;
 if j.id is null then return null; end if;
 update cw.jobs set state='leased',attempts=attempts+1,token=gen_random_uuid(),lease_until=clock_timestamp()+interval '15 seconds' where id=j.id returning * into j;
 select * into c from cw.cases where id=j.case_id;
 return to_jsonb(j)||jsonb_build_object('text',case when j.kind='notice' then c.raw else (select raw from cw.evidence where id=j.evidence) end);
end $$;
create function public.cw_tool(job uuid, fence uuid, tool text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c cw.cases;
begin
 select v.* into c from cw.cases v join cw.jobs j on j.case_id=v.id where j.id=job and j.token=fence and j.state='leased' and j.lease_until>clock_timestamp();
 if c.id is null then raise exception 'stale lease' using errcode='42501'; end if;
 if tool='rules' then
   return (select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (select id,minutes,pence from cw.rules where account=c.account and site=c.site order by id limit 4) r);
 elsif tool='cases' then
   return (select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (select id,state,rule from cw.cases where account=c.account and site=c.site order by notice_at desc limit 4) r);
 elsif tool='evidence' then
   return (select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (select id,excerpt,receipt from cw.evidence where case_id=c.id and state='verified' order by receipt desc limit 4) r);
 end if;
 raise exception 'invalid tool' using errcode='22023';
end $$;
create function public.cw_finish(job uuid, fence uuid, payload jsonb, retry boolean default false) returns boolean language plpgsql security definer set search_path='' as $$
declare j cw.jobs;
begin
 select * into j from cw.jobs where id=job and token=fence and state='leased' and lease_until>clock_timestamp() and expires>clock_timestamp() for update;
 if j.id is null then return false; end if;
 if retry then
   update cw.jobs set state=case when j.attempts>=3 then 'dead' else 'queued' end, token=null, available=clock_timestamp()+make_interval(secs=>power(2,j.attempts)::int),result='{"error":"temporary_failure"}' where id=j.id;
 else
   update cw.jobs set state='done',token=null,result=payload where id=j.id;
   if j.evidence is not null then update cw.evidence set state='processed' where id=j.evidence and state='pending'; end if;
 end if;
 insert into cw.audit(case_id,action) values(j.case_id,case when retry then 'worker_retry' else 'worker_finished' end);
 return true;
end $$;
revoke all on function public.cw_lease(),public.cw_tool(uuid,uuid,text),public.cw_finish(uuid,uuid,jsonb,boolean) from public;
grant execute on function public.cw_lease(),public.cw_tool(uuid,uuid,text),public.cw_finish(uuid,uuid,jsonb,boolean) to service_role;
create table cw.senders(phone text, sender text, case_id uuid references cw.cases, active boolean not null default true, primary key(phone,sender,case_id));
create table cw.messages(phone text, provider_id text, case_id uuid not null references cw.cases, sent_at timestamptz not null, receipt timestamptz not null default clock_timestamp(), raw text not null check(length(raw)<=2000), primary key(phone,provider_id));
alter table cw.senders enable row level security;
alter table cw.messages enable row level security;
create function public.cw_whatsapp(phone text, sender text, provider_id text, case_id uuid, sent_at timestamptz, body text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from cw.senders s where s.phone=cw_whatsapp.phone and s.sender=cw_whatsapp.sender and s.case_id=cw_whatsapp.case_id and s.active) then return false; end if;
 insert into cw.messages(phone,provider_id,case_id,sent_at,raw) values(phone,provider_id,case_id,sent_at,body) on conflict do nothing;
 if found then insert into cw.audit(case_id,action) values(case_id,'whatsapp_corroboration'); end if;
 return true;
end $$;
revoke all on function public.cw_whatsapp(text,text,text,uuid,timestamptz,text) from public;
grant execute on function public.cw_whatsapp(text,text,text,uuid,timestamptz,text) to service_role;
