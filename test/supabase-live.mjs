import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const env=process.env;
if(env.CURE_AUTHORIZED_SYNTHETIC_STACK!=='yes') throw Error('Explicit synthetic stack opt-in required');
function required(key) {
 const val=env[key];
 if(!val) throw Error('Missing '+key);
 return val;
}
const base=new URL(required('SUPABASE_URL'));
const app=new URL(required('CURE_APP_URL'));
for (const url of [base,app]) {
 if (url.protocol!=='https:' && !['localhost','127.0.0.1'].includes(url.hostname)) throw Error('HTTPS required');
}
const key=required('SUPABASE_ANON_KEY');
async function call(url,path,body,jwt,includeKey) {
 return fetch(new URL(path,url),{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(8000),
  headers:{'content-type':'application/json',...(includeKey?{apikey:key}:{}),...(jwt?{authorization:'Bearer '+jwt}:{})},
  body:body===undefined?undefined:JSON.stringify(body)});
}
async function login(role) {
 const response=await call(base,'/auth/v1/token?grant_type=password',{
   email:required('CURE_'+role+'_EMAIL'),password:required('CURE_'+role+'_PASSWORD'),
 },undefined,true);
 assert.equal(response.status,200,'login '+role);
 const token=(await response.json()).access_token;
 assert.ok(token.split('.').length===3);
 return token;
}
const [manager,supervisor,customer,other,finance]=await Promise.all(['MANAGER','SUPERVISOR','CUSTOMER','CUSTOMER_B','FINANCE'].map(login));
const account=required('CURE_ACCOUNT');
const site=required('CURE_SITE');
const ruleId=required('CURE_RULE');
const request=(jwt,action,fields)=>call(app,'/api/command',{action,...fields},jwt,false);
const direct=(jwt,action,input)=>call(base,'/rest/v1/rpc/cw_command',{action,input},jwt,true);
const ok=async pending=>{
 const response=await pending;
 assert.equal(response.status,200);
 return (await response.json()).result;
};
const {id:caseId}=await ok(request(manager,'intake',{account,site,source:'synthetic-live:'+randomUUID(),
 noticeAt:'2026-01-01T10:00:00Z',text:'Synthetic failed washroom service'}));
await ok(request(manager,'confirm',{caseId,ruleId}));
assert.equal((await direct(customer,'read',{caseId})).status,200);
assert.equal((await direct(other,'read',{caseId})).status,403);
assert.equal((await request(other,'read',{caseId})).status,403);
assert.equal((await direct(supervisor,'decide',{caseId,decision:'accept',revision:1})).status,403);
assert.equal((await direct(customer,'diagnostics',{caseId})).status,403);
const overview=await call(app,'/api/overview',undefined,other,false);
assert.equal(overview.status,200);
assert.ok((await overview.json()).result.every(row=>row.id!==caseId));
const workerAttempt=await call(base,'/rest/v1/rpc/cw_lease',{},customer,true);
assert.ok([403,404].includes(workerAttempt.status));
if(env.CURE_EXPIRED_JWT) assert.equal((await request(env.CURE_EXPIRED_JWT,'read',{caseId})).status,401);

await ok(request(manager,'publish',{caseId}));
const view=await ok(request(customer,'read',{caseId}));
assert.equal(view.proposal,7500);
const receipt=await ok(request(customer,'decide',{caseId,decision:'accept',revision:view.revision}));
assert.equal((await ok(request(finance,'read',{caseId}))).receipts[0].id,receipt.id);
const start=performance.now();
for(let i=0;i<10;i++) assert.equal((await request(customer,'read',{caseId})).status,200);
console.log(JSON.stringify({authUsers:5,journey:'approved_synthetic_credit',directScopeDenied:true,apiScopeDenied:true,expiredSessionChecked:Boolean(env.CURE_EXPIRED_JWT),
  apiReads:10,apiReadTotalMs:Math.round(performance.now()-start)}));
