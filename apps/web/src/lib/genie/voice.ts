'use client';
import { useEffect, useRef, useState } from 'react';
import { label, type Language, type Turn } from './protocol';

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: { results: { 0: { 0: { transcript: string } } } }) => void;
  onend: () => void;
  onerror: (event: { error: string }) => void;
  start: (track?: MediaStreamTrack) => void;
  abort: () => void;
};
type Browser = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
function recognizer() {
  const browser = window as Browser;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}
function inputFailure(code: string) {
  switch (code) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'not-allowed':
      return 'Microphone access is blocked. Allow it in site and device settings, then try again.';
    case 'NotReadableError':
    case 'NotFoundError':
    case 'audio-capture':
      return 'Microphone unavailable. Check your input device and close other apps using it.';
    case 'no-speech':
      return 'No speech detected. Check your selected microphone and speak when Listening appears.';
    case 'network':
      return 'The browser could not reach its speech service. Check your connection or type a message.';
    case 'service-not-allowed':
      return 'Speech recognition is blocked in this browser. Try another browser or type a message.';
    case 'language-not-supported':
      return 'The browser cannot recognize this language. Change the conversation language or type a message.';
    default:
      return 'Voice input stopped. Try again or type a message.';
  }
}

type Capture = { mic: Recognition; stream?: MediaStream; timer?: number; started?: boolean };
function release(capture: Capture, abort = false) {
  window.clearTimeout(capture.timer);
  capture.stream?.getTracks().forEach((track) => track.stop());
  if (abort && capture.started) capture.mic.abort();
}

export function useVoice(language: Language, accept: (text: string) => void) {
  const [supported, enable] = useState({ input: false, output: false });
  const [listening, listen] = useState(false);
  const [starting, start] = useState(false);
  const [speaker, speak] = useState(false);
  const [error, fail] = useState('');
  const active = useRef<Capture | null>(null);
  useEffect(() => {
    enable({
      input: !!recognizer(),
      output: !!window.speechSynthesis && !!window.SpeechSynthesisUtterance,
    });
    return () => {
      const session = active.current;
      active.current = null;
      if (session) release(session, true);
      window.speechSynthesis?.cancel();
    };
  }, []);
  function reset() {
    const session = active.current;
    active.current = null;
    if (session) release(session, true);
    listen(false);
    start(false);
    fail('');
  }
  async function toggle() {
    if (active.current) {
      return reset();
    }
    const Speech = recognizer();
    if (!Speech) return;
    fail('');
    window.speechSynthesis?.cancel();
    const mic = new Speech();
    const session: Capture = { mic };
    active.current = session;
    const finish = (error?: string, abort = false) => {
      if (active.current !== session) return;
      active.current = null;
      release(session, abort);
      listen(false);
      start(false);
      if (error) fail(inputFailure(error));
    };
    mic.lang = language === 'en' ? 'en-IN' : 'hi-IN';
    mic.continuous = false;
    mic.interimResults = false;
    // Require an intentional Send even after the browser recognized "yes".
    mic.onresult = (e) => {
      if (active.current !== session) return;
      const text = e.results[0]?.[0]?.transcript?.trim().slice(0, 600);
      finish(text ? undefined : 'no-speech');
      if (text) accept(text);
    };
    mic.onerror = (event) => finish(event.error);
    mic.onend = () => finish('no-speech');
    try {
      start(true);
      // Earlier Chromium versions ignore the track argument and open a second input.
      const chrome = Number(navigator.userAgent.match(/\bChrome\/(\d+)/)?.[1]);
      if (chrome >= 135 && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (active.current !== session) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        session.stream = stream;
        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState !== 'live') return finish('audio-capture');
        track.onended = () => finish('audio-capture', true);
      }
      start(false);
      listen(true);
      session.started = true;
      session.timer = window.setTimeout(() => finish('timeout', true), 30000);
      if (session.stream) mic.start(session.stream.getAudioTracks()[0]);
      else mic.start();
    } catch (e) {
      finish(e instanceof Error ? e.name : 'unknown');
    }
  }
  function read(turn: Turn) {
    if (!speaker || active.current || !supported.output) return;
    const parts = [
      turn.cart?.items.map((i) => i.quantity + ' ' + label(i.name)).join(', '),
      turn.cart && String(turn.cart.quote.totalPaise / 100) + ' rupees',
      turn.picks?.map((i) => label(i.name) + ' ' + i.pricePaise / 100 + ' rupees').join(', '),
      turn.order?.status,
      turn.text,
    ];
    window.speechSynthesis.cancel();
    const msg = new SpeechSynthesisUtterance(parts.filter(Boolean).join('. '));
    msg.lang = turn.language === 'en' ? 'en-IN' : 'hi-IN';
    window.speechSynthesis.speak(msg);
  }
  return {
    supported,
    starting,
    listening: starting || listening,
    speaker,
    toggle,
    read,
    error,
    reset,
    toggleOutput() {
      if (speaker) window.speechSynthesis.cancel();
      speak(!speaker);
    },
  };
}
