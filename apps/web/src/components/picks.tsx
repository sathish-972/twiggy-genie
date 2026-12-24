'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, CloudSun, Utensils } from 'lucide-react';
import type { Picks } from '@twiggy-genie/shared';
import { money, readable } from '@/lib/shop';
import { useResource, Rating, Eta, Loading, Problem } from './common';

export function LocalPicks() {
  const { data, error, reload } = useResource<Picks>('picks', 300000);
  const [weatherTab, toggle] = useState(false);
  if (!data)
    return (
      <section className="wrap py-6">
        {error ? (
          <Problem
            error="Could not load local picks. You can still browse the menu."
            retry={reload}
          />
        ) : (
          <Loading />
        )}
      </section>
    );
  const { meal, city, weather, items, weatherItems } = data;
  const active = weatherTab && !!weatherItems.length;
  const options = active ? weatherItems : items;
  return (
    <section className="wrap space-y-5 pt-9" aria-label="Local picks">
      <div className="row flex-wrap gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2 text-sm font-bold text-accent">
            <Utensils size={16} />
            {city} · IST
          </div>
          <h2>{active ? 'For the weather' : meal + ' picks'}</h2>
        </div>
        <div className="text-sm">
          <p className="flex items-center gap-2 font-bold">
            <CloudSun size={20} className="text-brand" />
            {weather ? weather.temperature + '°C · ' + weather.condition : 'Weather unavailable'}
          </p>
          {weather && (
            <small className="text-muted">
              {new Date(weather.time * 1000).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Kolkata',
              })}{' '}
              IST ·{' '}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Weather data by Open-Meteo
              </a>
            </small>
          )}
        </div>
      </div>
      {!!weatherItems.length && weather?.kind && (
        <div className="flex flex-wrap gap-2">
          <button
            className="chip aria-pressed:border-brand"
            aria-pressed={!active}
            onClick={() => toggle(false)}
          >
            {meal}
          </button>
          <button
            className="chip aria-pressed:border-brand"
            aria-pressed={active}
            onClick={() => toggle(true)}
          >
            {{ hot: 'Cool down', cold: 'Warm up', rain: 'Rainy day favourites' }[weather.kind]}
          </button>
        </div>
      )}
      {!options.length && (
        <p>
          No matching dishes right now.{' '}
          <Link className="action" href="/restaurants">
            Explore restaurants
          </Link>
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {options.map((d) => (
          <Link
            key={d.id}
            href={
              '/restaurants/' +
              encodeURIComponent(d.restaurantId) +
              '#dish-' +
              encodeURIComponent(d.id)
            }
            className="panel flex min-w-0 flex-col gap-2 transition-colors hover:border-brand"
          >
            <div className="row gap-2 text-sm text-muted">
              <span>{d.restaurant}</span>
              <ArrowUpRight size={17} className="shrink-0 text-brand" />
            </div>
            <h3>{d.name}</h3>
            <p className="grow text-xs">
              {readable(d.dietType)} {d.isJainCompatible ? '· Jain' : ''} ·{' '}
              {d.allergens?.length ? 'Contains ' + d.allergens.join(', ') : 'No listed allergens'}
            </p>
            <div className="row flex-wrap gap-1 border-t border-line pt-3 text-sm">
              <strong>{money(d.pricePaise)}</strong>
              <Eta minutes={d.etaMin} />
              <Rating score={d.rating} />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
