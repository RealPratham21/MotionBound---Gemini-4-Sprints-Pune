import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KeyboardMouseInput } from './KeyboardMouseInput';

type Listener = (event: unknown) => void;

class FakeTarget {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

describe('KeyboardMouseInput edge handling', () => {
  const originalWindow = globalThis.window;
  let fakeWindow: FakeTarget;
  let fakeCanvas: FakeTarget;
  let input: KeyboardMouseInput;

  beforeEach(() => {
    fakeWindow = new FakeTarget();
    fakeCanvas = new FakeTarget();
    Object.defineProperty(globalThis, 'window', {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });
    input = new KeyboardMouseInput(
      fakeCanvas as unknown as HTMLElement,
      (x, y) => ({ x, y }),
      640,
      360,
    );
  });

  afterEach(() => {
    input.dispose();
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('fires shoot as a one-shot event and rearms only on mouse release', () => {
    fakeCanvas.dispatch('mousedown', { button: 0, clientX: 800, clientY: 300 });
    const first = input.sample(16);
    expect(first.shoot).toBe(true);
    expect(first.aimX).toBe(800);
    expect(first.aimY).toBe(300);

    // Holding left mouse does not re-trigger shoot
    const held = input.sample(16);
    expect(held.shoot).toBe(false);

    // Duplicate mousedown while held does not re-trigger shoot
    fakeCanvas.dispatch('mousedown', { button: 0, clientX: 820, clientY: 310 });
    expect(input.sample(16).shoot).toBe(false);

    // Releasing rearms the next shot
    fakeWindow.dispatch('mouseup', { button: 0 });
    fakeCanvas.dispatch('mousedown', { button: 0, clientX: 820, clientY: 310 });
    expect(input.sample(16).shoot).toBe(true);
  });

  it('emits jump on initial key press only and clears stale state on blur', () => {
    fakeWindow.dispatch('keydown', {
      code: 'Space',
      preventDefault: () => undefined,
    });
    expect(input.sample(16).jump).toBe(true);
    expect(input.sample(16).jump).toBe(false);

    // Repeated keydown while held does not emit another jump
    fakeWindow.dispatch('keydown', {
      code: 'Space',
      preventDefault: () => undefined,
    });
    expect(input.sample(16).jump).toBe(false);

    // Hold movement and shield, then blur window
    fakeWindow.dispatch('keydown', {
      code: 'KeyD',
      preventDefault: () => undefined,
    });
    fakeWindow.dispatch('keydown', {
      code: 'ShiftLeft',
      preventDefault: () => undefined,
    });
    expect(input.sample(16).move).toBe(1);
    expect(input.sample(16).shield).toBe(true);

    fakeWindow.dispatch('blur', {});
    const afterBlur = input.sample(16);
    expect(afterBlur.move).toBe(0);
    expect(afterBlur.shield).toBe(false);
    expect(afterBlur.jump).toBe(false);
    expect(afterBlur.shoot).toBe(false);
  });
});
