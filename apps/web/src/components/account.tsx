'use client';
import { useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, LogOut, MapPin, ShieldCheck } from 'lucide-react';
import type { UserPublic, Address } from '@twiggy-genie/shared';
import { api, message, ShopError, cities, diets, allergens, readable } from '@/lib/shop';
import { notifyAuth, useShop } from './shell';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';
import { Loading, Problem, useResource, Mark } from './common';

function useDestination() {
  const params = useSearchParams();
  const raw = params.get('next') ?? '';
  const next = /^\/(restaurants|orders|genie|profile|group|cart|checkout)([/?]|$)/.test(raw) ? raw : '/';
  const city =
    params.get('city') ?? new URL(next, 'http://localhost').searchParams.get('city') ?? 'Bengaluru';
  return {
    next,
    city: Object.hasOwn(cities, city) ? city : 'Bengaluru',
    suffix: '?next=' + encodeURIComponent(next) + '&city=' + encodeURIComponent(city),
  };
}
function City({ city }: { city: string }) {
  return (
    <label className="field">
      City
      <select className="control" name="city" defaultValue={city}>
        {Object.keys(cities).map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
    </label>
  );
}
export function Login() {
  return <Auth signup={false} />;
}
export function Register() {
  return <Auth signup />;
}
function Auth({ signup }: { signup: boolean }) {
  const { user, identify } = useShop();
  const { next, city, suffix } = useDestination();
  const router = useRouter();
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    fail('');
    try {
      const data = Object.fromEntries(new FormData(e.currentTarget));
      if (new TextEncoder().encode(String(data.password)).length > 72) {
        fail('Choose a password of up to 72 bytes.');
        return;
      }
      const profile = await api<UserPublic>(signup ? 'auth/register' : 'auth/login', 'POST', data);
      identify(profile);
      notifyAuth();
      router.replace(signup ? '/onboarding' + suffix : next);
    } catch (e) {
      fail(
        e instanceof ShopError && e.status === 409
          ? 'An account with that email already exists. Try logging in.'
          : message(e),
      );
    } finally {
      wait(false);
    }
  }
  if (user)
    return (
      <div className="wrap page">
        <h1>Welcome, {user.name}</h1>
        <Button asChild>
          <Link href={next}>Continue</Link>
        </Button>
      </div>
    );
  return (
    <section className="wrap page">
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[32px] border border-line bg-white md:grid-cols-2">
        <div className="hidden bg-[url(/hero.webp)] bg-cover bg-center md:block" />
        <div className="space-y-5 p-6 sm:p-10">
          <Mark />
          <h1>{signup ? 'Join Twiggy' : 'Welcome back'}</h1>
          <p className="muted">
            {signup
              ? 'Create an account, then set your food preferences.'
              : 'Log in to browse your local menus and pick up where you left off.'}
          </p>
          <form method="post" className="space-y-4" onSubmit={submit}>
            {signup && (
              <>
                <label className="field">
                  Your name
                  <input
                    name="name"
                    autoComplete="name"
                    className="control"
                    minLength={2}
                    maxLength={120}
                    required
                  />
                </label>
                <City city={city} />
              </>
            )}
            <label className="field">
              Email
              <input name="email" type="email" autoComplete="email" className="control" required />
            </label>
            <label className="field">
              Password
              <input
                name="password"
                type="password"
                autoComplete={signup ? 'new-password' : 'current-password'}
                className="control"
                minLength={signup ? 8 : 1}
                required
                placeholder={signup ? 'At least 8 characters' : ''}
              />
            </label>
            <Problem error={error} />
            <Button className="w-full" disabled={busy}>
              {signup ? 'Create account' : 'Log in'}
              <ArrowRight size={17} />
            </Button>
          </form>
          <p className="muted">
            {signup ? 'Already a member?' : 'New here?'}{' '}
            <Link className="action" href={(signup ? '/login' : '/register') + suffix}>
              {signup ? 'Log in' : 'Sign up'}
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
export function Profile() {
  return <Settings onboarding={false} />;
}
export function Onboarding() {
  return <Settings onboarding />;
}
function Settings({ onboarding }: { onboarding: boolean }) {
  const { user, identify } = useShop();
  const { next } = useDestination();
  const router = useRouter();
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [saved, setSaved] = useState(false);
  const prefs = user!.dietaryPreferences;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    fail('');
    setSaved(false);
    const form = new FormData(e.currentTarget);
    const budget = form.get('budget');
    try {
      const fresh = await api<UserPublic>('auth/me', 'PATCH', {
        name: form.get('name'),
        city: form.get('city'),
        dietProfile: form.get('diet'),
        allergiesToAvoid: form.getAll('avoid'),
        defaultBudgetPaise: budget ? Math.round(Number(budget) * 100) : null,
        maxSpiceLevel: form.get('spice') || null,
      });
      identify(fresh);
      setSaved(true);
      if (onboarding) router.replace(next);
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  async function logout() {
    if (busy) return;
    wait(true);
    try {
      await api('auth/logout', 'POST');
      notifyAuth();
      window.location.replace('/');
    } catch (e) {
      wait(false);
      fail(message(e));
    }
  }
  return (
    <section className="wrap page max-w-5xl">
      <div className="row flex-wrap">
        <h1>{onboarding ? 'Make it yours' : 'Your profile'}</h1>
        {!onboarding && (
          <Button variant="outline" disabled={busy} onClick={logout}>
            <LogOut size={16} />
            Log out
          </Button>
        )}
      </div>
      <div className="split">
        <form onSubmit={save} onChange={() => setSaved(false)} className="panel space-y-5">
          <h2>Food preferences</h2>
          <p className="muted flex gap-2">
            <ShieldCheck size={20} className="shrink-0 text-green-700" />
            These settings filter your menus and are checked again at checkout.
          </p>
          <label className="field">
            Name
            <input
              className="control"
              name="name"
              minLength={2}
              maxLength={120}
              required
              defaultValue={user!.name}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <City city={user!.city!} />
            <label className="field">
              Diet
              <select className="control" name="diet" defaultValue={prefs.dietProfile}>
                {Object.entries(diets).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-bold">Allergens to avoid</legend>
            <div className="flex flex-wrap gap-2">
              {Array.from(new Set([...allergens, ...prefs.allergiesToAvoid])).map((a) => (
                <label
                  key={a}
                  className="chip cursor-pointer capitalize has-checked:border-orange-500 has-checked:bg-orange-50"
                >
                  <input
                    name="avoid"
                    type="checkbox"
                    value={a}
                    defaultChecked={prefs.allergiesToAvoid.includes(a)}
                  />
                  {readable(a)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field">
              Order budget (₹)
              <input
                type="number"
                className="control"
                name="budget"
                min="1"
                max="1000000"
                step="0.01"
                defaultValue={prefs.defaultBudgetPaise == null ? '' : prefs.defaultBudgetPaise / 100}
                placeholder="No limit"
              />
            </label>
            <label className="field">
              Maximum spice
              <select
                className="control capitalize"
                name="spice"
                defaultValue={prefs.maxSpiceLevel ?? ''}
              >
                <option value="">Any level</option>
                {['none', 'mild', 'medium', 'hot', 'extra_hot'].map((k) => (
                  <option key={k} value={k}>
                    {readable(k)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Problem error={error} />
          {saved && (
            <p role="status" className="text-green-800">
              Preferences saved.
            </p>
          )}
          <Button disabled={busy}>
            {onboarding ? 'Save and continue' : 'Save preferences'}
            <ArrowRight size={16} />
          </Button>
        </form>
        <Addresses />
      </div>
    </section>
  );
}
export function Addresses({ choose, value }: { choose?: (id: string) => void; value?: string }) {
  const { user } = useShop();
  const { data, error, reload } = useResource<Address[]>('addresses');
  const [edit, open] = useState<Address | null>();
  const [problem, fail] = useState('');
  const [busy, wait] = useState(false);
  async function update(path: string, method: string, body?: unknown) {
    wait(true);
    fail('');
    try {
      const result = await api<Address>(path, method, body);
      if (choose) choose(result.id ?? '');
      open(undefined);
      reload();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    void update(edit ? 'addresses/' + edit.id : 'addresses', edit ? 'PATCH' : 'POST', {
      ...data,
      state: cities[String(data.city)],
      isDefault: true,
    });
  }
  return (
    <section className="panel space-y-4">
      <h3 className="flex items-center gap-2">
        <MapPin size={18} className="text-brand" />
        Delivery address
      </h3>
      <Problem error={error} retry={reload} />
      {!data && !error && <Loading />}
      {data?.map((a) => (
        <div key={a.id} className="space-y-2 rounded-2xl border border-line p-4">
          <label className="flex gap-2">
            {choose && (
              <input
                type="radio"
                name="delivery"
                checked={value === a.id}
                disabled={user?.city !== a.city}
                onChange={() => choose(a.id)}
              />
            )}
            <span>
              <b>{a.label}</b>
              {a.isDefault && <small className="ml-2 text-green-800">Default</small>}
              <span className="muted block">
                {[a.line1, a.line2, a.neighborhood, a.city, a.postalCode].filter(Boolean).join(', ')}
              </span>
            </span>
          </label>
          {user?.city !== a.city && <p className="muted">Outside your profile city</p>}
          {!choose && (
            <div className="flex flex-wrap gap-3">
              <button
                className="action"
                onClick={() => {
                  fail('');
                  open(a);
                }}
              >
                Edit
              </button>
              {!a.isDefault && (
                <button
                  className="action"
                  disabled={busy}
                  onClick={() => update('addresses/' + a.id, 'PATCH', { isDefault: true })}
                >
                  Make default
                </button>
              )}
              <button
                className="action"
                disabled={busy}
                onClick={() => {
                  if (confirm('Remove this address?')) void update('addresses/' + a.id, 'DELETE');
                }}
              >
                Remove
              </button>
            </div>
          )}
        </div>
      ))}
      {data && !data.length && <p className="muted">Add an address now or at checkout.</p>}
      {edit === undefined && <Problem error={problem} />}
      <Button
        variant="outline"
        onClick={() => {
          fail('');
          open(null);
        }}
      >
        Add address
      </Button>
      {edit !== undefined && (
        <Modal title={edit ? 'Edit address' : 'Add address'} close={() => open(undefined)}>
          <form onSubmit={save} className="space-y-4">
            <label className="field">
              Label
              <input name="label" required className="control" defaultValue={edit?.label ?? 'Home'} />
            </label>
            <label className="field">
              Street address
              <input
                name="line1"
                required
                className="control"
                autoComplete="address-line1"
                defaultValue={edit?.line1}
              />
            </label>
            <City city={edit?.city ?? user!.city!} />
            <label className="field">
              PIN code
              <input
                name="postalCode"
                inputMode="numeric"
                required
                pattern="[0-9]{6}"
                maxLength={6}
                className="control"
                defaultValue={edit?.postalCode}
              />
            </label>
            <p className="muted">
              Save as your default delivery address. Your profile city must match before checkout.
            </p>
            <Problem error={problem} />
            <Button disabled={busy}>Save address</Button>
          </form>
        </Modal>
      )}
    </section>
  );
}
