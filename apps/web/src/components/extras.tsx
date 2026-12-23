'use client';
import Link from 'next/link';
import { useState } from 'react';
import { UsersRound, Plug } from 'lucide-react';
import { money } from '@/lib/shop';
import { useShop } from './shell';
import { Button } from './ui/button';
import { Browse } from './common';

export function Group() {
  const { cart, count } = useShop();
  const [size, change] = useState(2);
  const total = cart?.quote.totalPaise ?? 0;
  const portion = Math.floor(total / size);
  const remainder = total % size;
  return (
    <section className="wrap page max-w-2xl">
      <UsersRound className="text-brand" size={42} />
      <h1>Group order</h1>
      <p>
        Plan a shared meal with your current cart. Invite links, shared editing and group payments aren’t
        available yet.
      </p>
      <div className="panel space-y-5">
        <h2>Split estimate</h2>
        <label className="field">
          People, including you
          <select className="control" value={size} onChange={(e) => change(Number(e.target.value))}>
            {Array.from({ length: 11 }, (_, i) => (
              <option key={i}>{i + 2}</option>
            ))}
          </select>
        </label>
        {!count ? (
          <Browse />
        ) : (
          <>
            <p>
              {count} items · {money(total)} in your personal cart
            </p>
            <h3>
              {size - remainder} × {money(portion)}
              {remainder > 0 && ' + ' + remainder + ' × ' + money(portion + 1)}
            </h3>
            <Button asChild>
              <Link href="/cart">Review personal cart</Link>
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

export function Connect() {
  return (
    <section className="wrap page max-w-2xl">
      <Plug className="text-brand" size={36} />
      <h1>Connect to Twiggy</h1>
      <ol className="panel list-decimal space-y-5 pl-10 sm:pl-12">
        <li>Start the API and MCP services locally. Open MCP Inspector and choose Streamable HTTP.</li>
        <li>
          For testing, POST this JSON to{' '}
          <code className="break-all">http://127.0.0.1:4001/api/eval/token</code>. This creates a new
          test customer.
        </li>
        <li>
          <pre className="overflow-auto rounded-xl bg-cream p-4 text-sm">
            {JSON.stringify({ city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 }, null, 2)}
          </pre>
        </li>
        <li>
          Enter <code className="break-all">http://127.0.0.1:4001/mcp</code> and set the Authorization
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
