import { CAR_TUNE_IDS, carTuneFor, parseTuneId, TUNE_STORAGE_KEY, type CarTuneId } from '../../sim/tuning.ts';

export interface TuneControl {
  readonly element: HTMLElement;
  readonly tune: CarTuneId;
  onChange(handler: (tune: CarTuneId) => void): void;
  set(tune: CarTuneId): void;
}

function readStored(storage: Storage | null): CarTuneId {
  try {
    return parseTuneId(storage?.getItem(TUNE_STORAGE_KEY) ?? null);
  } catch {
    return parseTuneId(null);
  }
}

export function createTuneControl(storage: Storage | null, onPick?: () => void): TuneControl {
  let tune = readStored(storage);
  const handlers: ((tune: CarTuneId) => void)[] = [];
  const element = document.createElement('div');
  element.className = 'settings-group';
  const heading = document.createElement('div');
  heading.className = 'label';
  heading.textContent = 'Handling';
  const row = document.createElement('div');
  row.className = 'tune-options';
  const buttons: { readonly value: CarTuneId; readonly button: HTMLButtonElement }[] = [];
  for (const id of CAR_TUNE_IDS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quality-option';
    button.textContent = carTuneFor(id).name;
    button.addEventListener('click', () => {
      button.blur();
      commit(id);
      onPick?.();
    });
    buttons.push({ value: id, button });
    row.append(button);
  }
  element.append(heading, row);

  function show(): void {
    for (const entry of buttons) entry.button.classList.toggle('active', entry.value === tune);
  }

  function commit(next: CarTuneId): void {
    tune = next;
    try {
      storage?.setItem(TUNE_STORAGE_KEY, next);
    } catch {
      show();
    }
    show();
    for (const handler of handlers) handler(tune);
  }

  show();

  return {
    element,
    get tune() { return tune; },
    onChange(handler) { handlers.push(handler); },
    set: commit,
  };
}
