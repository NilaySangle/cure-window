import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { z } from 'zod';

const token = z.object({access_token:z.string().min(1),refresh_token:z.string().min(1),expires_in:z.number().int().positive()});
const saved = z.object({access:z.string(),refresh:z.string(),expires:z.number(),binding:z.string()});
type Saved = z.infer<typeof saved>;
type Config = { tenant:string; clientId:string; redirect:string; path:string; key:Buffer; binding:string };
export function config(): Config {
  const env=process.env;
  const tenant=z.uuid().parse(env.GRAPH_TENANT_ID);
  const clientId=z.uuid().parse(env.GRAPH_CLIENT_ID);
  const redirect=new URL(env.GRAPH_REDIRECT_URI ?? '');
  if (redirect.protocol!=='http:' || !['localhost','127.0.0.1'].includes(redirect.hostname) ||
      redirect.username || redirect.password || redirect.search || redirect.hash) throw Error('invalid_callback');
  const path=z.string().min(1).parse(env.GRAPH_TOKEN_FILE);
  const raw=z.string().regex(/^[0-9a-f]{64}$/i).parse(env.GRAPH_TOKEN_KEY_HEX);
  return {tenant,clientId,redirect:redirect.href,path,key:Buffer.from(raw,'hex'),binding:tenant+':'+clientId};
}
const host='https://login.microsoftonline.com/';
const scopes='https://graph.microsoft.com/Mail.Read offline_access';
export function begin(c:Config) {
  const state=randomBytes(32).toString('base64url');
  const verifier=randomBytes(48).toString('base64url');
  const url=new URL(c.tenant+'/oauth2/v2.0/authorize',host);
  url.search=new URLSearchParams({client_id:c.clientId,response_type:'code',redirect_uri:c.redirect,scope:scopes,state,
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
  return {url:url.href,state,verifier};
}
async function exchange(c:Config, fields:Record<string,string>) {
  const response=await fetch(host+c.tenant+'/oauth2/v2.0/token',{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(8000),body:new URLSearchParams({client_id:c.clientId,scope:scopes,...fields})});
  if (!response.ok) throw Error('token_exchange_failed');
  const data=token.parse(await response.json());
  return {access:data.access_token,refresh:data.refresh_token,expires:Date.now()+data.expires_in*1000,binding:c.binding};
}
async function save(c:Config, value:Saved) {
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',c.key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  const next=c.path+'.'+randomBytes(8).toString('hex');
  await writeFile(next,Buffer.concat([iv,cipher.getAuthTag(),data]),{mode:0o600,flag:'wx'});
  await rename(next,c.path);
}
export async function complete(c:Config, request:ReturnType<typeof begin>, callback:string) {
  const url=new URL(callback);
  const expected=new URL(c.redirect);
  const state=Buffer.from(url.searchParams.get('state')??'');
  const code=url.searchParams.get('code');
  if (url.origin!==expected.origin || url.pathname!==expected.pathname || !code ||
      state.length!==request.state.length || !timingSafeEqual(state,Buffer.from(request.state))) throw Error('invalid_callback');
  await save(c,await exchange(c,{grant_type:'authorization_code',code,redirect_uri:c.redirect,code_verifier:request.verifier}));
}
export async function graphToken(c:Config, force=false) {
  const data=await readFile(c.path);
  const decipher=createDecipheriv('aes-256-gcm',c.key,data.subarray(0,12));
  decipher.setAuthTag(data.subarray(12,28));
  const value=saved.parse(JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString()));
  if (value.binding!==c.binding) throw Error('token_binding');
  if (!force && value.expires>Date.now()+60_000) return value.access;
  const rotated=await exchange(c,{grant_type:'refresh_token',refresh_token:value.refresh});
  await save(c,rotated);
  return rotated.access;
}
