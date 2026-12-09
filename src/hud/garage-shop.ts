import { GARAGE_UPGRADES, type GarageProgress, type GarageUpgradeId } from '../../sim/world/garage-upgrades.ts';
import { createSwapText } from './swap-text.ts';

const cashText = (amount: number): string => '$' + amount.toLocaleString('en-US');

export function createGarageShop() {
  const element = document.createElement('div');
  element.className = 'garage-shop';
  const cash = createSwapText('garage-cash', '$0');
  cash.element.setAttribute('aria-live', 'polite');
  const balance = document.createElement('div');
  balance.className = 'garage-balance';
  balance.append('Drift cash', cash.element);
  const handlers: ((id: GarageUpgradeId) => void)[] = [];

  const cards = GARAGE_UPGRADES.map((upgrade) => {
    const row = document.createElement('div');
    row.className = 'upgrade-row';
    const info = document.createElement('div');
    const name = document.createElement('strong'), description = document.createElement('small');
    name.textContent = upgrade.name;
    description.textContent = upgrade.description;
    info.append(name, description);
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'route-choice upgrade-action';
    action.addEventListener('click', () => {
      for (const handler of handlers) handler(upgrade.id);
    });
    row.append(info, action);
    return { upgrade, row, action };
  });
  const hint = document.createElement('small');
  hint.className = 'garage-hint';
  hint.textContent = 'Bank drifts in Malibu to earn cash.';
  element.append(balance, ...cards.map((card) => card.row), hint);

  return {
    element,
    set(progress: GarageProgress) {
      cash.set(cashText(progress.cash));
      for (const { upgrade, row, action } of cards) {
        const owned = progress.owned.includes(upgrade.id), fitted = progress.fitted.includes(upgrade.id);
        const label = fitted ? 'Remove' : owned ? 'Install' : 'Buy ' + cashText(upgrade.price);
        action.textContent = label;
        action.setAttribute('aria-label', label + ' · ' + upgrade.name);
        action.disabled = !owned && progress.cash < upgrade.price;
        row.toggleAttribute('data-fitted', fitted);
      }
    },
    onSelect(handler: (id: GarageUpgradeId) => void) { handlers.push(handler); },
  };
}
