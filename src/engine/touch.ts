import type { Input } from './input.ts';

/** True when the player uses fingers. Starts from the device, then follows the first touch. */
export const touch = { on: matchMedia('(pointer: coarse)').matches };
const mark = () => document.documentElement.classList.toggle('touch', touch.on);
mark();
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !touch.on) { touch.on = true; mark(); } }, true);

/** Makes an element act as a held key. Each finger counts by itself, so several can be down at once. */
export function holdKey(e: HTMLElement, code: string, input: Input): HTMLElement {
  const fingers = new Set<number>();
  const up = (p: PointerEvent) => {
    if (!fingers.delete(p.pointerId)) return;
    input.finger(p.pointerId, null);
    e.classList.toggle('held', fingers.size > 0);
  };
  e.addEventListener('pointerdown', (p) => {
    if (p.pointerType === 'mouse' && p.button !== 0) return;
    // Keep the finger even if it slides off the button.
    try { e.setPointerCapture(p.pointerId); } catch { /* the finger is already gone */ }
    fingers.add(p.pointerId);
    input.finger(p.pointerId, code);
    e.classList.add('held');
  });
  e.addEventListener('pointerup', up);
  e.addEventListener('pointercancel', up);
  e.addEventListener('lostpointercapture', up);
  // No text selection, magnifier or menu on a long press.
  e.addEventListener('touchstart', (t) => t.preventDefault(), { passive: false });
  e.addEventListener('contextmenu', (m) => m.preventDefault());
  return e;
}
