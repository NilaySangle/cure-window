import {setTimeout as delay} from 'node:timers/promises';

const RETRIES = 2;
const MAX_DELAY_MS = 30_000;

export async function retryGraphThrottle<T extends {state:string; retryAfter?:string|null}>(
  read: () => Promise<T>,
  wait: (ms:number) => Promise<void> = delay,
  now: () => number = Date.now,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const result = await read();
    if (result.state !== 'throttled' || attempt === RETRIES) return result;
    const header = result.retryAfter?.trim();
    const serverDelay = header && /^\d+$/.test(header)
      ? Number(header) * 1000
      : header ? Date.parse(header) - now() : NaN;
    const ms = Number.isNaN(serverDelay) ? 1000 * 2 ** attempt : Math.max(0, serverDelay);
    // Yield to the operator if honoring Graph's wait exceeds our budget.
    if (ms > MAX_DELAY_MS) return result;
    await wait(ms);
  }
}
