export type ShopType =
  | 'bakery' | 'surf' | 'florist' | 'books' | 'pharmacy' | 'hardware' | 'boutique' | 'cafe'
  | 'deli' | 'bikes' | 'records' | 'icecream' | 'gallery' | 'laundromat' | 'market';

export type AwningStyle = 'striped' | 'solid' | 'scalloped' | 'overhang';
export type SignFont = 'serif' | 'sans' | 'script' | 'slab' | 'condensed';
export type InteriorStyle = 'shelves' | 'racks' | 'counter' | 'machines' | 'walls';

export interface ShopSpec {
  readonly trade: string;
  readonly names: readonly string[];
  readonly fascia: number;
  readonly ink: number;
  readonly awning: readonly [number, number];
  readonly awningStyle: AwningStyle;
  readonly font: SignFont;
  readonly interior: InteriorStyle;
  readonly wall: number;
  readonly slidingDoor: boolean;
  readonly patio: boolean;
  readonly blade: number;
}

export const SHOP_CATALOG: Readonly<Record<ShopType, ShopSpec>> = {
  bakery: {
    trade: 'BREAD  ·  PASTRY  ·  COFFEE',
    names: ['Morning Tide Bakery', 'Golden Crust Bakehouse', 'Saltwater Loaf', 'Pelican Bread Co.', 'Sunrise Rye', 'Breakwater Bakery'],
    fascia: 0xf1e4c8, ink: 0x6b3b22, awning: [0xb5553a, 0xf4ead6], awningStyle: 'scalloped', font: 'script', interior: 'counter', wall: 0xe8d6b8,
    slidingDoor: false, patio: false, blade: 0.6,
  },
  surf: {
    trade: 'BOARDS  ·  WETSUITS  ·  WAX',
    names: ['Swell Theory Surf', 'Low Tide Boards', 'Offshore Wax Shop', 'Kelp Line Surf Co.', 'Glassy Morning Surf', 'Reef Break Boards'],
    fascia: 0x1f5f73, ink: 0xf3e9cf, awning: [0x2b8aa0, 0xf2efe6], awningStyle: 'striped', font: 'condensed', interior: 'walls', wall: 0xd9e2df,
    slidingDoor: false, patio: false, blade: 0.5,
  },
  florist: {
    trade: 'FLOWERS  ·  PLANTS  ·  GIFTS',
    names: ['Marigold & Moss', 'Petal Harbor', 'Wild Sage Flowers', 'Bloom Coast Florist', 'Poppy Lane Flowers', 'Sea Thrift Flowers'],
    fascia: 0x3f5b45, ink: 0xf4ecd8, awning: [0x4f7a55, 0xefe8d4], awningStyle: 'scalloped', font: 'script', interior: 'shelves', wall: 0xe7e2d2,
    slidingDoor: false, patio: false, blade: 0.4,
  },
  books: {
    trade: 'NEW  &  USED  BOOKS',
    names: ['Dog-Eared Pages', 'Salt & Spine Books', 'Long Shelf Books', 'Inkwell Cove Books', 'Paper Pier Books', 'Lantern Room Books'],
    fascia: 0x2d3a35, ink: 0xe6d6a8, awning: [0x274236, 0x274236], awningStyle: 'solid', font: 'serif', interior: 'shelves', wall: 0x8a6e52,
    slidingDoor: false, patio: false, blade: 0.6,
  },
  pharmacy: {
    trade: 'PHARMACY  ·  HEALTH  ·  BEAUTY',
    names: ['Coastline Pharmacy', 'Canyon Drug', 'Harbor Apothecary', 'Seaside Chemist', 'Bayview Pharmacy', 'Mesa Health Pharmacy'],
    fascia: 0xf4f6f3, ink: 0x1d6a4a, awning: [0x2f8a5f, 0x2f8a5f], awningStyle: 'solid', font: 'sans', interior: 'shelves', wall: 0xf0f2ee,
    slidingDoor: true, patio: false, blade: 0.8,
  },
  hardware: {
    trade: 'TOOLS  ·  PAINT  ·  SUPPLIES',
    names: ['Nuts & Bolts Supply', 'Tidewater Hardware', 'Ridge Tool & Paint', 'Anchor Supply Co.', 'Main Street Hardware', 'Plank & Nail'],
    fascia: 0xb23a2a, ink: 0xfaf1dc, awning: [0xb23a2a, 0xf2e6cf], awningStyle: 'striped', font: 'slab', interior: 'shelves', wall: 0xd8d2c2,
    slidingDoor: true, patio: false, blade: 0.3,
  },
  boutique: {
    trade: 'CLOTHING  ·  ACCESSORIES',
    names: ['Linen & Lace', 'Driftwood Boutique', 'Sandpiper Threads', 'Salt Mode', 'Coastal Thread Co.', 'Juniper Atelier'],
    fascia: 0x1c1c1e, ink: 0xe9dcc4, awning: [0x1f1f22, 0x1f1f22], awningStyle: 'solid', font: 'serif', interior: 'racks', wall: 0xf3eee6,
    slidingDoor: false, patio: false, blade: 0.3,
  },
  cafe: {
    trade: 'ESPRESSO  ·  BREAKFAST  ·  LUNCH',
    names: ['Second Pour Coffee', 'Bean Shore Coffee', 'Morning Fog Cafe', 'Copper Kettle Cafe', 'Steam & Salt', 'Pier Pressure Coffee'],
    fascia: 0x4a2f24, ink: 0xf1dfc0, awning: [0x6d3a2a, 0xeadcc3], awningStyle: 'overhang', font: 'serif', interior: 'counter', wall: 0xc9a582,
    slidingDoor: false, patio: true, blade: 0.7,
  },
  deli: {
    trade: 'SANDWICHES  ·  CHEESE  ·  PROVISIONS',
    names: ['Salt & Rye Deli', 'Big Wave Sandwiches', 'Cutting Board Deli', 'Corner Larder', 'Harbor Provisions', 'Main Line Deli'],
    fascia: 0x1f4a33, ink: 0xf2e1b5, awning: [0x1f4a33, 0xf0e4c6], awningStyle: 'overhang', font: 'slab', interior: 'counter', wall: 0xe3d8bd,
    slidingDoor: false, patio: true, blade: 0.5,
  },
  bikes: {
    trade: 'BICYCLES  ·  REPAIRS  ·  RENTALS',
    names: ['Spoke & Chain Cycles', 'Coast Cruisers', 'Gear Shed Bikes', 'Freewheel Bicycles', 'Canyon Spokes', 'Tailwind Cycle Works'],
    fascia: 0xe0a526, ink: 0x1d1d1d, awning: [0x2c2c2e, 0xe0a526], awningStyle: 'striped', font: 'condensed', interior: 'walls', wall: 0xcfd2cf,
    slidingDoor: false, patio: false, blade: 0.6,
  },
  records: {
    trade: 'VINYL  ·  TAPES  ·  TURNTABLES',
    names: ['Needle Drop Records', 'B-Side Vinyl', 'Groove Harbor', 'Static Wax Records', 'Longplay Music', 'Low End Records'],
    fascia: 0x6a2c5f, ink: 0xf6d56b, awning: [0x6a2c5f, 0x6a2c5f], awningStyle: 'solid', font: 'condensed', interior: 'racks', wall: 0x3c3a44,
    slidingDoor: false, patio: false, blade: 0.7,
  },
  icecream: {
    trade: 'ICE  CREAM  ·  SHAKES  ·  CONES',
    names: ['Two Scoops Creamery', 'Sea Salt Scoops', 'Sundae Shore', 'Cold Front Ice Cream', 'Shoreline Creamery', 'Whipped Tide'],
    fascia: 0xf7d9e0, ink: 0xb0335a, awning: [0xe58aa6, 0xfbf3ef], awningStyle: 'scalloped', font: 'script', interior: 'counter', wall: 0xf6e7ea,
    slidingDoor: false, patio: true, blade: 0.8,
  },
  gallery: {
    trade: 'CONTEMPORARY  ART',
    names: ['Westlight Gallery', 'Blue Hour Gallery', 'Canvas Coast', 'Studio Tidepool', 'Ochre Room Gallery', 'North Light Arts'],
    fascia: 0xf5f4f0, ink: 0x222222, awning: [0x2a2a2a, 0x2a2a2a], awningStyle: 'solid', font: 'sans', interior: 'walls', wall: 0xf7f6f2,
    slidingDoor: false, patio: false, blade: 0.2,
  },
  laundromat: {
    trade: 'COIN  LAUNDRY  ·  WASH  &  FOLD',
    names: ['Suds Coin Laundry', 'Fresh Fold Laundromat', 'Bubbles Wash & Fold', 'Tumble Dry Laundry', 'Clean Break Laundry', 'Soap Opera Laundry'],
    fascia: 0x2f6fb3, ink: 0xffffff, awning: [0x2f6fb3, 0xe9f1f8], awningStyle: 'striped', font: 'sans', interior: 'machines', wall: 0xe8eef0,
    slidingDoor: true, patio: false, blade: 0.5,
  },
  market: {
    trade: 'GROCERY  ·  PRODUCE  ·  DELI',
    names: ['Sunny Day Market', 'Corner Fresh Market', 'Harvest Moon Grocer', 'Pacific Pantry', 'Orchard Lane Market', 'Green Basket Grocer'],
    fascia: 0x2e6b39, ink: 0xfff4d6, awning: [0x3c8a49, 0xf3ecd8], awningStyle: 'striped', font: 'slab', interior: 'shelves', wall: 0xeee8d8,
    slidingDoor: true, patio: false, blade: 0.4,
  },
};

export const SHOP_TYPES = Object.keys(SHOP_CATALOG) as readonly ShopType[];

export const SHOP_SIGN_NAMES: readonly string[] = SHOP_TYPES.flatMap((type) => SHOP_CATALOG[type].names);

export const REAL_BRANDS = [
  'starbucks', 'peet', 'dunkin', 'tim hortons', 'blue bottle', 'philz', 'coffee bean', 'walgreens', 'cvs', 'rite aid',
  'home depot', 'lowe', 'ace hardware', 'true value', 'barnes', 'borders', 'zara', 'h&m', 'uniqlo', 'gap',
  'quiksilver', 'billabong', 'rip curl', 'o\'neill', 'hurley', 'volcom', 'patagonia', 'roxy', 'subway', 'panera',
  'baskin', 'ben & jerry', 'cold stone', 'dairy queen', 'haagen', 'trader joe', 'whole foods', 'safeway', 'ralphs', 'vons',
  'kroger', 'albertsons', '7-eleven', 'tower records', 'amoeba', 'trek', 'specialized', 'schwinn', 'gucci', 'prada',
  'nike', 'adidas', 'apple', 'sephora', 'paris baguette', 'jamba', 'pinkberry', 'gagosian', 'pace gallery', 'laundry express',
] as const;

const BRAND_PATTERNS = REAL_BRANDS.map((brand) => new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'));

export const namesRealBrand = (name: string): boolean => BRAND_PATTERNS.some((pattern) => pattern.test(name));
