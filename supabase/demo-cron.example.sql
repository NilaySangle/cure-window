-- Deployment instructions only; not executed by migrations or local startup.
-- Apply ONLY in a dedicated authorized hosted DEMO project after deployment approval.
-- Enable pg_cron, pg_net and Vault through the Supabase dashboard.
-- Store cure_demo_maintenance_url and cure_demo_cron_secret privately in Vault first.
select cron.schedule('cure-demo-worker','* * * * *',$job$
 select public.cw_demo_work(v.id) from cw.demo_visitors v
 where v.status='active' and v.expires_at>clock_timestamp() limit 12;
$job$);
select cron.schedule('cure-demo-cleanup','*/5 * * * *',$job$
 select net.http_post(
  url:=(select decrypted_secret from vault.decrypted_secrets where name='cure_demo_maintenance_url'),
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='cure_demo_cron_secret')),
  body:='{}'::jsonb, timeout_milliseconds:=30000
 );
$job$);
