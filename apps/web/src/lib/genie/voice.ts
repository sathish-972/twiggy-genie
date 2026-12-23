'use client';
import { useEffect, useRef, useState } from 'react';
import { label, type Language, type Turn } from './protocol';

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: { results: { 0: { 0: { transcript: string } } } }) => void;
  onend: () => void;
  onerror: () => void;
  start: () => void;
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
export function useVoice(language: Language, accept: (text: string) => void) {
  const [supported, enable] = useState({ input: false, output: false });
  const [listening, listen] = useState(false);
  const [speaker, speak] = useState(false);
  const [error, fail] = useState('');
  const active = useRef<Recognition | null>(null);
  useEffect(() => {
    enable({
      input: !!recognizer(),
      output: !!window.speechSynthesis && !!window.SpeechSynthesisUtterance,
    });
    return () => {
      const mic = active.current;
      active.current = null;
      mic?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);
  function toggle() {
    if (active.current) {
      active.current.abort();
      active.current = null;
      listen(false);
      return;
    }
    const Speech = recognizer();
    if (!Speech) return;
    fail('');
    window.speechSynthesis?.cancel();
    const mic = new Speech();
    active.current = mic;
    mic.lang = language === 'en' ? 'en-IN' : 'hi-IN';
    mic.continuous = false;
    mic.interimResults = false;
    // Require an intentional Send even after the browser recognized "yes".
    mic.onresult = (e) => {
      if (active.current === mic) accept(e.results[0][0].transcript.trim().slice(0, 600));
    };
    mic.onerror = () => {
      if (active.current === mic) fail('Voice input failed. Check microphone access or type a message.');
    };
    mic.onend = () => {
      if (active.current === mic) {
        listen(false);
        active.current = null;
      }
    };
    try {
      listen(true);
      mic.start();
    } catch {
      mic.onend();
      fail('Could not start the microphone.');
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
    listening,
    speaker,
    toggle,
    read,
    error,
    toggleOutput() {
      if (speaker) window.speechSynthesis.cancel();
      speak(!speaker);
    },
  };
}
