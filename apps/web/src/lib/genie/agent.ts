import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type UserPublic, type mcp } from '@twiggy-genie/shared';
import { Catalog, constraints, matchLine, foodQuery, lacksFoodDetail } from './catalog';
import { Gateway } from './mcp';
import { gemini, followUp, planWithDeadline, type Plan, type Planner } from './model';
import {
  Fault,
  local,
  type Cart,
  type Turn,
  type Input,
  type Emit,
  type Language,
  type Trace,
  label,
} from './protocol';
import { answer, vault, type Approval } from './state';

export type Session = {
  user: UserPublic;
  token: string;
  api: URL;
  endpoint: URL;
  signal: AbortSignal;
};
const hash = (s: string) => createHash('sha256').update(s).digest('base64url');
const receipt = (o: z.output<typeof mcp.order>) => ({
  id: o.id,
  status: o.status,
  total: o.quote.totalPaise,
});
const orders = z.object({ items: z.array(z.object({ id: z.uuid(), status: z.string() })) });
const usual = z.object({
  usual: z.object({ orderId: z.uuid(), frequency: z.number().positive() }).nullable(),
});
async function lookup(session: Session, path: 'orders?limit=50' | 'orders/usual') {
  const r = await fetch(new URL('/api/v1/' + path, session.api), {
    headers: { Authorization: 'Bearer ' + session.token },
    redirect: 'error',
    cache: 'no-store',
    signal: session.signal,
  });
  if (!r.ok) throw new Fault('ORDER_LOOKUP');
  return r.json();
}
function question(lang: Language, missing: string) {
  switch (missing) {
    case 'city':
      return local(
        lang,
        'Which city should I use?',
        'किस शहर में डिलीवरी चाहिए?',
        'Delivery kis city mein chahiye?',
      );
    case 'quantity':
      return local(lang, 'How many would you like?', 'कितने चाहिए?', 'Kitne chahiye?');
    case 'line':
      return local(
        lang,
        'Which cart item do you mean?',
        'कार्ट में कौन सा आइटम?',
        'Cart mein kaunsa item?',
      );
    case 'choice':
      return local(
        lang,
        'Which option would you like?',
        'आपको कौन सा विकल्प चाहिए?',
        'Aapko kaunsa option chahiye?',
      );
    case 'order':
      return local(
        lang,
        'Which order number from your history?',
        'आपकी हिस्ट्री में कौन सा ऑर्डर नंबर?',
        'History mein kaunsa order number?',
      );
    default:
      return local(
        lang,
        'What would you like to eat?',
        'आप क्या खाना चाहेंगे?',
        'Kya khana chahenge?',
      );
  }
}
function manual(input: Input): Plan | undefined {
  const args = { language: input.language };
  switch (input.mode) {
    case 'review':
      return { name: 'preview_order', args };
    case 'quick':
      return { name: 'search_restaurants', args: { ...args, q: input.text } };
    case 'cart':
      return { name: 'view_cart', args };
    case 'track':
      return { name: 'track_order', args };
    case 'usual':
      return { name: 'add_to_cart', args: { ...args, action: 'reorder', preview: true } };
    case 'add':
      return { name: 'add_to_cart', args: { ...args, action: 'add', choice: input.choice } };
  }
}

// Planner injection is used by the integration suite to exercise real MCP calls without an LLM.
// Only the authenticated route can construct a Session. No caller supplies a plan or a tool name.
export async function runAgent(input: Input, session: Session, emit: Emit, plan: Planner = gemini) {
  const { user, signal } = session;
  const safe = vault(user.id);
  const memory = safe.read(input.context);
  if (input.mode === 'resume') {
    emit({ type: 'history', turns: memory.turns });
    return;
  }
  if (!input.text) throw new Fault('EMPTY_MESSAGE');
  const previous = memory.turns.at(-1);
  const picks =
    memory.turns
      .slice()
      .reverse()
      .find((t) => t.picks?.length)?.picks ?? [];
  const lastOrder = memory.turns
    .slice()
    .reverse()
    .find((t) => t.order)?.order;
  const text = input.text;
  const turn: Turn = { q: text, text: '', traces: [], language: input.language };
  const say = (a: string, b: string, c: string) => local(turn.language, a, b, c);
  const traces = new Map<number, Trace>();
  const gateway = new Gateway(session.token, session.endpoint, signal, (event) => {
    if (event.type === 'trace') traces.set(event.trace.id, event.trace);
    emit(event);
  });
  function done(message: string, approval?: Approval) {
    turn.text = message;
    turn.traces = [...traces.values()];
    const context = safe.save({ turns: [...memory.turns.slice(-11), turn], limits: memory.limits });
    emit({
      type: 'done',
      result: {
        turn,
        context,
        approval: approval ? safe.issue({ ...approval, thread: hash(context) }) : undefined,
      },
    });
  }
  const current = () => gateway.call('view_cart', {});
  const gate = (expires: number) => ({
    expires,
    profile: user.profileVersion,
    language: turn.language,
    thread: '',
  });
  async function review(catalog: Catalog, cart: Cart) {
    await catalog.checkCart(cart);
    const quote = await gateway.call('preview_order', {});
    if (quote.cart.cartVersion !== cart.cartVersion) throw new Fault('CART_VERSION_MISMATCH');
    if (memory.limits.budget != null && quote.cart.quote.totalPaise > memory.limits.budget)
      throw new Fault('BUDGET_EXCEEDED');
    const high = quote.requiresHighValueConfirmation || quote.cart.quote.totalPaise > 200000;
    if (high && !quote.highValueChallengeCode) throw new Fault('HIGH_VALUE_CONFIRMATION_REQUIRED');
    turn.cart = quote.cart;
    turn.preview = { expiresAt: quote.expiresAt, high, again: false };
    done(
      say(
        'Review this cart for your default address. Place the order?',
        'डिफ़ॉल्ट पते के लिए कार्ट जाँच लें। ऑर्डर करूँ?',
        'Default address ke liye cart check karein. Order kar doon?',
      ),
      {
        ...gate(Date.parse(quote.expiresAt)),
        kind: 'order',
        version: quote.cart.cartVersion,
        confirmationId: quote.confirmationId,
        challenge: quote.highValueChallengeCode,
        again: false,
        key: randomUUID(),
      },
    );
  }
  async function consent() {
    if (!input.approval || !input.context || !previous)
      return done(
        say(
          'There is no active approval. Review your cart first.',
          'पहले कार्ट की समीक्षा करें।',
          'Pehle cart review karein.',
        ),
      );
    const pending = safe.readApproval(input.approval);
    if (pending.thread !== hash(input.context)) throw new Fault('INVALID_CONTEXT');
    if (pending.profile !== user.profileVersion) throw new Fault('PROFILE_VERSION_MISMATCH');
    if (pending.expires <= Date.now()) throw new Fault('CONFIRMATION_EXPIRED');
    turn.language = pending.language;
    if (pending.kind === 'cancel') {
      const cancelled = await gateway.call('cancel_order', { orderId: pending.orderId });
      turn.order = receipt(cancelled);
      return done(say('Cancellation recorded.', 'ऑर्डर रद्द हो गया।', 'Order cancel ho gaya.'));
    }
    if (!previous.preview || !previous.cart) throw new Fault('INVALID_CONTEXT');
    const cart = await current();
    if (
      cart.cartVersion !== pending.version ||
      JSON.stringify(cart) !== JSON.stringify(previous.cart)
    )
      throw new Fault('CART_VERSION_MISMATCH');
    await new Catalog(gateway, memory.limits).checkCart(cart);
    if (pending.challenge && !pending.again) {
      turn.cart = cart;
      turn.preview = { ...previous.preview, again: true };
      return done(
        say(
          'This order exceeds ₹2,000. Approve this total a second time?',
          'यह ऑर्डर ₹2,000 से अधिक है। दोबारा पुष्टि करें?',
          'Total ₹2,000 se zyada hai. Dobara confirm karein?',
        ),
        { ...pending, again: true },
      );
    }
    const order = await gateway.call('place_order', {
      confirmationId: pending.confirmationId,
      idempotencyKey: pending.key,
      highValueChallengeCode: pending.challenge,
      paymentMethod: 'MOCK_UPI',
    });
    turn.order = receipt(order);
    done(
      say(
        'Order placed. Payment and delivery are simulated.',
        'ऑर्डर हो गया। भुगतान और डिलीवरी सिम्युलेटेड हैं।',
        'Order ho gaya. Payment aur delivery simulated hain.',
      ),
    );
  }
  try {
    const verdict = answer(text);
    // No automatically dispatched transcript can authorize checkout or cancellation.
    if (input.source === 'voice-auto' && (input.approval || verdict === 'yes' || input.mode !== 'chat'))
      throw new Fault('MANUAL_CONFIRMATION_REQUIRED');
    if (input.mode === 'chat' && verdict === 'yes') return await consent();
    if (input.mode === 'chat' && verdict === 'no')
      return done(
        say(
          'Stopped. Your cart is unchanged.',
          'रुक गया। कार्ट नहीं बदला।',
          'Theek hai, cart nahi badla.',
        ),
      );
    const cart = await current();
    const direct = manual(input);
    const action =
      direct ??
      (await planWithDeadline(plan, { text, lang: input.language, user, memory, cart }, signal));
    turn.language =
      input.language !== 'en'
        ? input.language
        : /[\u0900-\u097F]/u.test(text)
          ? 'hi'
          : /\b(pehla|dusra|mujhe|mein|daal|karo|chahiye|bina|kam|thoda|dikhao|kar do|waala|wali|mera|khana)\b/i.test(
                text,
              )
            ? 'hinglish'
            : action.args.language;
    const ask = (what: string) => done(question(turn.language, what));
    const none = () =>
      done(
        say(
          'No available dishes match these constraints. Try another dish or a new chat.',
          'इन शर्तों पर कोई डिश उपलब्ध नहीं है। दूसरी डिश या नई चैट आज़माएँ।',
          'Koi matching dish available nahi hai. Dusri dish ya nayi chat try karein.',
        ),
      );
    if (!direct && !memory.turns.length && lacksFoodDetail(text)) return ask('dish');
    if (action.name === 'clarify') return ask(action.args.missing);
    if (action.name === 'view_cart') {
      turn.cart = cart;
      return done(
        cart.items.length
          ? say('Your current cart.', 'आपका कार्ट।', 'Aapka cart.')
          : say('Your cart is empty.', 'कार्ट खाली है।', 'Cart khaali hai.'),
      );
    }
    if (action.name === 'track_order' || action.name === 'cancel_order') {
      const cancel = action.name === 'cancel_order';
      const history = orders.parse(await lookup(session, 'orders?limit=50')).items;
      const live = history.filter((o) => !['CANCELLED', 'DELIVERED'].includes(o.status));
      const code = text.match(/\b[a-f0-9]{8}\b/i)?.[0].toLowerCase();
      const order = code
        ? history.find((i) => i.id.startsWith(code))
        : (history.find((o) => o.id === lastOrder?.id) ??
          (live.length === 1 ? live[0] : !cancel && !live.length ? history[0] : undefined));
      if (!history.length)
        return done(say('No orders yet.', 'अभी कोई ऑर्डर नहीं है।', 'Abhi koi order nahi hai.'));
      if (!order) return ask('order');
      const info = await gateway.call('track_order', { orderId: order.id });
      turn.order = receipt(info);
      if (!cancel)
        return done(say('Latest order status.', 'ऑर्डर की स्थिति।', 'Order ka latest status.'));
      if (!['PLACED', 'ACCEPTED'].includes(info.status))
        throw new Fault('INVALID_ORDER_TRANSITION');
      turn.order.cancelPrompt = true;
      return done(say('Cancel this order?', 'यह ऑर्डर रद्द करूँ?', 'Ye order cancel kar doon?'), {
        ...gate(Date.now() + 60000),
        kind: 'cancel',
        orderId: info.id,
      });
    }
    memory.limits = constraints(
      memory.limits,
      text,
      action.name === 'preview_order' ? {} : action.args,
    );
    const catalog = new Catalog(gateway, memory.limits);
    if (action.name === 'preview_order') return await review(catalog, cart);
    async function present(options: Turn['picks']) {
      if (!options?.length) return none();
      turn.picks = options;
      const prompt =
        !direct && plan === gemini
          ? await followUp(
              turn.language,
              options.length,
              emit,
              AbortSignal.any([signal, AbortSignal.timeout(10000)]),
            )
          : '';
      done(prompt || question(turn.language, 'choice'));
    }
    const merchant =
      !direct &&
      text
        .match(
          /\b(?:order|get|choose|pick|recommend|menu)\s+from\s+([^,!?]{2,80})(?:[,!?]|$)/i,
        )?.[1]
        ?.trim();
    if (merchant) return await present(await catalog.find(undefined, undefined, merchant));
    if (action.name === 'search_restaurants' || action.name === 'get_menu') {
      const selected =
        action.name === 'get_menu' && action.args.choice
          ? picks[action.args.choice - 1]
          : undefined;
      return await present(
        await catalog.find(
          direct ? action.args.q : foodQuery(action.args.q, text),
          selected?.restaurantId,
        ),
      );
    }
    const args = action.args;
    if (args.action === 'reorder') {
      if (cart.items.length) throw new Fault('CART_RESTAURANT_CONFLICT');
      const saved = usual.parse(await lookup(session, 'orders/usual')).usual;
      if (!saved)
        return done(
          say(
            'No delivered orders yet. What would you like to try?',
            'अभी कोई डिलीवर किया गया ऑर्डर नहीं है। क्या खाना चाहेंगे?',
            'Abhi koi delivered order nahi hai. Kya try karenge?',
          ),
        );
      const past = await gateway.call('track_order', { orderId: saved.orderId });
      if (past.status !== 'DELIVERED') throw new Fault('ORDER_LOOKUP');
      const menu = await catalog.menu(past.restaurantId);
      let subtotal = 0;
      for (const i of past.items) {
        const item = menu.items.find((d) => d.id === i.menuItemId);
        if (!item || i.selectedCustomizations.length) throw new Fault('CONSTRAINT_CONFLICT');
        subtotal += item.pricePaise * i.quantity;
      }
      if (!catalog.within(menu, subtotal)) throw new Fault('BUDGET_EXCEEDED');
      turn.cart = await gateway.call('add_to_cart', { action: 'reorder', orderId: saved.orderId });
    } else if (args.action === 'add') {
      let option = args.choice
        ? picks[args.choice - 1]
        : !args.q && picks.length === 1
          ? picks[0]
          : undefined;
      if (!option && args.q) {
        const query = foodQuery(args.q, text);
        const options = await catalog.find(query, cart.restaurantId ?? undefined);
        if (!options.length) return none();
        if (!query) return await present(options);
        const exact = options.filter((i) => label(i.name).toLowerCase() === args.q!.toLowerCase());
        if (exact.length !== 1 && options.length > 1) return await present(options);
        option = exact[0] ?? options[0];
      }
      if (!option) return ask('choice');
      turn.cart = await catalog.edit(cart, option.restaurantId, option.id, args.quantity ?? 1);
    } else {
      const old = matchLine(cart, args.target, args.line);
      if (!old) return ask('line');
      if (args.action === 'remove')
        turn.cart = await gateway.call('add_to_cart', { action: 'remove', cartItemId: old.id });
      else if (args.action === 'update') {
        if (!args.quantity) return ask('quantity');
        const menu = await catalog.menu(cart.restaurantId!);
        if (!menu.items.some((d) => d.id === old.menuItemId))
          throw new Fault('CONSTRAINT_CONFLICT');
        if (
          !catalog.within(
            menu,
            cart.quote.subtotalPaise -
              old.lineTotalPaise +
              (old.unitPricePaise + old.customizationDeltaPaise) * args.quantity,
          )
        )
          throw new Fault('BUDGET_EXCEEDED');
        turn.cart = await gateway.call('add_to_cart', {
          action: 'update',
          cartItemId: old.id,
          quantity: args.quantity,
        });
      } else {
        if (!args.milder && !args.q && !args.choice) return ask('dish');
        let dish = args.milder
          ? await catalog.milder(cart, old)
          : args.choice
            ? picks[args.choice - 1]
            : undefined;
        if (!dish && args.q && !args.milder) {
          const options = await catalog.find(args.q, cart.restaurantId!);
          if (options.length > 1) return await present(options);
          dish = options[0];
        }
        if (!dish) return none();
        turn.cart = await catalog.edit(
          cart,
          cart.restaurantId!,
          dish.id,
          args.quantity ?? old.quantity,
          old,
        );
      }
    }
    if (args.preview) return await review(catalog, turn.cart);
    done(say('Cart updated.', 'कार्ट अपडेट हो गया।', 'Cart update ho gaya.'));
  } finally {
    await gateway.close();
  }
}
