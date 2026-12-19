import type { PlatformDef } from '../types';

export type CpuDifficulty = 'easy' | 'normal' | 'hard';

export type CpuBehaviorState =
  | 'approach'
  | 'attack'
  | 'dodge'
  | 'retreat'
  | 'shield';

export type CpuStrategy = 'aggressive' | 'balanced' | 'defensive' | 'evasive';

/**
 * Bounded strategy profile that influences deterministic CPU priorities.
 * Phase 3 uses a local default profile; Phase 4 updates this from validated
 * Gemini responses without replacing local physics or combat rules.
 */
export interface CpuStrategyProfile {
  strategy: CpuStrategy;
  preferredAction: CpuBehaviorState;
  aggression: number; // 0..1
}

export interface CpuDifficultyPreset {
  decisionIntervalMs: number;
  reactionDelayMs: number;
  fireIntervalMs: number;
  aimSpreadRad: number;
  dodgeChance: number;
  moveSpeedScale: number;
  retreatHpRatio: number;
  threatHorizonSec: number;
  shieldHoldMs: number;
  dodgeHoldMs: number;
}

export interface IncomingProjectileInfo {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface CpuPerception {
  self: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    grounded: boolean;
    hp: number;
    maxHp: number;
    ammo: number;
    shieldEnergy: number;
    shieldLocked: boolean;
    shieldActive: boolean;
    shotCooldownRemainingMs: number;
  };
  player: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    hp: number;
    maxHp: number;
    shieldActive: boolean;
  };
  incomingProjectiles: IncomingProjectileInfo[];
  arenaWidth: number;
  arenaHeight: number;
  wallThickness: number;
  platforms: PlatformDef[];
}
