'use client';
import { useEffect, useRef, useState } from 'react';
import { message, problems, shopResponse } from '../shop';
import type { Event, Input, Language, Trace, Turn } from './protocol';
import { useVoice } from './voice';
import { answer } from './consent';

const errors: Record<string, string> = {
  MANUAL_CONFIRMATION_REQUIRED: 'Review the current preview and confirm explicitly.',
  MODEL_NOT_CONFIGURED:
    'Gemini is not configured. Quick searches and cart controls are still available.',
  MODEL_CONFIGURATION: 'Check the server’s Gemini key and model settings.',
  MODEL_LIMIT: 'Gemini is rate limited. Try again later or use the quick controls.',
  MODEL_FAILED: 'Gemini could not interpret this request. Try again or use the quick controls.',
  AMBIGUOUS: 'Which single change would you like to make first?',
  TIMEOUT: 'The request timed out. Review your cart and orders before retrying.',
  TOOL_FAILED: 'A commerce tool could not finish. Check your cart and order history before retrying.',
  CONSTRAINT_CONFLICT: 'That meal no longer fits your requirements. Try a fresh search.',
  INVALID_CONTEXT: 'This conversation can no longer be opened. Start a new chat.',
  NOT_FOUND: 'No matching record. For checkout, add a default address in your profile city.',
  EMPTY_CART: 'Your cart is empty. Add a dish before checkout.',
  CONFIRMATION_EXPIRED: 'Your approval expired. Review the latest cart again.',
  CART_VERSION_MISMATCH: 'Your cart changed. Please review the new quote.',
  PROFILE_VERSION_MISMATCH: 'Your preferences changed. Please request a fresh preview.',
  CONFIRMATION_INVALID: 'The quote is no longer current. Review your cart again.',
  INVALID_ORDER_TRANSITION: 'This order can no longer be cancelled.',
};
type Draft = { q: string; text: string; traces: Trace[] };
async function stream(body: Partial<Input>, receive: (event: Event) => void, signal?: AbortSignal) {
  const response = await shopResponse('genie', 'POST', body, signal);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '',
    finished = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line) continue;
        const event: Event = JSON.parse(line.replace(/^data: /, ''));
        receive(event);
        if (['history', 'error', 'done', 'status'].includes(event.type)) finished = true;
      }
    }
    if (!finished) throw new Error('Stream interrupted');
  } finally {
    reader.releaseLock();
  }
}
export function useGenie(userId: string, sync: () => Promise<void>) {
  const storage = 'twiggy-conversations-v1-' + userId;
  const [threads, store] = useState<string[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const [turns, change] = useState<Turn[]>([]);
  const [selected, select] = useState(0);
  const [draft, update] = useState<Draft>();
  const [error, fail] = useState('');
  const [q, type] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  const [spoken, fromMic] = useState(false);
  const [approval, authorize] = useState<string>();
  const [busy, wait] = useState(true);
  const [live, setLive] = useState<{ id: string; status: string; trace?: Trace }>();
  const watch = turns
    .slice()
    .reverse()
    .find((t) => t.order)?.order;
  const context = threads[selected];
  useEffect(() => {
    setLive(undefined);
    if (!context || !watch || ['DELIVERED', 'CANCELLED'].includes(watch.status)) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function connect() {
      let terminal = false,
        trace: Trace | undefined;
      try {
        await stream(
          { mode: 'watch', context },
          (e) => {
            if (ctrl.signal.aborted) return;
            if (e.type === 'trace') trace = e.trace;
            if (e.type === 'status') {
              setLive({ id: e.id, status: e.status, trace });
              terminal = ['CANCELLED', 'DELIVERED'].includes(e.status);
            }
            if (e.type === 'error') throw new Error();
          },
          ctrl.signal,
        );
      } catch {
        if (!ctrl.signal.aborted) setLive(undefined);
      }
      if (!terminal && !ctrl.signal.aborted) timer = setTimeout(connect, 12000);
    }
    void connect();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [context, watch]);
  const active = useRef(0);
  const sending = useRef(false);
  const voice = useVoice(language, (t, automatic) => {
    if (automatic && !approval && !q.trim() && answer(t) !== 'yes') {
      void send(t, 'chat', undefined, 'voice-auto');
      return;
    }
    type(t);
    fromMic(true);
  });
  function persist(list: string[]) {
    store(list);
    if (!list.length) setLabels([]);
    try {
      localStorage.setItem(storage, JSON.stringify(list));
    } catch {
      fail('This browser could not save your conversation.');
    }
  }
  async function jump(index: number, list = threads) {
    voice.stop();
    voice.clearError();
    const job = ++active.current;
    authorize(undefined);
    change([]);
    update(undefined);
    fail('');
    type('');
    fromMic(false);
    select(index);
    if (!list[index]) {
      wait(false);
      return;
    }
    wait(true);
    try {
      await stream({ mode: 'resume', context: list[index] }, (event) => {
        if (active.current !== job) return;
        if (event.type === 'history') {
          change(event.turns);
          setLabels((old) => {
            const titles = old.slice();
            titles[index] = event.turns[0]?.q ?? '';
            return titles;
          });
        }
        if (event.type === 'error') fail(errors.INVALID_CONTEXT!);
      });
    } catch (e) {
      if (job === active.current) fail(message(e));
    } finally {
      if (job === active.current) wait(false);
    }
  }
  useEffect(() => {
    let saved: string[] = [];
    try {
      const data: unknown = JSON.parse(localStorage.getItem(storage) ?? '[]');
      if (Array.isArray(data))
        saved = data.filter((t) => typeof t === 'string' && t.length <= 95000).slice(0, 6);
    } catch {
      fail('Saved conversations are unavailable.');
    }
    store(saved);
    void jump(0, saved);
    return () => {
      active.current++;
    };
  }, [storage]);
  async function send(
    text: string,
    mode: Input['mode'] = 'chat',
    choice?: number,
    source: Input['source'] = 'button',
  ) {
    if (busy || sending.current || voice.isListening() || !text.trim()) return;
    sending.current = true;
    voice.stop();
    voice.clearError();
    const job = ++active.current;
    const request = {
      text: text.trim(),
      mode,
      choice,
      source,
      language,
      context: threads[selected],
      approval: source === 'voice-auto' ? undefined : approval,
    };
    wait(true);
    type('');
    fromMic(false);
    fail('');
    authorize(undefined);
    let draft: Draft = { q: text, text: '', traces: [] };
    update(draft);
    try {
      await stream(request, (event) => {
        if (job !== active.current) return;
        if (event.type === 'trace') {
          draft = {
            ...draft,
            traces: [...draft.traces.filter((t) => t.id !== event.trace.id), event.trace],
          };
          if (event.trace.name === 'add_to_cart' && event.trace.ms != null) void sync();
        } else if (event.type === 'text') draft = { ...draft, text: draft.text + event.delta };
        else if (event.type === 'error') {
          fail(
            errors[event.code] ??
              problems[event.code] ??
              'Could not complete the request. Check your cart and orders.',
          );
          if (!draft.traces.length) type(text);
        } else if (event.type === 'done') {
          const { turn, approval, context } = event.result;
          authorize(approval);
          change([...turns, turn].slice(-12));
          setLabels([turns[0]?.q ?? turn.q, ...labels.filter((_, i) => i !== selected)].slice(0, 6));
          persist([context, ...threads.filter((_, i) => i !== selected)].slice(0, 6));
          select(0);
          update(undefined);
          voice.output.read(turn);
          return;
        }
        update(draft);
      });
    } catch (e) {
      if (job === active.current) fail(message(e));
    } finally {
      sending.current = false;
      if (job === active.current) {
        wait(false);
        void sync();
      }
    }
  }
  return {
    labels,
    live,
    q,
    spoken,
    edit: (s: string) => {
      if (voice.isListening()) voice.stop();
      voice.clearError();
      type(s);
      fromMic(false);
    },
    busy,
    error,
    voice,
    language,
    setLanguage: (value: Language) => {
      voice.stop();
      voice.clearError();
      setLanguage(value);
    },
    turns,
    draft,
    approval,
    send,
    threads,
    jump,
    selected,
    clear: () => {
      persist([]);
      void jump(0, []);
    },
    submit: () => send(q, 'chat', undefined, spoken ? 'voice' : 'typed'),
  };
}
