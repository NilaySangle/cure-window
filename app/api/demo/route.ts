import {z} from 'zod';
import {boundedBody,rpc,RpcError} from '../../../src/rpc.ts';
import {authRequest,clearSession,saveSession,sameOrigin} from '../../../src/session.ts';
import {demoRole,demoConfiguration,demoCookie,reserveDemo,credentialsForDemo,openCredentials,revokeCurrentDemo,clearDemoCookie} from '../../../src/demo.ts';
export const maxDuration=60;
export async function POST(request:Request){
 const requestId=crypto.randomUUID(),headers={'cache-control':'no-store'};
 if(!sameOrigin(request))return Response.json({requestId,error:'origin_rejected'},{status:403,headers});
 try{
  demoConfiguration();const input=z.discriminatedUnion('action',[z.strictObject({action:z.literal('start'),role:demoRole}),z.strictObject({action:z.literal('switch'),role:demoRole}),z.strictObject({action:z.literal('end')})]).parse(JSON.parse((await boundedBody(request,256)).toString()));
  if(input.action==='end'){await revokeCurrentDemo();await clearSession();return Response.json({requestId,result:true},{headers});}
  const visitor=input.action==='start'?await reserveDemo(request):await demoCookie();if(!visitor)throw new RpcError(401,'demo_required');
  const vault=await credentialsForDemo(visitor.id,visitor.cap,input.role),credentials=openCredentials(vault.cipher,visitor.id,input.role);
  const data=await authRequest('token?grant_type=password',credentials);
  await saveSession({...data,expires_in:Math.min(data.expires_in,Math.max(1,Math.floor((new Date(vault.expiresAt).getTime()-Date.now())/1000)))},request);
  return Response.json({requestId,result:await rpc('cw_workspace',{},data.access_token)},{headers});
 }catch(e){const status=e instanceof z.ZodError||e instanceof SyntaxError?400:e instanceof RpcError?e.code==='PT429'?429:e.code==='42501'?401:[401,403,413,429].includes(e.status)?e.status:503:503;
 if(status===401){await clearDemoCookie();await clearSession();}
 return Response.json({requestId,error:status===429?'demo_capacity':status===401?'demo_expired':'demo_unavailable'},{status,headers});}
}
