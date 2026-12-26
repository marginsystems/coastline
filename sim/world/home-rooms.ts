export const HOME_ROOMS = {
  wall: 0.16,
  lining: 0.06,
  rows: { rear: 0.27, front: 0.4 },
  bath: 3,
  hall: 1.16,
  laundry: 2.5,
  door: { width: 1.06, top: 2.2 },
  arch: { width: 2, top: 2.44 },
  wide: { width: 2.6, top: 2.44 },
  fromEdge: { kitchen: 1.6, study: 2.35, laundry: 1.2, bath: 1.5, guest: 1.25 },
  master: 0.32,
  gap: 0.02,
  same: 1e-9,
  closet: { widest: 2.2, least: 1, clear: 0.12 },
  buffet: { widest: 1.7, clear: 0.5, shift: 0.05 },
  cooking: { widest: 4.4, from: 1.1, clear: 0.2, island: 2.3 },
  beds: { apart: 1.25, edge: 1 },
} as const;

export const HOME_PIECES = {
  sofa: { size: [2.5, 0.96, 0.84], reach: 0 },
  armchair: { size: [0.88, 0.84, 0.84], reach: 0 },
  coffee: { size: [1.24, 0.7, 0.42], reach: 0 },
  television: { size: [2, 0.46, 0.52], reach: 0 },
  bookcase: { size: [1.7, 0.34, 2.1], reach: 0 },
  sideboard: { size: [1.7, 0.46, 0.84], reach: 0 },
  console: { size: [1.3, 0.38, 0.8], reach: 0 },
  closet: { size: [2.2, 0.6, 2.3], reach: 0 },
  bench: { size: [1.2, 0.42, 0.46], reach: 0 },
  desk: { size: [1.5, 0.6, 0.76], reach: 0.8 },
  kitchen: { size: [3.4, 0.7, 0.94], reach: 0 },
  fridge: { size: [0.86, 0.74, 1.95], reach: 0 },
  island: { size: [2.3, 0.9, 0.95], reach: 0.5 },
  breakfast: { size: [1.1, 1.1, 0.75], reach: 0.55 },
  dining: { size: [2.4, 1.04, 0.76], reach: 0.6 },
  bed: { size: [1.9, 2.2, 0.62], reach: 0 },
  single: { size: [1.02, 2.1, 0.62], reach: 0 },
  bedside: { size: [0.48, 0.44, 0.6], reach: 0 },
  dresser: { size: [1.4, 0.48, 0.86], reach: 0 },
  toybox: { size: [0.96, 0.46, 0.46], reach: 0 },
  tub: { size: [1.76, 0.8, 0.58], reach: 0 },
  vanity: { size: [1.2, 0.5, 0.86], reach: 0 },
  toilet: { size: [0.4, 0.68, 0.78], reach: 0 },
  washer: { size: [0.66, 0.66, 0.92], reach: 0 },
  pantry: { size: [1.5, 0.42, 2], reach: 0 },
  plant: { size: [0.36, 0.36, 0.42], reach: 0.15 },
  lamp: { size: [0.3, 0.3, 1.6], reach: 0.1 },
} as const;

export type HomePieceKind = keyof typeof HOME_PIECES;
export type HomeRoomName = 'foyer' | 'living' | 'study' | 'laundry' | 'kitchen' | 'dining' | 'master' | 'bath' | 'guest';
export type Quarter = 0 | 1 | 2 | 3;

type Wall = 'rear' | 'street' | 'left' | 'right';
type From = 'low' | 'mid' | 'high';
type Along = readonly [from: From, offset: number];

type Place = {
  readonly room: HomeRoomName;
  readonly kind: HomePieceKind;
  readonly least?: number;
} & ({ readonly wall: Wall; readonly along: Along; readonly off?: number } | { readonly at: readonly [across: Along, deep: Along]; readonly facing: Quarter });

export const HOME_PLACES: readonly Place[] = [
  { room: 'foyer', kind: 'console', wall: 'right', along: ['high', -1.15] },
  { room: 'foyer', kind: 'bench', wall: 'right', along: ['low', 1.05] },
  { room: 'foyer', kind: 'plant', at: [['low', 0.36], ['low', 0.36]], facing: 0 },
  { room: 'living', kind: 'television', wall: 'right', along: ['mid', 0.1] },
  { room: 'living', kind: 'sofa', at: [['high', -4.1], ['mid', 0.1]], facing: 1 },
  { room: 'living', kind: 'coffee', at: [['high', -2.75], ['mid', 0.1]], facing: 1 },
  { room: 'living', kind: 'armchair', at: [['high', -2.6], ['mid', 1.95]], facing: 2 },
  { room: 'living', kind: 'armchair', at: [['high', -2.6], ['mid', -1.75]], facing: 0 },
  { room: 'living', kind: 'lamp', at: [['high', -4.25], ['mid', 1.7]], facing: 0 },
  { room: 'living', kind: 'bookcase', wall: 'left', along: ['high', -1.15] },
  { room: 'living', kind: 'plant', at: [['high', -0.45], ['high', -0.45]], facing: 0 },
  { room: 'living', kind: 'plant', at: [['high', -0.45], ['low', 0.45]], facing: 0 },
  { room: 'study', kind: 'desk', wall: 'left', along: ['mid', 0.3] },
  { room: 'study', kind: 'bookcase', wall: 'rear', along: ['mid', 0] },
  { room: 'study', kind: 'plant', at: [['high', -0.4], ['high', -0.4]], facing: 0 },
  { room: 'study', kind: 'armchair', at: [['high', -0.7], ['low', 0.95]], facing: 3, least: 3.4 },
  { room: 'laundry', kind: 'washer', wall: 'left', along: ['low', 0.55] },
  { room: 'laundry', kind: 'washer', wall: 'left', along: ['low', 1.25] },
  { room: 'laundry', kind: 'pantry', wall: 'street', along: ['low', 1.7] },
  { room: 'kitchen', kind: 'fridge', wall: 'street', along: ['low', 0.6] },
  { room: 'kitchen', kind: 'breakfast', at: [['low', 1.4], ['low', 1.3]], facing: 0 },
  { room: 'kitchen', kind: 'plant', at: [['high', -0.33], ['low', 0.4]], facing: 0 },
  { room: 'kitchen', kind: 'bookcase', wall: 'rear', along: ['high', -1.52], least: 9.4 },
  { room: 'dining', kind: 'bookcase', wall: 'street', along: ['high', -1.8], least: 8.4 },
  { room: 'dining', kind: 'dining', at: [['mid', 0.35], ['mid', 0]], facing: 0 },
  { room: 'dining', kind: 'sideboard', wall: 'right', along: ['mid', 0] },
  { room: 'dining', kind: 'plant', at: [['high', -0.45], ['low', 0.45]], facing: 0 },
  { room: 'dining', kind: 'plant', at: [['high', -0.45], ['high', -0.45]], facing: 0 },
  { room: 'master', kind: 'bed', wall: 'rear', along: ['mid', -0.2] },
  { room: 'master', kind: 'bedside', wall: 'rear', along: ['mid', -1.55] },
  { room: 'master', kind: 'bedside', wall: 'rear', along: ['mid', 1.15] },
  { room: 'master', kind: 'bench', at: [['mid', -0.2], ['low', 2.55]], facing: 0 },
  { room: 'master', kind: 'closet', wall: 'right', along: ['low', 1.5] },
  { room: 'master', kind: 'dresser', wall: 'left', along: ['low', 1.9] },
  { room: 'master', kind: 'armchair', at: [['low', 0.8], ['high', -0.8]], facing: 1 },
  { room: 'master', kind: 'plant', at: [['high', -0.4], ['high', -0.4]], facing: 0 },
  { room: 'bath', kind: 'tub', wall: 'rear', along: ['mid', 0], off: 0.06 },
  { room: 'bath', kind: 'vanity', wall: 'left', along: ['high', -1.7] },
  { room: 'bath', kind: 'toilet', wall: 'right', along: ['high', -2] },
  { room: 'guest', kind: 'bedside', wall: 'rear', along: ['mid', 0] },
  { room: 'guest', kind: 'desk', wall: 'right', along: ['high', -0.92] },
  { room: 'guest', kind: 'toybox', wall: 'left', along: ['high', -1.9] },
];

export interface RoomWall {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly bottom: number;
  readonly top: number;
}

export interface HomeRoom {
  readonly name: HomeRoomName;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

export interface HomeOpening {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly top: number;
  readonly across: 'x' | 'z';
}

export interface HomePiece {
  readonly kind: HomePieceKind;
  readonly room: HomeRoomName;
  readonly x: number;
  readonly z: number;
  readonly facing: Quarter;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

export interface HomeRooms {
  readonly mirror: 1 | -1;
  readonly rooms: readonly HomeRoom[];
  readonly partitions: readonly RoomWall[];
  readonly openings: readonly HomeOpening[];
  readonly pieces: readonly HomePiece[];
}

interface Shell {
  readonly width: number;
  readonly depth: number;
  readonly entryX: number;
  readonly outerWall: number;
  readonly ceiling: number;
}

interface Box { readonly a0: number; readonly a1: number; readonly z0: number; readonly z1: number }
interface Gap { readonly at: number; readonly width: number; readonly top: number }

const FACING: Readonly<Record<Wall, Quarter>> = { rear: 0, street: 2, left: 1, right: 3 };
const R = HOME_ROOMS;

function measure(low: number, high: number, [from, offset]: Along): number {
  return offset + (from === 'low' ? low : from === 'high' ? high : (low + high) / 2);
}

export function layoutRooms({ width, depth, entryX, outerWall, ceiling }: Shell): HomeRooms {
  const mirror = entryX < 0 ? 1 : -1, entry = Math.abs(entryX);
  const half = width / 2 - outerWall, front = depth / 2 - outerWall, rear = -front, long = front - rear;
  const back = rear + long * R.rows.rear, middle = front - long * R.rows.front, hall = -(entry + R.hall), split = middle + R.laundry;
  const partitions: RoomWall[] = [], openings: HomeOpening[] = [], pieces: HomePiece[] = [];

  const wall = (across: 'x' | 'z', at: number, from: number, to: number, gaps: readonly Gap[]): void => {
    const part = (low: number, high: number, bottom: number, top: number): void => {
      const middleOf = (low + high) / 2, run = high - low;
      partitions.push(across === 'x'
        ? { x: middleOf * mirror, z: at, width: run, depth: R.wall, bottom, top }
        : { x: at * mirror, z: middleOf, width: R.wall, depth: run, bottom, top });
    };
    let cursor = from;
    for (const gap of [...gaps].sort((a, b) => a.at - b.at)) {
      const low = gap.at - gap.width / 2, high = gap.at + gap.width / 2;
      part(cursor, low, 0, ceiling);
      part(low, high, gap.top, ceiling);
      openings.push(across === 'x'
        ? { x: gap.at * mirror, z: at, width: gap.width, top: gap.top, across }
        : { x: at * mirror, z: gap.at, width: gap.width, top: gap.top, across });
      cursor = high;
    }
    part(cursor, to, 0, ceiling);
  };

  const street = (middle + front) / 2, centre = (back + middle) / 2;
  const masterDoor = -half * R.master, bathDoor = R.fromEdge.bath, guestDoor = R.bath + R.fromEdge.guest;
  const toKitchen = -R.fromEdge.kitchen, toDining = half / 2;
  wall('z', 0, rear, front, [{ at: street, ...R.arch }, { at: centre, ...R.wide }]);
  wall('x', middle, -half, 0, [{ at: toKitchen, ...R.arch }]);
  wall('x', middle, 0, half, [{ at: toDining, ...R.wide }]);
  wall('x', back, -half, 0, [{ at: masterDoor, ...R.door }]);
  wall('x', back, 0, half, [{ at: bathDoor, ...R.door }, { at: guestDoor, ...R.door }]);
  wall('z', R.bath, rear, back, []);
  wall('z', hall, middle, front, [{ at: middle + R.fromEdge.laundry, ...R.door }, { at: front - R.fromEdge.study, ...R.door }]);
  wall('x', split, -half, hall, []);

  const room = (a0: number, a1: number, z0: number, z1: number): Box => {
    const thin = R.wall / 2, trim = (value: number, inward: 1 | -1, outer: number): number => value + inward * (Math.abs(Math.abs(value) - outer) < R.same ? R.lining : thin);
    return { a0: trim(a0, 1, half), a1: trim(a1, -1, half), z0: trim(z0, 1, front), z1: trim(z1, -1, front) };
  };
  const plan: Readonly<Record<HomeRoomName, Box>> = {
    foyer: room(hall, 0, middle, front), living: room(0, half, middle, front),
    study: room(-half, hall, split, front), laundry: room(-half, hall, middle, split),
    kitchen: room(-half, 0, back, middle), dining: room(0, half, back, middle),
    master: room(-half, 0, rear, back), bath: room(0, R.bath, rear, back), guest: room(R.bath, half, rear, back),
  };

  const put = (name: HomeRoomName, kind: HomePieceKind, a: number, z: number, facing: Quarter, wide?: number): void => {
    const [usual, deep, height] = HOME_PIECES[kind].size;
    const turned: Quarter = mirror < 0 && facing % 2 === 1 ? (facing === 1 ? 3 : 1) : facing;
    pieces.push({ kind, room: name, x: a * mirror, z, facing: turned, width: wide ?? usual, depth: deep, height });
  };
  const against = (name: HomeRoomName, kind: HomePieceKind, side: Wall, along: number, wide?: number, off: number = R.gap): void => {
    const box = plan[name], reach = HOME_PIECES[kind].size[1] / 2 + off;
    if (side === 'rear') put(name, kind, along, box.z0 + reach, FACING.rear, wide);
    else if (side === 'street') put(name, kind, along, box.z1 - reach, FACING.street, wide);
    else if (side === 'left') put(name, kind, box.a0 + reach, along, FACING.left, wide);
    else put(name, kind, box.a1 - reach, along, FACING.right, wide);
  };

  for (const place of HOME_PLACES) {
    const { a0, a1, z0, z1 } = plan[place.room];
    if (a1 - a0 < (place.least ?? 0)) continue;
    if ('wall' in place) {
      const upright = place.wall === 'left' || place.wall === 'right';
      against(place.room, place.kind, place.wall, upright ? measure(z0, z1, place.along) : measure(a0, a1, place.along), undefined, place.off);
    } else put(place.room, place.kind, measure(a0, a1, place.at[0]), measure(z0, z1, place.at[1]), place.facing);
  }

  const { foyer, living, kitchen, guest } = plan;
  const doorA = foyer.z0 + R.fromEdge.laundry, doorB = foyer.z1 - R.fromEdge.study, between = doorB - doorA - R.door.width;
  if (between > R.closet.least) against('foyer', 'closet', 'left', (doorA + doorB) / 2, Math.min(R.closet.widest, between - R.closet.clear));
  const beside = toDining - R.wide.width / 2 - living.a0;
  against('living', 'sideboard', 'rear', living.a0 + beside / 2 + R.buffet.shift, Math.min(R.buffet.widest, beside - R.buffet.clear));
  const run = Math.min(R.cooking.widest, toKitchen - R.arch.width / 2 - R.cooking.clear - R.cooking.from - kitchen.a0), cook = kitchen.a0 + R.cooking.from + run / 2;
  against('kitchen', 'kitchen', 'street', cook, run);
  put('kitchen', 'island', cook, kitchen.z1 - R.cooking.island, 2);
  const kids = (guest.a0 + guest.a1) / 2, apart = Math.min(R.beds.apart, (guest.a1 - guest.a0) / 2 - R.beds.edge);
  for (const side of [-1, 1]) against('guest', 'single', 'rear', kids + side * apart);

  const rooms = Object.entries(plan).flatMap(([name, { a0, a1, z0, z1 }]): HomeRoom[] => isRoomName(name) ? [{ name, x: (a0 + a1) / 2 * mirror, z: (z0 + z1) / 2, width: a1 - a0, depth: z1 - z0 }] : []);
  return { mirror, rooms, partitions, openings, pieces };
}

const NAMES: ReadonlySet<string> = new Set<HomeRoomName>(['foyer', 'living', 'study', 'laundry', 'kitchen', 'dining', 'master', 'bath', 'guest']);
function isRoomName(name: string): name is HomeRoomName {
  return NAMES.has(name);
}

export function pieceSpan({ facing, width, depth }: Pick<HomePiece, 'facing' | 'width' | 'depth'>): readonly [x: number, z: number] {
  return facing % 2 === 0 ? [width, depth] : [depth, width];
}
