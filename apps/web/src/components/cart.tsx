'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CartResponse, OrderQuote, Address, OrderResponse } from '@twiggy-genie/shared';
import { Minus, Plus, Trash2, ShoppingBag, ArrowRight, ShieldCheck, ArrowLeftRight } from 'lucide-react';
import { api, message, money, readable, ShopError } from '@/lib/shop';
import { Button } from './ui/button';
import { useShop } from './shell';
import { Empty, Problem, Loading, Browse } from './common';
import { Addresses } from './account';
import { Modal } from './ui/dialog';

export function Bill({ q }: { q: OrderQuote }) {
  return (
    <dl className="space-y-2 text-sm">
      <div className="row">
        <dt>Subtotal</dt>
        <dd>{money(q.subtotalPaise)}</dd>
      </div>
      <div className="row">
        <dt>Delivery</dt>
        <dd>{money(q.deliveryFeePaise)}</dd>
      </div>
      {q.discountPaise > 0 && (
        <div className="row text-green-800">
          <dt>{q.appliedCouponCode}</dt>
          <dd>−{money(q.discountPaise)}</dd>
        </div>
      )}
      <div className="row">
        <dt>Tax</dt>
        <dd>{money(q.taxPaise)}</dd>
      </div>
      <div className="row border-t border-line pt-3 text-lg font-extrabold">
        <dt>Total</dt>
        <dd>{money(q.totalPaise)}</dd>
      </div>
    </dl>
  );
}
export function Summary({ items }: { items: OrderResponse['items'] }) {
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.id} className="row items-start text-sm">
          <span>
            <b>
              {i.quantity} × {i.name}
            </b>
            <small className="muted block capitalize">
              {readable(i.dietType)} · {i.allergens?.map(readable).join(', ') || 'No listed allergens'}
            </small>
          </span>
          {money(i.lineTotalPaise)}
        </li>
      ))}
    </ul>
  );
}
type Preview = {
  cart: CartResponse;
  confirmationId: string;
  expiresAt: string;
  address: Address;
  requiresHighValueConfirmation: boolean;
  highValueChallengeCode?: string;
  deliveryInstructions?: string;
};
function Approval({ preview, payment, back }: { preview: Preview; payment: string; back: () => void }) {
  const { sync, cart } = useShop();
  const [key] = useState(() => crypto.randomUUID());
  const [second, approve] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [expired, expire] = useState(false);
  const router = useRouter();
  useEffect(() => {
    const timer = setTimeout(
      () => expire(true),
      Math.max(0, Date.parse(preview.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [preview]);
  const { address, requiresHighValueConfirmation: high } = preview;
  const total = money(preview.cart.quote.totalPaise);
  async function place() {
    if (high && !second) {
      approve(true);
      return;
    }
    wait(true);
    fail('');
    try {
      const order = await api<OrderResponse>('orders', 'POST', {
        confirmationId: preview.confirmationId,
        idempotencyKey: key,
        paymentMethod: payment,
        highValueChallengeCode: high && second ? preview.highValueChallengeCode : undefined,
      });
      router.replace('/orders/' + order.id + '?placed=1');
      void sync();
    } catch (e) {
      fail(message(e));
      wait(false);
    }
  }
  const stale = cart?.cartVersion !== preview.cart.cartVersion;
  return (
    <div className="space-y-5">
      <p className="muted">
        {address.label} · {address.line1}, {address.city} {address.postalCode}
      </p>
      {preview.deliveryInstructions && <p>{preview.deliveryInstructions}</p>}
      <Summary items={preview.cart.items} />
      <Bill q={preview.cart.quote} />
      <p className="muted">
        {payment === 'COD' ? 'Cash on delivery' : payment === 'MOCK_UPI' ? 'UPI' : 'Card'} · Simulated
        payment and delivery. Preview expires at{' '}
        {new Date(preview.expiresAt).toLocaleTimeString('en-IN')}.
      </p>
      <Problem
        error={
          expired
            ? 'Your preview expired. Go back and review again.'
            : stale
              ? 'Your cart has changed. Go back and review again.'
              : error
        }
      />
      {second && (
        <p role="alert" className="rounded-2xl bg-orange-100 p-4 font-bold">
          This order is above ₹2,000. Confirm again to approve {total}.
        </p>
      )}
      <Button className="w-full" disabled={busy || stale || expired} onClick={place}>
        {busy
          ? 'Placing order…'
          : second
            ? 'Approve ' + total + ' and place order'
            : high
              ? 'Yes, continue'
              : 'Yes, place order'}
      </Button>
      <button className="action w-full" disabled={busy} onClick={back}>
        Go back
      </button>
    </div>
  );
}
function PreviewAction({
  addressId,
  payment = 'MOCK_UPI',
  notes,
}: {
  addressId?: string;
  payment?: string;
  notes?: string;
}) {
  const [preview, set] = useState<Preview>();
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  async function review() {
    wait(true);
    fail('');
    try {
      set(
        await api<Preview>('orders/preview', 'POST', {
          addressId: addressId || undefined,
          deliveryInstructions: notes || undefined,
        }),
      );
    } catch (e) {
      fail(
        e instanceof ShopError && e.code === 'NOT_FOUND'
          ? 'Add a delivery address in your profile city before reviewing the order.'
          : message(e),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Problem error={error} />
      <Button className="w-full" disabled={busy} onClick={review}>
        <ShieldCheck size={17} />
        Review order
      </Button>
      {preview && (
        <Modal title="Confirm your order" close={() => set(undefined)}>
          <Approval preview={preview} payment={payment} back={() => set(undefined)} />
        </Modal>
      )}
    </>
  );
}

export function CartPanel({ full = false, genie }: { full?: boolean; genie?: () => void }) {
  const { cart, cartError, sync, mutate, busy } = useShop();
  const [error, fail] = useState('');
  async function edit(path: string, method: string, body?: unknown) {
    fail('');
    try {
      await mutate(path, method, body);
    } catch (e) {
      fail(message(e));
    }
  }
  const clear = (
    <button
      disabled={busy}
      className="action"
      onClick={() => {
        if (confirm('Remove all items from your cart?')) void edit('cart', 'DELETE');
      }}
    >
      Clear cart
    </button>
  );
  if (cartError)
    return (
      <div className="panel space-y-3">
        <Problem error={cartError} retry={sync} />
        {clear}
        <Problem error={error} />
      </div>
    );
  if (!cart) return <Loading />;
  if (!cart.items.length)
    return (
      <Empty>
        <ShoppingBag size={36} className="text-brand" />
        <h3>Your cart is empty</h3>
        <p className="text-sm">Find something delicious to get started.</p>
        <Browse />
      </Empty>
    );
  const menu = '/restaurants/' + cart.restaurantId;
  return (
    <div className="panel space-y-5">
      <div className="row">
        <h3 className="flex items-center gap-2">
          <ShoppingBag size={18} />
          Your cart
        </h3>
        {clear}
      </div>
      {cart.items.map((i) => {
        const url = 'cart/items/' + i.id;
        return (
          <div key={i.id} className="space-y-2 border-b border-line pb-4">
            <div className="row items-start">
              <b>{i.name}</b>
              <b>{money(i.lineTotalPaise)}</b>
            </div>
            <p className="muted capitalize">
              {readable(i.dietType)} · {i.allergens?.map(readable).join(', ') || 'No listed allergens'}
            </p>
            <div className="row flex-wrap">
              <div className="flex items-center gap-2 rounded-full bg-orange-50">
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy || i.quantity === 1}
                  aria-label={'Decrease ' + i.name}
                  onClick={() => edit(url, 'PATCH', { quantity: i.quantity - 1 })}
                >
                  <Minus size={15} />
                </Button>
                <b>{i.quantity}</b>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy || i.quantity >= 20}
                  aria-label={'Increase ' + i.name}
                  onClick={() => edit(url, 'PATCH', { quantity: i.quantity + 1 })}
                >
                  <Plus size={15} />
                </Button>
              </div>
              <Link href={menu + '?replace=' + i.id} className="action">
                <ArrowLeftRight size={15} />
                Swap
              </Link>
              <Button
                variant="ghost"
                size="icon"
                aria-label={'Remove ' + i.name}
                disabled={busy}
                onClick={() => edit(url, 'DELETE')}
              >
                <Trash2 size={17} />
              </Button>
            </div>
          </div>
        );
      })}
      <Link className="action" href={menu}>
        Add more dishes
      </Link>
      {full && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void edit('cart/coupon', 'POST', { code: new FormData(e.currentTarget).get('code') });
          }}
        >
          {cart.quote.appliedCouponCode ? (
            <button type="button" className="action" onClick={() => edit('cart/coupon', 'DELETE')}>
              Remove coupon
            </button>
          ) : (
            <>
              <input
                className="control"
                aria-label="Coupon code"
                placeholder="Coupon code"
                required
                name="code"
              />
              <Button disabled={busy} variant="outline">
                Apply
              </Button>
            </>
          )}
        </form>
      )}
      <Problem error={error} />
      <Bill q={cart.quote} />
      <Button asChild className="w-full">
        <Link href="/checkout">
          Checkout
          <ArrowRight size={18} />
        </Link>
      </Button>
      {genie && (
        <>
          <p className="muted">Quick review uses your default address and simulated UPI.</p>
          <Button className="w-full" variant="outline" onClick={genie}>
            Review with Genie
          </Button>
        </>
      )}
    </div>
  );
}
export function Cart() {
  return (
    <section className="wrap page max-w-2xl">
      <h1>Shopping cart</h1>
      <CartPanel full />
    </section>
  );
}
export function Checkout() {
  const { cart, cartError } = useShop();
  const [address, choose] = useState('');
  const [payment, pay] = useState('MOCK_UPI');
  const [notes, change] = useState('');
  return (
    <section className="wrap page max-w-5xl">
      <h1>Checkout</h1>
      {!cart?.items.length || cartError ? (
        <CartPanel />
      ) : (
        <div className="split">
          <div className="space-y-5">
            <Addresses choose={choose} value={address} />
            <p className="muted">If you don’t select an address, your default will be used.</p>
            <div className="panel space-y-4">
              <label className="field">
                Delivery instructions
                <textarea
                  className="control"
                  value={notes}
                  maxLength={300}
                  onChange={(e) => change(e.target.value)}
                />
              </label>
              <label className="field">
                Payment method
                <select className="control" value={payment} onChange={(e) => pay(e.target.value)}>
                  <option value="MOCK_UPI">UPI (simulated)</option>
                  <option value="MOCK_CARD">Card (simulated)</option>
                  <option value="COD">Cash on delivery (simulated)</option>
                </select>
              </label>
            </div>
          </div>
          <div className="panel space-y-5">
            <div className="row">
              <h3>Order summary</h3>
              <Link href="/cart" className="action">
                Edit cart
              </Link>
            </div>
            <Summary items={cart.items} />
            <Bill q={cart.quote} />
            <PreviewAction addressId={address} payment={payment} notes={notes} />
          </div>
        </div>
      )}
    </section>
  );
}
