'use client';
import { useEffect, useRef, useState } from 'react';
import type { Language } from './protocol';
import { usePlayback } from './voice-output';

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: { results: SpeechRecognitionResultList }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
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

function recognitionError(code: string) {
  switch (code) {
    case 'no-speech':
      return 'No speech detected. Check your microphone and try again.';
    case 'audio-capture':
      return 'Microphone unavailable. Check your input device or type your request.';
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Voice input is blocked. Allow microphone access in your site and device settings.';
    case 'language-not-supported':
      return 'Speech recognition does not support this language. Choose another or type your request.';
    case 'network':
      return 'Speech recognition cannot connect. Check your connection or type your request.';
    default:
      return 'Voice input stopped. Try again or type your request.';
  }
}

type Session = { mic: Recognition; timer?: number };
export function useVoice(language: Language, accept: (text: string, automatic: boolean) => void) {
  const [supported, enable] = useState(false);
  const [listening, listen] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [error, fail] = useState('');
  const active = useRef<Session | null>(null);
  const output = usePlayback(language, () => !!active.current);

  function abort() {
    const session = active.current;
    active.current = null;
    window.clearTimeout(session?.timer);
    session?.mic.abort();
  }
  function stop() {
    abort();
    listen(false);
    output.stop();
  }
  function clearError() {
    fail('');
    output.clearError();
  }
  useEffect(() => {
    enable(!!recognizer());
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      abort();
    };
  }, []);

  function toggle() {
    if (active.current) return stop();
    const Speech = recognizer();
    if (!Speech || !output.canListen()) return;
    clearError();
    const mic = new Speech();
    const session: Session = { mic };
    active.current = session;
    mic.lang = language === 'en' ? 'en-IN' : 'hi-IN';
    mic.continuous = false;
    mic.interimResults = false;
    let finalText = '';
    let finalized = false;
    mic.onresult = (event) => {
      if (active.current !== session) return;
      // A repeated result replaces the candidate. Only an explicit final flag
      // qualifies for hands-free submission, and only after recognition ends.
      const result = event.results[0];
      if (!result || result.isFinal === false) return;
      finalText = result[0]?.transcript?.trim() ?? '';
      finalized = result.isFinal === true && event.results.length === 1;
    };
    mic.onerror = (event) => {
      if (active.current !== session) return;
      active.current = null;
      window.clearTimeout(session.timer);
      listen(false);
      fail(recognitionError(event.error));
    };
    mic.onend = () => {
      if (active.current !== session) return;
      active.current = null;
      window.clearTimeout(session.timer);
      listen(false);
      if (!finalText) return fail(recognitionError('no-speech'));
      if (finalText.length > 600) return fail('That message is too long. Try a shorter request.');
      accept(finalText, handsFree && finalized && !document.hidden);
    };
    try {
      listen(true);
      session.timer = window.setTimeout(() => {
        if (active.current !== session) return;
        stop();
        fail('Listening timed out. Tap the microphone to try again.');
      }, 30000);
      mic.start();
    } catch {
      mic.onerror({ error: 'start' });
    }
  }
  return {
    supported, listening, handsFree, error, output, stop, clearError, toggle,
    isListening: () => !!active.current,
    toggleHandsFree() {
      stop();
      setHandsFree((value) => !value);
    },
  };
}
