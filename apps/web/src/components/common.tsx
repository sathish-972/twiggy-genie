'use client';
import { useState, useEffect, useCallback } from 'react';
import { api, message, cuisines } from '@/lib/shop';
import { Button } from './ui/button';
import { Star, Clock3 } from 'lucide-react';
import Link from 'next/link';

export function useResource<T>(path: string, interval = 0) {
  const [state, set] = useState<{ path: string; data?: T; error?: string }>({ path: '' });
  const [key, change] = useState(0);
  const reload = useCallback(() => change((n) => n + 1), []);
  useEffect(() => {
    if (!path) return;
    let active = true;
    const reads = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const data = await api<T>(path, 'GET', undefined, reads.signal);
        if (active) set({ path, data });
      } catch (e) {
        if (active) set({ path, error: message(e) });
      }
      if (active && interval) timer = setTimeout(load, interval);
    }
    void load();
    return () => {
      active = false;
      reads.abort();
      clearTimeout(timer);
    };
  }, [key, path, interval]);
  return {
    reload,
    data: state.path === path ? state.data : undefined,
    error: state.path === path ? state.error : undefined,
  };
}
export function Loading() {
  return (
    <div role="status" className="space-y-4 py-5 motion-safe:animate-pulse">
      <span className="sr-only">Loading</span>
      <div className="h-8 w-1/3 rounded-xl bg-stone-200" />
      <div className="h-28 rounded-3xl bg-stone-200/70" />
      <div className="h-28 rounded-3xl bg-stone-200/70" />
    </div>
  );
}
export function Problem({ error, retry }: { error?: string; retry?: () => void }) {
  return error ? (
    <div role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-900">
      {error}{' '}
      {retry && (
        <button className="underline" onClick={retry}>
          Retry
        </button>
      )}
    </div>
  ) : null;
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="panel flex flex-col items-center gap-4 py-10 text-center text-muted">{children}</div>
  );
}
export function Plate({ name }: { name: string }) {
  const index = cuisines.indexOf(name);
  return index < 0 ? null : (
    <div
      aria-hidden="true"
      className="plate"
      style={{ backgroundPosition: ((index % 4) * 100) / 3 + '% ' + Math.floor(index / 4) * 100 + '%' }}
    />
  );
}
export function Rating({ score }: { score: number }) {
  return (
    <span className="rating" aria-label={score + ' out of 5'}>
      <Star size={13} fill="currentColor" />
      {score.toFixed(1)}
    </span>
  );
}
export function Eta({ minutes }: { minutes: number | null }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Clock3 size={15} />
      {minutes == null ? 'ETA unavailable' : minutes + ' min'}
    </span>
  );
}
export function Browse() {
  return (
    <Button asChild>
      <Link href="/restaurants">Browse restaurants</Link>
    </Button>
  );
}
export function Mark() {
  return (
    <svg width="46" height="46" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path
        fill="#ff5c13"
        d="M3 23a2 2 0 0 1 2-2h37a2 2 0 0 1 2 2c-1 10-7 16-16 18l-1 3H17l-1-4A21 21 0 0 1 3 23Z"
      />
      <path stroke="white" d="M15 28c0 7 13 10 16 0" strokeWidth="2.6" strokeLinecap="round" />
      <path
        fill="#ff5c13"
        d="M22 0q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10ZM37 6q1 5 6 6-5 1-6 6-1-5-6-6 5-1 6-6ZM8 10q.5 3 4 4-3 .5-4 4-.5-3-4-4 3.5-.5 4-4Z"
      />
    </svg>
  );
}
export function Logo() {
  return (
    <Link
      href="/"
      className="flex items-center gap-1.5 whitespace-nowrap text-[25px] font-black tracking-[-.065em] max-[741px]:text-xl max-[360px]:text-base"
    >
      <Mark />
      <span>
        Twiggy <span className="text-brand">Genie</span>
      </span>
    </Link>
  );
}
