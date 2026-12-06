import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { boundedBody, RpcError, workerRpc } from '../../../src/rpc.ts';

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const challenge = query.get('hub.challenge');
  if (process.env.META_VERIFY_TOKEN && query.get('hub.mode') === 'subscribe' &&
      query.get('hub.verify_token') === process.env.META_VERIFY_TOKEN && challenge && /^\d{1,64}$/.test(challenge)) {
    return new Response(challenge);
  }
  return new Response(null,{status:403});
}
const message = z.object({id:z.string().min(1).max(256),from:z.string().regex(/^\d{5,20}$/),timestamp:z.string().regex(/^\d{10}$/),type:z.literal('text'),text:z.object({body:z.string().max(2000)})});
const envelope = z.object({object:z.literal('whatsapp_business_account'),entry:z.array(z.object({changes:z.array(z.object({field:z.string(),value:z.object({metadata:z.object({phone_number_id:z.string()}),messages:z.array(z.unknown()).max(20).optional()})})).max(16)})).max(16)});
export async function POST(request: Request) {
  const secret = process.env.META_APP_SECRET;
  const configuredPhone = process.env.META_PHONE_ID;
  if (!secret || !configuredPhone) return new Response(null,{status:503});
  try {
    const bytes = await boundedBody(request, 32768);
    const signature = request.headers.get('x-hub-signature-256');
    if (!signature || !/^sha256=[0-9a-f]{64}$/.test(signature) ||
        !timingSafeEqual(Buffer.from(signature.slice(7),'hex'),createHmac('sha256',secret).update(bytes).digest())) return new Response(null,{status:403});
    const event = envelope.parse(JSON.parse(bytes.toString()));
    for (const entry of event.entry) for (const change of entry.changes) {
      const phone = change.value.metadata.phone_number_id;
      if (phone !== configuredPhone || change.field !== 'messages') continue;
      for (const raw of change.value.messages ?? []) {
        const parsed = message.safeParse(raw);
        if (!parsed.success) continue;
        const msg = parsed.data;
        const caseId = z.uuid().safeParse(msg.text.body.match(/^Case ([0-9a-f-]+):/i)?.[1]);
        if (!caseId.success) continue;
        await workerRpc('cw_whatsapp',{phone,sender:msg.from,provider_id:msg.id,case_id:caseId.data,sent_at:new Date(Number(msg.timestamp)*1000).toISOString(),body:msg.text.body});
      }
    }
    return new Response(null,{status:200});
  } catch (error) {
    return new Response(null,{status:error instanceof RpcError && error.status===413 ? 413 : error instanceof z.ZodError || error instanceof SyntaxError ? 400 : 503});
  }
}
