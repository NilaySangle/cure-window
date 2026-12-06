import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const env=process.env;
if(env.CURE_AUTHORIZED_SYNTHETIC_STACK!=='yes') throw Error('Explicit synthetic stack opt-in required');
const base=new URL(env.SUPABASE_URL);
const db=new URL(env.CURE_TEST_DATABASE_URL);
const local=url=>['localhost','127.0.0.1','[::1]'].includes(url.hostname);
if(!local(base)||!local(db)) throw Error('Disposable loopback stack required');
const service=env.SUPABASE_SERVICE_ROLE_KEY;
if(!service||!env.SUPABASE_ANON_KEY||!env.CURE_SEED_OUTPUT||!env.CURE_PG_PACKAGE_ROOT) throw Error('Supabase seed configuration missing');
const {default:pg}=await import(env.CURE_PG_PACKAGE_ROOT+'/pg/lib/index.js');
const client=new pg.Client({connectionString:db.href});
const run=randomUUID();
const account=randomUUID(), site=randomUUID(), otherAccount=randomUUID(), otherSite=randomUUID(), rule=randomUUID();
const values={
 CURE_AUTHORIZED_SYNTHETIC_STACK:'yes', CURE_APP_URL:env.CURE_APP_URL??'http://127.0.0.1:3000',
 SUPABASE_URL:base.origin, SUPABASE_ANON_KEY:env.SUPABASE_ANON_KEY, CURE_ACCOUNT:account, CURE_SITE:site, CURE_RULE:rule,
};
await client.connect();
try {
 for(const [name,role,a,s] of [
  ['MANAGER','manager',account,site],['SUPERVISOR','supervisor',account,site],
  ['CUSTOMER','customer',account,site],['CUSTOMER_B','customer',otherAccount,otherSite],['FINANCE','finance',account,site],
 ]) {
  const email=name.toLowerCase().replaceAll('_','-')+'-'+run+'@example.test';
  const password=randomBytes(24).toString('base64url');
  const res=await fetch(new URL('/auth/v1/admin/users',base),{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{apikey:service,authorization:'Bearer '+service,'content-type':'application/json'},
   body:JSON.stringify({email,password,email_confirm:true}),
  });
  if(!res.ok) throw Error('Synthetic Auth user creation failed for '+name+' ('+res.status+')');
  const result=await res.json();
  await client.query('insert into cw.members(actor,account,site,role) values($1,$2,$3,$4)',[result.id,a,s,role]);
  values['CURE_'+name+'_EMAIL']=email;
  values['CURE_'+name+'_PASSWORD']=password;
 }
 await client.query('insert into cw.rules(id,account,site,minutes,pence) values($1,$2,$3,120,7500)',[rule,account,site]);
 await writeFile(env.CURE_SEED_OUTPUT,Object.entries(values).map(([k,v])=>k+'='+JSON.stringify(v)).join('\n')+'\n',{mode:0o600,flag:'wx'});
 console.log('Seeded five synthetic identities and one contract rule.');
} finally { await client.end(); }
