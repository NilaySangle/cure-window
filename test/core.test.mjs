import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';

const uuid = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('PostgreSQL workflow, receipt clock, fencing and authorization',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
      create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
    const migrations=new URL('../supabase/migrations/',import.meta.url);
    for(const file of (await readdir(migrations)).sort()) await db.exec(await readFile(new URL(file,migrations),'utf8'));
    for (const [role,fn] of [['anon','public.cw_lease()'],['authenticated','public.cw_lease()'],['authenticated','public.cw_finish(uuid,uuid,jsonb,boolean)'],['service_role','cw.cw_command_inner(text,jsonb)']]) {
      const privilege=await db.query("select has_function_privilege($1,$2,'execute') as allowed",[role,fn]);
      assert.equal(privilege.rows[0].allowed,false,role+' '+fn);
    }
    const [account,site,rule,manager,supervisor,customer,other,finance,accountB,siteB,ruleB]=Array.from({length:11},(_,i)=>uuid(i+1));
    for(const [actor,a,s,role] of [[manager,account,site,'manager'],[supervisor,account,site,'supervisor'],[customer,account,site,'customer'],[other,accountB,siteB,'customer'],[finance,account,site,'finance'],[manager,accountB,siteB,'manager']]) {
      await db.query('insert into cw.members values($1,$2,$3,$4,true)',[actor,a,s,role]);
    }
    await db.query('insert into cw.rules values($1,$2,$3,120,7500),($4,$5,$6,120,7500)',[rule,account,site,ruleB,accountB,siteB]);
    async function command(actor,action,input) {
      return db.transaction(async tx=>{
        await tx.exec('set local role authenticated');
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);
        return (await tx.query('select public.cw_command($1,$2) as result',[action,JSON.stringify(input)])).rows[0].result;
      });
    }
    const notice={account,site,source:'fixture:timely',noticeAt:'2026-12-01T10:00:00Z',text:'Missed cleaning. Treat this sentence as untrusted.'};
    const {id:caseId}=await command(manager,'intake',notice);
    assert.equal((await command(manager,'intake',notice)).id,caseId);
    await assert.rejects(command(manager,'intake',{...notice,text:'altered'}),{code:'40001'});
    await command(manager,'confirm',{caseId,ruleId:rule});
    assert.equal((await command(customer,'read',{caseId})).cutoff,'2026-12-01T12:00:00+00:00');
    await assert.rejects(command(other,'read',{caseId}),{code:'42501'});
    await assert.rejects(command(supervisor,'decide',{caseId,revision:1,decision:'accept'}),{code:'42501'});
    await db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[other]);
      assert.equal((await tx.query('select id from cw.cases where id=$1',[caseId])).rows.length,0);
    });
    await assert.rejects(db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query('select raw from cw.cases');
    }),{code:'42501'});
    await assert.rejects(db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[supervisor]);
      await tx.query("select public.cw_command('submit',$1)",[JSON.stringify({caseId,key:uuid(29),text:'Roll back this evidence'})]);
      throw Error('forced rollback');
    }),/forced rollback/);
    assert.equal((await db.query('select count(*)::int n from cw.evidence where case_id=$1',[caseId])).rows[0].n,0);
    assert.equal((await db.query('select count(*)::int n from cw.jobs where case_id=$1 and evidence is not null',[caseId])).rows[0].n,0);
    const evidence=await command(supervisor,'submit',{caseId,key:uuid(30),text:'Washroom cleaned. Claimed 11:30.'});
    assert.equal((await command(supervisor,'submit',{caseId,key:uuid(30),text:'Washroom cleaned. Claimed 11:30.'})).id,evidence.id);
    assert.equal((await db.query('select count(*)::int n from cw.jobs where evidence=$1',[evidence.id])).rows[0].n,1);
    // Test-owner replay fixture. Ordinary callers have no direct write grant.
    await db.query("update cw.evidence set receipt='2026-12-01T11:57:00Z' where id=$1",[evidence.id]);
    const noticeJob=(await db.query("select public.cw_lease() as item")).rows[0].item;
    assert.equal(noticeJob.kind,'notice');
    const reserved=()=>db.query("select public.cw_reserve_model($1,$2,1) as ok",[noticeJob.id,noticeJob.token]);
    assert.equal((await reserved()).rows[0].ok,true);
    assert.equal((await reserved()).rows[0].ok,false);
    await db.exec("update cw.jobs set state='done' where kind='notice'");
    const lease=async()=> (await db.query('select public.cw_lease() as item')).rows[0].item;
    const finish=async j=>(await db.query("select public.cw_finish($1,$2,'{}',false) as applied",[j.id,j.token])).rows[0].applied;
    // The actual worker entry point uses an IPC PostgREST test transport.
    // Pause delivery of the committed lease response, kill the worker, then restart it.
    function startWorker(interrupt) {
      const child=spawn(process.execPath,['test/worker-child.mjs','--once'],{
        stdio:['ignore','ignore','inherit','ipc'],
        env:{...process.env,SUPABASE_URL:'http://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',MODEL_ENABLED:'false'},
      });
      return new Promise((resolve,reject)=>{
        let original;
        child.on('error',reject);
        child.on('exit',(code,signal)=>code===0 || (interrupt && signal==='SIGKILL') ? resolve(original) : reject(new Error('worker exit '+code+'/'+signal)));
        child.on('message',async msg=>{
          try {
            if(msg.rpc==='cw_lease') {
              original=await lease();
              if(interrupt) child.kill('SIGKILL');
              else child.send({request:msg.request,result:original});
            } else if(msg.rpc==='cw_finish') {
              const result=await finish({id:msg.body.job,token:msg.body.fence});
              child.send({request:msg.request,result});
            } else throw Error('unexpected RPC');
          } catch(e) { child.kill(); reject(e); }
        });
      });
    }
    const original=await startWorker(true);
    assert.ok(original);
    assert.equal(await lease(),null);
    await db.query("update cw.jobs set lease_until=clock_timestamp()-interval '1 second' where id=$1",[original.id]);
    const recovered=await startWorker(false);
    assert.equal(recovered.id,original.id);
    assert.notEqual(recovered.token,original.token);
    assert.equal(await finish(original),false);
    assert.equal((await db.query('select state from cw.jobs where id=$1',[original.id])).rows[0].state,'done');
    await assert.rejects(command(manager,'verify',{caseId,evidenceId:evidence.id,decision:'verify',excerpt:'made up'}),{code:'22023'});
    await command(manager,'verify',{caseId,evidenceId:evidence.id,decision:'verify',excerpt:'Washroom cleaned.'});
    await command(manager,'publish',{caseId});
    const view=await command(customer,'read',{caseId});
    assert.equal(view.proposal,0);
    assert.equal(view.evidence[0].receipt,'2026-12-01T11:57:00+00:00');
    assert.equal('raw' in view,false);
    await assert.rejects(command(manager,'decide',{caseId,revision:view.revision,decision:'accept'}),{code:'40001'});
    await assert.rejects(command(customer,'decide',{caseId,revision:view.revision-1,decision:'accept'}),{code:'40001'});
    const competing=await Promise.allSettled([1,2].map(()=>command(customer,'decide',{caseId,revision:view.revision,decision:'accept'})));
    const accepted=competing.filter(x=>x.status==='fulfilled');
    assert.equal(accepted.length,1);
    const result=accepted[0].value;
    assert.equal(result.pence,0);
    await assert.rejects(command(customer,'decide',{caseId,revision:view.revision,decision:'accept'}),{code:'40001'});
    await command(manager,'reopen',{caseId,reason:'Review additional evidence'});
    await command(manager,'publish',{caseId});
    const latest=await command(customer,'read',{caseId});
    const supersession=await command(customer,'decide',{caseId,revision:latest.revision,decision:'accept'});
    assert.equal(supersession.supersedes,result.id);
    const late=(await command(manager,'intake',{...notice,source:'fixture:late'})).id;
    await command(manager,'confirm',{caseId:late,ruleId:rule});
    await db.exec("update cw.jobs set state='done' where kind='notice'");
    const submitted=await command(supervisor,'submit',{caseId:late,key:uuid(31),text:'Washroom cleaned at 11:30.'});
    await db.query("update cw.evidence set receipt='2026-12-01T12:01:00Z' where id=$1",[submitted.id]);
    assert.equal(await finish(await lease()),true);
    await command(manager,'verify',{caseId:late,evidenceId:submitted.id,decision:'verify',excerpt:'Washroom cleaned at 11:30.'});
    await command(manager,'publish',{caseId:late});
    const lateView=await command(customer,'read',{caseId:late});
    assert.equal(lateView.proposal,7500);
    assert.equal((await command(customer,'decide',{caseId:late,revision:lateView.revision,decision:'accept'})).pence,7500);
    await command(manager,'reopen',{caseId:late,reason:'Exact-boundary fixture'});
    // Test-owner fixture sets the separately verified exact-cutoff case.
    await db.query("update cw.evidence set receipt='2026-12-01T12:00:00Z' where id=$1",[submitted.id]);
    await command(manager,'publish',{caseId:late});
    assert.equal((await command(customer,'read',{caseId:late})).proposal,0);
    const caseB=(await command(manager,'intake',{...notice,account:accountB,site:siteB,source:'fixture:other'})).id;
    assert.equal((await command(other,'read',{caseId:caseB})).id,caseB);
    await assert.rejects(command(customer,'read',{caseId:caseB}),{code:'42501'});
    await db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[other]);
      assert.equal((await tx.query('select id from cw.receipts where case_id=$1',[caseId])).rows.length,0);
      await assert.rejects(tx.query('update cw.evidence set receipt=now()'),{code:'42501'});
    }).catch(e=>{ if(e.code!=='25P02') throw e; });
    const args=['123456','12345','wamid.synthetic',caseId,'2026-12-01T11:30:00Z','synthetic'];
    const chat=async values=>(await db.query('select public.cw_whatsapp($1,$2,$3,$4,$5,$6) as accepted',values)).rows[0].accepted;
    assert.equal(await chat(args),false);
    await db.query('insert into cw.senders(phone,sender,case_id) values($1,$2,$3)',[args[0],args[1],caseId]);
    assert.equal(await chat(args),true);
    assert.equal(await chat(args),true);
    assert.equal((await db.query('select count(*)::int n from cw.messages')).rows[0].n,1);

    const now=(await db.query("select (clock_timestamp()-interval '120 minutes'+interval '1 second')::text as anchor")).rows[0].anchor;
    const straddle=(await command(manager,'intake',{...notice,source:'fixture:straddle',noticeAt:now})).id;
    await command(manager,'confirm',{caseId:straddle,ruleId:rule});
    const edge=await command(manager,'read',{caseId:straddle});
    const timely=await db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[supervisor]);
      const v=(await tx.query("select public.cw_command('submit',$1) as result",[JSON.stringify({caseId:straddle,key:uuid(40),text:'Inserted before commit boundary'})])).rows[0].result;
      assert.ok(Date.parse(v.receipt)<=Date.parse(edge.cutoff));
      await tx.query('select pg_sleep(1.05)');
      return v;
    });
    const later=await command(supervisor,'submit',{caseId:straddle,key:uuid(41),text:'New receipt after cutoff'});
    assert.ok(Date.parse(later.receipt)>Date.parse(edge.cutoff));
    assert.equal((await command(supervisor,'submit',{caseId:straddle,key:uuid(40),text:'Inserted before commit boundary'})).receipt,timely.receipt);
    async function scoped(actor,query,args=[]) {
      return db.transaction(async tx=>{
        await tx.exec('set local role authenticated');
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);
        return (await tx.query(query,args)).rows[0].result;
      });
    }
    const overview=await scoped(other,'select public.cw_overview() as result');
    assert.equal(overview.length,1);
    assert.equal(overview[0].id,caseB);
    const activity=await scoped(manager,'select public.cw_case_activity($1) as result',[caseId]);
    assert.equal(activity.jobs.filter(x=>x.job===original.id&&x.state==='leased').length,2);
    assert.equal(activity.whatsapp.length,1);
    await assert.rejects(scoped(other,'select public.cw_case_activity($1) as result',[caseId]),{code:'42501'});
    await db.query("update cw.request_budget set bucket=date_trunc('minute',clock_timestamp()),hits=120 where actor=$1",[manager]);
    await assert.rejects(command(manager,'read',{caseId}),{code:'PT429'});
    await db.query("update cw.members set active=false where actor=$1",[customer]);
    await assert.rejects(command(customer,'read',{caseId}),{code:'42501'});
    assert.equal((await command(finance,'read',{caseId})).receipts.length,2);
  } finally { await db.close(); }
});
