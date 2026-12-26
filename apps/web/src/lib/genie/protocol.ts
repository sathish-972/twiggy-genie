import type { mcp, RequiredMcpToolName } from '@twiggy-genie/shared';
import { z } from 'zod';

export const language = z.enum(['en', 'hi', 'hinglish']);
export type Language = z.infer<typeof language>;
export const requestSchema = z.strictObject({
  text: z.string().trim().max(600).default(''),
  source: z.enum(['typed', 'voice', 'voice-auto', 'button']).default('typed'),
  mode: z
    .enum(['chat', 'quick', 'review', 'usual', 'cart', 'track', 'resume', 'add', 'watch'])
    .default('chat'),
  language: language.default('en'),
  context: z.string().max(95000).optional(),
  approval: z.string().max(4096).optional(),
  choice: z.number().int().min(1).max(5).optional(),
});
export type Input = z.infer<typeof requestSchema>;
export type Cart = z.infer<typeof mcp.cart>;
export type Menu = z.infer<typeof mcp.dishes>;
export type Dish = Menu['items'][number];
export type Pick = Omit<Dish, 'customizations'> & { restaurant: string };
export type Trace = {
  id: number;
  name: RequiredMcpToolName;
  ms?: number;
  info?: string;
  error?: string;
};
export type Turn = {
  q: string;
  text: string;
  traces: Trace[];
  language: Language;
  picks?: Pick[];
  cart?: Cart;
  preview?: { expiresAt: string; high: boolean; again: boolean };
  order?: { id: string; status: string; total: number; cancelPrompt?: boolean };
};
export type Result = { turn: Turn; context: string; approval?: string };
export type Event =
  | { type: 'trace'; trace: Trace }
  | { type: 'text'; delta: string }
  | { type: 'done'; result: Result }
  | { type: 'history'; turns: Turn[] }
  | { type: 'status'; id: string; status: string }
  | { type: 'error'; code: string };
export type Emit = (event: Event) => void;
export class Fault extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
export function label(name: string) {
  return name.replace(/^<untrusted_data source="catalog">\n/, '').replace(/\n<\/untrusted_data>$/, '');
}
export function local(lang: Language, en: string, hi: string, mix: string) {
  return lang === 'hi' ? hi : lang === 'hinglish' ? mix : en;
}
