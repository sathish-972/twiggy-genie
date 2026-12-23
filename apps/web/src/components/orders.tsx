'use client';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronRight, Check, RefreshCw, ReceiptText } from 'lucide-react';
import type { OrderResponse } from '@twiggy-genie/shared';
import { money, readable, message, api } from '@/lib/shop';
import { useShop } from './shell';
import { Loading, Empty, Problem, Browse, useResource } from './common';
import { Bill, Summary } from './cart';
import { Button } from './ui/button';

type Receipt = Pick<OrderResponse, 'id' | 'status' | 'createdAt' | 'paymentStatus'> & {
  totalPaise: number;
};
const when = (date: string) =>
  new Date(date).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export function Orders() {
  const [offset, set] = useState(0);
  const { data, error, reload } = useResource<{ items: Receipt[] }>('orders?limit=10&offset=' + offset);
  return (
    <section className="wrap page max-w-3xl">
      <h1>Your orders</h1>
      <Problem error={error} retry={reload} />
      {!data && !error && <Loading />}
      {data?.items.length === 0 && (
        <Empty>
          <ReceiptText />
          {offset ? 'No more orders' : 'No orders yet'}
          <Browse />
        </Empty>
      )}
      {data?.items.map((o) => (
        <Link
          key={o.id}
          href={'/orders/' + o.id}
          className="panel row flex-wrap transition hover:border-orange-400"
        >
          <span>
            <b className="capitalize">{readable(o.status)}</b>
            <span className="muted block">
              #{o.id.slice(0, 8)} · {when(o.createdAt)}
            </span>
          </span>
          <span className="row font-bold">
            {money(o.totalPaise)}
            <ChevronRight size={17} />
          </span>
        </Link>
      ))}
      <div className="row">
        {offset > 0 && (
          <Button variant="outline" onClick={() => set(offset - 10)}>
            Newer
          </Button>
        )}
        {data?.items.length === 10 && <Button onClick={() => set(offset + 10)}>Older</Button>}
      </div>
    </section>
  );
}
export function Track() {
  const { id } = useParams<{ id: string }>();
  const path = 'orders/' + encodeURIComponent(id);
  const { data: o, error, reload } = useResource<OrderResponse>(path + '/track', 15000);
  const { count, mutate, busy } = useShop();
  const router = useRouter();
  const [problem, fail] = useState('');
  const placed = useSearchParams().has('placed');
  async function act(cancel: boolean) {
    fail('');
    try {
      if (cancel) {
        if (!confirm('Cancel this order?')) return;
        await api(path + '/cancel', 'POST');
        reload();
      } else {
        if (count && !confirm('Replace your current cart with this order?')) return;
        await mutate(path + '/reorder', 'POST', { replaceCart: !!count });
        router.push('/cart');
      }
    } catch (e) {
      fail(message(e));
    }
  }
  const steps =
    o?.status === 'CANCELLED'
      ? o.timeline.map((s) => s.status)
      : ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
  return (
    <section className="wrap page max-w-5xl">
      <Link className="action" href="/orders">
        <ArrowLeft size={16} />
        Order history
      </Link>
      <Problem error={error} retry={reload} />
      {!o && !error && <Loading />}
      {o && (
        <>
          <h1>
            {o.status === 'CANCELLED'
              ? 'Order cancelled'
              : o.status === 'DELIVERED'
                ? 'Delivered'
                : placed
                  ? 'Order confirmed'
                  : 'Track order'}
          </h1>
          <p className="muted">
            #{id.slice(0, 8)} · {when(o.createdAt)} · Simulated delivery
          </p>
          <div className="split">
            <div className="panel space-y-6">
              <div className="row">
                <h2 className="capitalize">{readable(o.status)}</h2>
                <button className="action" onClick={reload}>
                  <RefreshCw size={14} />
                  Refresh
                </button>
              </div>
              <ol className="space-y-6">
                {steps.map((s) => {
                  const event = o.timeline.find((t) => t.status === s);
                  return (
                    <li key={s} className="flex items-center gap-4">
                      <span
                        className={
                          'flex size-9 shrink-0 items-center justify-center rounded-full ' +
                          (event ? 'bg-green-800 text-white' : 'border border-line')
                        }
                      >
                        {event && <Check size={18} />}
                      </span>
                      <span className="font-semibold capitalize">
                        {readable(s)}
                        {event && <span className="muted block">{when(event.at)}</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="muted">Updates every 15 seconds. The simulator advances once per minute.</p>
              <Problem error={problem} />
              <div className="flex flex-wrap gap-3">
                <Button disabled={busy} onClick={() => act(false)}>
                  Reorder
                </Button>
                {['PLACED', 'ACCEPTED'].includes(o.status) && (
                  <Button variant="outline" onClick={() => act(true)}>
                    Cancel order
                  </Button>
                )}
              </div>
            </div>
            <div className="panel space-y-5">
              <h3>Receipt</h3>
              <Summary items={o.items} />
              <Bill q={o.quote} />
              <p className="muted capitalize">
                {readable(o.paymentStatus)} · {readable(o.paymentMethod)}
              </p>
              <p>
                {o.address.line1}, {o.address.city} {o.address.postalCode}
              </p>
              {o.deliveryInstructions && <p>{o.deliveryInstructions}</p>}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
