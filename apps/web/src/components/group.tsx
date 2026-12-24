'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  UsersRound,
  ArrowLeft,
  Plus,
  Minus,
  Copy,
  Trash2,
  ShieldCheck,
  Search,
  ShoppingBag,
} from 'lucide-react';
import type { CartResponse } from '@twiggy-genie/shared';
import {
  api,
  shopResponse,
  ShopError,
  message,
  money,
  readable,
  type Place,
  type Dish,
  type Results,
} from '@/lib/shop';
import { Button } from './ui/button';
import { useResource, Loading, Problem, Rating, Eta } from './common';
import { useShop } from './shell';

type Summary = { id: string; restaurant: string; owner: boolean };
type Member = {
  name: string;
  mine: boolean;
  owner: boolean;
  subtotalPaise: number;
  items: CartResponse['items'];
};
type Room = Summary & {
  restaurantId: string;
  city: string;
  version: number;
  open: boolean;
  closed: boolean;
  orderId?: string;
  inviteExpires?: string;
  members: Member[];
  quote: CartResponse['quote'];
};
type Preview = {
  group: Room;
  address: { line1: string; city: string };
  expiresAt: string;
  confirmationId: string;
  highValueChallengeCode?: string;
  requiresHighValueConfirmation: boolean;
  key: string;
  again: boolean;
};
const pending = 'twiggy-join';
const interrupted = 'The group stream was interrupted. Trying to reconnect…';

export function Group() {
  const { user } = useShop();
  const [id, select] = useState('');
  const [invite, token] = useState('');
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const list = useResource<Summary[]>(id ? '' : 'groups');
  const places = useResource<Results<Place>>(
    id ? '' : 'restaurants?openOnly=true&limit=50&sortBy=rating_desc',
  );
  useEffect(() => {
    const code = location.hash.match(/^#join=([\w-]{43})$/)?.[1] ?? sessionStorage.getItem(pending);
    if (code) token(code);
  }, []);
  function dismiss() {
    token('');
    sessionStorage.removeItem(pending);
  }
  async function enter(restaurantId?: string) {
    wait(true);
    fail('');
    try {
      const room = restaurantId
        ? await api<Summary>('groups', 'POST', { restaurantId })
        : await api<Summary>('groups/join', 'POST', { token: invite });
      if (!restaurantId) dismiss();
      select(room.id);
    } catch (e) {
      fail(
        restaurantId
          ? message(e)
          : 'Cannot join. Check your city or ask the host for a fresh link.',
      );
    } finally {
      wait(false);
    }
  }
  if (id)
    return (
      <Session
        key={id}
        id={id}
        back={() => {
          select('');
          list.reload();
        }}
      />
    );
  return (
    <section className="wrap page">
      <div className="flex items-center gap-3">
        <UsersRound className="text-brand" size={36} />
        <h1>Group order</h1>
      </div>
      <p>
        One restaurant, one delivery. Everyone picks their own food. The host reviews and pays for
        the group.
      </p>
      <Problem
        error={error || list.error || places.error}
        retry={() => {
          places.reload();
          list.reload();
        }}
      />
      {invite && (
        <div className="panel space-y-3 border-brand">
          <h2>You’ve been invited</h2>
          <p>
            Members will see your display name, dishes and subtotal. Your address and food settings
            stay private.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => enter()}>
              Join group
            </Button>
            <Button variant="outline" onClick={dismiss}>
              Dismiss
            </Button>
          </div>
        </div>
      )}
      {!!list.data?.length && (
        <div className="panel space-y-3">
          <h2>Your groups</h2>
          {list.data.map((g) => (
            <button
              key={g.id}
              className="row w-full border-t border-line py-3 text-left font-bold hover:text-brand"
              onClick={() => select(g.id)}
            >
              {g.restaurant}
              <span className="chip">{g.owner ? 'Host' : 'Member'} →</span>
            </button>
          ))}
        </div>
      )}
      <h2>Start a group in {user?.city}</h2>
      {!places.data && !places.error && <Loading />}
      {places.data && !places.data.items.length && <p>No open restaurants match your settings.</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {places.data?.items.map((r) => (
          <article className="panel flex flex-col gap-3" key={r.id}>
            <div className="row">
              <h3>{r.name}</h3>
              <Rating score={r.rating} />
            </div>
            <p className="grow text-sm text-muted">{r.cuisines.join(' · ')}</p>
            <div className="row flex-wrap text-sm">
              <Eta minutes={r.etaMin} />
              <Button disabled={busy} onClick={() => enter(r.id)}>
                <Plus size={16} /> Start group
              </Button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Session({ id, back }: { id: string; back: () => void }) {
  const root = 'groups/' + id;
  const [group, show] = useState<Room>();
  const [invitation, update] = useState<{ url: string; expires: string }>();
  const [copied, copy] = useState(false);
  const [error, fail] = useState('');
  const [online, connected] = useState(false);
  const [busy, wait] = useState(false);
  const [preview, review] = useState<Preview>();
  const [q, filter] = useState('');
  const [closing, close] = useState(false);
  const [now, tick] = useState(Date.now);
  const menu = useResource<Results<Dish>>(
    group && !group.closed
      ? 'restaurants/' + group.restaurantId + '/menu?openOnly=true&limit=100'
      : '',
    60000,
  );
  useEffect(() => {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function subscribe() {
      try {
        const res = await shopResponse(root + '/events', 'GET', undefined, stop.signal);
        const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        while (!stop.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            if (!frame.startsWith('data: ')) continue;
            const current: Room = JSON.parse(frame.slice(6));
            if (stop.signal.aborted) return;
            show((prev) => (prev && prev.version > current.version ? prev : current));
            connected(true);
            fail((previous) => (previous === interrupted ? '' : previous));
            if (current.closed) {
              await reader.cancel();
              return;
            }
          }
        }
      } catch (e) {
        if (stop.signal.aborted) return;
        connected(false);
        if (e instanceof ShopError && [403, 404].includes(e.status)) {
          show(undefined);
          fail('This group is no longer available to your account.');
          return;
        }
        fail(interrupted);
      }
      if (!stop.signal.aborted) timer = setTimeout(subscribe, 2500);
    }
    void subscribe();
    const clock = setInterval(() => tick(Date.now()), 1000);
    return () => {
      clearTimeout(timer);
      clearInterval(clock);
      stop.abort();
    };
  }, [root]);
  const active =
    group &&
    preview &&
    preview.group.version === group.version &&
    Date.parse(preview.expiresAt) > now
      ? preview
      : undefined;
  async function run(work: () => Promise<void>) {
    wait(true);
    fail('');
    try {
      await work();
    } catch (e) {
      fail(
        e instanceof ShopError && e.status === 404 && group?.owner
          ? 'Check that your default delivery address matches the group city and the item is still available.'
          : message(e),
      );
      review(undefined);
    } finally {
      wait(false);
    }
  }
  function edit(path: string, method: string, values?: unknown) {
    void run(async () => {
      const current = await api<Room>(root + '/items' + path, method, values);
      show((prev) => (prev && prev.version > current.version ? prev : current));
      review(undefined);
    });
  }
  function invite(revoke = false) {
    void run(async () => {
      const result = await api<{ token: string | null; expires: string }>(
        root + '/invite',
        revoke ? 'DELETE' : 'POST',
      );
      update(
        result.token
          ? { url: location.origin + '/group#join=' + result.token, expires: result.expires }
          : undefined,
      );
      copy(false);
      show((prev) => prev && { ...prev, inviteExpires: result.expires ?? undefined });
    });
  }
  function checkout() {
    void run(async () => {
      if (!active) {
        const data = await api<Preview>(root + '/preview', 'POST');
        show((prev) => (prev && prev.version > data.group.version ? prev : data.group));
        review({ ...data, key: crypto.randomUUID(), again: false });
      } else if (active.requiresHighValueConfirmation && !active.again) {
        await api(root + '/approve', 'POST', {
          confirmationId: active.confirmationId,
          highValueChallengeCode: active.highValueChallengeCode,
        });
        review({ ...active, again: true });
      } else {
        const order = await api<{ id: string }>(root + '/place', 'POST', {
          confirmationId: active.confirmationId,
          idempotencyKey: active.key,
        });
        review(undefined);
        show((prev) => prev && { ...prev, closed: true, orderId: order.id });
      }
    });
  }
  const items = menu.data?.items.filter((d) =>
    d.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const validInvite = group?.inviteExpires && Date.parse(group.inviteExpires) > now;
  const link =
    validInvite && invitation?.expires === group?.inviteExpires ? invitation?.url : undefined;
  return (
    <section className="wrap page">
      <button className="action inline-flex items-center gap-2" onClick={back}>
        <ArrowLeft size={16} />
        All groups
      </button>
      {!group ? (
        <>
          {error ? (
            <Problem error={error} />
          ) : (
            <>
              <Loading />
              <p role="status">Connecting to your group…</p>
            </>
          )}
        </>
      ) : group.closed ? (
        <div className="panel space-y-4">
          <h2>{group.orderId ? 'Group order placed' : 'Group closed'}</h2>
          {group.orderId && (
            <Button asChild>
              <Link href={'/orders/' + group.orderId}>Track group order</Link>
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="row flex-wrap gap-3">
            <h1>{group.restaurant}</h1>
            <span role="status" className="chip">
              <UsersRound size={16} />
              {group.members.length} · {online ? 'Live' : 'Reconnecting…'}
            </span>
          </div>
          <p>
            {group.city} ·{' '}
            {group.owner
              ? 'You’re hosting. Your budget covers the full bill.'
              : 'The host checks out. You can edit only your own dishes.'}
          </p>
          <Problem error={error} />
          {group.owner && (
            <div className="panel space-y-3">
              <div className="row flex-wrap gap-3">
                <div>
                  <h3>Invite friends</h3>
                  <p className="text-sm text-muted">
                    Up to 12 diners in {group.city}. Each new link replaces the previous one and
                    expires in 30 minutes.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy} onClick={() => invite()}>
                    {link || validInvite ? 'Replace link' : 'Create invite link'}
                  </Button>
                  {(link || validInvite) && (
                    <Button variant="outline" disabled={busy} onClick={() => invite(true)}>
                      Revoke link
                    </Button>
                  )}
                </div>
              </div>
              {link && (
                <div className="flex flex-wrap gap-2">
                  <input
                    className="control min-w-0 flex-1"
                    aria-label="Invitation link"
                    readOnly
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                  <Button
                    variant="outline"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(link);
                        copy(true);
                      } catch {
                        fail('Select and copy the link manually.');
                      }
                    }}
                  >
                    <Copy size={16} />
                    {copied ? 'Copied' : 'Copy link'}
                  </Button>
                </div>
              )}
              {validInvite && (
                <p className="text-sm">
                  Link expires{' '}
                  {new Date(group.inviteExpires!).toLocaleTimeString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                  })}{' '}
                  IST. Revoking a link keeps existing members.
                </p>
              )}
            </div>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-[1fr_1fr]">
            <div className="panel min-w-0 space-y-4">
              <h2 className="flex items-center gap-2">
                <ShoppingBag size={22} />
                Shared cart
              </h2>
              {group.members.map((m, n) => (
                <div className="space-y-3 border-t border-line pt-3" key={n}>
                  <div className="row gap-2">
                    <strong className="min-w-0 break-words">
                      {m.name} {m.mine ? '· You' : ''} {m.owner ? '· Host' : ''}
                    </strong>
                    <strong>{money(m.subtotalPaise)}</strong>
                  </div>
                  {!m.items.length && <small className="text-muted">No dishes yet</small>}
                  {m.items.map((i) => (
                    <div className="row flex-wrap gap-2 text-sm" key={i.id}>
                      <span>
                        {i.quantity} × {i.name} · {money(i.lineTotalPaise)}
                      </span>
                      {m.mine && (
                        <div className="flex gap-2">
                          {[-1, 1].map((delta) => (
                            <Button
                              key={delta}
                              size="icon"
                              variant="outline"
                              disabled={busy || i.quantity + delta < 1 || i.quantity + delta > 20}
                              aria-label={(delta === 1 ? 'Increase ' : 'Decrease ') + i.name}
                              onClick={() =>
                                edit('/' + i.id, 'PATCH', { quantity: i.quantity + delta })
                              }
                            >
                              {delta === 1 ? <Plus size={15} /> : <Minus size={15} />}
                            </Button>
                          ))}
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={busy}
                            aria-label={'Remove ' + i.name}
                            onClick={() => edit('/' + i.id, 'DELETE')}
                          >
                            <Trash2 size={16} />
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
              <div className="space-y-2 border-t border-line pt-4 text-sm">
                <div className="row">
                  Food subtotal <span>{money(group.quote.subtotalPaise)}</span>
                </div>
                <div className="row">
                  Tax & delivery{' '}
                  <span>{money(group.quote.deliveryFeePaise + group.quote.taxPaise)}</span>
                </div>
                <h3 className="row">
                  Group total <span>{money(group.quote.totalPaise)}</span>
                </h3>
              </div>
              {!group.open && <p role="alert">This restaurant is closed.</p>}
              {group.owner && (
                <>
                  {preview && !active && (
                    <p role="status">
                      Your preview changed or expired. Review the current cart again.
                    </p>
                  )}
                  {active && (
                    <div className="space-y-2 rounded-2xl bg-cream p-4">
                      <h3>Review group order</h3>
                      {active.group.members.flatMap((m) =>
                        m.items.map((i) => (
                          <p key={i.id} className="text-sm">
                            {m.name} · {i.quantity} × {i.name} · {money(i.lineTotalPaise)}
                          </p>
                        )),
                      )}
                      <p>
                        {active.address.line1}, {active.address.city}
                      </p>
                      <strong>{money(active.group.quote.totalPaise)} · Simulated UPI</strong>
                      {active.requiresHighValueConfirmation && (
                        <p role="alert">
                          {active.again
                            ? 'Approve this total a second time to place the order.'
                            : 'Over ₹2,000. Two approvals required.'}
                        </p>
                      )}
                    </div>
                  )}
                  <Button
                    className="w-full"
                    disabled={busy || !online || !group.open || !group.quote.subtotalPaise}
                    onClick={checkout}
                  >
                    <ShieldCheck size={18} />
                    {!active
                      ? 'Review group order'
                      : active.again
                        ? 'Confirm again and place'
                        : active.requiresHighValueConfirmation
                          ? 'Approve total'
                          : 'Place group order'}
                  </Button>
                  <Link href="/profile" className="action text-sm">
                    Manage default delivery address
                  </Link>
                </>
              )}
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                {!closing ? (
                  <Button variant="ghost" onClick={() => close(true)}>
                    {group.owner ? 'Close group' : 'Leave group'}
                  </Button>
                ) : (
                  <>
                    <Button variant="outline" onClick={() => close(false)}>
                      Keep group
                    </Button>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api(root, 'DELETE');
                          back();
                        })
                      }
                    >
                      {group.owner ? 'Confirm close for everyone' : 'Leave and remove my dishes'}
                    </Button>
                  </>
                )}
              </div>
            </div>
            <div className="min-w-0 space-y-4">
              <h2>Your menu</h2>
              <p className="text-sm text-muted">
                Filtered using your own diet, allergens and budget.
              </p>
              <div className="control flex items-center gap-2">
                <Search size={16} />
                <input
                  aria-label="Search group menu"
                  placeholder="Find a dish"
                  className="min-w-0 flex-1"
                  value={q}
                  onChange={(e) => filter(e.target.value)}
                />
              </div>
              <Problem error={menu.error} retry={menu.reload} />
              {!items && !menu.error && <Loading />}
              {!items?.length && items && <p>No matching dishes.</p>}
              {items?.map((d) => (
                <article key={d.id} className="panel row flex-wrap gap-2">
                  <div>
                    <h3>{d.name}</h3>
                    <p className="text-sm">
                      {money(d.pricePaise)} · {readable(d.dietType)}{' '}
                      {d.isJainCompatible ? '· Jain' : ''}
                    </p>
                    <small className="text-muted">
                      {d.allergens?.length
                        ? 'Contains ' + d.allergens.join(', ')
                        : 'No listed allergens'}
                    </small>
                  </div>
                  <Button
                    disabled={busy || !online || !group.open}
                    aria-label={'Add ' + d.name + ' to group'}
                    onClick={() => edit('', 'POST', { menuItemId: d.id })}
                  >
                    <Plus size={15} />
                    Add
                  </Button>
                </article>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
