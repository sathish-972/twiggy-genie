'use client';
import { Plug } from 'lucide-react';

export function Connect() {
  const gateway = process.env.NEXT_PUBLIC_MCP_URL || 'http://127.0.0.1:4001';
  return (
    <section className="wrap page max-w-2xl">
      <Plug className="text-brand" size={36} />
      <h1>Connect to Twiggy</h1>
      <ol className="panel list-decimal space-y-5 pl-10 sm:pl-12">
        <li>Open MCP Inspector and choose Streamable HTTP.</li>
        <li>
          For testing, POST this JSON to{' '}
          <code className="break-all">{gateway}/api/eval/token</code>. This creates a new
          test customer.
        </li>
        <li>
          <pre className="overflow-auto rounded-xl bg-cream p-4 text-sm">
            {JSON.stringify({ city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 }, null, 2)}
          </pre>
        </li>
        <li>
          Enter <code className="break-all">{gateway}/mcp</code> and set the Authorization
          header to <code>Bearer &lt;token&gt;</code> privately. Keep it out of URLs, screenshots and
          saved configs.
        </li>
        <li>
          Connect, list tools and try <code>search_restaurants</code>. Review every order preview before
          confirming. Payments are simulated.
        </li>
      </ol>
    </section>
  );
}
