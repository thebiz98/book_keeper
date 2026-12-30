import { act } from 'react';

export const focus = (el: HTMLElement) => act(() => el.focus());
/** Moves focus to `next`, so the field being left gets a real blur with `relatedTarget`. */
export const blurTo = (next: HTMLElement) => act(() => next.focus());
