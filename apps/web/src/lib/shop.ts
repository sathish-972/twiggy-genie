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
  let res = await request(path, method, body, signal);
  if (res.status === 401 && !['auth/login', 'auth/logout', 'auth/register'].includes(path)) {
    refreshing ??= request('auth/refresh', 'POST').finally(() => {
      refreshing = undefined;
    });
    const renewed = await refreshing;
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
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  return (await shopResponse(path, method, body)).json();
}
export const message = (e: unknown) => (e instanceof ShopError ? e.message : problems.UNAVAILABLE!);
