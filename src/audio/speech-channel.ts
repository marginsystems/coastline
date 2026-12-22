export const SPEECH = {
  breath: 0.35,
  loadWait: 0.9,
  captionHold: 0.65,
  captionLeast: 2.2,
} as const;

export interface SpeechCaption {
  show(speaker: string, text: string, dog: boolean): void;
  hide(): void;
  dispose(): void;
}

export function createSpeechChannel(caption: SpeechCaption) {
  let quietAt = -Infinity, hideAt = Infinity, now = 0;
  return {
    quietFor: (seconds: number): boolean => now >= quietAt + seconds,
    take(seconds: number) {
      quietAt = now + seconds + SPEECH.breath;
    },
    caption(speaker: string, text: string, seconds: number, dog = false) {
      caption.show(speaker, text, dog);
      hideAt = now + Math.max(SPEECH.captionLeast, seconds + SPEECH.captionHold);
    },
    step(elapsed: number) {
      now = elapsed;
      if (now < hideAt) return;
      hideAt = Infinity;
      caption.hide();
    },
    dispose() {
      caption.dispose();
    },
  };
}

export type SpeechChannel = ReturnType<typeof createSpeechChannel>;
