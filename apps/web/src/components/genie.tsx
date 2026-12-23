'use client';
import { useState, useEffect, useRef } from 'react';
import {
  History,
  Mic,
  Volume2,
  ShoppingBag,
  ArrowUp,
  Plus,
  ChevronRight,
  Compass,
  UsersRound,
  ReceiptText,
  Braces,
} from 'lucide-react';
import Link from 'next/link';
import { api, message, money, type Place, type Results } from '@/lib/shop';
import { useShop } from './shell';
import { Mark, Rating, Eta, Problem } from './common';
import { CartPanel } from './cart';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';

export type Turn = { q: string; result: Results<Place>; ms: number };
const label = (s: string) =>
  s.replace(/^<untrusted_data source="catalog">\n/, '').replace(/\n<\/untrusted_data>$/, '');
export function Genie() {
  const { count, threads, setThreads, user } = useShop();
  const [selected, select] = useState(0);
  const [drawer, show] = useState<'history' | 'cart'>();
  const [q, type] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const turns = threads[selected] ?? [];
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [selected, threads]);
  async function search(term: string) {
    const q = term.trim();
    if (!q || busy) return;
    fail('');
    wait(true);
    const start = performance.now();
    try {
      const result = await api<Results<Place>>('tools/search_restaurants', 'POST', { q });
      const next = threads.slice();
      next[selected] = [...turns, { q, result, ms: Math.round(performance.now() - start) }].slice(-20);
      setThreads(next);
      type('');
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  function jump(index: number) {
    select(index);
    type('');
    fail('');
    show(undefined);
  }
  const history = (
    <div className="flex min-w-0 flex-col gap-4">
      <Button variant="dark" disabled={busy} onClick={() => jump(threads.length)}>
        <Plus size={16} />
        New search
      </Button>
      <Link className="nav-link" href="/restaurants">
        <Compass size={18} />
        Explore
      </Link>
      <Link className="nav-link" href="/orders">
        <ReceiptText size={18} />
        My orders
      </Link>
      <Link className="nav-link" href="/group">
        <UsersRound size={18} />
        Group order
      </Link>
      <h3 className="border-t border-line pt-5 text-base">Recent searches</h3>
      <p className="muted">Only in this tab until reload.</p>
      {threads.map((t, i) => (
        <button
          key={i}
          disabled={busy}
          className="truncate rounded-xl p-2 text-left text-sm hover:bg-orange-50 aria-current:bg-orange-100"
          aria-current={selected === i}
          onClick={() => jump(i)}
        >
          {t[0]?.q}
        </button>
      ))}
      <Link href="/mcp-connect" className="action">
        Connect MCP
      </Link>
    </div>
  );
  return (
    <div className="mx-auto grid h-[calc(100dvh-77px)] max-w-[1600px] grid-rows-[minmax(0,1fr)] md:grid-cols-[210px_minmax(0,1fr)] xl:grid-cols-[245px_minmax(0,1fr)_365px]">
      <aside className="hidden overflow-auto border-r border-line bg-white p-5 md:block">
        {history}
      </aside>
      <section className="flex min-h-0 min-w-0 flex-col gap-4 p-4 sm:p-6">
        <div className="row">
          <Button
            size="icon"
            aria-label="Open history"
            className="md:hidden"
            variant="outline"
            onClick={() => show('history')}
          >
            <History size={18} />
          </Button>
          <h1 className="text-xl">
            Genie <span className="text-sm tracking-normal text-muted">· MCP search</span>
          </h1>
          <Button
            className="xl:hidden"
            aria-label="Open live cart"
            size="sm"
            onClick={() => show('cart')}
          >
            <ShoppingBag size={17} />
            {count}
          </Button>
        </div>
        <div className="flex grow flex-col gap-4 overflow-auto" aria-live="polite">
          {!turns.length && (
            <div className="m-auto flex max-w-lg flex-col items-center gap-5 py-5 text-center">
              <Mark />
              <h2 className="text-3xl sm:text-4xl">
                What sounds <em>good?</em>
              </h2>
              <p className="muted">
                Search by dish or cuisine in {user?.city}. Every search runs a real MCP tool. AI
                conversation is coming in Phase 6.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {['Paneer', 'Dosa', 'Chinese', 'Desserts'].map((s) => (
                  <button className="chip" key={s} disabled={busy} onClick={() => search(s)}>
                    {s}
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map(({ q, result, ms }, i) => (
            <div key={i} className="space-y-3">
              <p className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-sm bg-ink px-5 py-3 break-words text-white">
                {q}
              </p>
              <div className="panel space-y-4">
                <details className="muted">
                  <summary>
                    <Braces className="inline" size={16} /> search_restaurants · {ms} ms
                  </summary>
                  <p className="mt-2 break-words">
                    Query “{q}” · Open now · Highest rating first · Limit 5 · {result.total} matches ·
                    Time includes network and MCP connection.
                  </p>
                </details>
                {!result.items.length && <p>No matches. Try another dish.</p>}
                {result.items.map((r) => (
                  <Link
                    className="row border-t border-line pt-3 hover:text-accent"
                    href={'/restaurants/' + encodeURIComponent(r.id)}
                    key={r.id}
                  >
                    <div>
                      <b>{label(r.name)}</b>
                      <div className="muted mt-1 flex flex-wrap items-center gap-2">
                        <Rating score={r.rating} />
                        <Eta minutes={r.etaMin} />
                        {r.pricePaise != null && 'From ' + money(r.pricePaise)}
                      </div>
                    </div>
                    <ChevronRight size={18} />
                  </Link>
                ))}
              </div>
            </div>
          ))}
          {busy && <p role="status">Searching menus…</p>}
          <div ref={end} />
        </div>
        <Problem error={error} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void search(q);
          }}
          className="panel flex items-center gap-2 p-2 sm:p-3"
        >
          <Button disabled aria-label="Voice input coming soon" variant="ghost" size="icon">
            <Mic size={18} />
          </Button>
          <input
            aria-label="Search with Genie"
            value={q}
            onChange={(e) => type(e.target.value)}
            className="min-w-0 grow"
            placeholder="Dish or cuisine"
            maxLength={200}
          />
          <Button variant="ghost" size="icon" disabled aria-label="Voice output coming soon">
            <Volume2 size={18} />
          </Button>
          <Button aria-label="Send search" size="icon" disabled={busy || !q.trim()}>
            <ArrowUp size={22} />
          </Button>
        </form>
        <p className="text-center text-xs text-muted">
          Keyword search only · Voice input and playback coming soon
        </p>
      </section>
      <aside className="hidden overflow-auto border-l border-line p-4 xl:block">
        <CartPanel genie />
      </aside>
      {drawer && (
        <Modal
          title={drawer === 'history' ? 'Search history' : 'Live cart'}
          drawer
          close={() => show(undefined)}
        >
          {drawer === 'history' ? history : <CartPanel genie />}
        </Modal>
      )}
    </div>
  );
}
