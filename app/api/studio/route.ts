import {progressDemo} from '../../../src/demo.ts';
import {z} from 'zod';
import {sameOrigin,sessionToken} from '../../../src/session.ts';
import {boundedBody,rpc,RpcError} from '../../../src/rpc.ts';
import {POST as command} from '../command/route.ts';
export async function POST(request:Request){
 const requestId=crypto.randomUUID();const headers={'cache-control':'no-store'};
 if(!sameOrigin(request))return Response.json({requestId,error:'origin_rejected'},{status:403,headers});
 try{
  const token=await sessionToken(request);
  const input=z.discriminatedUnion('resource',[z.strictObject({resource:z.literal('workspace')}),z.strictObject({resource:z.literal('overview')}),z.strictObject({resource:z.literal('activity'),caseId:z.uuid()}),z.strictObject({resource:z.literal('communications'),caseId:z.uuid()}),z.strictObject({resource:z.literal('command'),command:z.record(z.string(),z.unknown())})]).parse(JSON.parse((await boundedBody(request,18000)).toString()));
  if(input.resource==='command'){const response=await command(new Request(new URL('/api/command',request.url),{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(input.command)}));if(response.ok&&input.command.action==='submit')await progressDemo(token).catch(()=>undefined);return response;}
  if(input.resource==='workspace'){
   const [workspace,cases]=await Promise.all([rpc('cw_workspace',{},token),rpc('cw_overview',{},token)]);
   return Response.json({requestId,result:{workspace,cases}},{headers});
  }
  const result=await rpc(input.resource==='overview'?'cw_overview':input.resource==='activity'?'cw_case_activity':'cw_communications',input.resource==='overview'?{}:{case_ref:input.caseId},token);
  return Response.json({requestId,result},{headers});
 }catch(e){const status=e instanceof z.ZodError||e instanceof SyntaxError?400:e instanceof RpcError?[401,403,413,429].includes(e.status)?e.status:e.code==='42501'?403:503:503;
 return Response.json({requestId,error:status===401?'unauthenticated':status===403?'forbidden':status===400?'invalid_input':'unavailable'},{status,headers});}
}
