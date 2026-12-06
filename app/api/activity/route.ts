import type { CaseActivity } from '../../../src/contracts.ts';
import { z } from 'zod';
import { rpc, RpcError } from '../../../src/rpc.ts';

export async function GET(request:Request) {
  const requestId=crypto.randomUUID();
  const bearer=request.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i)?.[1];
  if (!bearer) return Response.json({requestId,error:'unauthenticated'},{status:401});
  const id=z.uuid().safeParse(new URL(request.url).searchParams.get('caseId'));
  if (!id.success) return Response.json({requestId,error:'invalid_case'},{status:400});
  try {
    const result=await rpc<CaseActivity>('cw_case_activity',{case_ref:id.data},bearer);
    return Response.json({requestId,result},{headers:{'cache-control':'no-store'}});
  } catch (error) {
    const status=error instanceof RpcError && [401,403,429].includes(error.status)?error.status:503;
    return Response.json({requestId,error:'request_rejected'},{status});
  }
}
