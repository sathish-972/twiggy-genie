'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  Suspense,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Compass,
  House,
  MapPin,
  Menu,
  ReceiptText,
  ShoppingBag,
  Sparkles,
  UserRound,
  UsersRound,
} from 'lucide-react';
import type { CartResponse, UserPublic } from '@twiggy-genie/shared';
import { api, message, ShopError } from '@/lib/shop';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';
import { Loading, Logo, Problem } from './common';

type Shop = {
  user: UserPublic | null;
  identify: (profile: UserPublic | null) => void;
  cart?: CartResponse;
  cartError?: string;
  sync: () => Promise<void>;
  mutate: (path: string, method: string, body?: unknown) => Promise<CartResponse>;
  busy: boolean;
  count: number;
};
const ShopContext = createContext<Shop | null>(null);
let authChannel: BroadcastChannel | undefined;
export function useShop() {
  return useContext(ShopContext)!;
}
const nav = [
  ['/', 'Home', House],
  ['/restaurants', 'Explore', Compass],
  ['/genie', 'Genie', Sparkles],
  ['/orders', 'Orders', ReceiptText],
] as const;
function Header() {
  const { user, count } = useShop();
  const path = usePathname();
  const [open, toggle] = useState(false);
  const links = nav.map(([url, name, Icon]) => (
    <Link
      href={url}
      key={url}
      onClick={() => toggle(false)}
      aria-current={(url === '/' ? path === url : path.startsWith(url)) ? 'page' : undefined}
      className="nav-link"
    >
      <Icon size={18} />
      {name}
    </Link>
  ));
  return (
    <header className="border-b border-line/80 bg-cream">
      <div className="wrap row h-[76px] gap-3">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-2 lg:flex">
          {links}
          {user && (
            <Link
              className="nav-link hidden xl:inline-flex"
              href="/group"
              aria-current={path === '/group' ? 'page' : undefined}
            >
              <UsersRound size={18} />
              Group
            </Link>
          )}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          {user ? (
            <>
              <Link href="/profile" className="hidden items-center gap-1 text-sm font-bold sm:flex">
                <MapPin size={17} className="text-brand" />
                {user.city}
              </Link>
              <Button asChild variant="outline" size="icon" className="max-[360px]:hidden">
                <Link href="/profile" aria-label="My profile">
                  <UserRound size={20} />
                </Link>
              </Button>
              <Button asChild className="px-3.5">
                <Link href="/cart" aria-label={'Cart, ' + count + ' items'}>
                  <ShoppingBag size={19} />
                  {count}
                </Link>
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" className="hidden sm:flex">
                <Link href="/login">Log in</Link>
              </Button>
              <Button asChild className="px-4 sm:px-6">
                <Link href="/register">Sign up</Link>
              </Button>
            </>
          )}
          <button
            className="p-1 lg:hidden"
            aria-label="Open navigation"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
        </div>
      </div>
      {open && (
        <Modal title="Twiggy Genie" drawer close={() => toggle(false)}>
          <nav className="grid gap-3">
            {links}
            <Link className="nav-link" onClick={() => toggle(false)} href="/group">
              <UsersRound size={18} />
              Group order
            </Link>
            <Link
              className="nav-link"
              onClick={() => toggle(false)}
              href={user ? '/profile' : '/login'}
            >
              <UserRound size={18} />
              {user ? 'My profile' : 'Log in'}
            </Link>
          </nav>
        </Modal>
      )}
    </header>
  );
}
export function Shell({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, fail] = useState('');
  const [cart, setCart] = useState<CartResponse>();
  const [cartError, cartFail] = useState('');
  const [busy, setBusy] = useState(false);
  const tick = useRef(0);
  const writing = useRef(false);
  const path = usePathname();
  const router = useRouter();
  const guest = ['/', '/login', '/register', '/mcp-connect'].includes(path);
  const identify = useCallback((profile: UserPublic | null) => {
    tick.current++;
    setUser(profile);
    setReady(true);
    fail('');
    cartFail('');
    setCart(undefined);
  }, []);
  useEffect(() => {
    let active = true;
    const out = () => identify(null);
    window.addEventListener('signed-out', out);
    authChannel = new BroadcastChannel('twiggy-auth');
    authChannel.onmessage = () => window.location.reload();
    const generation = tick.current;
    api<UserPublic | { renew: true } | null>('auth/session')
      .then((u) => (u && 'renew' in u ? api<UserPublic>('auth/refresh', 'POST') : u))
      .then((u) => {
        if (active && tick.current === generation) identify(u);
      })
      .catch((e) => {
        if (active && tick.current === generation) {
          if (e instanceof ShopError && e.status === 401) identify(null);
          else fail(message(e));
        }
      });
    return () => {
      active = false;
      window.removeEventListener('signed-out', out);
      authChannel?.close();
      authChannel = undefined;
    };
  }, [identify]);
  useEffect(() => {
    if (path === '/group' && /^#join=[\w-]{43}$/.test(window.location.hash)) {
      sessionStorage.setItem('twiggy-join', window.location.hash.slice(6));
      window.history.replaceState(window.history.state, '', '/group');
    }
    if (!guest && ready && !user)
      router.replace('/login?next=' + encodeURIComponent(path + window.location.search));
  }, [guest, user, path, ready, router]);
  const sync = useCallback(async () => {
    if (!user || writing.current) return;
    const seq = ++tick.current;
    try {
      const value = await api<CartResponse>('cart');
      if (seq === tick.current) {
        setCart(value);
        cartFail('');
      }
    } catch (e) {
      if (seq === tick.current) {
        setCart(undefined);
        cartFail(message(e));
      }
    }
  }, [user]);
  useEffect(() => {
    if (!user) return;
    const refresh = () => {
      if (!document.hidden) void sync();
    };
    refresh();
    const timer = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [user, sync]);
  async function mutate(resource: string, method: string, body?: unknown) {
    if (writing.current) throw new ShopError('CONFLICT', 409);
    writing.current = true;
    setBusy(true);
    const seq = ++tick.current;
    try {
      const updated = await api<CartResponse>(resource, method, body);
      if (seq === tick.current) {
        setCart(updated);
        cartFail('');
      }
      return updated;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  return (
    <ShopContext.Provider value={{ user, identify, cart, cartError, sync, mutate, busy, count }}>
      <a className="sr-only focus:not-sr-only" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" key={user?.id ?? 'guest'}>
        {failed && (
          <div className="wrap pt-4">
            <Problem error={failed} retry={() => window.location.reload()} />
          </div>
        )}
        <Suspense
          fallback={
            <div className="wrap">
              <Loading />
            </div>
          }
        >
          {guest || user ? (
            children
          ) : !failed ? (
            <div className="wrap">
              <Loading />
            </div>
          ) : null}
        </Suspense>
      </main>
      {path !== '/genie' && (
        <footer className="wrap row flex-wrap gap-4 border-t border-line py-7 text-sm text-muted">
          <Logo />
          <Link href="/group">Group order</Link>
          <Link href="/mcp-connect">Connect MCP</Link>
          <span>Illustrative food images · Simulated delivery</span>
        </footer>
      )}
    </ShopContext.Provider>
  );
}
export function notifyAuth() {
  authChannel?.postMessage('changed');
}
