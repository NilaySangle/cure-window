import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,createHash } from 'node:crypto';
import { mkdtemp,readFile,rm,stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { begin,complete,graphToken } from '../src/graph-auth.ts';

test('delegated Graph PKCE, encrypted token cache and rotation',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'cure-graph-'));
 try {
   const c={tenant:'00000000-0000-4000-8000-000000000001',clientId:'00000000-0000-4000-8000-000000000002',
     redirect:'http://localhost:9876/callback',path:join(dir,'token'),key:randomBytes(32),binding:'synthetic'};
   const request=begin(c);
   const query=new URL(request.url).searchParams;
   assert.equal(query.get('code_challenge_method'),'S256');
   assert.equal(query.get('code_challenge'),createHash('sha256').update(request.verifier).digest('base64url'));
   let call=0;
   t.mock.method(globalThis,'fetch',async (url,options)=>{
     assert.equal(new URL(url).origin,'https://login.microsoftonline.com');
     if(++call===1) {
       assert.equal(options.body.get('code_verifier'),request.verifier);
       return Response.json({access_token:'fixture-access-1',refresh_token:'fixture-refresh-1',expires_in:3600});
     }
     assert.equal(options.body.get('refresh_token'),'fixture-refresh-1');
     return Response.json({access_token:'fixture-access-2',refresh_token:'fixture-refresh-2',expires_in:3600});
   });
   await assert.rejects(complete(c,request,c.redirect+'?code=fixture&state=wrong'),/invalid_callback/);
   await complete(c,request,c.redirect+'?code=fixture&state='+request.state);
   assert.equal((await stat(c.path)).mode&0o777,0o600);
   assert.equal((await readFile(c.path)).includes(Buffer.from('fixture-refresh-1')),false);
   assert.equal(await graphToken(c),'fixture-access-1');
   assert.equal(await graphToken(c,true),'fixture-access-2');
   await assert.rejects(graphToken({...c,binding:'other'}),/token_binding/);
   assert.equal(call,2);
 } finally { await rm(dir,{recursive:true,force:true}); }
});
