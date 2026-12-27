import './styles/resident-chat.css';
import { arcadeSpeech } from './arcade-speech.ts';
import type { CoastlineSim } from '../sim/game.ts';
import type { CitizenActivity } from './world/open-world/citizen-activity.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import type { AudioSetting } from './hud/audio-control.ts';
import { createDialogue, findListener } from './resident-dialogue.ts';
import { createDictation, SPEECH } from './resident-speech.ts';

const CHAT = { replyMs: 6250, attentionMs: 3400, refreshMs: 440, quietMs: 60000, attentionTicks: 4 } as const;

export function mountResidentChat(root: HTMLElement, sim: CoastlineSim, city: CitizenActivity, garage: GarageSession,
  busy: () => boolean, audio: () => AudioSetting) {
  const answer = createDialogue(sim, city, garage);
  const panel = document.createElement('aside');
  const heading = document.createElement('strong');
  const line = document.createElement('div');
  const input = document.createElement('input');
  const button = document.createElement('button');
  const hint = document.createElement('small');
  panel.className = 'resident-chat';
  panel.setAttribute('aria-label', 'Nearby conversation');
  line.setAttribute('aria-live', 'polite');
  input.maxLength = SPEECH.maxChars;
  input.placeholder = 'Ask about work, family or directions…';
  input.setAttribute('aria-label', 'Message to nearby resident');
  input.autocomplete = 'off';
  button.type = 'button';
  button.textContent = 'Mic · F2';
  panel.append(heading, line, input, button, hint);
  panel.hidden = true;
  root.append(panel);
  const mic = createDictation((words) => { input.value = words; }, (status) => { hint.textContent = status; });
  let speakerId: number | null = null;
  let speech: SpeechSynthesisUtterance | null = null;
  let timer = 0;
  let watch = 0;
  const stopReply = (): void => {
    if (speech) window.speechSynthesis.cancel();
    speech = null;
  };
  const close = (): void => {
    window.clearInterval(watch);
    window.clearTimeout(timer);
    mic.cancel();
    hosted.close();
    stopReply();
    speakerId = null;
    input.blur();
    input.value = '';
    panel.hidden = true;
    line.textContent = '';
  };
  const available = (): boolean => {
    const p = sim.primaryHuman().player;
    return sim.mode === 'freeroam' && !busy() && p.mode.kind === 'on-foot' && p.alive && !p.ragdoll && !p.swimming && p.recovery <= 0;
  };
  const notice = (title: string, message: string, response = false): void => {
    close();
    panel.hidden = false;
    heading.textContent = title;
    line.textContent = message;
    input.hidden = button.hidden = true;
    hint.textContent = response ? 'Enter to reply' : '';
    timer = window.setTimeout(close, response ? CHAT.replyMs : CHAT.attentionMs);
  };
  const speak = (message: string, seed: number): void => {
    const sound = audio();
    if (window.top !== window || sound.muted || !sound.volume || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    const next = new SpeechSynthesisUtterance(message);
    const voices = window.speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith('en'));
    next.lang = 'en-US';
    if (voices.length) next.voice = voices[seed % voices.length] ?? null;
    next.volume = sound.volume * SPEECH.volume;
    next.rate = SPEECH.rate;
    next.onend = next.onerror = () => { if (speech === next) speech = null; };
    speech = next;
    window.speechSynthesis.speak(next);
  };
  const send = (): void => {
    if (speakerId === null || !available()) return close();
    const text = input.value.trim();
    if (!text) return close();
    const listener = findListener(sim, city, speakerId);
    if (!listener) return notice('Out of earshot', 'Move closer to continue.');
    const message = answer(listener, text);
    notice(listener.profile.name, message, true);
    speak(message, listener.profile.seed);
  };
  const hosted = arcadeSpeech((status, text) => {
    if (speakerId === null || !available()) return close();
    timer = window.setTimeout(close, CHAT.quietMs);
    input.focus({ preventScroll: true });
    if (status === 'ok' && text) {
      input.value = text;
      send();
      return;
    }
    hint.textContent = status === 'limit' ? 'Daily voice limit reached · Type instead'
      : status === 'guest' ? 'Sign in to use voice · Typing is available'
      : status === 'cancel' ? 'Listening cancelled · Type or retry' : 'Voice unavailable · Type instead';
  });
  const dictate = (): void => {
    if (speakerId === null || !available()) return close();
    if (hosted.supported) {
      hint.textContent = 'Continue in the Arcade voice prompt';
      window.clearTimeout(timer);
      hosted.start();
    } else {
      input.focus();
      mic.start();
    }
  };
  button.addEventListener('click', (event) => { if (event.isTrusted) dictate(); });
  const open = (): void => {
    close();
    const listener = findListener(sim, city);
    if (!listener) return notice('No one within earshot', 'Get within six metres of someone and face them.');
    speakerId = listener.profile.id;
    if (document.pointerLockElement) document.exitPointerLock();
    panel.hidden = false;
    heading.textContent = 'Talking to ' + listener.profile.name;
    input.hidden = false;
    button.hidden = !hosted.supported && (!mic.supported || !mic.remaining());
    line.textContent = button.hidden ? 'Type or use keyboard dictation' : hosted.supported ? 'F2 for Arcade voice · Signed-in players get 20 lines daily' :
      `F2 for one phrase · ${mic.remaining()} left today · Your browser may process audio online`;
    hint.textContent = 'Enter to send · Esc to cancel';
    input.focus({ preventScroll: true });
    const p = sim.primaryHuman().player;
    if (!city.residentState(speakerId)?.defending) city.spoke(speakerId, p.x, p.z);
    let ticks = 0;
    watch = window.setInterval(() => {
      if (!available() || speakerId === null) return close();
      const nearby = findListener(sim, city, speakerId);
      if (!nearby) return notice('Out of earshot', 'Move closer to continue.');
      if (++ticks % CHAT.attentionTicks === 0 && nearby.speaker.calm && !city.residentState(speakerId)?.defending) {
        city.spoke(speakerId, p.x, p.z);
      }
    }, CHAT.refreshMs);
    timer = window.setTimeout(close, CHAT.quietMs);
  };
  window.addEventListener('keydown', (e) => {
    if (speakerId !== null) {
      e.stopImmediatePropagation();
      if (e.isComposing || e.repeat) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        if (!button.hidden && e.target === input) button.focus();
        else input.focus();
        return;
      }
      if (e.target === button && e.key === 'Enter') return;
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        if (e.key === 'Escape') close();
        else if (e.isTrusted && e.key === 'F2' && !button.hidden) dictate();
        else if (e.key !== 'Enter') return;
        else send();
      }
      return;
    }
    if (e.key !== 'Enter' || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || !available()) return;
    if (e.target instanceof HTMLElement && (e.target.closest('input,textarea,select,button,a') || e.target.isContentEditable)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    open();
  }, true);
  window.addEventListener('pagehide', close);
  window.addEventListener('blur', () => { if (!hosted.pending) close(); });
  window.addEventListener('mousedown', (e) => {
    if (speakerId === null || (e.target instanceof Node && panel.contains(e.target))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  }, true);
  return { stopReply, get composingMessage() { return speakerId !== null; } };
}
