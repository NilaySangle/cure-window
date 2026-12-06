import {workerRpc,RpcError} from './rpc.ts';
export async function demoAdmin(path:string,method='GET',body?:unknown){
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY,base=process.env.SUPABASE_URL;if(!key||!base)throw new RpcError(503,'configuration');
 const r=await fetch(new URL('/auth/v1/admin/'+path,base),{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),headers:{apikey:key,authorization:'Bearer '+key,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
 if(r.status===404)return null;if(!r.ok)throw new RpcError(503,'auth_admin_unavailable');if(r.status===204)return{};return r.json();
}
export async function cleanupDemo(){
 const pending=await workerRpc<{actor:string;visitor:string;role:string}[]>('cw_demo_cleanup_prepare',{});
 const outcomes=await Promise.all(pending.slice(0,4).map(async p=>{try{
  const user=await demoAdmin('users/'+p.actor);
  if(user&&(user.app_metadata?.cure_demo_visitor!==p.visitor||user.app_metadata?.cure_demo_role!==p.role))return false;
  if(user)await demoAdmin('users/'+p.actor,'DELETE');
  await workerRpc('cw_demo_cleanup_ack',{person:p.actor});return true;
 }catch{return false;}}));
 return{attempted:outcomes.length,removed:outcomes.filter(Boolean).length,deferred:outcomes.filter(x=>!x).length};
}
