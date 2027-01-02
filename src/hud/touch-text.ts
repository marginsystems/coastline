const KEY_HINT = /\[[^\]]{1,5}\]\s*/g;

export function touchFirst(win: Pick<Window, 'matchMedia'> | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  return typeof win?.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
}

export const TOUCH = touchFirst();

export function keyless(text: string, touch: boolean = TOUCH): string {
  return touch ? text.replace(KEY_HINT, '') : text;
}
