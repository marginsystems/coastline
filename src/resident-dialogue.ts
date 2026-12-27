import type { CoastlineSim } from '../sim/game.ts';
import { decomposeWorldTime } from '../sim/world/world-clock.ts';
import type { CitizenProfile } from '../sim/world/citizens.ts';
import { nearestHospital } from '../sim/world/hospital.ts';
import { householdOf } from '../sim/world/households.ts';
import type { VoiceSpeaker } from './audio/citizen-voices.ts';
import { buildGarageDestinations } from './open-world/garage-destinations.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import type { CitizenActivity } from './world/open-world/citizen-activity.ts';
import { dogOf } from './world/open-world/citizen-dogs.ts';
import { SPEAKER_DOG_ID } from './world/open-world/citizen-walkers.ts';

const TALK = { reach: 6, step: 1.35, ears: 1.38, margin: 0.15, distanceStep: 10, arrive: 16, facing: 0.35 } as const;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const DOG_NAMES = ['Sandy', 'Ringo', 'Scout', 'Bean', 'Pearl', 'Finn', 'Juniper', 'Rosie', 'Otis', 'Taco', 'Coco', 'Ziggy', 'Lou', 'Sunny', 'Rocket', 'Pepper'] as const;
const DOGS = { golden: 'golden retriever', husky: 'husky', corgi: 'corgi', lab: 'Labrador', terrier: 'terrier' } as const;

export interface Listener {
  readonly profile: CitizenProfile;
  readonly speaker: VoiceSpeaker;
}

export function findListener(sim: CoastlineSim, city: CitizenActivity, target?: number): Listener | null {
  const p = sim.primaryHuman().player;
  const origin = { x: p.x, y: p.y + Math.min(p.height * 0.82, TALK.ears), z: p.z };
  let best = Infinity;
  let chosen: Listener | null = null;
  for (const s of city.speakersNear(p.x, p.z, TALK.reach, true)) {
    if (s.id >= SPEAKER_DOG_ID || (target !== undefined && s.id !== target) || city.sim.deceased.has(s.id)) continue;
    const profile = city.sim.registry.citizens[s.id];
    if (!profile) continue;
    const phase = city.residentState(s.id)?.phase;
    const y = phase === 'at-home' ? profile.homeFloorY : phase === 'at-work' ? profile.workFloorY : sim.world.groundBelow(s.x, p.y + TALK.step, s.z, TALK.step * 2);
    if (y === null || Math.abs(p.y - y) > TALK.step) continue;
    const x = s.x - p.x, z = s.z - p.z, dy = y + TALK.ears - origin.y;
    const d = Math.hypot(x, dy, z);
    if (d > TALK.reach || d === 0) continue;
    const score = d - (x * Math.sin(p.yaw) + z * Math.cos(p.yaw)) * TALK.facing;
    if (score >= best) continue;
    const dir = { x: x / d, y: dy / d, z: z / d };
    if (sim.world.shotRayDist(origin, dir, d) < d - TALK.margin) continue;
    best = score;
    chosen = { profile, speaker: { ...s } };
  }
  return chosen;
}

export function shiftEnd(minute: number): string {
  const hour = Math.floor(minute / 60) % 24;
  return `${hour % 12 || 12}:${String(Math.floor(minute % 60)).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

function directions(text: string, sim: CoastlineSim, gps: Pick<GarageSession, 'markPlace'>): string | null {
  const { x, z } = sim.primaryHuman().player;
  const world = sim.world.malibu;
  const mark = (label: string, tx: number, tz: number): string => {
    const d = Math.hypot(tx - x, tz - z);
    if (d < TALK.arrive) return `You're here. Look for ${label}.`;
    gps.markPlace(tx, tz, label);
    const distance = Math.round(d / TALK.distanceStep) * TALK.distanceStep;
    return `${label} is about ${distance} metres away. I marked it on your map.`;
  };
  if (/\b(hospital|clinic|injured|bleeding|ambulance|medical help)\b/.test(text)) {
    const ward = nearestHospital(world.hospitals, x, z);
    if (ward) return mark(ward.name + ' Hospital', ward.x, ward.z);
  }
  const goal = /\b(garage|repairs?|mechanic)\b/.test(text) ? 'garage'
    : /\b(pier|beach)\b/.test(text) ? 'pier'
    : /\bcanyon\b/.test(text) ? 'latigo-canyon' : '';
  if (!goal) return null;
  if (goal === 'garage') {
    const distance = (g: { x: number; z: number }): number => Math.hypot(g.x - x, g.z - z);
    const garage = [...world.garages].sort((a, b) => distance(a) - distance(b))[0];
    if (garage) return mark(garage.name, garage.x, garage.z);
  }
  const place = buildGarageDestinations(world).find((candidate) => candidate.kind === 'place' && candidate.id === goal);
  return place?.kind === 'place' ? mark(place.label, place.x, place.z) : null;
}

function relatives(city: CitizenActivity, profile: CitizenProfile): string {
  const { registry, deceased } = city.sim;
  const kin = householdOf(registry, profile.id).filter((r) => r.id !== profile.id);
  if (!kin.length) return dogOf(profile) ? "It's just me and the dog." : 'I live on my own.';
  const living = kin.filter((r) => !deceased.has(r.id));
  if (!living.length) return "I've lost family. I'd rather leave it there.";
  const relation = (r: CitizenProfile): string => {
    const role = r.familyRole ?? profile.familyRole;
    if (role === 'adult-child') return r.familyRole ? 'grown kid' : 'parent';
    if (role === 'sibling') return 'sibling';
    return 'partner';
  };
  if (living.length > 1) return `I share a place with ${living.map((p) => p.name.split(' ')[0]).join(' and ')}.`;
  const person = living[0];
  return person ? `I live with my ${relation(person)}, ${person.name.split(' ')[0]}.` : 'I live alone.';
}

export function createDialogue(sim: CoastlineSim, city: CitizenActivity, gps: Pick<GarageSession, 'markPlace'>) {
  const visits = new Map<number, number>();
  const gaveDirections = new Set<number>();
  return ({ profile, speaker }: Listener, line: string): string => {
    const p = sim.primaryHuman().player;
    const id = profile.id, text = line.trim().toLowerCase();
    const active = city.residentState(id), home = active?.phase === 'at-home';
    const count = visits.get(id) ?? 0;
    visits.set(id, count + 1);
    if (!active?.defending) city.spoke(id, p.x, p.z);
    if (/\b(sorry|apologize|my bad|wrong house)\b/.test(text)) {
      if (home && city.apologize(id)) return "All right. I'll give you a moment to head out.";
      return home ? 'Please give us some space.' : 'All right. Take it easy.';
    }
    if (/^(bye|goodbye|thanks|thank you|see you)\b/.test(text)) return home ? 'Please shut the door on your way out.' : 'Take care out there.';
    if (active?.activityLabel === 'Taking cover') return "Please, leave us alone.";
    if (active?.activityLabel === 'Defending the house') return "The police are on their way. Get out.";
    if (!speaker.calm) return home ? 'Get out of my house.' : 'Back up. Leave me alone.';
    if (/\b(what time is it|got the time|time now|what day is it)\b/.test(text)) {
      const now = decomposeWorldTime(city.minute);
      return `It's ${shiftEnd(now.minuteOfDay)} on ${WEEKDAYS[now.dayOfWeek]}.`;
    }
    if (/\b(what are you doing|what are you up to|busy|working on)\b/.test(text)) {
      if (active?.defending) return "I'm asking you to leave.";
      if (active?.activityLabel && (home || active.phase === 'at-work')) return `${active.activityLabel}. What's up?`;
      if (speaker.withDog) return "We're out for a walk. I try to get a couple of miles in.";
      if (active?.phase === 'at-lunch') return "Grabbing a bite. I've got to get back soon.";
      return active?.activityLabel ? `${active.activityLabel}. Did you need something?` : "I'm just passing through.";
    }
    if (/\b(family|married|kids?|children|wife|husband|spouse|live with|partner|siblings?)\b/.test(text)) return relatives(city, profile);
    if (/\b(dogs?|pet|puppy|pup|breed|barking)\b/.test(text)) {
      const breed = dogOf(profile);
      if (!breed) return "I don't have a dog. Try the park around dusk.";
      const name = DOG_NAMES[(profile.seed >>> 8) % DOG_NAMES.length];
      if (speaker.withDog && /\b(pet|touch|pat|stroke)\b/.test(text)) return `Let ${name} sniff your hand first. Easy, ${name}.`;
      return speaker.withDog ? `This is ${name}, my ${DOGS[breed]}. We're working on the barking.` : `I have a ${DOGS[breed]} named ${name}. We take walks together.`;
    }
    if (/\b(name|who are you|who lives here|your house)\b/.test(text)) return `I'm ${profile.name}.${home ? ' This is my home.' : ''}`;
    if (/\b(job|work|shift|profession|what do you do|occupation)\b/.test(text)) {
      if (profile.outing) return speaker.withDog ? "I'm off today. Somebody here needed a walk." : "I've got the day to myself.";
      const place = sim.world.malibu.blocks[profile.workBlockIndex];
      const label = place && sim.world.malibu.storefronts.get(place)?.label;
      const job = profile.workRole === 'street' ? (label ? `I work at ${label}.` : 'I work in town.') : `I'm a ${profile.workRole} at the hospital.`;
      return `${job} My shift ends at ${shiftEnd(profile.schedule.workEndMin)}.`;
    }
    const route = directions(text, sim, gps);
    if (route) {
      gaveDirections.add(id);
      return route;
    }
    if (/\b(lost|help|directions|way|gps|where)\b/.test(text)) return 'Need directions? I can show you the hospital, a garage, the pier or the canyon.';
    if (home) return count ? 'Please knock next time.' : `Hey, I'm ${profile.name}. Do we know each other?`;
    if (active?.phase === 'at-work') return 'I only have a second. What do you need?';
    if (/\b(hello|hey|hi|howdy|how are you|morning|afternoon|evening)\b/.test(text)) {
      if (gaveDirections.has(id)) return 'Hey, did you find your way?';
      if (count) return 'Hey, good to see you again.';
      return speaker.atHarbor ? 'Hey, watch your step by the docks.' : `Hi, I'm ${profile.name.split(' ')[0]}. Are you new in town?`;
    }
    return count % 2 ? "I didn't catch that. Are you looking for somewhere?" : 'Sorry, can you say that another way?';
  };
}
