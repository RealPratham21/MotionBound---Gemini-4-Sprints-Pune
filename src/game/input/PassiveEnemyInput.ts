import { createNeutralInput } from '../rules';
import type { PlayerInput } from '../types';
import type { InputAdapter } from './InputAdapter';

/**
 * Phase 1 placeholder opponent input: stands still and never shoots on its own.
 * Replaced by the deterministic CPU state machine in Phase 3.
 */
export class PassiveEnemyInput implements InputAdapter {
  sample(_dtMs: number): PlayerInput {
    return createNeutralInput();
  }

  reset(): void {
    // No state to reset
  }

  dispose(): void {
    // No listeners to clean up
  }
}
