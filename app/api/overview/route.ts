import type { CaseSummary } from '../../../src/contracts.ts';
import { rpc, RpcError } from '../../../src/rpc.ts';

export async function GET(request:Request) {
  const requestId=crypto.randomUUID();
  const bearer=request.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i)?.[1];
  if (!bearer) return Response.json({requestId,error:'unauthenticated'},{status:401});
  try {
    return Response.json({requestId,result:await rpc<CaseSummary[]>('cw_overview',{},bearer)},{headers:{'cache-control':'no-store'}});
  } catch (error) {
    const status=error instanceof RpcError && [401,403,429].includes(error.status)?error.status:503;
    return Response.json({requestId,error:'request_rejected'},{status});
  }
}
