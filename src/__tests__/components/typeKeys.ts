import { setInput } from '../pages/helpers';

/** One input event per character, each added to what the box shows now. */
export function typeKeys(el: HTMLInputElement, text: string): void {
  setInput(el, '');
  for (const ch of text) setInput(el, el.value + ch);
}
