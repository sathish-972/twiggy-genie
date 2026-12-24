import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { REQUIRED_MCP_TOOLS, type RequiredMcpToolName } from '@twiggy-genie/shared';
import { startMcpFixture } from '../tests/mcp-fixture.js';
import { root } from '../tests/fixture.js';
import * as schema from '../apps/mcp/src/contracts.js';

const modules = resolve(root, 'tmp/inspector/node_modules');
const entry = resolve(modules, '@modelcontextprotocol/inspector/clients/cli/build/index.js');
const localNode = resolve(modules, 'node-win-x64/bin/node.exe');
const runtime = existsSync(localNode) ? localNode : process.execPath;

// Pass ephemeral authorization and confirmation arguments through an anonymous
// pipe. Neither process command lines nor config files contain the credentials.
// The published Inspector CLI performs the actual negotiation and tool calls.
const launch = `
  import {readFileSync} from 'node:fs';
  const {entry, args} = JSON.parse(readFileSync(0,'utf8'));
  const {runCli} = await import(entry);
  await runCli([process.execPath,'inspector',...args]);
  process.exit(0);
`;
function inspector(args: string[]): Promise<unknown> {
  return new Promise((done, fail) => {
    const child = execFile(
      runtime,
      ['--input-type=module', '-e', launch],
      {
        timeout: 60000,
        maxBuffer: 4_000_000,
        windowsHide: true,
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          HOME: process.env.HOME,
          USERPROFILE: process.env.USERPROFILE,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          NO_COLOR: '1',
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          const kind = /unknown option|invalid argument/i.test(stderr)
            ? 'CLI usage'
            : /connect|transport/i.test(stderr)
              ? 'connection'
              : 'invocation';
          fail(new Error('Inspector ' + kind + ' failed. Exit ' + String(err.code)));
          return;
        }
        try {
          done(z.object({ result: z.unknown() }).parse(JSON.parse(stdout)).result);
        } catch {
          fail(new Error('Inspector did not return JSON'));
        }
      },
    );
    child.stdin?.on('error', () => fail(new Error('Inspector input failed')));
    child.stdin?.end(JSON.stringify({ entry: pathToFileURL(entry).href, args }));
  });
}
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Unexpected Inspector result');
}
let phase = 'setup';
function hostedGateway(value: string) {
  const origin = z.url({ protocol: /^https$/ }).parse(value);
  check(new URL(origin).origin === origin);
  return {
    endpoint: origin + '/mcp',
    async token() {
      const response = await fetch(origin + '/api/eval/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 500 }),
        signal: AbortSignal.timeout(30000),
        redirect: 'error',
      });
      check(response.ok);
      return z.object({ token: z.string().min(1) }).parse(await response.json()).token;
    },
    async close() {},
  };
}
async function run() {
  check(existsSync(entry));
  const official = existsSync(resolve(root, 'data/official/dishes.json'));
  const target = process.argv[2];
  const service = target ? hostedGateway(target) : await startMcpFixture(official);
  try {
    console.log('Inspector target:', target ? 'public HTTPS' : official ? 'official' : 'synthetic');
    const token = await service.token();
    const args = [
      '--server-url',
      service.endpoint,
      '--transport',
      'http',
      '--format',
      'json',
      '--header',
      'Authorization: Bearer ' + token,
    ];
    phase = 'tools/list';
    const list = z
      .object({
        tools: z.array(
          z.object({
            name: z.string(),
            inputSchema: z.object({ type: z.literal('object') }),
            outputSchema: z.object({ type: z.literal('object') }),
          }),
        ),
      })
      .parse(await inspector([...args, '--method', phase]));
    check(
      list.tools.length === 8 &&
        REQUIRED_MCP_TOOLS.every((name) => list.tools.some((t) => t.name === name)),
    );
    console.log('Verified eight typed tools');
    async function call<T extends z.ZodType>(
      name: RequiredMcpToolName,
      output: T,
      values: Record<string, string | number> = {},
    ): Promise<z.output<T>> {
      phase = name;
      const result = z
        .object({ isError: z.boolean().optional(), structuredContent: z.unknown() })
        .parse(
          await inspector([
            ...args,
            '--method',
            'tools/call',
            '--tool-name',
            name,
            ...Object.entries(values).flatMap(([key, value]) => ['--tool-arg', key + '=' + value]),
          ]),
        );
      check(!result.isError);
      const data = output.parse(result.structuredContent);
      console.log('Passed', name);
      return data;
    }
    const restaurants = await call('search_restaurants', schema.restaurants, { sortBy: 'price_asc' });
    const first = restaurants.items[0];
    check(first?.isOpen);
    const menu = await call('get_menu', schema.dishes, { restaurantId: first.id, sortBy: 'price_asc' });
    const food = menu.items[0];
    check(food && food.restaurantId === first.id);
    await call('add_to_cart', schema.cart, { menuItemId: food.id, quantity: 1 });
    const cart = await call('view_cart', schema.cart);
    check(cart.items.length === 1 && cart.items[0]?.menuItemId === food.id);
    const preview = await call('preview_order', schema.quote);
    check(
      !preview.requiresHighValueConfirmation && preview.cart.quote.totalPaise === cart.quote.totalPaise,
    );
    const order = await call('place_order', schema.order, {
      confirmationId: preview.confirmationId,
      idempotencyKey: randomUUID(),
    });
    check(order.status === 'PLACED' && order.quote.totalPaise === cart.quote.totalPaise);
    const tracked = await call('track_order', schema.order, { orderId: order.id });
    check(tracked.id === order.id);
    const cancelled = await call('cancel_order', schema.order, { orderId: order.id });
    check(cancelled.status === 'CANCELLED' && cancelled.paymentStatus === 'REFUNDED');
    console.log('Inspector verified 8/8 tools, including cancellation and simulated refund.');
  } finally {
    await service.close();
  }
}
run().catch((error) => {
  if (error instanceof z.ZodError)
    console.error(error.issues.slice(0, 4).map((e) => ({ path: e.path, code: e.code })));
  const message =
    error instanceof Error && error.message.startsWith('Inspector ')
      ? error.message
      : 'Check the Inspector installation and response schema.';
  console.error('Inspector failed during ' + phase + '. ' + message);
  process.exitCode = 1;
});
