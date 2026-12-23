import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { mcp, type RequiredMcpToolName } from '@twiggy-genie/shared';
import { z } from 'zod';
import { Fault, type Emit, type Trace } from './protocol';

const results = {
  search_restaurants: mcp.restaurants,
  get_menu: mcp.dishes,
  add_to_cart: mcp.cart,
  view_cart: mcp.cart,
  preview_order: mcp.quote,
  place_order: mcp.order,
  track_order: mcp.order,
  cancel_order: mcp.order,
} satisfies Record<RequiredMcpToolName, z.ZodType>;
const inputs = {
  search_restaurants: mcp.search,
  get_menu: mcp.menu,
  add_to_cart: mcp.operation,
  view_cart: z.strictObject({}),
  preview_order: mcp.preview,
  place_order: mcp.place,
  track_order: mcp.withOrder,
  cancel_order: mcp.withOrder,
};
export const origin = z
  .url()
  .transform((value) => new URL(value))
  .refine(
    (url) =>
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))),
  );
type Name = keyof typeof results;
type Payload<N extends Name> = z.output<(typeof results)[N]>;
const failure = z.object({ error: z.object({ code: z.string().regex(/^[A-Z_]{2,64}$/) }) });
function summary(value: Payload<Name>) {
  if ('total' in value) return value.items.length + ' of ' + value.total + ' matches';
  if ('confirmationId' in value) return 'Quote ready · ' + value.cart.items.length + ' lines';
  if ('status' in value) return value.status.replaceAll('_', ' ');
  return value.items.length + ' cart lines · version ' + value.cartVersion;
}
export class Gateway {
  private client = new Client({ name: 'twiggy-genie', version: '1.0.0' });
  private connected = false;
  private calls = 0;
  constructor(
    private token: string,
    private endpoint: URL,
    private signal: AbortSignal,
    private emit: Emit,
  ) {}
  async call<N extends Name>(name: N, args: z.input<(typeof inputs)[N]>): Promise<Payload<N>> {
    if (this.calls >= 10) throw new Fault('TOOL_LIMIT');
    const input = inputs[name].parse(args);
    this.signal.throwIfAborted();
    const id = ++this.calls;
    const start = performance.now();
    const trace: Trace = { id, name };
    this.emit({ type: 'trace', trace });
    try {
      if (!this.connected) {
        const transport = new StreamableHTTPClientTransport(new URL('/mcp', this.endpoint), {
          requestInit: {
            headers: { Authorization: 'Bearer ' + this.token },
            redirect: 'error',
            signal: this.signal,
          },
        });
        await this.client.connect(transport, { signal: this.signal, timeout: 8000 });
        this.connected = true;
      }
      const result = await this.client.callTool(
        { name, arguments: input },
        { signal: this.signal, timeout: 9000 },
      );
      if (result.isError) {
        const part = result.content[0];
        const problem = part?.type === 'text' ? failure.safeParse(JSON.parse(part.text)) : null;
        throw new Fault(problem?.success ? problem.data.error.code : 'TOOL_FAILED');
      }
      const parsed = results[name].parse(result.structuredContent) as Payload<N>;
      this.emit({
        type: 'trace',
        trace: { ...trace, ms: Math.round(performance.now() - start), info: summary(parsed) },
      });
      return parsed;
    } catch (e) {
      const code = this.signal.aborted ? 'TIMEOUT' : e instanceof Fault ? e.code : 'TOOL_FAILED';
      this.emit({
        type: 'trace',
        trace: { ...trace, ms: Math.round(performance.now() - start), error: code },
      });
      throw new Fault(code);
    }
  }
  async close() {
    await this.client.close().catch(() => {});
  }
}
