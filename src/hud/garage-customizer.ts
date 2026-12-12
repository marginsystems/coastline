import {
  COSMETIC_CATALOG,
  COSMETICS_STORAGE,
  cosmeticPrice,
  findHeadlightTintCosmetic,
  findPaintCosmetic,
  findRimFinishCosmetic,
  findUnderglowCosmetic,
  findWindowTintCosmetic,
  isCosmeticOwned,
  type CosmeticCategory,
  type CosmeticOptionId,
  type CoupeSpecs,
  type GarageCosmetics,
} from '../../sim/garage-cosmetics.ts';
import { evaluateArmoryOffer, GARAGE_ARMORY, type ArmoryOfferId } from '../../sim/garage-armory.ts';
import type { Inventory } from '../../sim/inventory.ts';
import { CAR_TUNE_IDS, carTuneFor, type CarTuneId } from '../../sim/tuning.ts';
import { rarityDef } from '../../sim/weapons.ts';

const SPEC_ROWS = [
  { key: 'topSpeed', label: 'TOP SPEED' },
  { key: 'accel', label: 'ACCEL' },
  { key: 'grip', label: 'GRIP' },
  { key: 'brakes', label: 'BRAKES' },
  { key: 'nitro', label: 'NITRO' },
  { key: 'armor', label: 'ARMOR' },
] as const;

const STUDIO_LIMITS = {
  specMin: 0,
  specMax: 100,
} as const;

export interface CoupeSpecBars {
  readonly element: HTMLElement;
  setSpecs(current: CoupeSpecs, preview?: CoupeSpecs | null): void;
  setTune(id: CarTuneId): void;
  onTune(handler: (id: CarTuneId) => void): void;
}

export interface GarageStylePanel {
  readonly element: HTMLElement;
  set(cosmetics: GarageCosmetics, cash: number): void;
  onSelect(handler: (category: CosmeticCategory, id: CosmeticOptionId) => void): void;
}

export interface GarageArmoryPanel {
  readonly element: HTMLElement;
  set(inv: Inventory, materials: number, cash: number): void;
  onSelect(handler: (id: ArmoryOfferId) => void): void;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function clampSpec(value: number): number {
  return Math.min(STUDIO_LIMITS.specMax, Math.max(STUDIO_LIMITS.specMin, Math.round(value)));
}

function cashTag(amount: number): string {
  return '$' + Math.max(0, Math.floor(amount)).toLocaleString('en-US');
}

export function createCoupeSpecBars(): CoupeSpecBars {
  const element = make('section', 'garage-specs');
  element.setAttribute('aria-label', 'Coupe specifications');

  const tuneRow = make('div', 'garage-tune-row');
  tuneRow.setAttribute('role', 'group');
  tuneRow.setAttribute('aria-label', 'Handling tune');
  const tuneHeading = make('span', 'garage-specs-heading', 'HANDLING');
  const pillGroup = make('div', 'garage-tune-pills');
  const tuneHandlers: ((id: CarTuneId) => void)[] = [];

  const tuneButtons = CAR_TUNE_IDS.map((id) => {
    const button = make('button', 'garage-tune-pill', carTuneFor(id).name);
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      button.blur();
      for (const handler of tuneHandlers) handler(id);
    });
    pillGroup.append(button);
    return { id, button };
  });
  tuneRow.append(tuneHeading, pillGroup);

  const list = make('div', 'garage-spec-list');
  const rows = SPEC_ROWS.map((spec) => {
    const row = make('div', 'garage-spec-row');
    row.dataset['delta'] = 'flat';
    const label = make('span', 'garage-spec-label', spec.label);
    const track = make('div', 'garage-spec-track');
    const fill = make('span', 'garage-spec-fill');
    const delta = make('span', 'garage-spec-delta');
    track.append(fill, delta);
    const readout = make('span', 'garage-spec-readout');
    const valueText = make('span', 'garage-spec-value', '0');
    const diffText = make('span', 'garage-spec-diff', '');
    readout.append(valueText, diffText);
    row.append(label, track, readout);
    list.append(row);
    return { key: spec.key, row, fill, delta, valueText, diffText };
  });

  element.append(tuneRow, list);

  return {
    element,
    setSpecs(current, preview = null) {
      const target = preview ?? current;
      for (const item of rows) {
        const cur = clampSpec(current[item.key]);
        const next = clampSpec(target[item.key]);
        const diff = next - cur;
        const baseFrac = Math.min(cur, next) / STUDIO_LIMITS.specMax;
        const diffFrac = Math.abs(diff) / STUDIO_LIMITS.specMax;
        item.fill.style.transform = `scaleX(${baseFrac.toFixed(3)})`;
        item.delta.style.left = `${(baseFrac * 100).toFixed(1)}%`;
        item.delta.style.transform = `scaleX(${diffFrac.toFixed(3)})`;
        item.row.dataset['delta'] = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
        item.valueText.textContent = String(next);
        item.diffText.textContent = diff > 0 ? `+${diff}` : diff < 0 ? String(diff) : '';
      }
    },
    setTune(id) {
      for (const entry of tuneButtons) {
        const active = entry.id === id;
        entry.button.classList.toggle('active', active);
        entry.button.setAttribute('aria-pressed', String(active));
      }
    },
    onTune(handler) {
      tuneHandlers.push(handler);
    },
  };
}

interface StyleButtonRef {
  readonly category: CosmeticCategory;
  readonly id: CosmeticOptionId;
  readonly name: string;
  readonly button: HTMLButtonElement;
  readonly priceTag: HTMLSpanElement;
}

export function createGarageStylePanel(): GarageStylePanel {
  const element = make('div', 'garage-style-panel');
  const handlers: ((category: CosmeticCategory, id: CosmeticOptionId) => void)[] = [];
  const controls: StyleButtonRef[] = [];

  const emit = (category: CosmeticCategory, id: CosmeticOptionId): void => {
    for (const handler of handlers) handler(category, id);
  };

  const makeGroup = (title: string): { readonly section: HTMLElement; readonly status: HTMLSpanElement } => {
    const section = make('section', 'garage-style-group');
    const head = make('div', 'garage-style-head');
    const label = make('span', 'garage-style-title', title);
    const status = make('span', 'garage-style-active');
    head.append(label, status);
    section.append(head);
    element.append(section);
    return { section, status };
  };

  const paintGroup = makeGroup('Paint');
  const paintGrid = make('div', 'garage-swatch-grid paint-grid');
  for (const paint of COSMETIC_CATALOG.paint) {
    const button = make('button', 'garage-swatch-btn');
    button.type = 'button';
    button.style.setProperty('--swatch', paint.swatch);
    const chip = make('span', 'garage-swatch-chip');
    const priceTag = make('span', 'garage-swatch-price');
    button.append(chip, priceTag);
    button.addEventListener('click', () => {
      button.blur();
      emit('paint', paint.id);
    });
    paintGrid.append(button);
    controls.push({ category: 'paint', id: paint.id, name: paint.name, button, priceTag });
  }
  paintGroup.section.append(paintGrid);

  const glowGroup = makeGroup('Underglow');
  const glowGrid = make('div', 'garage-swatch-grid underglow-grid');
  for (const glow of COSMETIC_CATALOG.underglow) {
    const button = make('button', 'garage-swatch-btn');
    button.type = 'button';
    button.style.setProperty('--swatch', glow.swatch);
    if (glow.id === 'off') button.dataset['off'] = 'true';
    const chip = make('span', 'garage-swatch-chip');
    const priceTag = make('span', 'garage-swatch-price');
    button.append(chip, priceTag);
    button.addEventListener('click', () => {
      button.blur();
      emit('underglow', glow.id);
    });
    glowGrid.append(button);
    controls.push({ category: 'underglow', id: glow.id, name: glow.name, button, priceTag });
  }
  glowGroup.section.append(glowGrid);

  const addChipGroup = (
    title: string,
    gridClass: string,
    category: 'rimFinish' | 'windowTint' | 'headlightTint',
    items: readonly { readonly id: CosmeticOptionId; readonly name: string; readonly shortName: string; readonly swatch: string }[],
  ): HTMLSpanElement => {
    const group = makeGroup(title);
    const grid = make('div', `garage-chip-grid ${gridClass}`);
    for (const item of items) {
      const button = make('button', 'garage-chip-btn');
      button.type = 'button';
      button.style.setProperty('--swatch', item.swatch);
      const dot = make('span', 'garage-chip-dot');
      const nameSpan = make('span', 'garage-chip-name', item.shortName);
      const priceTag = make('span', 'garage-chip-price');
      button.append(dot, nameSpan, priceTag);
      button.addEventListener('click', () => {
        button.blur();
        emit(category, item.id);
      });
      grid.append(button);
      controls.push({ category, id: item.id, name: item.name, button, priceTag });
    }
    group.section.append(grid);
    return group.status;
  };

  const rimStatus = addChipGroup('Rim Finish', 'rim-grid', 'rimFinish', COSMETIC_CATALOG.rimFinish);
  const tintStatus = addChipGroup('Window Tint', 'tint-grid', 'windowTint', COSMETIC_CATALOG.windowTint);
  const headlightStatus = addChipGroup('Headlights', 'headlight-grid', 'headlightTint', COSMETIC_CATALOG.headlightTint);

  return {
    element,
    set(cosmetics, cash) {
      const safeCash = Number.isFinite(cash) ? Math.max(0, Math.floor(cash)) : 0;
      paintGroup.status.textContent = findPaintCosmetic(cosmetics.paint).name;
      const glowUnlocked = cosmetics.owned.includes(COSMETICS_STORAGE.underglowKitKey);
      glowGroup.status.textContent = glowUnlocked
        ? findUnderglowCosmetic(cosmetics.underglow).name
        : `Kit ${cashTag(COSMETICS_STORAGE.underglowKitPrice)}`;
      rimStatus.textContent = findRimFinishCosmetic(cosmetics.rimFinish).name;
      tintStatus.textContent = findWindowTintCosmetic(cosmetics.windowTint).name;
      headlightStatus.textContent = findHeadlightTintCosmetic(cosmetics.headlightTint).name;

      for (const control of controls) {
        const selected = cosmetics[control.category] === control.id;
        const owned = isCosmeticOwned(cosmetics, control.category, control.id);
        const price = cosmeticPrice(control.category, control.id);
        const locked = !owned && price > 0;
        const affordable = !locked || safeCash >= price;
        control.button.setAttribute('aria-pressed', String(selected));
        control.button.classList.toggle('active', selected);
        control.button.toggleAttribute('data-locked', locked);
        control.button.dataset['affordable'] = String(affordable);
        control.button.disabled = locked && !affordable;
        control.priceTag.textContent = locked ? cashTag(price) : '';
        const statusText = selected ? 'Equipped' : owned ? 'Owned' : `Unlock ${cashTag(price)}`;
        const fullLabel = `${control.name} · ${statusText}`;
        control.button.title = fullLabel;
        control.button.setAttribute('aria-label', fullLabel);
      }
    },
    onSelect(handler) {
      handlers.push(handler);
    },
  };
}

export function createGarageArmoryPanel(): GarageArmoryPanel {
  const element = make('div', 'garage-armory-panel');
  const handlers: ((id: ArmoryOfferId) => void)[] = [];

  const weaponHeading = make('div', 'armory-section-label', 'WEAPONS');
  const supplyHeading = make('div', 'armory-section-label', 'SUPPLIES');
  const weaponList = make('div', 'armory-list');
  const supplyList = make('div', 'armory-list');

  const rows = GARAGE_ARMORY.map((offer) => {
    const row = make('div', 'armory-row');
    row.dataset['kind'] = offer.kind === 'weapon' ? 'weapon' : 'supply';

    const info = make('div', 'armory-info');
    const titleLine = make('div', 'armory-title-line');
    const name = make('strong', 'armory-name', offer.name);
    const badge = make('span', 'armory-badge');
    titleLine.append(name, badge);
    const description = make('small', 'armory-desc', offer.description);
    info.append(titleLine, description);

    const action = make('button', 'route-choice armory-action');
    action.type = 'button';
    action.addEventListener('click', () => {
      action.blur();
      for (const handler of handlers) handler(offer.id);
    });

    row.append(info, action);
    if (offer.kind === 'weapon') weaponList.append(row);
    else supplyList.append(row);
    return { id: offer.id, row, badge, description, action };
  });

  element.append(weaponHeading, weaponList, supplyHeading, supplyList);

  return {
    element,
    set(inv, materials, cash) {
      for (const entry of rows) {
        const view = evaluateArmoryOffer(inv, materials, cash, entry.id);
        entry.description.textContent = view.description;
        entry.action.textContent = view.actionLabel;
        entry.action.disabled = !view.available || !view.affordable;
        entry.action.setAttribute('aria-label', `${view.actionLabel} · ${view.name}`);
        entry.row.toggleAttribute('data-maxed', view.maxed);
        entry.row.toggleAttribute('data-owned', view.currentRarity !== null);
        entry.row.dataset['affordable'] = String(view.affordable);

        const badgeRarity = view.currentRarity ?? view.nextRarity;
        if (badgeRarity) {
          const def = rarityDef(badgeRarity);
          entry.badge.textContent = def.name.toUpperCase();
          entry.badge.style.setProperty('--rarity-color', def.color);
          entry.badge.dataset['tier'] = badgeRarity;
          entry.badge.hidden = false;
        } else {
          entry.badge.textContent = view.stockLabel;
          entry.badge.style.removeProperty('--rarity-color');
          delete entry.badge.dataset['tier'];
          entry.badge.hidden = view.stockLabel.length === 0;
        }
      }
    },
    onSelect(handler) {
      handlers.push(handler);
    },
  };
}
