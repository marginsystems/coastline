export type MakerCredit = Pick<HTMLAnchorElement, 'href' | 'addEventListener'>;

export function wireMakerCredit(credit: MakerCredit | null, arcade: unknown): void {
  if (!credit) return;
  credit.addEventListener('pointerdown', (event) => event.stopPropagation());
  credit.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.stopPropagation();
  });
  const open: unknown = typeof arcade === 'object' && arcade !== null ? Reflect.get(arcade, 'open') : null;
  if (typeof open !== 'function') return;
  credit.addEventListener('click', (event) => {
    if (Reflect.apply(open, arcade, [credit.href]) !== false) event.preventDefault();
  });
}
