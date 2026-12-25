export const BOOT_GATE = { longestWaitMs: 10_000 } as const;

const settled = (): Promise<void> => Promise.resolve();

let armed = false;
let awaited = false;
let release: (() => void) | null = null;
let admit: (() => void) | null = null;
let gate = settled();
let people = settled();

export function armBootGate(): void {
  if (armed) return;
  armed = true;
  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  people = new Promise<void>((resolve) => {
    admit = resolve;
  });
}

export function awaitPeople(download: Promise<unknown>): void {
  if (!armed) return;
  awaited = true;
  const done = (): void => {
    clearTimeout(limit);
    admit?.();
  };
  const limit = setTimeout(done, BOOT_GATE.longestWaitMs);
  void download.then(done, done);
}

export function releaseBootGate(): void {
  if (!armed) return;
  const done = release;
  release = null;
  done?.();
  if (!awaited) admit?.();
}

export function whenBootSettled(): Promise<void> {
  return gate;
}

export function whenPeopleMayLoad(): Promise<void> {
  return Promise.race([gate, people]);
}

export function whenSceneryMayLoad(): Promise<void> {
  return Promise.all([gate, people]).then(() => undefined);
}

export function resetBootGateForTest(): void {
  armed = false;
  awaited = false;
  release = null;
  admit = null;
  gate = settled();
  people = settled();
}
