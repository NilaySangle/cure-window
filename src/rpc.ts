export class RpcError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super('Database request failed');
    this.status = status;
    this.code = code;
  }
}
export async function rpc<T>(name: string, input: unknown, bearer: string, service = false): Promise<T> {
  const base = process.env.SUPABASE_URL;
  const key = service ? bearer : process.env.SUPABASE_ANON_KEY;
  if (!base || !key || !bearer) throw new RpcError(503, 'configuration');
  const res = await fetch(new URL('/rest/v1/rpc/' + name, base), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { apikey: key, authorization: 'Bearer ' + bearer, 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new RpcError(res.status, typeof problem.code === 'string' ? problem.code : 'database');
  }
  return res.json() as Promise<T>;
}
export function workerRpc<T>(name: string, input: unknown) {
  return rpc<T>(name, input, process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', true);
}

export async function boundedBody(request: Request, max: number): Promise<Buffer> {
  if (Number(request.headers.get('content-length')) > max) throw new RpcError(413, 'payload_too_large');
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (reader) {
    const result = await reader.read();
    if (result.done) break;
    total += result.value.length;
    if (total > max) {
      await reader.cancel();
      throw new RpcError(413, 'payload_too_large');
    }
    chunks.push(result.value);
  }
  return Buffer.concat(chunks);
}
