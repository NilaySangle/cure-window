-- Additive read-only frontend discovery. Existing decision/write functions stay unchanged.
create function public.cw_workspace() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'forbidden' using errcode='42501'; end if;
 return jsonb_build_object(
 'memberships',coalesce((select jsonb_agg(jsonb_build_object('account',m.account,'site',m.site,'role',m.role)) from cw.members m where m.actor=auth.uid() and m.active),'[]'::jsonb),
 'rules',coalesce((select jsonb_agg(to_jsonb(r)) from cw.rules r where cw.allowed(r.account,r.site,array['manager','supervisor','customer','finance'])),'[]'::jsonb));
end $$;
create function public.cw_communications(case_ref uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c cw.cases;
begin
 select * into c from cw.cases where id=case_ref;
 if c.id is null or not cw.allowed(c.account,c.site,array['manager']) then raise exception 'forbidden' using errcode='42501'; end if;
 return jsonb_build_object('source',c.source,'notice',c.raw,'noticeAt',c.notice_at,
 'whatsapp',coalesce((select jsonb_agg(jsonb_build_object('receivedAt',m.receipt,'providerTime',m.sent_at,'text',m.raw) order by m.receipt) from cw.messages m where m.case_id=c.id),'[]'::jsonb));
end $$;
revoke all on function public.cw_workspace(),public.cw_communications(uuid) from public,anon,service_role;
grant execute on function public.cw_workspace(),public.cw_communications(uuid) to authenticated;
