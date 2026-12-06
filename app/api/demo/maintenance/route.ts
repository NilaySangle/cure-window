import {cleanupDemo} from '../../../../src/demo-admin.ts';
import {equalSecret} from '../../../../src/demo-crypto.ts';
export const maxDuration=30;
export async function POST(request:Request){
 if(!equalSecret(request.headers.get('authorization')??'','Bearer '+(process.env.CRON_SECRET??''))||!process.env.CRON_SECRET)return Response.json({error:'forbidden'},{status:403});
 try{return Response.json(await cleanupDemo(),{headers:{'cache-control':'no-store'}});}catch{return Response.json({error:'unavailable'},{status:503});}
}
