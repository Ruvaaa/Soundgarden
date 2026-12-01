import type { KeyboardEvent } from 'react';

/** Arrow-key navigation for a role="radiogroup" (focus moves and selects, like native radios). */
export function radioKeyDown(e: KeyboardEvent<HTMLElement>): void {
  const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
  const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
  if (!forward && !back) return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])'));
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (index < 0 || items.length === 0) return;
  e.preventDefault();
  const next = items[(index + (forward ? 1 : -1) + items.length) % items.length];
  next?.focus();
  next?.click();
}
