import {
  PLAYER_VEHICLE_IDS,
  PLAYER_VEHICLES,
  type PlayerVehicleId,
  type VehicleCollectionState,
} from '../../sim/vehicle-catalog.ts';
import { formatCollectionSummary, formatVehicleCards } from './garage-vehicles-format.ts';
import '../styles/garage-vehicles.css';

export interface GarageVehiclesPanel {
  readonly element: HTMLElement;
  set(state: VehicleCollectionState, cash: number, careerRank: number): void;
  onSelect(handler: (id: PlayerVehicleId) => void): void;
  onHover(handler: (id: PlayerVehicleId | null) => void): void;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

interface VehicleCardDom {
  readonly id: PlayerVehicleId;
  readonly card: HTMLElement;
  readonly category: HTMLSpanElement;
  readonly meta: HTMLSpanElement;
  readonly name: HTMLElement;
  readonly tagline: HTMLElement;
  readonly action: HTMLButtonElement;
}

export function createGarageVehiclesPanel(): GarageVehiclesPanel {
  const element = make('section', 'garage-vehicles-panel');
  element.setAttribute('aria-label', 'Showroom vehicles');

  const header = make('div', 'gv-header');
  const title = make('span', 'gv-heading', 'SHOWROOM FLEET');
  const summary = make('span', 'gv-summary', '1 / 4 OWNED');
  header.append(title, summary);

  const list = make('div', 'gv-list');
  const selectHandlers: ((id: PlayerVehicleId) => void)[] = [];
  const hoverHandlers: ((id: PlayerVehicleId | null) => void)[] = [];

  const emitSelect = (id: PlayerVehicleId): void => {
    for (const handler of selectHandlers) handler(id);
  };
  const emitHover = (id: PlayerVehicleId | null): void => {
    for (const handler of hoverHandlers) handler(id);
  };

  const cards: VehicleCardDom[] = PLAYER_VEHICLE_IDS.map((id) => {
    const def = PLAYER_VEHICLES[id];
    const card = make('article', 'gv-card');
    card.dataset['vehicle'] = id;
    card.dataset['status'] = id === 'coupe' ? 'equipped' : 'rank-locked';

    const top = make('div', 'gv-top');
    const category = make('span', 'gv-category', def.category);
    const meta = make('span', 'gv-meta', '');
    top.append(category, meta);

    const main = make('div', 'gv-main');
    const info = make('div', 'gv-info');
    const name = make('strong', 'gv-name', def.name);
    const tagline = make('small', 'gv-tagline', def.tagline);
    info.append(name, tagline);

    const action = make('button', 'route-choice gv-action');
    action.type = 'button';
    action.addEventListener('click', () => {
      action.blur();
      emitSelect(id);
    });
    action.addEventListener('focus', () => emitHover(id));
    action.addEventListener('blur', () => emitHover(null));

    card.addEventListener('mouseenter', () => emitHover(id));
    card.addEventListener('mouseleave', () => emitHover(null));

    main.append(info, action);
    card.append(top, main);
    list.append(card);
    return { id, card, category, meta, name, tagline, action };
  });

  const hint = make('small', 'gv-hint', 'Hover any chassis to compare live spec bars. Purchased cars swap in bay immediately.');
  element.append(header, list, hint);

  return {
    element,
    set(state, cash, careerRank) {
      summary.textContent = formatCollectionSummary(state);
      const views = formatVehicleCards(state, cash, careerRank);
      for (const view of views) {
        const ref = cards.find((entry) => entry.id === view.id);
        if (!ref) continue;
        ref.card.dataset['status'] = view.status;
        ref.category.textContent = view.category;
        ref.meta.textContent = view.metaLabel;
        ref.name.textContent = view.name;
        ref.tagline.textContent = view.tagline;
        ref.action.textContent = view.actionLabel;
        ref.action.disabled = view.disabled;
        ref.action.setAttribute('aria-pressed', String(view.status === 'equipped'));
        ref.action.setAttribute('aria-label', `${view.actionLabel} · ${view.name} (${view.category})`);
      }
    },
    onSelect(handler) {
      selectHandlers.push(handler);
    },
    onHover(handler) {
      hoverHandlers.push(handler);
    },
  };
}
