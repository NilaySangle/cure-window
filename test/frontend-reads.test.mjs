import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('frontend discovery and communications preserve role and account isolation',async()=>{
 const db=new PGlite();const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
 const dir=new URL('../supabase/migrations/',import.meta.url);for(const f of (await readdir(dir)).sort())await db.exec(await readFile(new URL(f,dir),'utf8'));
 for(const [actor,a,s,role] of [[id(1),id(10),id(11),'manager'],[id(2),id(10),id(11),'customer'],[id(3),id(20),id(21),'manager']])await db.query('insert into cw.members values($1,$2,$3,$4,true)',[actor,a,s,role]);
 await db.query('insert into cw.rules values($1,$2,$3,120,7500),($4,$5,$6,30,100)',[id(12),id(10),id(11),id(22),id(20),id(21)]);
 await db.query("insert into cw.cases(id,account,site,source,notice_at,raw) values($1,$2,$3,'graph:fixture',clock_timestamp(),'<script>alert(1)</script>')",[id(30),id(10),id(11)]);
 await db.query("insert into cw.messages(phone,provider_id,case_id,sent_at,raw) values('private-phone','private-provider',$1,clock_timestamp(),'Synthetic message')",[id(30)]);
 const call=(actor,sql,args=[])=>db.transaction(async tx=>{await tx.exec('set local role authenticated');await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);return(await tx.query(sql,args)).rows[0].result;});
 const own=await call(id(1),'select public.cw_workspace() as result');assert.equal(own.memberships.length,1);assert.equal(own.rules.length,1);assert.equal(own.rules[0].id,id(12));
 const comm=await call(id(1),'select public.cw_communications($1) as result',[id(30)]);assert.equal(comm.notice,'<script>alert(1)</script>');assert.equal(comm.whatsapp.length,1);assert.equal('phone'in comm.whatsapp[0],false);assert.equal('provider_id'in comm.whatsapp[0],false);
 await assert.rejects(call(id(2),'select public.cw_communications($1) as result',[id(30)]),{code:'42501'});await assert.rejects(call(id(3),'select public.cw_communications($1) as result',[id(30)]),{code:'42501'});
 await db.query('update cw.members set active=false where actor=$1',[id(1)]);assert.deepEqual(await call(id(1),'select public.cw_workspace() as result'),{memberships:[],rules:[]});await assert.rejects(call(id(1),'select public.cw_communications($1) as result',[id(30)]),{code:'42501'});
 for(const role of ['anon','service_role'])assert.equal((await db.query("select has_function_privilege($1,'public.cw_workspace()','execute') as allowed",[role])).rows[0].allowed,false);
 }finally{await db.close();}
});
