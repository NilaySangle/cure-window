import { cookies } from 'next/headers';
import {authorizeDemo} from './demo.ts';
import { RpcError } from './rpc.ts';
import {applicationOrigin,sameOrigin} from './session-policy.ts';
export {sameOrigin} from './session-policy.ts';
const access='cw_access',refresh='cw_refresh';
export async function authRequest(path:string,body?:unknown,bearer?:string) {
 const base=process.env.SUPABASE_URL,key=process.env.SUPABASE_ANON_KEY;
 if(!base||!key)throw new RpcError(503,'configuration');
 const response=await fetch(new URL('/auth/v1/'+path,base),{method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{apikey:key,'content-type':'application/json',...(bearer?{authorization:'Bearer '+bearer}:{})},body:body?JSON.stringify(body):undefined});
 if(!response.ok)throw new RpcError(response.status>=500?503:401,'session_rejected');
 return response.json();
}
export async function saveSession(data:{access_token:string;refresh_token:string;expires_in:number},request:Request) {
 const store=await cookies();const options={httpOnly:true,sameSite:'strict' as const,secure:applicationOrigin(request)?.startsWith('https:')===true,path:'/'};
 store.set(access,data.access_token,{...options,maxAge:Math.max(60,data.expires_in)});
 store.set(refresh,data.refresh_token,{...options,maxAge:60*60*24*7});
}
export async function clearSession(){const store=await cookies();store.delete(access);store.delete(refresh);}
// Auth validates the cookie token before data access. The database independently checks current membership.
export async function sessionToken(request?:Request) {
 const store=await cookies();const token=store.get(access)?.value;
 if(token){try{await authRequest('user',undefined,token);await authorizeDemo(token);return token;}catch(e){if(!(e instanceof RpcError)||e.status!==401)throw e;}}
 // Refresh only in a same-origin POST handler, never during server render or a GET.
 const refreshToken=store.get(refresh)?.value;
 if(request&&sameOrigin(request)&&request.method==='POST'&&refreshToken){
  try{const data=await authRequest('token?grant_type=refresh_token',{refresh_token:refreshToken});await saveSession(data,request);await authorizeDemo(data.access_token);return data.access_token as string;}catch(e){if(!(e instanceof RpcError)||e.status!==401)throw e;await clearSession();}
 }
 throw new RpcError(401,'unauthenticated');
}
