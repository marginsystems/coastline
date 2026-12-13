let armed = false;
let release: (() => void) | null = null;
let gate: Promise<void> = Promise.resolve();

export function armBootGate(): void {
  if (armed) return;
  armed = true;
  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
}

export function releaseBootGate(): void {
  if (!armed) return;
  const done = release;
  release = null;
  done?.();
}

export function whenBootSettled(): Promise<void> {
  return gate;
}

export function resetBootGateForTest(): void {
  armed = false;
  release = null;
  gate = Promise.resolve();
}
