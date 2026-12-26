import type { DietType, CustomizationGroup } from '@twiggy-genie/shared';

export const cities: Record<string, string> = {
  Bengaluru: 'Karnataka',
  Mumbai: 'Maharashtra',
  Delhi: 'Delhi',
  Chennai: 'Tamil Nadu',
  Hyderabad: 'Telangana',
  Pune: 'Maharashtra',
};
export const cuisines = [
  'Biryani',
  'North Indian',
  'South Indian',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];
export const diets = { nonveg: 'All diets', veg: 'Vegetarian', jain: 'Jain', eggetarian: 'Eggetarian' };
export const allergens = ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'];
export type Place = {
  id: string;
  name: string;
  city: string;
  cuisines: string[];
  rating: number;
  pricePaise: number | null;
  etaMin: number | null;
  isOpen: boolean;
  openHours?: string;
  deliveryFeePaise: number;
  minOrderPaise: number;
};
export type Dish = {
  id: string;
  restaurantId: string;
  name: string;
  category: string;
  rating: number;
  pricePaise: number;
  etaMin: number | null;
  isOpen: boolean;
  dietType: DietType;
  allergens: string[];
  isJainCompatible: boolean;
  spice: number;
  customizations: CustomizationGroup[];
};
export type Results<T> = {
  items: T[];
  restaurant?: Place;
  total: number;
  offset: number;
  etaOrigin: 'city_center' | 'address';
};
export const money = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);
export const readable = (s: string) => s.replaceAll('_', ' ').toLowerCase();
export const problems: Record<string, string> = {
  BUDGET_EXCEEDED:
    'This total exceeds your budget, including tax and delivery. Try a smaller quantity or review your profile.',
  UNAUTHORIZED: 'Please check your sign-in details and try again.',
  VALIDATION_ERROR: 'Check the fields and try again.',
  CONFLICT: 'These details conflict with existing information. Please check them and try again.',
  NOT_FOUND: 'This is no longer available here.',
  RESTAURANT_CLOSED: 'This restaurant is closed. Please choose another.',
  CART_RESTAURANT_CONFLICT: 'Your cart is from another restaurant. Review it before switching.',
  ALLERGEN_CONFLICT: 'This item conflicts with your allergen settings.',
  ALLERGEN_DATA_UNVERIFIED: 'We could not verify the allergens for this item.',
  DIETARY_CONFLICT: 'This dish conflicts with your food preferences.',
  COUPON_INVALID: 'That coupon is invalid or expired.',
  ITEM_UNAVAILABLE: 'This item is currently unavailable.',
  MIN_ORDER_NOT_MET: 'Add more items to meet the restaurant minimum.',
  UNAVAILABLE: 'Could not reach the service. Please try again.',
  SEARCH_FAILED: 'Genie search is unavailable. You can still browse restaurants.',
  RATE_LIMITED: 'Too many requests. Please wait a moment before trying again.',
};
export class ShopError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(problems[code] ?? readable(code) + '. Please refresh and try again.');
  }
}
let refreshing: Promise<Response> | undefined;
// A logout invalidates outstanding reads even if the network returns their 401 late.
let sessionReads = new AbortController();
function renew() {
  refreshing ??= request('auth/refresh', 'POST').finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}
function request(path: string, method: string, body?: unknown, signal?: AbortSignal) {
  return fetch('/api/shop/' + path, {
    method,
    signal,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
}
export async function shopResponse(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const scope = sessionReads.signal;
  const logout = path === 'auth/logout';
  const signin = path === 'auth/login' || path === 'auth/register';
  const rotate = path === 'auth/refresh';
  if (logout) {
    sessionReads.abort();
    // Let an existing rotation finish so logout revokes the latest refresh cookie.
    await refreshing?.catch(() => undefined);
  } else if (!signin) scope.throwIfAborted();
  if (method === 'GET') signal = signal ? AbortSignal.any([scope, signal]) : scope;
  let res: Response;
  try {
    res = rotate ? (await renew()).clone() : await request(path, method, body, signal);
  } catch (error) {
    if (logout && scope === sessionReads.signal) sessionReads = new AbortController();
    throw error;
  }
  if ((logout && !res.ok) || (signin && res.ok)) {
    sessionReads.abort();
    sessionReads = new AbortController();
  }
  if (res.status === 401 && !signin && !logout && !rotate) {
    scope.throwIfAborted();
    signal?.throwIfAborted();
    const renewed = await renew();
    scope.throwIfAborted();
    signal?.throwIfAborted();
    if (renewed.ok) res = await request(path, method, body, signal);
    else if (renewed.status === 401) window.dispatchEvent(new Event('signed-out'));
    else throw new ShopError('UNAVAILABLE', renewed.status);
  }
  if (!res.ok) {
    const data = await res.json();
    throw new ShopError(data?.error?.code ?? 'UNAVAILABLE', res.status);
  }
  return res;
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return (await shopResponse(path, method, body, signal)).json();
}
export const message = (e: unknown) => (e instanceof ShopError ? e.message : problems.UNAVAILABLE!);
