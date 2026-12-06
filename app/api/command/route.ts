import { z } from 'zod';
import { boundedBody, rpc, RpcError } from '../../../src/rpc.ts';

const id = z.uuid();
const reason = z.string().trim().min(1).max(500);
const caseId = { caseId: id };
const input = z.discriminatedUnion('action', [
  z.strictObject({action:z.literal('intake'),account:id,site:id,source:z.string().min(1).max(180),noticeAt:z.iso.datetime({offset:true}),text:z.string().min(1).max(6000)}),
  z.strictObject({action:z.literal('read'),...caseId}),
  z.strictObject({action:z.literal('diagnostics'),...caseId}),
  z.strictObject({action:z.literal('confirm'),...caseId,ruleId:id}),
  z.strictObject({action:z.literal('submit'),...caseId,key:id,text:z.string().min(1).max(6000)}),
  z.strictObject({action:z.literal('verify'),...caseId,evidenceId:id,decision:z.enum(['verify','reject']),reason:reason.optional(),excerpt:reason.optional()}),
  z.strictObject({action:z.literal('publish'),...caseId}),
  z.strictObject({action:z.literal('reopen'),...caseId,reason}),
  z.strictObject({action:z.literal('decide'),...caseId,decision:z.enum(['accept','correct']),revision:z.number().int().nonnegative(),reason:reason.optional()}),
]);
let running = 0;
export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const bearer = request.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i)?.[1];
  if (!bearer) return Response.json({error:'unauthenticated',requestId},{status:401});
  if (running >= 8) return Response.json({error:'busy',requestId},{status:429});
  running++;
  try {
    const parsed = input.safeParse(JSON.parse((await boundedBody(request, 16000)).toString()));
    if (!parsed.success) return Response.json({error:'invalid_input',requestId},{status:400});
    const { action, ...fields } = parsed.data;
    const result = await rpc('cw_command',{action,input:fields},bearer);
    return Response.json({requestId,result},{headers:{'cache-control':'no-store'}});
  } catch (error) {
    const status = error instanceof SyntaxError ? 400 : error instanceof RpcError ?
      error.code === 'PT429' ? 429 : error.code === '40001' ? 409 : error.code === '42501' ? 403 : error.code === '22023' ? 400 :
      [401,403,413,429].includes(error.status) ? error.status : 503 : 503;
    if(status===503) console.error(JSON.stringify({event:'command_unavailable',requestId,
      code:error instanceof RpcError && /^[A-Za-z0-9_]{1,32}$/.test(error.code)?error.code:'transport'}));
    return Response.json({error:status===503?'unavailable':'request_rejected',requestId},{status});
  } finally {
    running--;
  }
}
