import type { InputSourceMode, PlayerInput } from '../types';
import type { InputAdapter } from './InputAdapter';

/**
 * Delegates per-tick sampling to the active player input source while keeping
 * ArenaScene independent of whether controls come from keyboard/mouse or webcam.
 */
export class SwitchableInput implements InputAdapter {
  private mode: InputSourceMode;
  private readonly keyboard: InputAdapter;
  private readonly gesture: InputAdapter;

  constructor(
    keyboard: InputAdapter,
    gesture: InputAdapter,
    initialMode: InputSourceMode = 'keyboard-mouse',
  ) {
    this.keyboard = keyboard;
    this.gesture = gesture;
    this.mode = initialMode;
  }

  getMode(): InputSourceMode {
    return this.mode;
  }

  setMode(nextMode: InputSourceMode): void {
    if (this.mode === nextMode) {
      return;
    }
    this.keyboard.reset();
    this.gesture.reset();
    this.mode = nextMode;
  }

  sample(dtMs: number): PlayerInput {
    return this.mode === 'gesture'
      ? this.gesture.sample(dtMs)
      : this.keyboard.sample(dtMs);
  }

  reset(): void {
    this.keyboard.reset();
    this.gesture.reset();
  }

  dispose(): void {
    this.keyboard.dispose();
    this.gesture.dispose();
  }
}
