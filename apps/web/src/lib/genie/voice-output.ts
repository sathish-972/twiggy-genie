'use client';
import { useEffect, useRef, useState } from 'react';
import { chooseVoice, playbackError, speechChunks, speechLocale, speechText } from './playback';
import { local, type Language, type Turn } from './protocol';

type Reading = { message?: SpeechSynthesisUtterance; timeout?: number };
type Target = Turn | 'sample';

export function usePlayback(language: Language, micActive: () => boolean) {
  const [available, setAvailable] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [preferences, setPreferences] = useState<Record<string, string>>({});
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [playing, setPlaying] = useState<Target>();
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState('');
  const [cooling, setCooling] = useState(false);
  const current = useRef<Reading | null>(null);
  const cooldown = useRef<number | undefined>(undefined);
  const settings = useRef({ muted, automatic, volume, preferences });
  const locale = speechLocale(language, '');
  const preferred = preferences[locale];
  const voice = chooseVoice(voices, locale, preferred);

  useEffect(() => {
    const engine = window.speechSynthesis;
    if (!engine || !window.SpeechSynthesisUtterance) return;
    setAvailable(true);
    const update = () => setVoices(engine.getVoices?.() ?? []);
    update();
    engine.addEventListener?.('voiceschanged', update);
    return () => {
      engine.removeEventListener?.('voiceschanged', update);
      window.clearTimeout(cooldown.current);
      const old = current.current;
      current.current = null;
      window.clearTimeout(old?.timeout);
      if (old) engine.cancel();
    };
  }, []);

  function stop() {
    const old = current.current;
    if (!old) return;
    current.current = null;
    window.clearTimeout(old.timeout);
    setPlaying(undefined);
    setSpeaking(false);
    // Do not start recognition while the speakers are draining buffered audio.
    window.clearTimeout(cooldown.current);
    setCooling(true);
    cooldown.current = window.setTimeout(() => {
      cooldown.current = undefined;
      setCooling(false);
    }, 400);
    window.speechSynthesis.cancel();
  }

  function play(target: Target) {
    const engine = window.speechSynthesis;
    if (!engine || !window.SpeechSynthesisUtterance || settings.current.muted || micActive()) return;
    stop();
    setError('');
    const sample = target === 'sample';
    const text = sample
      ? local(language, 'Hello, this is Genie. Can you hear me?', 'नमस्ते, क्या आपको मेरी आवाज़ आ रही है?', 'Hello, main Genie hoon. Can you hear me?')
      : speechText(target);
    const lang = speechLocale(sample ? language : target.language, text);
    const installed = engine.getVoices?.() ?? [];
    const selected = chooseVoice(installed, lang, settings.current.preferences[lang]);
    if (installed.length && !selected) {
      setError('No ' + (lang === 'hi-IN' ? 'Hindi' : 'English') + ' voice found. Install a device voice or read the reply.');
      return;
    }
    const queue = speechChunks(text);
    const reading: Reading = {};
    current.current = reading;
    setPlaying(target);
    function fail(code: string) {
      if (current.current !== reading) return;
      stop();
      setError(playbackError(code));
    }
    function next() {
      if (current.current !== reading) return;
      window.clearTimeout(reading.timeout);
      const part = queue.shift();
      if (!part) return stop();
      try {
        const message = new SpeechSynthesisUtterance(part);
        reading.message = message;
        message.lang = selected?.lang ?? lang;
        if (selected) message.voice = selected;
        message.volume = settings.current.volume;
        message.rate = 1;
        const valid = () => current.current === reading && reading.message === message;
        message.onstart = () => {
          if (!valid()) return;
          setSpeaking(true);
          window.clearTimeout(reading.timeout);
          reading.timeout = window.setTimeout(() => fail('timeout'), 45000);
        };
        message.onend = () => { if (valid()) next(); };
        message.onerror = (event) => { if (valid()) fail(event.error); };
        reading.timeout = window.setTimeout(() => fail('timeout'), 10000);
        if (engine.paused) engine.resume();
        engine.speak(message);
      } catch {
        fail('synthesis-failed');
      }
    }
    next();
  }

  return {
    available, playing, speaking, muted, automatic, volume, voices, voice, preferred, locale, error,
    micBlocked: !!playing || cooling,
    canListen: () => !current.current && cooldown.current == null,
    stop, play,
    clearError: () => setError(''),
    read(turn: Turn) {
      if (settings.current.automatic && !document.hidden) play(turn);
    },
    toggleMute() {
      const value = !settings.current.muted;
      settings.current.muted = value;
      setMuted(value);
      if (value) stop();
    },
    toggleAuto() {
      const value = !settings.current.automatic;
      settings.current.automatic = value;
      setAutomatic(value);
      if (!value) stop();
    },
    changeVolume(value: number) {
      settings.current.volume = value;
      setVolume(value);
    },
    selectVoice(id: string) {
      stop();
      setError('');
      settings.current.preferences = { ...settings.current.preferences, [locale]: id };
      setPreferences(settings.current.preferences);
    },
  };
}
