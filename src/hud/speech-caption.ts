import type { SpeechCaption } from '../audio/speech-channel.ts';

export function createSpeechCaption(parent: HTMLElement): SpeechCaption {
  const stage = document.createElement('div');
  stage.className = 'speech-caption';
  const build = () => {
    const bubble = document.createElement('div'), speaker = document.createElement('span'), words = document.createElement('span');
    bubble.className = 'speech-bubble';
    speaker.className = 'speech-speaker';
    bubble.append(speaker, words);
    stage.append(bubble);
    return { bubble, speaker, words };
  };
  let front = build(), back = build();
  parent.append(stage);
  return {
    show(speaker, text, dog) {
      front.bubble.classList.remove('visible');
      [front, back] = [back, front];
      front.speaker.textContent = speaker;
      front.words.textContent = text;
      front.bubble.classList.toggle('dog', dog);
      front.bubble.classList.add('visible');
    },
    hide() {
      front.bubble.classList.remove('visible');
    },
    dispose() {
      stage.remove();
    },
  };
}
