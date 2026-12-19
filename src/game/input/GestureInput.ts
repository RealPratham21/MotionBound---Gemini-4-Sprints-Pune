import { DEFAULT_GAME_CONFIG } from '../config';
import type { PlayerInput } from '../types';
import type { InputAdapter } from './InputAdapter';

export interface GestureInputOptions {
  initialAimX?: number;
  initialAimY?: number;
  staleTimeoutMs?: number;
  aimLerpTauMs?: number;
  now?: () => number;
}

/**
 * Bridges throttled (~15-30 FPS) MediaPipe gesture updates into Phaser's ~60 FPS
 * per-tick InputAdapter interface. Smoothly interpolates crosshair movement at
 * 60 FPS between inference frames, latches one-shot jump/shoot edges, and
 * neutralizes stale continuous state if tracking stops.
 */
export class GestureInput implements InputAdapter {
  private move = 0;
  private shield = false;
  private aimX: number;
  private aimY: number;
  private targetAimX: number;
  private targetAimY: number;
  private hasReceivedAim = false;
  private pendingJump = false;
  private pendingShoot = false;
  private lastPushMs: number | null = null;
  private readonly staleTimeoutMs: number;
  private readonly aimLerpTauMs: number;
  private readonly now: () => number;

  constructor(options: GestureInputOptions = {}) {
    this.aimX = options.initialAimX ?? DEFAULT_GAME_CONFIG.arena.width * 0.72;
    this.aimY = options.initialAimY ?? DEFAULT_GAME_CONFIG.arena.height * 0.5;
    this.targetAimX = this.aimX;
    this.targetAimY = this.aimY;
    this.staleTimeoutMs = options.staleTimeoutMs ?? 450;
    this.aimLerpTauMs = options.aimLerpTauMs ?? 48;
    this.now = options.now ?? (() => performance.now());
  }

  pushFrame(input: PlayerInput, timestampMs = this.now()): void {
    this.move = Math.max(-1, Math.min(1, input.move));
    this.shield = input.shield;
    this.targetAimX = input.aimX;
    this.targetAimY = input.aimY;

    if (!this.hasReceivedAim) {
      this.aimX = input.aimX;
      this.aimY = input.aimY;
      this.hasReceivedAim = true;
    }

    if (input.jump) {
      this.pendingJump = true;
    }
    if (input.shoot) {
      // Snap to locked pre-clench shot target so fired projectile matches frozen aim exactly
      this.aimX = input.aimX;
      this.aimY = input.aimY;
      this.pendingShoot = true;
    }
    this.lastPushMs = timestampMs;
  }

  sample(dtMs: number): PlayerInput {
    const isStale =
      this.lastPushMs === null ||
      this.now() - this.lastPushMs > this.staleTimeoutMs;

    if (isStale) {
      this.move = 0;
      this.shield = false;
      this.pendingJump = false;
      this.pendingShoot = false;
    } else if (dtMs > 0 && this.aimLerpTauMs > 0) {
      const alpha = 1 - Math.exp(-dtMs / this.aimLerpTauMs);
      this.aimX += alpha * (this.targetAimX - this.aimX);
      this.aimY += alpha * (this.targetAimY - this.aimY);
    } else {
      this.aimX = this.targetAimX;
      this.aimY = this.targetAimY;
    }

    const jump = this.pendingJump;
    const shoot = this.pendingShoot;
    this.pendingJump = false;
    this.pendingShoot = false;

    return {
      move: this.move,
      jump,
      shield: this.shield,
      aimX: this.aimX,
      aimY: this.aimY,
      shoot,
    };
  }

  reset(): void {
    this.move = 0;
    this.shield = false;
    this.pendingJump = false;
    this.pendingShoot = false;
  }

  dispose(): void {
    this.reset();
    this.lastPushMs = null;
    this.hasReceivedAim = false;
  }
}
