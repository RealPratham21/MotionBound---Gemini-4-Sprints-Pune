import type { PlayerInput } from '../types';

export interface InputAdapter {
  sample(dtMs: number): PlayerInput;
  reset(): void;
  dispose(): void;
}
