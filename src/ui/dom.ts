/**
 * Small DOM helpers shared by every screen. The HUD is refreshed every frame, so its writes
 * go through `setText` and `setStyle`, which leave the page alone when nothing changed: a
 * write of the same text still replaces the node and makes the browser lay the page out again.
 */

/** A required element of index.html; a missing one is a build mistake, so it throws. */
export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Required UI element #${id} is missing.`);
  return found as T;
}

/** Set an element's text, only if it differs from what is shown. */
export function setText(target: HTMLElement, text: string) {
  if (target.textContent !== text) target.textContent = text;
}

/** Set one inline style property, only if it differs from what is set. */
export function setStyle(
  target: HTMLElement,
  property: 'width' | 'height' | 'left' | 'top' | 'opacity' | 'transform',
  value: string,
) {
  if (target.style[property] !== value) target.style[property] = value;
}

/** Set a CSS variable on an element, only if it differs from what is set. */
export function setVariable(target: HTMLElement, name: `--${string}`, value: string) {
  if (target.style.getPropertyValue(name) !== value) target.style.setProperty(name, value);
}

/**
 * A bar's fill as a percentage of its track, clamped to 0 to 100 and rounded to a tenth, so
 * the value read back from the style is the one written.
 */
export const percent = (value: number) =>
  `${Math.round(Math.max(0, Math.min(100, value)) * 10) / 10}%`;
