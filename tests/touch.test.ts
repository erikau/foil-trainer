import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Input } from '../src/engine/input.ts';

/** Just enough of a browser for the input code. */
class Key extends EventTarget {
  on = new Set<string>();
  classList = { add: (c: string) => this.on.add(c), toggle: (c: string, v: boolean) => (v ? this.on.add(c) : this.on.delete(c)) };
  setPointerCapture(): void { /* nothing to capture */ }
}
const page = new EventTarget();
const finger = (e: EventTarget, type: string, id: number) => e.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: id, pointerType: 'touch', button: 0 }));

describe('fingers', () => {
  let input: Input, water: Key, press: Key, front: Key, left: Key;
  let holdTo: (k: Key, code: string) => void;
  beforeEach(async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, documentElement: new Key() }));
    const { holdKey } = await import('../src/engine/touch.ts');
    input = new (await import('../src/engine/input.ts')).Input();
    holdTo = (k, code) => { holdKey(k as unknown as HTMLElement, code, input); };
    const make = (code: string) => { const k = new Key(); holdTo(k, code); return k; };
    [water, press, front, left] = ['Space', 'Space', 'KeyD', 'ArrowLeft'].map(make);
  });

  it('holds while the finger is down and lets go when it lifts', () => {
    finger(press, 'pointerdown', 1);
    expect(input.read().press).toBe(true);
    expect(input.read().press).toBe(true);
    expect(press.on.has('held')).toBe(true);
    finger(press, 'pointerup', 1);
    finger(press, 'lostpointercapture', 1);
    expect(input.read().press).toBe(false);
    expect(press.on.has('held')).toBe(false);
  });
  it('presses, trims and leans at the same time', () => {
    finger(press, 'pointerdown', 1); finger(front, 'pointerdown', 2); finger(left, 'pointerdown', 3);
    expect(input.read()).toEqual({ press: true, foot: 1, lean: -1 });
    finger(front, 'pointerup', 2);
    expect(input.read()).toEqual({ press: true, foot: 0, lean: -1 });
  });
  it('keeps pressing until the last of two pressing fingers lifts', () => {
    finger(press, 'pointerdown', 1); finger(water, 'pointerdown', 2);
    finger(press, 'pointerup', 1);
    expect(input.read().press).toBe(true);
    finger(water, 'pointercancel', 2);
    expect(input.read().press).toBe(false);
  });
  it('works the wing and the board at the same time', () => {
    const [up, sheet] = ['KeyE', 'KeyW'].map((code) => { const k = new Key(); holdTo(k, code); return k; });
    finger(up, 'pointerdown', 1); finger(sheet, 'pointerdown', 2); finger(left, 'pointerdown', 3);
    expect(input.readWing()).toEqual({ press: false, foot: 0, lean: -1, sheet: 1, lift: true });
    finger(up, 'pointerup', 1); finger(sheet, 'pointerup', 2);
    expect(input.readWing()).toEqual({ press: false, foot: 0, lean: -1, sheet: 0, lift: false });
  });
  it('counts a tap shorter than a frame once', () => {
    finger(press, 'pointerdown', 1); finger(press, 'pointerup', 1);
    expect(input.read().press).toBe(true);
    expect(input.read().press).toBe(false);
  });
  it('lets go of everything when the page loses focus', () => {
    finger(press, 'pointerdown', 1);
    page.dispatchEvent(new Event('blur'));
    expect(input.read().press).toBe(false);
  });
  it('A and D are the feet, the arrows lean', () => {
    const read = (code: string) => {
      const send = (type: string) => page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }));
      send('keydown'); const c = input.read(); send('keyup');
      return c;
    };
    expect(read('KeyA')).toEqual({ press: false, foot: -1, lean: 0 });
    expect(read('KeyD')).toEqual({ press: false, foot: 1, lean: 0 });
    expect(read('ArrowLeft')).toEqual({ press: false, foot: 0, lean: -1 });
    expect(read('ArrowRight')).toEqual({ press: false, foot: 0, lean: 1 });
  });
  it('a long press opens no menu or magnifier', () => {
    expect(finger(water, 'touchstart', 1)).toBe(false);
    expect(finger(water, 'contextmenu', 1)).toBe(false);
  });
});
