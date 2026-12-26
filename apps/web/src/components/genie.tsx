'use client';
import { useState, useEffect, useId, useRef } from 'react';
import {
  History,
  Mic,
  Volume2,
  VolumeX,
  Square,
  SlidersHorizontal,
  ShoppingBag,
  ArrowUp,
  Plus,
  ChevronRight,
  Compass,
  UsersRound,
  ReceiptText,
  Braces,
  Check,
  LoaderCircle,
  ShieldCheck,
  RotateCcw,
  Truck,
} from 'lucide-react';
import Link from 'next/link';
import { money, readable } from '@/lib/shop';
import { useGenie } from '@/lib/genie/client';
import { label, local, type Trace, type Turn, type Language } from '@/lib/genie/protocol';
import { useShop } from './shell';
import { Mark, Rating, Eta, Problem } from './common';
import { Bill, CartPanel } from './cart';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';

function Calls({ traces }: { traces: Trace[] }) {
  if (!traces.length) return null;
  const pending = traces.some((t) => t.ms == null && !t.error);
  return (
    <details className="group/tools text-sm text-muted">
      <summary className="flex min-h-9 w-fit max-w-full list-none items-center gap-2 rounded-lg font-medium hover:text-accent [&::-webkit-details-marker]:hidden">
        {pending ? (
          <LoaderCircle size={15} className="motion-safe:animate-spin" aria-label="Running" />
        ) : (
          <Braces size={15} aria-hidden="true" />
        )}
        View tool activity
        <span className="rounded-full bg-black/5 px-2 text-xs tabular-nums">{traces.length}</span>
        <ChevronRight
          size={15}
          aria-hidden="true"
          className="transition-transform group-open/tools:rotate-90"
        />
      </summary>
      <div className="mt-1 space-y-2 border-l-2 border-line pl-3">
        {traces.map((t) => (
          <TraceRow key={t.id} t={t} />
        ))}
      </div>
    </details>
  );
}
function TraceRow({ t }: { t: Trace }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="muted" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="break-words">
        {t.name} ·{' '}
        {t.ms == null ? (
          <LoaderCircle className="inline motion-safe:animate-spin" size={14} />
        ) : (
          <>
            {t.ms} ms {t.error ? '· failed' : <Check size={13} className="inline text-green-800" />}
          </>
        )}
      </summary>
      {open && (
        <p className="ml-6">
          {t.info || t.error || 'Waiting for MCP'} · Time includes network and tool execution.
        </p>
      )}
    </details>
  );
}
function ResponseAudio({ turn, g }: { turn: Turn; g: ReturnType<typeof useGenie> }) {
  const { output, listening } = g.voice;
  const playing = output.playing === turn;
  const disabled = !playing && (listening || output.muted || g.busy);
  const label = playing ? 'Stop playback' : 'Play response';
  const tooltipId = useId();
  const [tip, showTip] = useState(false);
  useEffect(() => {
    if (!tip) return;
    const hide = (event: KeyboardEvent) => {
      if (event.key === 'Escape') showTip(false);
    };
    document.addEventListener('keydown', hide);
    return () => document.removeEventListener('keydown', hide);
  }, [tip]);
  return (
    <span
      className="relative shrink-0"
      onPointerEnter={(e) => showTip(e.pointerType === 'mouse')}
      onPointerLeave={() => showTip(false)}
    >
      <Button
        type="button"
        size="icon"
        variant={playing ? 'default' : 'ghost'}
        className="size-10 sm:size-9"
        aria-label={label}
        aria-describedby={tip && !disabled ? tooltipId : undefined}
        disabled={disabled}
        onFocus={() => showTip(true)}
        onBlur={() => showTip(false)}
        onClick={() => {
          showTip(false);
          if (playing) output.stop();
          else output.play(turn);
        }}
      >
        {playing ? (
          <Square size={16} fill="currentColor" />
        ) : (
          <Volume2 size={18} className="text-accent" />
        )}
      </Button>
      {tip && !disabled && (
        <span
          role="tooltip"
          id={tooltipId}
          className="absolute top-full right-0 z-10 w-max rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-white shadow-sm"
        >
          {label}
        </span>
      )}
    </span>
  );
}
function ResponseCard({
  turn,
  active,
  g,
  complete,
}: {
  turn: Turn;
  active: boolean;
  g: ReturnType<typeof useGenie>;
  complete: boolean;
}) {
  const { cart } = useShop();
  const [now, time] = useState(Date.now);
  const p = turn.preview;
  useEffect(() => {
    if (p && active) {
      const id = setInterval(() => time(Date.now()), 1000);
      return () => clearInterval(id);
    }
  }, [p, active]);
  const stale = p && (Date.parse(p.expiresAt) <= now || cart?.cartVersion !== turn.cart?.cartVersion);
  const canApprove = active && g.approval && !stale;
  const language = turn.language;
  return (
    <div className="panel min-w-0 space-y-3 p-4 sm:p-5">
      {turn.text && (
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 pt-1.5 font-medium break-words whitespace-pre-wrap">{turn.text}</p>
          {complete && g.voice.output.available && <ResponseAudio turn={turn} g={g} />}
        </div>
      )}
      {turn.picks?.map((dish, index) => (
        <div key={dish.id} className="space-y-2 rounded-2xl border border-line bg-cream p-3 sm:px-4">
          <Link
            href={'/restaurants/' + encodeURIComponent(dish.restaurantId)}
            className="row items-start hover:text-accent"
          >
            <b className="min-w-0 break-words">
              {index + 1}. {label(dish.name)}
            </b>
            <b className="shrink-0">{money(dish.pricePaise)}</b>
          </Link>
          <p className="muted flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-words">{label(dish.restaurant)}</span>
            <Rating score={dish.rating} />
            <Eta minutes={dish.etaMin} />
          </p>
          <div className="row">
            <p className="text-xs text-muted capitalize">
              {readable(dish.dietType)} {dish.isJainCompatible && '· Jain'} · Spice {dish.spice}/5 ·{' '}
              {dish.allergens.length
                ? 'Contains ' + dish.allergens.map(readable).join(', ')
                : 'No listed allergens'}
            </p>
            {active && (
              <Button
                size="sm"
                variant="soft"
                aria-label={'Add option ' + (index + 1)}
                disabled={g.busy}
                onClick={() => g.send('Add option ' + (index + 1), 'add', index + 1)}
              >
                Add
              </Button>
            )}
          </div>
        </div>
      ))}
      {turn.cart && turn.cart.items.length > 0 && (
        <div className="space-y-3 rounded-2xl bg-cream p-4">
          <h3 className="flex items-center gap-2 text-base">
            <ShieldCheck className="text-accent" size={19} />
            {p ? 'Order preview' : 'Cart snapshot'}
          </h3>
          {turn.cart.items.map((item) => (
            <div className="row items-start text-sm" key={item.id}>
              <div>
                <b>
                  {item.quantity} × {label(item.name)}
                </b>
                <p className="muted capitalize">
                  {readable(item.dietType)} ·{' '}
                  {item.allergens?.map(readable).join(', ') || 'No listed allergens'}
                </p>
              </div>
              {money(item.lineTotalPaise)}
            </div>
          ))}
          <Bill q={turn.cart.quote} />
          {p && (
            <p className="muted">
              Default address · Simulated UPI ·{' '}
              {canApprove
                ? 'Expires ' + new Date(p.expiresAt).toLocaleTimeString('en-IN')
                : 'Inactive preview'}
            </p>
          )}
        </div>
      )}
      {turn.order && (
        <Link className="action" href={'/orders/' + turn.order.id}>
          #{turn.order.id.slice(0, 8)} · {readable(turn.order.status)} · {money(turn.order.total)}
          <ChevronRight size={14} />
        </Link>
      )}
      {canApprove && (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={g.busy || g.voice.listening}
            onClick={() => g.send(local(language, 'Yes', 'हाँ', 'Haan'))}
          >
            {turn.order?.cancelPrompt
              ? 'Yes, cancel order'
              : p?.again
                ? 'Approve ' + money(turn.cart!.quote.totalPaise)
                : p?.high
                  ? 'Yes, continue'
                  : local(language, 'Yes, place order', 'हाँ, ऑर्डर करें', 'Haan, order karo')}
          </Button>
          <Button variant="outline" disabled={g.busy} onClick={() => g.send('No')}>
            No
          </Button>
        </div>
      )}
      {active && turn.cart?.items.length && !canApprove ? (
        <Button variant="outline" disabled={g.busy} onClick={() => g.send('Review my cart', 'review')}>
          Review current cart
        </Button>
      ) : null}
      <Calls traces={turn.traces} />
    </div>
  );
}
function VoiceBar({ g }: { g: ReturnType<typeof useGenie> }) {
  const [settings, open] = useState(false);
  const { voice, busy, approval, spoken } = g;
  const { output, listening } = voice;
  const matching = output.voices.filter((v) =>
    v.lang.toLowerCase().split(/[-_]/)[0] === output.locale.split('-')[0],
  );
  const status = listening ? 'Listening…' : output.speaking ? 'Speaking…' :
    output.playing ? 'Starting audio…' : busy ? 'Processing…' : '';
  const mode = 'inline-flex min-h-9 items-center justify-center gap-1 rounded-full border border-line px-2 text-xs font-semibold disabled:opacity-50';
  const toggle = mode + ' bg-white aria-pressed:border-orange-400 aria-pressed:bg-orange-50 aria-pressed:text-accent';
  return (
    <div className="shrink-0 space-y-1">
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <button type="button" className={toggle} aria-pressed={output.automatic}
          disabled={!output.available} onClick={output.toggleAuto}>
          {output.automatic && <Check size={13} />}Auto-speak
        </button>
        <button type="button" className={toggle} aria-pressed={voice.handsFree}
          disabled={!voice.supported} onClick={voice.toggleHandsFree}>
          {voice.handsFree && <Check size={13} />}Hands-free
        </button>
        <button type="button" className={mode} disabled={!output.available} onClick={output.toggleMute}>
          {output.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          {output.muted ? 'Unmute' : 'Mute'}
        </button>
        <button type="button" className={mode} onClick={() => open(true)}
          aria-label="Voice settings" title="Voice settings">
          <SlidersHorizontal size={16} />
        </button>
      </div>
      <div className="text-center text-xs leading-4 text-muted" role="status" aria-live="polite">
        {status ? <span className="font-semibold text-accent">{status} </span> : null}
        {output.muted && 'Muted. '}
        {!voice.supported && 'Voice input unavailable in this browser. '}
        {!output.available && 'Voice output unavailable in this browser. '}
        {!status && (spoken || approval
          ? 'Review and press Send or confirm on screen.'
          : voice.handsFree ? 'Tap the mic once per request. Final speech sends automatically. Approvals stay manual.'
          : 'Review transcripts before sending.')}
      </div>
      {settings && (
        <Modal title="Voice settings" close={() => open(false)}>
          <div className="space-y-4 text-sm">
            <p>Tap the mic once for each request. Hands-free sends only after speech ends.
              Checkout and cancellation still need your explicit approval.</p>
            {output.available && (
              <>
                <label className="field">
                  Playback voice · {output.locale}
                  <select className="control" value={output.preferred ?? ''}
                    onChange={(e) => output.selectVoice(e.target.value)}>
                    <option value="">Automatic{output.voice && !output.preferred ? ' · ' + output.voice.name : ''}</option>
                    {matching.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} · {v.lang}</option>)}
                  </select>
                </label>
                {!matching.length && <p className="muted">No matching voice listed. Check the speech languages installed on your device.</p>}
                <label className="field">
                  Playback volume · {Math.round(output.volume * 100)}%
                  <input type="range" min="5" max="100" step="5" value={Math.round(output.volume * 100)}
                    onChange={(e) => output.changeVolume(Number(e.target.value) / 100)} />
                </label>
                <div className="flex items-center gap-2">
                  <Button disabled={busy || listening || output.muted}
                    onClick={() => output.playing ? output.stop() : output.play('sample')}>
                    {output.playing ? 'Stop playback' : 'Test voice'}
                  </Button>
                  <Button variant="outline" onClick={output.toggleMute}>
                    {output.muted ? 'Unmute' : 'Mute'}
                  </Button>
                </div>
                <Problem error={output.error} />
                <p className="muted">If audio is silent, check the tab’s sound permission, your output device and the browser volume in your system mixer.</p>
              </>
            )}
            <p className="muted">Speech may use your browser’s online services. Messages may go to Gemini. Payments are simulated.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
export function Genie() {
  const { count, user, sync } = useShop();
  const g = useGenie(user!.id, sync);
  const [drawer, show] = useState<'history' | 'cart'>();
  const messages = useRef<HTMLDivElement>(null);
  const { voice, turns, draft, busy, language } = g;
  const { output } = voice;
  useEffect(() => {
    const list = messages.current;
    if (!list || (!draft && !turns.length)) return;
    // A full set of recommendations can be taller than the chat viewport.
    const newest = list.lastElementChild;
    list.scrollTop =
      !draft && turns.at(-1)?.picks?.length && newest instanceof HTMLElement
        ? newest.offsetTop
        : list.scrollHeight;
  }, [turns, draft]);
  function jump(index: number) {
    void g.jump(index);
    show(undefined);
  }
  const history = (
    <div className="flex min-w-0 flex-col gap-4">
      <Button variant="dark" disabled={busy} onClick={() => jump(g.threads.length)}>
        <Plus size={16} />
        New chat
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
      <h3 className="border-t border-line pt-5 text-base">Recent chats</h3>
      <p className="muted">Saved privately in this browser.</p>
      {g.threads.map((_, i) => (
        <button
          key={i}
          disabled={busy}
          className="truncate rounded-xl p-2 text-left text-sm hover:bg-orange-50 aria-current:bg-orange-100"
          aria-current={g.selected === i}
          onClick={() => jump(i)}
        >
          {g.selected === i
            ? turns[0]?.q || 'Current chat'
            : g.labels[i] || 'Chat ' + (g.threads.length - i)}
        </button>
      ))}
      {!!g.threads.length && (
        <button
          className="action"
          disabled={busy}
          onClick={() => {
            if (confirm('Forget all Genie chats on this browser?')) g.clear();
          }}
        >
          Clear history
        </button>
      )}
      <Link href="/mcp-connect" className="action">
        Connect MCP
      </Link>
    </div>
  );
  const panel = (
    <CartPanel
      genie={() => {
        show(undefined);
        void g.send('Review my cart', 'review');
      }}
    />
  );
  return (
    <div className="mx-auto grid h-[calc(100dvh-77px)] max-w-[1600px] grid-rows-[minmax(0,1fr)] md:grid-cols-[210px_minmax(0,1fr)] xl:grid-cols-[245px_minmax(0,1fr)_365px]">
      <aside className="hidden overflow-auto border-r border-line bg-white p-5 md:block">
        {history}
      </aside>
      <section className="flex min-h-0 min-w-0 flex-col gap-3 p-3 sm:p-6">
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
            Genie{' '}
            <span className="hidden text-sm tracking-normal text-muted sm:inline">· {user?.city}</span>
          </h1>
          <select
            aria-label="Conversation language"
            className="ml-auto max-w-26 rounded-full border border-line bg-white p-2 text-sm"
            value={language}
            onChange={(e) => g.setLanguage(e.target.value as Language)}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
            <option value="hinglish">Hinglish</option>
          </select>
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
        {g.live && (
          <div className="rounded-xl bg-green-50 px-4 py-2 text-sm text-green-900">
            <Link href={'/orders/' + g.live.id} className="font-bold capitalize" role="status">
              Live · #{g.live.id.slice(0, 8)} · {readable(g.live.status)}
            </Link>
            {g.live.trace && <Calls traces={[g.live.trace]} />}
          </div>
        )}
        <div ref={messages} className="relative flex grow flex-col gap-4 overflow-auto" aria-live="polite">
          {!turns.length && !draft && !busy && (
            <div className="m-auto flex max-w-lg flex-col items-center gap-5 py-4 text-center">
              <Mark />
              <h2 className="text-3xl sm:text-4xl">
                {local(language, 'What sounds good?', 'क्या खाना चाहेंगे?', 'Kya khana hai?')}
              </h2>
              <p className="muted">
                Tell me what you’re craving, how much you want to spend and when you need it. I’ll check
                live menus in {user?.city}.
              </p>
              <button
                className="chip"
                onClick={() =>
                  g.edit(
                    local(
                      language,
                      'Something vegetarian under ₹400 in 40 minutes',
                      '४० मिनट में ₹४०० से कम में शाकाहारी खाना',
                      '40 minute mein ₹400 ke andar kuch veg',
                    ),
                  )
                }
              >
                Veg · ₹400 · 40 min
                <ChevronRight size={14} />
              </button>
              <div className="flex flex-wrap justify-center gap-2">
                {['Paneer', 'Dosa', 'Chinese', 'Desserts'].map((s) => (
                  <button className="chip" key={s} disabled={busy} onClick={() => g.send(s, 'quick')}>
                    {s}
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {(draft ? [...turns, { ...draft, language }] : turns).map((t, i) => (
            <div key={i + ':' + t.q} className="space-y-3">
              <p className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-sm bg-ink px-5 py-3 break-words text-white">
                {t.q}
              </p>
              <ResponseCard turn={t} complete={i < turns.length} active={i === turns.length - 1 && !draft} g={g} />
            </div>
          ))}

        </div>
        <Problem error={voice.error || output.error || g.error} />
        <div className="grid shrink-0 grid-cols-3 gap-1 pb-1 max-sm:[&>button]:gap-1 max-sm:[&>button]:px-1 max-sm:[&>button]:text-xs max-[360px]:[&_svg]:hidden sm:flex sm:gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => g.send('Order my usual', 'usual')}
          >
            <RotateCcw size={14} />
            My usual
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => g.send('Track my order', 'track')}
          >
            <Truck size={15} />
            Track order
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => g.send('View cart', 'cart')}
          >
            <ShoppingBag size={15} />
            View cart
          </Button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void g.submit();
          }}
          className="panel flex shrink-0 items-center gap-1 p-2 sm:gap-2 sm:p-3"
        >
          <Button
            type="button"
            disabled={busy || !voice.supported || output.micBlocked}
            aria-label={voice.listening ? 'Stop listening' : 'Voice input'}
            title={voice.listening ? 'Stop listening' : 'Voice input'}
            aria-pressed={voice.listening}
            onClick={voice.toggle}
            variant={voice.listening ? 'default' : 'ghost'}
            size="icon"
          >
            {voice.listening ? <Square size={18} /> : <Mic size={18} />}
          </Button>
          <input
            aria-label="Message Genie"
            value={g.q}
            disabled={busy}
            onChange={(e) => g.edit(e.target.value)}
            className="min-w-0 grow"
            placeholder={
              voice.listening
                ? 'Listening…'
                : local(language, 'Ask Genie…', 'जिनी से पूछें…', 'Genie se poochho…')
            }
            maxLength={600}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={!output.playing && (!output.available || output.muted || voice.listening || busy)}
            aria-label={output.playing ? 'Stop voice output' : 'Voice output'}
            title={output.playing ? 'Stop playback' : turns.length ? 'Play latest reply' : 'Test voice'}
            onClick={() => output.playing ? output.stop() : output.play(turns.at(-1) ?? 'sample')}
          >
            {output.playing ? <Square size={18} /> : output.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </Button>
          <Button
            aria-label="Send message"
            size="icon"
            disabled={busy || voice.listening || !g.q.trim()}
          >
            <ArrowUp size={22} />
          </Button>
        </form>
        <VoiceBar g={g} />
      </section>
      <aside className="hidden overflow-auto border-l border-line p-4 xl:block">
        {!drawer && panel}
      </aside>
      {drawer && (
        <Modal
          title={drawer === 'history' ? 'Chat history' : 'Live cart'}
          drawer
          close={() => show(undefined)}
        >
          {drawer === 'history' ? history : panel}
        </Modal>
      )}
    </div>
  );
}
