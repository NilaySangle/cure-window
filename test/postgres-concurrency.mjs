import assert from 'node:assert/strict';
import { readdir,readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const runtime=process.env.CURE_PG_PACKAGE_ROOT;
if(!runtime || !process.env.CURE_TEST_DATABASE_URL) throw Error('Set local package root and disposable database URL');
const url=new URL(process.env.CURE_TEST_DATABASE_URL);
if(!['127.0.0.1','localhost'].includes(url.hostname) || process.env.CURE_DISPOSABLE_DB!=='yes') throw Error('Disposable loopback database required');
const {default:pg}=await import(runtime+'/pg/lib/index.js');
const clients=Array.from({length:4},()=>new pg.Client({connectionString:url.href}));
try {
 await Promise.all(clients.map(c=>c.connect()));
 const [admin,a,b,worker]=clients;
 await admin.query(`create role anon; create role authenticated; create role service_role; create schema auth;
      alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`);
 const migrations=new URL('../supabase/migrations/',import.meta.url);
 for(const f of (await readdir(migrations)).sort()) await admin.query(await readFile(new URL(f,migrations),'utf8'));
 const [account,site,rule,manager,supervisor,customerA,customerB]=Array.from({length:7},()=>randomUUID());
 for(const [actor,role] of [[manager,'manager'],[supervisor,'supervisor'],[customerA,'customer'],[customerB,'customer']]) {
   await admin.query('insert into cw.members values($1,$2,$3,$4,true)',[actor,account,site,role]);
 }
 await admin.query('insert into cw.rules values($1,$2,$3,120,7500)',[rule,account,site]);
 async function command(client,actor,action,input) {
   await client.query('begin');
   try {
     await client.query('set local role authenticated');
     await client.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);
     const {rows:[row]}=await client.query('select public.cw_command($1,$2) as result',[action,input]);
     await client.query('commit');
     return row.result;
   } catch(error) {
     await client.query('rollback');
     throw error;
   }
 }
 const {id:caseId}=await command(a,manager,'intake',{account,site,source:'local-concurrency',noticeAt:'2026-01-01T00:00:00Z',text:'Synthetic missed clean'});
 await command(a,manager,'confirm',{caseId,ruleId:rule});
 const open={caseId,key:randomUUID(),text:'Synthetic proof'};
 const [e1,e2]=await Promise.all([command(a,supervisor,'submit',open),command(b,supervisor,'submit',open)]);
 assert.equal(e1.id,e2.id);
 assert.equal((await admin.query('select count(*)::int n from cw.evidence')).rows[0].n,1);
 await admin.query("update cw.jobs set state='done' where kind='notice'");
 const claim=async client=>(await client.query('select public.cw_lease() as j')).rows[0].j;
 const jobs=await Promise.all([claim(a),claim(b)]);
 assert.equal(jobs.filter(Boolean).length,1);
 const original=jobs.find(Boolean);
 if (process.env.CURE_REAL_LEASE==='yes') {
   assert.equal(await claim(a),null);
   await new Promise(resolve=>setTimeout(resolve,15100));
 } else await admin.query("update cw.jobs set lease_until=clock_timestamp()-interval '1 sec' where id=$1",[original.id]);
 const replacement=await claim(worker);
 assert.equal(replacement.id,original.id);
 const finish=async j=>(await worker.query("select public.cw_finish($1,$2,'{}',false) as changed",[j.id,j.token])).rows[0].changed;
 assert.equal(await finish(original),false);
 assert.equal(await finish(replacement),true);
 await command(a,manager,'verify',{caseId,evidenceId:e1.id,decision:'verify',excerpt:'Synthetic proof'});
 await command(a,manager,'publish',{caseId});
 const before=await command(a,customerA,'read',{caseId});
 const third=await command(b,supervisor,'submit',{caseId,key:randomUUID(),text:'More material'});
 await assert.rejects(command(a,customerA,'decide',{caseId,revision:before.revision,decision:'accept'}),{code:'40001'});
 await assert.rejects(command(a,manager,'publish',{caseId}),{code:'40001'});
 const extraJob=await claim(worker);
 assert.equal(extraJob.evidence,third.id);
 assert.equal(await finish(extraJob),true);
 await command(a,manager,'verify',{caseId,evidenceId:third.id,decision:'verify',excerpt:'More material'});
 await command(a,manager,'publish',{caseId});
 const review=await command(a,customerA,'read',{caseId});
 const approvals=await Promise.allSettled([
   command(a,customerA,'decide',{caseId,revision:review.revision,decision:'accept'}),
   command(b,customerB,'decide',{caseId,revision:review.revision,decision:'accept'}),
 ]);
 assert.equal(approvals.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(approvals.find(x=>x.status==='rejected').reason.code,'40001');
 assert.equal((await admin.query('select count(*)::int n from cw.receipts')).rows[0].n,1);
 const started=performance.now();
 for(let i=0;i<20;i++) await command(a,customerA,'read',{caseId});
 console.log(JSON.stringify({postgres:(await admin.query('show server_version')).rows[0].server_version,
   independentSessions:clients.length,approvalWins:1,duplicateEvidenceRows:1,workerClaimWins:1,
   expiredCompletionDenied:true,realLeaseExpiry:process.env.CURE_REAL_LEASE==='yes',staleReviewDenied:true,sqlReadCount:20,sqlReadTotalMs:Math.round(performance.now()-started)}));
} finally { await Promise.allSettled(clients.map(c=>c.end())); }
