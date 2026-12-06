import {test} from 'node:test';import assert from 'node:assert/strict';
import {sameOrigin,applicationOrigin} from '../src/session-policy.ts';
test('cookie mutations require canonical same origin and reject forwarded-host spoofing',()=>{
 const old=process.env.APP_ORIGIN;try{delete process.env.APP_ORIGIN;
 const req=(origin,host='127.0.0.1:3822',extra={})=>new Request('http://localhost:3822/api/session',{headers:{...(origin?{origin}:{}),host,...extra}});
 assert.equal(sameOrigin(req('http://127.0.0.1:3822')),true);assert.equal(sameOrigin(req('https://evil.example')),false);assert.equal(sameOrigin(req(null)),false);assert.equal(sameOrigin(req('null')),false);assert.equal(sameOrigin(req('https://evil.example','evil.example',{'x-forwarded-host':'127.0.0.1:3822'})),false);
 process.env.APP_ORIGIN='https://studio.example.test';assert.equal(sameOrigin(req('https://studio.example.test')),true);assert.equal(sameOrigin(req('http://127.0.0.1:3822')),false);process.env.APP_ORIGIN='https://studio.example.test/path';assert.equal(applicationOrigin(req('https://studio.example.test')),null);
 }finally{if(old===undefined)delete process.env.APP_ORIGIN;else process.env.APP_ORIGIN=old;}
});
