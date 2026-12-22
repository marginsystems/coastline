import type { CitizenLook } from '../world/open-world/citizen-looks.ts';
import type { DogBreed } from '../world/open-world/dog-mesh.ts';

export const CITIZEN_LINES = {
  levelTarget: -18,
  dryRain: 0.15,
  sunnyDay: 0.35,
  afternoonFrom: 12, afternoonTo: 18,
} as const;

export type Voice = 'surfer' | 'valley' | 'casual' | 'warm' | 'elder-m' | 'elder-f' | 'harbor' | 'big-dog' | 'small-dog';
export type Moment = 'greet' | 'honk' | 'miss' | 'threat' | 'struck' | 'robbed';
export type Condition = 'dry' | 'sunny' | 'afternoon' | 'with-dog' | 'at-harbor';

export interface CitizenLine {
  readonly id: string;
  readonly voice: Voice;
  readonly moments: readonly Moment[];
  readonly needs: readonly Condition[];
  readonly text: string;
  readonly seconds: number;
  readonly level: number;
}

const line = (voice: Voice, id: string, moments: readonly Moment[], needs: readonly Condition[], text: string, seconds: number, level: number): CitizenLine =>
  ({ voice, id, moments, needs, text, seconds, level });

export const LINES: readonly CitizenLine[] = [
  line('surfer', 'surfer-greet-1', ['greet'], ['sunny'], "Yo, swell's looking super clean today, dude.", 2.56, -15.8),
  line('surfer', 'surfer-greet-2', ['greet'], [], 'Hey\u0021 Catch you down by the pier, bro.', 2.23, -17.4),
  line('surfer', 'surfer-horn-1', ['honk'], [], 'Whoa, dude, chill out with the horn\u0021', 2.82, -15.9),
  line('surfer', 'surfer-panic-1', ['miss', 'threat', 'struck', 'robbed'], [], 'Whoa\u0021 Hey, watch it, man\u0021', 1.91, -15.8),
  line('valley', 'valley-greet-1', ['greet'], ['sunny'], 'Ooh, such a gorgeous Malibu day, right?', 1.89, -16.1),
  line('valley', 'valley-greet-2', ['greet'], [], 'Hey\u0021 Love the vibe out here, have a good one\u0021', 2.17, -18.1),
  line('valley', 'valley-horn-1', ['honk'], [], 'Um, excuse me? Easy with the horn\u0021', 1.91, -19.5),
  line('valley', 'valley-panic-1', ['miss', 'struck'], [], "Oh my gosh\u0021 Watch where you're going\u0021", 1.73, -19.6),
  line('casual', 'casual-greet-1', ['greet'], ['sunny'], "Hey, how's it going? Great weather out here.", 1.56, -19.3),
  line('casual', 'casual-greet-2', ['greet'], ['dry', 'afternoon'], 'Afternoon\u0021 Nothing beats a walk along the coast.', 2.33, -20.7),
  line('casual', 'casual-horn-1', ['honk', 'miss'], [], 'Hey\u0021 Slow down, people are walking here\u0021', 1.7, -18.1),
  line('casual', 'casual-panic-1', ['miss', 'threat', 'robbed'], [], 'Whoa\u0021 Are you crazy? Watch out\u0021', 1.41, -18.1),
  line('warm', 'warm-greet-1', ['greet'], ['with-dog'], 'Hey there\u0021 Careful, my pup loves saying hi.', 2.11, -16.3),
  line('warm', 'warm-greet-2', ['greet'], ['dry', 'afternoon'], "Beautiful afternoon for a walk, isn't it?", 1.79, -15.9),
  line('warm', 'warm-horn-1', ['honk', 'miss'], ['with-dog'], "Hey\u0021 Watch out, I've got my dog here\u0021", 1.75, -15.9),
  line('warm', 'warm-panic-1', ['threat', 'struck', 'robbed'], [], 'Whoa\u0021 Stop\u0021 Somebody call the cops\u0021', 1.91, -15.9),
  line('elder-m', 'elder-m-greet-1', ['greet'], ['dry', 'afternoon'], 'Good afternoon\u0021 Nice breeze off the water today.', 3.14, -15.5),
  line('elder-m', 'elder-m-greet-2', ['greet'], [], 'Take it easy out there, young friend.', 2.4, -15.9),
  line('elder-m', 'elder-m-horn-1', ['honk', 'miss'], [], 'Easy now\u0021 No need for all that rushing.', 2.65, -18.5),
  line('elder-m', 'elder-m-panic-1', ['miss', 'threat', 'struck', 'robbed'], [], "Good heavens\u0021 Watch what you're doing\u0021", 2.3, -15.9),
  line('elder-f', 'elder-f-greet-1', ['greet'], ['sunny'], 'Oh, hello dear\u0021 Lovely day for a stroll.', 3.5, -16.1),
  line('elder-f', 'elder-f-greet-2', ['greet'], ['sunny'], 'Mind the curb, sweetheart, enjoy the sunshine.', 3.18, -16.1),
  line('elder-f', 'elder-f-horn-1', ['honk', 'miss'], [], 'Oh my goodness\u0021 Slow down there\u0021', 2.37, -15.9),
  line('elder-f', 'elder-f-panic-1', ['threat', 'struck', 'robbed'], [], 'Oh dear\u0021 Somebody stop them\u0021', 2.26, -15.9),
  line('harbor', 'harbor-greet-1', ['greet'], ['at-harbor'], 'Hey chief, watch your step by the loading docks.', 2.39, -20.2),
  line('harbor', 'harbor-greet-2', ['greet'], ['dry'], "Salt air's real thick down at the harbor today.", 2.6, -19.6),
  line('harbor', 'harbor-horn-1', ['honk', 'miss'], [], 'Hey\u0021 Keep that bumper off my boots, pal\u0021', 2.4, -18.7),
  line('harbor', 'harbor-panic-1', ['threat'], [], "Whoa\u0021 Hey, take cover\u0021 What's going on?", 2.62, -18.5),
  line('big-dog', 'dog-greet-1', ['greet'], [], 'Woof\u0021 Woof\u0021', 1.16, -15.9),
  line('small-dog', 'dog-greet-2', ['greet'], [], 'Arf\u0021 Arf\u0021', 0.98, -15.9),
  line('big-dog', 'dog-alert-1', ['honk', 'miss', 'threat'], [], 'Ruff\u0021 Ruff\u0021', 0.82, -15.9),
  line('small-dog', 'dog-alert-1', ['honk', 'miss', 'threat'], [], 'Ruff\u0021 Ruff\u0021', 0.82, -15.9),
];

export const lineUrl = (id: string): string => `audio/npc/${id}.ogg`;
export const lineGain = (level: number): number => 10 ** ((CITIZEN_LINES.levelTarget - level) / 20);
export const isDogVoice = (voice: Voice): boolean => voice === 'big-dog' || voice === 'small-dog';
export const dogVoice = (breed: DogBreed): Voice => breed === 'corgi' || breed === 'terrier' ? 'small-dog' : 'big-dog';

export function citizenVoice(look: Pick<CitizenLook, 'age' | 'body' | 'wardrobe'>, ownsDog: boolean): Voice {
  const woman = look.body === 'woman';
  if (look.age === 'elder') return woman ? 'elder-f' : 'elder-m';
  if (woman) return ownsDog ? 'warm' : 'valley';
  if (look.wardrobe === 'harbor') return 'harbor';
  return look.wardrobe === 'beach' || look.age === 'young' ? 'surfer' : 'casual';
}

export interface Surroundings {
  readonly hour: number;
  readonly daylight: number;
  readonly rain: number;
}

export function linesFor(voice: Voice, moment: Moment, around: Surroundings, withDog: boolean, atHarbor: boolean): CitizenLine[] {
  const dry = around.rain < CITIZEN_LINES.dryRain;
  const met: Record<Condition, boolean> = {
    dry,
    sunny: dry && around.daylight > CITIZEN_LINES.sunnyDay,
    afternoon: around.hour >= CITIZEN_LINES.afternoonFrom && around.hour < CITIZEN_LINES.afternoonTo,
    'with-dog': withDog,
    'at-harbor': atHarbor,
  };
  return LINES.filter((each) => each.voice === voice && each.moments.includes(moment) && each.needs.every((need) => met[need]));
}
