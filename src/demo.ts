import {demoAdmin as admin} from './demo-admin.ts';
export {cleanupDemo} from './demo-admin.ts';
import {cookies} from 'next/headers';
import {demoConfiguration,demoClientIP} from './demo-config.ts';
export {demoConfiguration} from './demo-config.ts';
import {randomBytes,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {rpc,workerRpc,RpcError} from './rpc.ts';
import {applicationOrigin} from './session-policy.ts';
import {proof,seal,unseal,clientDigest} from './demo-crypto.ts';
export const demoRole=z.enum(['manager','supervisor','customer','finance']);
export interface DemoContext{id:string;role:z.infer<typeof demoRole>;expiresAt:string;active:boolean}
const roles=demoRole.options,cookie='cw_demo';
const vaultSchema=z.object({email:z.email(),password:z.string().min(32)});
export async function demoCookie(){const text=(await cookies()).get(cookie)?.value;const parts=text?.split('.');if(parts?.length!==2||!z.uuid().safeParse(parts[0]).success||!/^[A-Za-z0-9_-]{43}$/.test(parts[1]))return null;return{id:parts[0],cap:parts[1]};}
async function putCookie(id:string,cap:string,request:Request){(await cookies()).set(cookie,id+'.'+cap,{httpOnly:true,sameSite:'strict',secure:applicationOrigin(request)?.startsWith('https:')===true,path:'/',maxAge:1200});}
export async function clearDemoCookie(){(await cookies()).delete(cookie);}
export async function reserveDemo(request:Request){
 demoConfiguration();const existing=await demoCookie();if(existing)return existing;
 const id=randomUUID(),cap=randomBytes(32).toString('base64url');
 const people=roles.map(role=>{const actor=randomUUID(),credentials={email:'demo-'+id+'-'+role+'@example.test',password:randomBytes(32).toString('base64url')};return{actor,role,credentials,cipher:seal(credentials,id+':'+role)};});
 await workerRpc('cw_demo_reserve',{visitor:id,cap_hash:proof(cap),client_hash:clientDigest(demoClientIP(request)),people:people.map(({actor,role,cipher})=>({actor,role,cipher})),require_isolated:!['localhost','127.0.0.1','[::1]'].includes(new URL(applicationOrigin(request)!).hostname)});
 await putCookie(id,cap,request);
 try{
  // IDs are registered before Auth creation, so cleanup can recover every interrupted step.
  const provisioned=await Promise.allSettled(people.map(async p=>{
   const user=await admin('users','POST',{id:p.actor,...p.credentials,email_confirm:true,app_metadata:{cure_demo_visitor:id,cure_demo_role:p.role}});
   if(user?.id!==p.actor)throw new RpcError(503,'unexpected_auth_identity');
  }));
  const failed=provisioned.find(result=>result.status==='rejected');
  if(failed)throw failed.reason;
  if(!await workerRpc('cw_demo_activate',{visitor:id,proof:proof(cap)}))throw new RpcError(503,'activation_failed');
  return{id,cap};
 }catch(e){await workerRpc('cw_demo_revoke',{visitor:id,proof:proof(cap)}).catch(()=>undefined);await clearDemoCookie();throw e;}
}
export async function credentialsForDemo(id:string,cap:string,role:string){return workerRpc<{id:string;actor:string;role:string;cipher:string;expiresAt:string}>('cw_demo_vault',{visitor:id,proof:proof(cap),chosen_role:role});}
export function openCredentials(cipher:string,id:string,role:string){return vaultSchema.parse(unseal(cipher,id+':'+role));}
export async function authorizeDemo(token:string){
 if(process.env.DEMO_ENABLED!=='true'&&process.env.DEMO_ONLY!=='true')return;
 const context=await rpc<DemoContext|null>('cw_demo_context',{},token);
 if(!context){if(process.env.DEMO_ONLY==='true')throw new RpcError(401,'demo_required');return;}
 demoConfiguration();const cap=await demoCookie();if(!context.active||!cap||context.id!==cap.id)throw new RpcError(401,'demo_expired');
 try{await credentialsForDemo(cap.id,cap.cap,context.role);}catch(e){if(e instanceof RpcError&&e.code==='42501')throw new RpcError(401,'demo_expired');throw e;}
}
export async function progressDemo(token:string){
 if(process.env.DEMO_ENABLED!=='true')return;
 const context=await rpc<DemoContext|null>('cw_demo_context',{},token);if(context?.active)await workerRpc('cw_demo_work',{visitor:context.id});
}
export async function revokeCurrentDemo(){const d=await demoCookie();if(d)await workerRpc('cw_demo_revoke',{visitor:d.id,proof:proof(d.cap)});await clearDemoCookie();}
