export const GUEST = {
  tokenKey: 'owa:guest_token',
  nameKey: 'owa:nick',
  tokenBytes: 16,
  firstNumber: 1000,
  numbers: 9000,
} as const;

export interface GuestStore {
  read(key: string): string | null;
  write(key: string, value: string): unknown;
}

export interface GuestTag {
  readonly name: string;
  readonly token: string;
}

const newToken = (): string => [...crypto.getRandomValues(new Uint8Array(GUEST.tokenBytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const newName = (): string => `Guest ${GUEST.firstNumber + Math.floor(Math.random() * GUEST.numbers)}`;

export function createGuest(store: GuestStore): () => GuestTag {
  const made = new Map<string, string>();
  const keep = (key: string, make: () => string): string => {
    const known = store.read(key) || made.get(key);
    if (known) return known;
    const value = make();
    made.set(key, value);
    store.write(key, value);
    return value;
  };
  return () => ({ name: keep(GUEST.nameKey, newName), token: keep(GUEST.tokenKey, newToken) });
}
