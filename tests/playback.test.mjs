import { expect, test } from 'vitest';
import {
  chooseVoice,
  playbackError,
  speechChunks,
  speechLocale,
  speechText,
} from '../apps/web/src/lib/genie/playback.ts';

const voices = [
  { lang: 'en-US', voiceURI: 'US', localService: true, default: true },
  { lang: 'en-IN', voiceURI: 'English', localService: true },
  { lang: 'hi_IN', voiceURI: 'Hindi', localService: true },
];
test('selects the matching voice, respecting an explicit selection and language boundaries', () => {
  expect(chooseVoice(voices, 'en-IN')?.voiceURI).toBe('English');
  expect(chooseVoice(voices, 'en-IN', 'US')?.voiceURI).toBe('US');
  expect(chooseVoice(voices, 'hi-IN', 'US')?.voiceURI).toBe('Hindi');
  expect(chooseVoice(voices.slice(0, 1), 'hi-IN')).toBeUndefined();
  expect(chooseVoice([], 'en-IN')).toBeUndefined();
  expect(speechLocale('hinglish', 'Khana ready hai')).toBe('en-IN');
  expect(speechLocale('hinglish', 'खाना ready hai')).toBe('hi-IN');
  expect(speechLocale('hi', 'Menu')).toBe('hi-IN');
});
test('speech uses response content, prices and total without including user text or traces', () => {
  const text = speechText({
    language: 'en', text: 'Review this cart.', q: 'secret',
    traces: [{ info: 'secret' }],
    cart: { items: [{ name: 'Dosa', quantity: 2 }], quote: { totalPaise: 35455 } },
  });
  expect(text).toContain('2 Dosa');
  expect(text).toContain('354.55 rupees');
  expect(text).not.toContain('secret');
  const parts = speechChunks((text + ' ').repeat(10));
  expect(parts.every((s) => s.length <= 160 && s.length > 0)).toBe(true);
  expect(parts.join(' ')).toBe((text + ' ').repeat(10).trim());
  expect(playbackError('not-allowed')).toContain('press Play');
  expect(playbackError('voice-unavailable')).toContain('Voice settings');
});
