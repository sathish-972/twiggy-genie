import { label, local, type Language, type Turn } from './protocol';

// Prefer a local voice in the requested language. Romanized Hinglish is usually
// clearer with Indian English, while Devanagari needs a Hindi voice.
export function speechLocale(language: Language, text: string) {
  return language === 'hi' || (language === 'hinglish' && /[\u0900-\u097f]/u.test(text))
    ? 'hi-IN'
    : 'en-IN';
}

export function chooseVoice(voices: SpeechSynthesisVoice[], locale: string, preferred?: string) {
  const target = locale.toLowerCase();
  const matches = voices.filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === target.split('-')[0]);
  const rank = (v: SpeechSynthesisVoice) =>
    (v.lang.toLowerCase().replace('_', '-') === target ? 4 : 0) +
    (v.localService ? 2 : 0) + (v.default ? 1 : 0);
  return matches.find((v) => v.voiceURI === preferred) ?? matches.sort((a, b) => rank(b) - rank(a))[0];
}

export function speechText(turn: Turn) {
  const price = (paise: number) =>
    (paise / 100).toFixed(paise % 100 ? 2 : 0) + (turn.language === 'hi' ? ' रुपये' : ' rupees');
  const cart = turn.cart;
  const total = local(turn.language, 'Total', 'कुल', 'Total');
  return [
    turn.text,
    ...(turn.picks ?? []).map((p, i) => (i + 1) + '. ' + label(p.name) + ', ' + price(p.pricePaise)),
    ...(cart?.items ?? []).map((i) => i.quantity + ' ' + label(i.name)),
    cart?.items.length ? total + ' ' + price(cart.quote.totalPaise) : '',
    turn.order?.status.replaceAll('_', ' '),
  ].filter(Boolean).join('. ').replace(/([.!?।])\./gu, '$1').trim();
}

// Some engines stop without an end event on long utterances. Queue one short
// phrase at a time so Stop can discard the entire remaining response.
export function speechChunks(text: string) {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > 160) {
    const head = rest.slice(0, 160);
    const boundary = Math.max(head.lastIndexOf('. '), head.lastIndexOf('। '), head.lastIndexOf('? '));
    const word = head.lastIndexOf(' ');
    const size = boundary >= 60 ? boundary + 1 : word > 0 ? word : 160;
    chunks.push(rest.slice(0, size));
    rest = rest.slice(size).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export function playbackError(code: string) {
  switch (code) {
    case 'not-allowed':
      return 'Audio was blocked. Allow sound for this site, then press Play.';
    case 'audio-busy':
    case 'audio-hardware':
      return 'Check the selected speakers and browser volume, then press Play.';
    case 'language-unavailable':
    case 'voice-unavailable':
      return 'This voice is unavailable. Choose another in Voice settings or read the reply.';
    case 'network':
      return 'The speech service is offline. Try an installed voice or read the reply.';
    case 'timeout':
      return 'Speech did not respond. Try Play again or choose another voice.';
    default:
      return 'Speech stopped unexpectedly. Try Play again or read the reply.';
  }
}
