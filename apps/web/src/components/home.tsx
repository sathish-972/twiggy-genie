'use client';
import {
  ArrowRight,
  ArrowLeft,
  Search,
  Sparkles,
  MapPin,
  Leaf,
  Timer,
  Flame,
  ChevronDown,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { cities, cuisines } from '@/lib/shop';
import { Button } from './ui/button';
import { Plate } from './common';
import { useShop } from './shell';
import { Places } from './catalog';
import {LocalPicks} from './picks';

export function Home() {
  const { user } = useShop();
  const router = useRouter();
  const [city, choose] = useState('Bengaluru');
  const [offset, shift] = useState(0);
  const carousel = useRef<HTMLDivElement>(null);
  const current = user?.city ?? city;
  const explore = (params: string) =>
    '/restaurants?' + params + (!user ? '&city=' + encodeURIComponent(city) : '');
  function roll(n: number) {
    const el = carousel.current!;
    if (el.scrollWidth > el.clientWidth) {
      const end = el.scrollWidth - el.clientWidth;
      el.scrollTo({
        left:
          n < 0 && el.scrollLeft <= 1
            ? end
            : n > 0 && el.scrollLeft >= end - 1
              ? 0
              : el.scrollLeft + n * el.clientWidth * 0.72,
        behavior: 'smooth',
      });
    } else shift((offset + n + cuisines.length) % cuisines.length);
  }
  return (
    <>
      <section className="hero">
        <div
          className="hero-photo"
          role="img"
          aria-label="A bowl of dum biryani with mint, lime and raita"
        />
        <div className="wrap relative">
          <div className="intro">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold">
              <MapPin size={18} className="text-brand" strokeWidth={2.5} />
              {user ? (
                <Link href="/profile" className="flex items-center gap-1">
                  Delivering in {current}
                  <ChevronDown size={16} />
                </Link>
              ) : (
                <label className="relative inline-flex items-center gap-1">
                  Delivering in {city}
                  <ChevronDown size={16} />
                  <select
                    className="absolute inset-0 w-full cursor-pointer opacity-0"
                    aria-label="Delivery city"
                    value={city}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {Object.keys(cities).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <h1>
              Good food,
              <br />
              <em>one wish away.</em>
            </h1>
            <p className="max-w-[430px] text-base text-muted sm:text-lg">
              {user ? 'Welcome back, ' + user.name.split(' ')[0] + '. ' : ''}Find your next favourite
              meal, matched to your taste, diet and budget.
            </p>
            <form
              className="hero-search"
              onSubmit={(e) => {
                e.preventDefault();
                router.push(
                  explore(
                    'q=' + encodeURIComponent(String(new FormData(e.currentTarget).get('q')).trim()),
                  ),
                );
              }}
            >
              <Search className="shrink-0 text-muted" size={21} />
              <input
                name="q"
                aria-label="Search for a dish or restaurant"
                placeholder="Search for a dish or restaurant"
                maxLength={200}
                className="w-0 grow text-sm sm:text-base"
              />
              <Button type="submit" aria-label="Search" className="px-4 sm:px-6">
                <span className="hidden sm:block">Search</span>
                <ArrowRight size={18} />
              </Button>
            </form>
            <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
              <Link className="chip" href={explore('diet=veg')}>
                <Leaf size={15} className="text-green-700" />
                Veg only
              </Link>
              <Link className="chip" href={explore('maxEtaMin=30')}>
                <Timer size={15} className="text-accent" />
                Under 30 min
              </Link>
              <Link className="chip" href={explore('minSpice=4')}>
                <Flame size={15} className="text-red-600" />
                Spicy
              </Link>
            </div>
          </div>
          <Link href="/genie" className="genie-tag">
            <span className="flex size-10 items-center justify-center rounded-full bg-brand text-white">
              <Sparkles size={21} fill="white" />
            </span>
            <span>
              <strong>Try Genie</strong>
              <small>Find a meal with MCP</small>
            </span>
            <ArrowRight size={17} />
          </Link>
        </div>
      </section>
      {user&&<LocalPicks key={user.city+'-'+user.profileVersion}/>}
      <section className="wrap py-9 sm:py-12">
        <div className="row mb-6">
          <h2>What are you craving?</h2>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous cuisines"
              onClick={() => roll(-1)}
            >
              <ArrowLeft size={18} />
            </Button>
            <Button variant="outline" size="icon" aria-label="Next cuisines" onClick={() => roll(1)}>
              <ArrowRight size={18} />
            </Button>
          </div>
        </div>
        <div className="cuisines" ref={carousel}>
          {[...cuisines.slice(offset), ...cuisines.slice(0, offset)].map((c) => (
            <Link href={explore('cuisine=' + encodeURIComponent(c))} key={c}>
              <Plate name={c} />
              {c}
            </Link>
          ))}
        </div>
      </section>
      <section className="wrap mb-14">
        {user ? (
          <>
            <div className="row mb-5">
              <h2>Top picks in {current}</h2>
              <Link className="action" href="/restaurants">
                See all <ArrowRight size={16} />
              </Link>
            </div>
            <Places query="limit=4&sortBy=rating_desc&openOnly=true" />
          </>
        ) : (
          <div className="panel row flex-wrap gap-5">
            <div>
              <h2>Made for your tastes</h2>
              <p className="muted mt-2">
                Sign in to see restaurants in {city} that match your preferences.
              </p>
            </div>
            <Button asChild>
              <Link href={'/register?city=' + current}>
                Get started <ArrowRight size={18} />
              </Link>
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
