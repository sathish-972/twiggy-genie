import { userPublicSchema } from '@twiggy-genie/shared';
import { setTimeout as delay } from 'node:timers/promises';
import { runAgent } from './agent';
import { vault } from './state';
import { Gateway } from './mcp';
import { origin } from './mcp';
import { Fault, requestSchema, type Emit } from './protocol';

export function chat(request: Request, body: unknown, profile: unknown, token: string, api: URL) {
  const user = userPublicSchema.parse(profile);
  const input = requestSchema.parse(body);
  const endpoint = origin.parse(process.env.MCP_BASE_URL ?? 'http://127.0.0.1:4001');
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, request.signal, AbortSignal.timeout(45000)]);
  const encoder = new TextEncoder();
  const watch = input.mode === 'watch';
  async function status(emit: Emit) {
    const order = vault(user.id)
      .read(input.context)
      .turns.slice()
      .reverse()
      .find((t) => t.order)?.order;
    if (!order) throw new Fault('ORDER_LOOKUP');
    const gateway = new Gateway(token, endpoint, signal, emit);
    try {
      // Short SSE sessions allow cookie rotation and bounded serverless requests.
      for (let i = 0; i < 3; i++) {
        if (i) await delay(12000, undefined, { signal });
        const now = await gateway.call('track_order', { orderId: order.id });
        emit({ type: 'status', id: now.id, status: now.status });
        if (['DELIVERED', 'CANCELLED'].includes(now.status)) break;
      }
    } finally {
      await gateway.close();
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit: Emit = (event) => {
        if (!abort.signal.aborted)
          controller.enqueue(
            encoder.encode(
              watch ? 'data: ' + JSON.stringify(event) + '\n\n' : JSON.stringify(event) + '\n',
            ),
          );
      };
      try {
        if (watch) await status(emit);
        else await runAgent(input, { user, token, api, endpoint, signal }, emit);
      } catch (e) {
        emit({
          type: 'error',
          code: signal.aborted ? 'TIMEOUT' : e instanceof Fault ? e.code : 'UNAVAILABLE',
        });
      } finally {
        if (!abort.signal.aborted) controller.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': watch ? 'text/event-stream' : 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
