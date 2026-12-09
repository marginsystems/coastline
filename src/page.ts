export const readStorage = (key: string): string | null => { try { return window.localStorage.getItem(key); } catch { return null; } };
export const writeStorage = (key: string, value: string): boolean => { try { window.localStorage.setItem(key, value); return true; } catch { return false; } };

export function element<T extends HTMLElement>(selector: string, type: new () => T): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`missing ${selector}`);
  return found;
}
