import type {
  CpuBehaviorState,
  CpuDifficulty,
  CpuStrategy,
} from './ai/types';

export type FighterId = 'player' | 'enemy';

export type InputSourceMode = 'keyboard-mouse' | 'gesture';

export type MatchPhase = 'ready' | 'playing' | 'victory' | 'defeat' | 'draw';

export type MatchEndReason =
  | 'ko'
  | 'timeout_hp'
  | 'timeout_draw'
  | null;

export interface PlayerInput {
  move: number; // -1 to 1
  jump: boolean;
  shield: boolean;
  aimX: number;
  aimY: number;
  shoot: boolean; // one-shot event, not held state
}

export interface PlatformDef {
  x: number; // center x
  y: number; // center y
  width: number;
  height: number;
}

export interface GameConfig {
  arena: {
    width: number;
    height: number;
    floorHeight: number;
    wallThickness: number;
    platforms: PlatformDef[];
  };
  fighter: {
    width: number;
    height: number;
    maxHp: number;
    moveSpeed: number;
    jumpSpeed: number;
    gravity: number;
    playerSpawn: { x: number; y: number };
    enemySpawn: { x: number; y: number };
  };
  combat: {
    playerStartingAmmo: number;
    enemyStartingAmmo: number;
    projectileDamage: number;
    projectileSpeed: number;
    projectileRadius: number;
    projectileLifetimeMs: number;
    playerShotCooldownMs: number;
    enemyShotCooldownMs: number;
    shieldMaxEnergy: number;
    shieldDrainPerSecond: number;
    shieldRechargePerSecond: number;
    shieldRechargeDelayMs: number;
    shieldMinReengageEnergy: number;
    shieldBlockEnergyCost: number;
    matchDurationSeconds: number;
  };
}

export interface FighterState {
  id: FighterId;
  hp: number;
  maxHp: number;
  ammo: number;
  maxAmmo: number;
  shotCooldownRemainingMs: number;
  shieldEnergy: number;
  shieldMaxEnergy: number;
  shieldActive: boolean;
  shieldDepletedLock: boolean;
  shieldRechargeDelayRemainingMs: number;
  shotsFired: number;
  shotsHit: number;
  shotsBlocked: number;
}

export interface MatchState {
  phase: MatchPhase;
  endReason: MatchEndReason;
  timeRemainingMs: number;
  matchDurationMs: number;
  player: FighterState;
  enemy: FighterState;
}

export interface FighterSnapshot {
  hp: number;
  maxHp: number;
  ammo: number;
  maxAmmo: number;
  shieldEnergy: number;
  shieldMaxEnergy: number;
  shieldActive: boolean;
  shieldLocked: boolean;
  shotsFired: number;
  shotsHit: number;
  shotsBlocked: number;
}

export interface CpuStatusSnapshot {
  difficulty: CpuDifficulty;
  behaviorState: CpuBehaviorState;
  strategy: CpuStrategy;
}

export interface MatchSnapshot {
  phase: MatchPhase;
  endReason: MatchEndReason;
  timeRemainingSeconds: number;
  player: FighterSnapshot;
  enemy: FighterSnapshot;
  activeInputSource: InputSourceMode;
  cpu: CpuStatusSnapshot;
}
