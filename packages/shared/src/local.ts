export const cityCenters: Record<string, [string, string, number, number]> = {
  Bengaluru: ['Karnataka', '560001', 12.9716, 77.5946],
  Mumbai: ['Maharashtra', '400001', 18.9388, 72.8354],
  Delhi: ['Delhi', '110001', 28.6315, 77.2167],
  Hyderabad: ['Telangana', '500001', 17.385, 78.4867],
  Pune: ['Maharashtra', '411001', 18.5204, 73.8567],
  Chennai: ['Tamil Nadu', '600001', 13.0827, 80.2707],
};
export function mealTime(date: Date) {
  const hour = Number(
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hourCycle: 'h23',
      hour: '2-digit',
    }).format(date),
  );
  if (hour < 5 || hour >= 23) return 'Late night';
  if (hour < 11) return 'Breakfast';
  if (hour < 16) return 'Lunch';
  if (hour < 19) return 'Evening snacks';
  return 'Dinner';
}
export type Meal = ReturnType<typeof mealTime>;
export type WeatherKind = 'hot' | 'cold' | 'rain';
const hints: Record<Meal | WeatherKind, RegExp> = {
  Breakfast: /dosa|upma|idli|vada|poha|paratha|fruit|sprouts/i,
  Lunch: /biryani|bowl|rice|thali|khichdi|dal|salad/i,
  'Evening snacks': /chaat|puri|roll|dabeli|vada|pav|tikka|brownie|momos/i,
  Dinner: /curry|dal|biryani|noodles|butter|chicken|paneer|fish/i,
  'Late night': /roll|noodles|dosa|bowl|khichdi|idli|pizza|burger/i,
  hot: /salad|fruit|lemon rice|rasmalai|curd|custard|sprouts|pani puri/i,
  cold: /khichdi|dal|sambar|curry|biryani|noodles|soup/i,
  rain: /vada|bhaji|manchurian|chilli|noodles|roll|sambar|samosa/i,
};
export type LocalDish = {
  id: string;
  restaurantId: string;
  restaurant: string;
  name: string;
  pricePaise: number;
  etaMin: number | null;
  rating: number;
  dietType: string;
  allergens: string[] | null;
  isJainCompatible: boolean;
};
export function picksFor(items: LocalDish[], meal: Meal, kind?: WeatherKind) {
  const score = (item: LocalDish) => Number(hints[meal].test(item.name)) * 10 + item.rating;
  const sorted = items
    .filter((i) => hints[kind ?? meal].test(i.name))
    .sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  return sorted
    .filter((i) => {
      const key = i.name.split(' (')[0]!.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 4);
}
export type Picks = {
  meal: Meal;
  city: string;
  items: LocalDish[];
  weather: null | { time: number; temperature: number; condition: string; kind?: WeatherKind };
  weatherItems: LocalDish[];
};
