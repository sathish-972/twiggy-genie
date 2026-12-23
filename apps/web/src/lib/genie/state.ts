import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { Fault, type Language, type Turn } from './protocol';
import type { PublicDietType } from '@twiggy-genie/shared';

export type Limits = {
  budget?: number;
  eta?: number;
  diet?: PublicDietType;
  avoid?: string[];
  maxSpice?: number;
  minSpice?: number;
};
export type Memory = { turns: Turn[]; limits: Limits };
type Base = { profile: number; expires: number; language: Language; thread: string };
export type Approval = Base &
  (
    | {
        kind: 'order';
        version: number;
        confirmationId: string;
        challenge?: string;
        again: boolean;
        key: string;
      }
    | { kind: 'cancel'; orderId: string }
  );

// Encrypted accounts are portable across instances using the same server secret.
// Without a configured secret the non-LLM local demo can only resume in this process.
const ephemeral = randomBytes(32);
export function vault(
  userId: string,
  secret = process.env.GENIE_STATE_SECRET || process.env.GOOGLE_GENERATIVE_AI_API_KEY,
) {
  const key = Buffer.from(hkdfSync('sha256', secret || ephemeral, 'twiggy-genie-v1', userId, 32));
  function seal(purpose: 'history' | 'approval', value: Memory | Approval) {
    const iv = randomBytes(12);
    const aes = createCipheriv('aes-256-gcm', key, iv);
    aes.setAAD(Buffer.from(purpose));
    const body = Buffer.concat([aes.update(JSON.stringify(value), 'utf8'), aes.final()]);
    return Buffer.concat([iv, aes.getAuthTag(), body]).toString('base64url');
  }
  function open<T>(purpose: 'history' | 'approval', text: string): T {
    try {
      const bytes = Buffer.from(text, 'base64url');
      const aes = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      aes.setAAD(Buffer.from(purpose));
      aes.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([aes.update(bytes.subarray(28)), aes.final()]).toString()) as T;
    } catch {
      throw new Fault('INVALID_CONTEXT');
    }
  }
  return {
    save(memory: Memory) {
      let token = seal('history', memory);
      while (token.length > 95000 && memory.turns.length > 1) {
        memory.turns.shift();
        token = seal('history', memory);
      }
      if (token.length > 95000) throw new Fault('CONTEXT_LIMIT');
      return token;
    },
    read: (text?: string): Memory => (text ? open('history', text) : { turns: [], limits: {} }),
    issue: (approval: Approval) => seal('approval', approval),
    readApproval: (token: string) => open<Approval>('approval', token),
  };
}
export function answer(text: string) {
  const value = text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[.!।]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    /^(yes|yes please|yes place (the )?order|confirm|place my order|haan|han|haan ji|haan karo|haan kar do|haan order karo|hã|हाँ|हां|जी हाँ|जी हां|हाँ कर दो|हां कर दो|हाँ ऑर्डर करो|पुष्टि करें)$/u.test(
      value,
    )
  )
    return 'yes';
  if (/^(no|no thanks|stop|never mind|nahi|nahin|mat karo|नहीं|नही|मत करो)$/u.test(value)) return 'no';
  return 'other';
}
