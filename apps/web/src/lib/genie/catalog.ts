import {
  calculateOrderQuotePaise,
  checkAllergenSafety,
  isKnownAllergen,
  isDishCompatibleWithDietProfile,
  type PublicDietType,
} from '@twiggy-genie/shared';
import type { Gateway } from './mcp';
import type { Limits } from './state';
import { Fault, label, type Cart, type Dish, type Menu, type Pick } from './protocol';

type Criteria = {
  budget?: number;
  eta?: number;
  diet?: PublicDietType;
  avoid?: string[];
  minSpice?: number;
  maxSpice?: number;
};
const ranks: PublicDietType[] = ['nonveg', 'eggetarian', 'veg', 'jain'];
const narrow = (a?: number, b?: number) => (a == null ? b : b == null ? a : Math.min(a, b));
export function constraints(previous: Limits, text: string, fields: Criteria): Limits {
  // Model output may narrow a session. It cannot silently loosen earlier safety constraints.
  const digits = '०१२३४५६७८९';
  text = text.replace(/[०-९]/gu, (d) => String(digits.indexOf(d)));
  const diet = /\bjain\b|जैन/i.test(text)
    ? 'jain'
    : /(?<!non[- ]?)\b(vegetarian|veg)\b|शाकाहारी/i.test(text)
      ? 'veg'
      : fields.diet;
  const explicit = text.match(
    /(?:under|below|within|budget(?: of)?|up to|₹|अंदर|से कम)\s*₹?\s*([\d,]+)/i,
  );
  const time = text.match(/(\d+)\s*(?:min(?:ute)?s?\b|मिनट)/i);
  const money =
    explicit && !/^\s*(min|मिनट)/i.test(text.slice(explicit.index! + explicit[0].length))
      ? Number(explicit[1]!.replaceAll(',', '')) * 100
      : undefined;
  const avoid = Array.from(
    new Set([
      ...(previous.avoid ?? []),
      ...(fields.avoid ?? []).map((a) => a.toLowerCase().replace(/ /g, '_')),
    ]),
  );
  for (const a of ['peanut', 'egg', 'gluten', 'dairy', 'soy', 'shellfish', 'tree_nut']) {
    const token = a.replace('_', '[ _-]');
    if (
      new RegExp(
        '(no|avoid|without|allergic to|exclude) +' + token + 's?\\b|' + token + 's?[- ](free|nahi|mat)',
        'i',
      ).test(text)
    )
      avoid.push(a);
  }
  if (/मूंगफली|मूँगफली/.test(text) && /नहीं|बिना|एलर्जी/.test(text)) avoid.push('peanut');
  if (avoid.some((a) => !isKnownAllergen(a))) throw new Fault('ALLERGEN_DATA_UNVERIFIED');
  return {
    diet: ranks[
      Math.max(
        0,
        ranks.indexOf(previous.diet ?? 'nonveg'),
        ranks.indexOf(diet ?? 'nonveg'),
        ranks.indexOf(fields.diet ?? 'nonveg'),
      )
    ],
    budget: narrow(
      previous.budget,
      narrow(money, fields.budget == null ? undefined : Math.round(fields.budget * 100)),
    ),
    eta: narrow(previous.eta, narrow(time ? Number(time[1]) : undefined, fields.eta)),
    minSpice: fields.minSpice ?? previous.minSpice,
    maxSpice: fields.maxSpice ?? previous.maxSpice,
    avoid: [...new Set(avoid)],
  };
}
export function matchLine(cart: Cart, target?: string, line?: number) {
  const matches = cart.items.filter(
    (i) => !target || label(i.name).toLowerCase().includes(target.toLowerCase()),
  );
  if (target) return matches.length === 1 ? matches[0] : undefined;
  return line ? cart.items[line - 1] : cart.items.length === 1 ? cart.items[0] : undefined;
}
export class Catalog {
  constructor(
    private remote: Gateway,
    readonly limits: Limits,
  ) {}
  private criteria() {
    const l = this.limits;
    return {
      openOnly: true,
      sortBy: 'rating_desc' as const,
      diet: l.diet,
      excludeAllergens: l.avoid,
      maxEtaMin: l.eta,
      minSpice: l.minSpice,
      maxSpice: l.maxSpice,
      maxPricePaise: l.budget,
    };
  }
  async menu(restaurantId: string, q?: string) {
    const menu = await this.remote.call('get_menu', { ...this.criteria(), restaurantId, q, limit: 100 });
    if (!menu.restaurant?.isOpen) throw new Fault('RESTAURANT_CLOSED');
    return menu;
  }
  within(menu: Menu, subtotal: number) {
    return (
      this.limits.budget == null ||
      calculateOrderQuotePaise({
        subtotalPaise: subtotal,
        restaurantDeliveryFeePaise: menu.restaurant?.deliveryFeePaise,
      }).totalPaise <= this.limits.budget
    );
  }
  async find(q?: string, restaurantId?: string) {
    const ids = restaurantId
      ? [restaurantId]
      : (await this.remote.call('search_restaurants', { ...this.criteria(), q, limit: 3 })).items.map(
          (r) => r.id,
        );
    const options: Pick[] = [];
    for (const id of ids) {
      const menu = await this.menu(id, q);
      for (const item of menu.items
        .filter((i) => i.isOpen && this.within(menu, i.pricePaise))
        .slice(0, 4)) {
        const { customizations: _customizations, ...dish } = item;
        options.push({ ...dish, restaurant: menu.restaurant!.name });
      }
    }
    return options.sort((a, b) => b.rating - a.rating).slice(0, 5);
  }
  async checkCart(cart: Cart) {
    if (!cart.items.length || !cart.restaurantId) throw new Fault('EMPTY_CART');
    if (this.limits.budget != null && cart.quote.totalPaise > this.limits.budget)
      throw new Fault('BUDGET_EXCEEDED');
    const menu = await this.menu(cart.restaurantId);
    for (const line of cart.items) {
      if (!menu.items.some((i) => i.id === line.menuItemId)) throw new Fault('CONSTRAINT_CONFLICT');
      if (checkAllergenSafety(line, this.limits.avoid ?? []).status !== 'SAFE')
        throw new Fault('ALLERGEN_CONFLICT');
      if (this.limits.diet && !isDishCompatibleWithDietProfile(line, this.limits.diet))
        throw new Fault('DIETARY_CONFLICT');
    }
  }
  async edit(
    cart: Cart,
    restaurantId: string,
    itemId: string,
    quantity: number,
    old?: Cart['items'][number],
  ) {
    const menu = await this.menu(restaurantId);
    const item = menu.items.find((i) => i.id === itemId);
    if (!item?.isOpen) throw new Fault('ITEM_UNAVAILABLE');
    const subtotal = cart.quote.subtotalPaise - (old?.lineTotalPaise ?? 0) + item.pricePaise * quantity;
    if (!this.within(menu, subtotal)) throw new Fault('BUDGET_EXCEEDED');
    return this.remote.call(
      'add_to_cart',
      old
        ? { action: 'replace', cartItemId: old.id, menuItemId: itemId, quantity }
        : { action: 'add', menuItemId: itemId, quantity },
    );
  }
  async milder(cart: Cart, old: Cart['items'][number]): Promise<Dish | undefined> {
    const id = cart.restaurantId!;
    const full = await this.remote.call('get_menu', { restaurantId: id, limit: 100 });
    const original = full.items.find((i) => i.id === old.menuItemId);
    if (!original || !original.spice) return;
    this.limits.minSpice = undefined;
    const menu = await this.menu(id);
    return menu.items.find(
      (i) =>
        i.id !== old.menuItemId &&
        i.spice < original.spice &&
        this.within(menu, cart.quote.subtotalPaise - old.lineTotalPaise + i.pricePaise * old.quantity),
    );
  }
}
