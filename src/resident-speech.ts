export const SPEECH = {
  turns: 20, listenMs: 9500, abortMs: 13000, maxChars: 160, volume: 0.8, rate: 1,
  ledger: 'coastline.dictation.v1',
} as const;

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: (event: { readonly results: ArrayLike<{ readonly isFinal: boolean; readonly 0?: { readonly transcript: string } }> }) => void;
  onerror: (event: { readonly error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
}

type Recognizer = new () => Recognition;

export function availableRecognizer(): Recognizer | null {
  if (!window.isSecureContext || window.top !== window) return null;
  const scope = window as Window & { SpeechRecognition?: Recognizer; webkitSpeechRecognition?: Recognizer };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

export function usedToday(value: string | null, day: string): number {
  if (!value) return 0;
  const [stamp, raw] = value.split('/');
  if (stamp !== day) return 0;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? Math.min(n, SPEECH.turns) : 0;
}

export function createDictation(transcript: (words: string) => void, status: (message: string) => void) {
  const Ctor = availableRecognizer();
  let current: Recognition | null = null;
  let time = 0, limit = 0;
  const today = (): string => new Date().toISOString().slice(0, 10);
  const remaining = (): number => {
    try { return SPEECH.turns - usedToday(localStorage.getItem(SPEECH.ledger), today()); }
    catch { return 0; }
  };
  const clear = (): void => {
    window.clearTimeout(time);
    window.clearTimeout(limit);
    current = null;
  };
  const cancel = (): void => {
    const old = current;
    clear();
    old?.abort();
  };
  const start = (): void => {
    if (current) {
      current.stop();
      return;
    }
    if (!Ctor || !remaining()) {
      status('Voice unavailable. Type your message instead.');
      return;
    }
    try {
      const mic = new Ctor();
      mic.lang = 'en-US';
      mic.continuous = false;
      mic.interimResults = true;
      current = mic;
      mic.onresult = ({ results }) => {
        if (current !== mic) return;
        const result = results[0], text = result?.[0]?.transcript.trim().slice(0, SPEECH.maxChars);
        if (!text) return;
        transcript(text);
        if (result?.isFinal) {
          cancel();
          status('Check the transcript · Enter to send');
        }
      };
      mic.onerror = (event) => {
        if (current !== mic) return;
        clear();
        status(event.error === 'not-allowed' ? 'Microphone permission denied · Type instead' : 'No transcription · Type or try again');
      };
      mic.onend = () => {
        if (current !== mic) return;
        clear();
        status('Listening ended · Edit or type a message');
      };
      mic.start();
      localStorage.setItem(SPEECH.ledger, today() + '/' + (SPEECH.turns - remaining() + 1));
      status('Listening… · F2 to stop · Esc to cancel');
      time = window.setTimeout(() => { if (current === mic) mic.stop(); }, SPEECH.listenMs);
      limit = window.setTimeout(() => {
        if (current !== mic) return;
        cancel();
        status('Listening ended · Check your message');
      }, SPEECH.abortMs);
    } catch {
      cancel();
      status('Voice unavailable · Type your message');
    }
  };
  return { start, cancel, remaining, supported: Boolean(Ctor), get listening() { return Boolean(current); } };
}
