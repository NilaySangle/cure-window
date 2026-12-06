import {z} from 'zod';
import {authRequest,clearSession,saveSession,sameOrigin,sessionToken} from '../../../src/session.ts';
import {boundedBody,rpc,RpcError} from '../../../src/rpc.ts';
export async function GET(){return Response.json({error:'method_not_allowed'},{status:405,headers:{allow:'POST','cache-control':'no-store'}});}
export async function POST(request:Request){
 const requestId=crypto.randomUUID();const headers={'cache-control':'no-store'};
 if(!sameOrigin(request))return Response.json({requestId,error:'origin_rejected'},{status:403,headers});
 try{
  const input=z.discriminatedUnion('action',[z.strictObject({action:z.literal('login'),email:z.email().max(254),password:z.string().min(1).max(256)}),z.strictObject({action:z.literal('logout')}),z.strictObject({action:z.literal('current')})]).parse(JSON.parse((await boundedBody(request,2048)).toString()));
  if(input.action==='logout'){
   // Local logout always clears cookies even if provider logout is unavailable.
   try{const token=await sessionToken();await authRequest('logout',{},token);}catch{}finally{await clearSession();}
   return Response.json({requestId,result:true},{headers});
  }
  let token:string;
  if(input.action==='login'){if(process.env.DEMO_ONLY==='true')throw new RpcError(403,'demo_only');const data=await authRequest('token?grant_type=password',{email:input.email,password:input.password});await saveSession(data,request);token=data.access_token;}
  else token=await sessionToken(request);
  const workspace=await rpc('cw_workspace',{},token);
  return Response.json({requestId,result:workspace},{headers});
 }catch(e){const status=e instanceof z.ZodError||e instanceof SyntaxError?400:e instanceof RpcError?[401,403,413,429].includes(e.status)?e.status:503:503;
 return Response.json({requestId,error:status===401?'session_rejected':status===400?'invalid_input':'unavailable'},{status,headers});}
}
