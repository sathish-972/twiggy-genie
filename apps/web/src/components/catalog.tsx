'use client';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  Plus,
  ShoppingBag,
  Flame,
  MapPin,
} from 'lucide-react';
import {
  cuisines,
  diets,
  money,
  message,
  readable,
  type Dish,
  type Place,
  type Results,
} from '@/lib/shop';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';
import { useShop } from './shell';
import { Plate, Rating, Eta, Empty, Problem, Loading, useResource } from './common';
import { CartPanel } from './cart';

// Each pair of rows in the 4 x 6 sheet follows the public cuisine picker order.
function CuisinePhoto({ place, variant }: { place: Place; variant: number }) {
  const index = cuisines.indexOf(place.cuisines[0] ?? '');
  if (index < 0) return null;
  const row = Math.floor(index / 4) + (variant % 3) * 2;
  return (
    <div
      aria-hidden="true"
      className={
        'aspect-[3/2] w-full scale-105 bg-[url(/cards.webp)] transition-transform group-hover:scale-110 ' +
        (place.isOpen ? '' : 'grayscale')
      }
      style={{
        backgroundSize: '400% 600%',
        backgroundPosition: ((index % 4) * 100) / 3 + '% ' + row * 20 + '%',
      }}
    />
  );
}

export function Places({ query }: { query: string }) {
  const { data, error, reload } = useResource<Results<Place>>('restaurants?' + query);
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.items.length)
    return (
      <Empty>
        <h3>No restaurants match</h3>Try another cuisine, check your city or clear the search
        filters.
        <Link className="action" href="/profile">
          Review preferences
        </Link>
      </Empty>
    );
  return (
    <>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {data.items.map((r, i) => (
          <Link
            key={r.id}
            href={'/restaurants/' + encodeURIComponent(r.id)}
            className="panel group flex flex-col overflow-hidden p-0 transition hover:-translate-y-1 hover:shadow-lg sm:p-0"
          >
            <div className="relative flex max-h-52 items-center overflow-hidden bg-orange-50">
              <CuisinePhoto
                place={r}
                variant={
                  data.items.slice(0, i).filter((p) => p.cuisines[0] === r.cuisines[0]).length
                }
              />
              {!r.isOpen && (
                <span className="absolute left-3 top-3 rounded-full bg-ink px-3 py-1 text-xs font-bold text-white">
                  Closed
                </span>
              )}
            </div>
            <div className="flex grow flex-col gap-2 p-5">
              <div className="row items-start">
                <h3>{r.name}</h3>
                <Rating score={r.rating} />
              </div>
              <p className="muted">{r.cuisines.join(' · ')}</p>
              <div className="row mt-auto border-t border-line pt-3 text-sm font-semibold">
                {r.isOpen ? <Eta minutes={r.etaMin} /> : <span>Unavailable</span>}
                {r.pricePaise != null && <span>From {money(r.pricePaise)}</span>}
              </div>
            </div>
          </Link>
        ))}
      </div>
      <p className="muted mt-4">
        {data.items.length} of {data.total} restaurants ·{' '}
        {data.etaOrigin === 'city_center'
          ? 'Delivery estimated from the city centre'
          : 'Delivery estimated to your address'}{' '}
        · Cuisine photos are illustrative
      </p>
    </>
  );
}
export function Discover() {
  const { user } = useShop();
  const params = useSearchParams();
  const router = useRouter();
  const [extra, expand] = useState(false);
  const filters = [
    'q',
    'cuisine',
    'diet',
    'minSpice',
    'maxEtaMin',
    'minRating',
    'maxPricePaise',
    'openOnly',
    'sortBy',
    'internalDietTypes',
  ];
  const p = new URLSearchParams({ limit: '100', openOnly: 'false' });
  for (const k of filters) if (params.get(k)) p.set(k, params.get(k)!);
  function change(key: string, value: string) {
    const next = new URLSearchParams(p);
    next.delete('limit');
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace('/restaurants?' + next.toString(), { scroll: false });
  }
  function filter(key: string, name: string, options: Record<string, string>) {
    return (
      <label className="field grow">
        {name}
        <select
          className="control text-sm"
          value={p.get(key) ?? ''}
          onChange={(e) => change(key, e.target.value)}
        >
          <option value="">Any</option>
          {Object.entries(options).map(([v, l]) => (
            <option value={v} key={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <section className="wrap page">
      <Link href="/profile" className="action">
        <MapPin size={17} />
        {user!.city} · {diets[user!.dietaryPreferences.dietProfile]}
        <ChevronRight size={16} />
      </Link>
      <h1>Explore restaurants</h1>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          change('q', String(new FormData(e.currentTarget).get('q')).trim());
        }}
      >
        <input
          name="q"
          key={p.get('q')}
          defaultValue={p.get('q') ?? ''}
          aria-label="Search restaurants"
          className="control grow"
          maxLength={200}
          placeholder="Search dishes, restaurants or cuisines"
        />
        <Button type="submit" aria-label="Search">
          <Search size={19} />
        </Button>
      </form>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" aria-expanded={extra} onClick={() => expand(!extra)}>
          <SlidersHorizontal size={16} />
          Filters
        </Button>
        {(
          [
            ['diet', 'veg', 'Veg only'],
            ['maxEtaMin', '30', 'Under 30 min'],
            ['minRating', '4', '4+ stars'],
            ['maxPricePaise', '30000', 'Up to ₹300'],
            ['minSpice', '4', 'Spicy'],
            ['openOnly', 'true', 'Open now'],
          ] as const
        ).map(([k, v, label]) => (
          <button
            key={k}
            className="chip"
            aria-pressed={p.get(k) === v}
            onClick={() => change(k, p.get(k) === v ? '' : v)}
          >
            {label}
          </button>
        ))}
        <button className="action px-2" onClick={() => router.replace('/restaurants')}>
          Clear all
        </button>
      </div>
      <div className="flex flex-wrap gap-3">
        {filter('cuisine', 'Cuisine', Object.fromEntries(cuisines.map((c) => [c, c])))}
        {filter('sortBy', 'Sort by', {
          rating_desc: 'Highest rating',
          eta_asc: 'Fastest delivery',
          price_asc: 'Lowest price',
          price_desc: 'Highest price',
        })}
        {extra && (
          <>
            {filter('diet', 'Diet', diets)}
            {filter('internalDietTypes', 'Dish type', {
              vegan: 'Vegan',
              egg: 'Egg',
              non_veg: 'Non-veg',
              veg: 'Veg',
            })}
            {filter('maxPricePaise', 'Dish price up to', {
              '15000': '₹150',
              '30000': '₹300',
              '50000': '₹500',
            })}
            {filter('maxEtaMin', 'Arrives within', {
              '20': '20 minutes',
              '30': '30 minutes',
              '45': '45 minutes',
            })}
          </>
        )}
      </div>
      <Places query={p.toString()} />
    </section>
  );
}

export function Restaurant() {
  const id = useParams<{ slug: string }>().slug;
  const params = useSearchParams();
  const router = useRouter();
  const { data, error, reload } = useResource<Results<Dish>>(
    'restaurants/' + encodeURIComponent(id) + '/menu?limit=100&openOnly=false',
  );
  useEffect(() => {
    if (data && location.hash.startsWith('#dish-')) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
    }
  }, [data]);
  const [term, search] = useState('');
  const [category, select] = useState('');
  const [modal, open] = useState<Dish>();
  const [problem, fail] = useState('');
  const [notice, say] = useState('');
  const { cart, mutate, busy, count } = useShop();
  const line = params.get('replace');
  const old = cart?.items.find((i) => i.id === line);
  const r = data?.restaurant;
  if (error)
    return (
      <section className="wrap page">
        <Problem error={error} retry={reload} />
      </section>
    );
  if (!data)
    return (
      <div className="wrap">
        <Loading />
      </div>
    );
  if (!r)
    return (
      <div className="wrap page">
        <Empty>
          Restaurant unavailable in your city.
          <Link className="action" href="/restaurants">
            Explore other restaurants
          </Link>
        </Empty>
      </div>
    );
  const visible = data.items.filter(
    (d) =>
      (!category || d.category === category) &&
      d.name.toLowerCase().includes(term.trim().toLowerCase()),
  );
  const switching = !!cart?.restaurantId && cart.restaurantId !== id;
  async function add(d: Dish, form?: FormData) {
    fail('');
    say('');
    if (!form && (d.customizations.length || switching || line)) {
      open(d);
      return;
    }
    const selectedCustomizations = d.customizations
      .map((group) => ({ groupId: group.id, optionIds: form?.getAll(group.id) ?? [] }))
      .filter((g) => g.optionIds.length);
    try {
      await mutate(line ? 'cart/items/' + line + '/replace' : 'cart/items', 'POST', {
        menuItemId: d.id,
        quantity: old?.quantity ?? 1,
        selectedCustomizations,
        replaceCartIfDifferentRestaurant: switching,
      });
      open(undefined);
      say(d.name + ' added');
      if (line) router.push('/cart');
    } catch (e) {
      fail(message(e));
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (modal) void add(modal, new FormData(e.currentTarget));
  }
  return (
    <section className="wrap page pb-28">
      <Link href="/restaurants" className="action">
        <ArrowLeft size={16} />
        Explore restaurants
      </Link>
      <div className="panel row overflow-hidden bg-orange-50">
        <div className="space-y-3">
          <p className="muted">
            {r.cuisines.join(' · ')} · {r.city}
          </p>
          <h1>{r.name}</h1>
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            <Rating score={r.rating} />
            {r.isOpen ? (
              <Eta minutes={r.etaMin} />
            ) : (
              <span className="text-red-800">Closed · Ordering unavailable</span>
            )}
            {r.openHours && <span>{r.openHours}</span>}
          </div>
          <p className="muted">
            Minimum {money(r.minOrderPaise)} · Delivery {money(r.deliveryFeePaise)} · ETA by{' '}
            {data.etaOrigin === 'city_center' ? 'city centre' : 'address'}
          </p>
        </div>
        <div className="hidden w-44 shrink-0 sm:block">
          <Plate name={r.cuisines[0] ?? ''} />
        </div>
      </div>
      <div className="split">
        <div className="min-w-0 space-y-4">
          <div className="row flex-wrap">
            <h2>Menu</h2>
            <input
              type="search"
              className="control sm:max-w-xs"
              value={term}
              placeholder="Search this menu"
              aria-label="Search this menu"
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <p className="muted">
            Filtered for your preferences. Unavailable dishes and dishes with unverified allergens
            are hidden.
          </p>
          <div className="flex flex-wrap gap-2">
            {['', ...new Set(data.items.map((d) => d.category))].map((c) => (
              <button
                className="chip"
                key={c}
                aria-pressed={category === c}
                onClick={() => select(c)}
              >
                {c || 'All dishes'}
              </button>
            ))}
          </div>
          {line && (
            <div className="panel bg-orange-50">
              Replacing {old?.name ?? 'cart item'}{' '}
              <Link className="action" href="/cart">
                Cancel
              </Link>
            </div>
          )}
          {!modal && problem && (
            <div className="sticky top-1 z-10">
              <Problem error={problem} />
            </div>
          )}
          {notice && (
            <div
              className="sticky top-1 z-10 rounded-xl bg-green-50 p-3 text-sm font-bold text-green-800"
              role="status"
            >
              {notice} ·{' '}
              <Link href="/cart" className="underline">
                View cart
              </Link>
            </div>
          )}
          {!visible.length && (
            <Empty>No matching dishes. Try another search or check your profile.</Empty>
          )}
          {visible.map((d) => (
            <article key={d.id} id={'dish-' + d.id} className="panel space-y-3 target:border-brand">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span
                  className={
                    'rounded-lg px-2 py-1 capitalize ' +
                    (d.dietType === 'non_veg'
                      ? 'bg-red-50 text-red-800'
                      : 'bg-green-50 text-green-900')
                  }
                >
                  {readable(d.dietType)}
                </span>
                {d.isJainCompatible && <span>Jain friendly</span>}
                <Rating score={d.rating} />
                <Eta minutes={d.etaMin} />
                <span className="inline-flex items-center gap-1">
                  <Flame size={14} className="text-brand" />
                  {d.spice}/5
                </span>
              </div>
              <div className="row">
                <h3>{d.name}</h3>
                <b>{money(d.pricePaise)}</b>
              </div>
              <div className="row flex-wrap">
                <p className="muted">
                  {d.allergens.length
                    ? 'Contains ' + d.allergens.map(readable).join(', ')
                    : 'No listed allergens'}
                </p>
                <Button
                  variant="soft"
                  disabled={busy || !d.isOpen || (!!line && !old)}
                  onClick={() => add(d)}
                >
                  <Plus size={17} />
                  {!d.isOpen
                    ? 'Closed'
                    : line
                      ? 'Replace'
                      : d.customizations.length
                        ? 'Customize'
                        : 'Add'}
                </Button>
              </div>
            </article>
          ))}
        </div>
        <aside className="sticky top-5 hidden max-h-[90dvh] overflow-auto lg:block">
          <CartPanel />
        </aside>
      </div>
      {!!count && (
        <Button asChild className="fixed inset-x-4 bottom-4 shadow-lg lg:hidden">
          <Link href="/cart">
            <ShoppingBag size={17} />
            View cart · {count} items
          </Link>
        </Button>
      )}
      {modal && (
        <Modal
          title={modal.name}
          close={() => {
            open(undefined);
            fail('');
          }}
        >
          <form onSubmit={submit} className="space-y-5">
            {old && (
              <p>
                Replace {old.quantity} × {old.name} with {modal.name}?
              </p>
            )}
            {switching && <p>This clears your previous restaurant’s cart and starts a new one.</p>}
            {modal.customizations.map((g) => (
              <fieldset key={g.id}>
                <legend>
                  {g.name} · Choose {g.minSelect}–{g.maxSelect}
                </legend>
                {g.options.map((o) => (
                  <label key={o.id} className="block py-2">
                    <input
                      type={g.maxSelect === 1 ? 'radio' : 'checkbox'}
                      name={g.id}
                      value={o.id}
                      disabled={!o.isAvailable}
                    />{' '}
                    {o.name} · {money(o.priceDeltaPaise)} {o.allergens?.join(', ')}
                  </label>
                ))}
              </fieldset>
            ))}
            <Problem error={problem} />
            <Button disabled={busy}>
              {old ? 'Confirm replacement' : switching ? 'Switch restaurant' : 'Add to cart'}
            </Button>
          </form>
        </Modal>
      )}
    </section>
  );
}
