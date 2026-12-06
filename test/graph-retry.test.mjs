import assert from 'node:assert/strict';
import {test} from 'node:test';
import {retryGraphThrottle} from '../src/graph-retry.ts';

test('Graph respects Retry-After seconds and HTTP date before replaying', async () => {
  const now=Date.UTC(2026,0,1);
  const states=[
    {state:'throttled',retryAfter:'2'},
    {state:'throttled',retryAfter:new Date(now+4000).toUTCString()},
    {state:'ok'},
  ];
  const waits=[];
  assert.deepEqual(await retryGraphThrottle(async()=>states.shift(),async ms=>waits.push(ms),()=>now),{state:'ok'});
  assert.deepEqual(waits,[2000,4000]);
});

test('Graph retries are bounded and never shorten a long provider wait', async () => {
  const waits=[];
  const throttle={state:'throttled',retryAfter:null};
  assert.equal(await retryGraphThrottle(async()=>throttle,async ms=>waits.push(ms)),throttle);
  assert.deepEqual(waits,[1000,2000]);
  for (const terminal of [{state:'throttled',retryAfter:'31'},{state:'reauthorise'},{state:'resync'},{state:'failed'}]) {
    assert.equal(await retryGraphThrottle(async()=>terminal,async()=>assert.fail('unexpected retry')),terminal);
  }
});

test('a partial page exposes no new cursor and replays the same source identities', async t => {
  const {graphPage}=await import('../src/graph.ts');
  const link='https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta';
  const next=link+'?$deltatoken=fixture';
  const saved=new Set();
  const attempted=[];
  let failSecond=true;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(new URL(url).hostname==='graph.microsoft.com'){
      const value=['one','two'].map(id=>({id,receivedDateTime:'2026-12-01T10:00:00Z',body:{content:'Synthetic notice'}}));
      return Response.json({value,'@odata.deltaLink':next});
    }
    const {input}=JSON.parse(options.body);
    attempted.push(input.source);
    if(failSecond&&attempted.length===2)return Response.json({code:'fixture_failure'},{status:503});
    saved.add(input.source);
    return Response.json({});
  });
  const env={...process.env};
  process.env.SUPABASE_URL='https://database.example.test';
  process.env.SUPABASE_ANON_KEY='fixture';
  try {
    const ingress={account:'fixture',site:'fixture',bearer:'fixture',sourceNamespace:'synthetic-mailbox',expectedFolder:'inbox'};
    await assert.rejects(graphPage(link,'fixture',ingress),/Database request failed/);
    assert.equal(saved.size,1);
    failSecond=false;
    const result=await graphPage(link,'fixture',ingress);
    assert.equal(result.checkpoint,next);
    assert.deepEqual(attempted.slice(0,2),attempted.slice(2));
    assert.equal(saved.size,2);
  }finally{
    for(const key of ['SUPABASE_URL','SUPABASE_ANON_KEY']){
      if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key];
    }
  }
});
