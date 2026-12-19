import type {
  CpuStatusSnapshot,
  FighterId,
  FighterSnapshot,
  FighterState,
  GameConfig,
  InputSourceMode,
  MatchSnapshot,
  MatchState,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createNeutralInput(aimX = 640, aimY = 360) {
  return {
    move: 0,
    jump: false,
    shield: false,
    aimX,
    aimY,
    shoot: false,
  };
}

export function createFighterState(
  id: FighterId,
  config: GameConfig,
): FighterState {
  const maxAmmo =
    id === 'player'
      ? config.combat.playerStartingAmmo
      : config.combat.enemyStartingAmmo;

  return {
    id,
    hp: config.fighter.maxHp,
    maxHp: config.fighter.maxHp,
    ammo: maxAmmo,
    maxAmmo,
    shotCooldownRemainingMs: 0,
    shieldEnergy: config.combat.shieldMaxEnergy,
    shieldMaxEnergy: config.combat.shieldMaxEnergy,
    shieldActive: false,
    shieldDepletedLock: false,
    shieldRechargeDelayRemainingMs: 0,
    shotsFired: 0,
    shotsHit: 0,
    shotsBlocked: 0,
  };
}

export function createMatchState(
  config: GameConfig,
  phase: MatchState['phase'] = 'ready',
): MatchState {
  const matchDurationMs = config.combat.matchDurationSeconds * 1000;
  return {
    phase,
    endReason: null,
    timeRemainingMs: matchDurationMs,
    matchDurationMs,
    player: createFighterState('player', config),
    enemy: createFighterState('enemy', config),
  };
}

export function startMatch(state: MatchState): void {
  if (state.phase === 'ready') {
    state.phase = 'playing';
  }
}

export function resetMatchState(
  config: GameConfig,
  startImmediately = true,
): MatchState {
  return createMatchState(config, startImmediately ? 'playing' : 'ready');
}

export function updateFighterShield(
  fighter: FighterState,
  wantsShield: boolean,
  dtMs: number,
  config: GameConfig,
): void {
  const dtSec = dtMs / 1000;
  const {
    shieldDrainPerSecond,
    shieldRechargePerSecond,
    shieldRechargeDelayMs,
    shieldMinReengageEnergy,
    shieldMaxEnergy,
  } = config.combat;

  const canEngage =
    fighter.shieldEnergy > 0 &&
    (!fighter.shieldDepletedLock ||
      fighter.shieldEnergy >= shieldMinReengageEnergy);

  if (wantsShield && canEngage) {
    fighter.shieldActive = true;
    fighter.shieldDepletedLock = false;
    fighter.shieldEnergy = clamp(
      fighter.shieldEnergy - shieldDrainPerSecond * dtSec,
      0,
      shieldMaxEnergy,
    );
    fighter.shieldRechargeDelayRemainingMs = shieldRechargeDelayMs;

    if (fighter.shieldEnergy <= 0) {
      fighter.shieldActive = false;
      fighter.shieldDepletedLock = true;
    }
    return;
  }

  fighter.shieldActive = false;

  let remainingRechargeMs = dtMs;
  if (fighter.shieldRechargeDelayRemainingMs > 0) {
    const consumedDelayMs = Math.min(
      fighter.shieldRechargeDelayRemainingMs,
      remainingRechargeMs,
    );
    fighter.shieldRechargeDelayRemainingMs -= consumedDelayMs;
    remainingRechargeMs -= consumedDelayMs;
  }

  if (remainingRechargeMs <= 0) {
    return;
  }

  fighter.shieldEnergy = clamp(
    fighter.shieldEnergy + shieldRechargePerSecond * (remainingRechargeMs / 1000),
    0,
    shieldMaxEnergy,
  );

  if (
    fighter.shieldDepletedLock &&
    fighter.shieldEnergy >= shieldMinReengageEnergy
  ) {
    fighter.shieldDepletedLock = false;
  }
}

export function stepMatchTimers(
  state: MatchState,
  dtMs: number,
  playerWantsShield: boolean,
  enemyWantsShield: boolean,
  config: GameConfig,
): void {
  if (state.phase !== 'playing') {
    state.player.shieldActive = false;
    state.enemy.shieldActive = false;
    return;
  }

  const safeDt = Math.max(0, dtMs);

  state.player.shotCooldownRemainingMs = Math.max(
    0,
    state.player.shotCooldownRemainingMs - safeDt,
  );
  state.enemy.shotCooldownRemainingMs = Math.max(
    0,
    state.enemy.shotCooldownRemainingMs - safeDt,
  );

  updateFighterShield(state.player, playerWantsShield, safeDt, config);
  updateFighterShield(state.enemy, enemyWantsShield, safeDt, config);

  state.timeRemainingMs = Math.max(0, state.timeRemainingMs - safeDt);

  if (state.timeRemainingMs === 0) {
    resolveMatchOutcome(state, true);
  }
}

export function tryConsumeShot(
  state: MatchState,
  shooterId: FighterId,
  config: GameConfig,
): boolean {
  if (state.phase !== 'playing') {
    return false;
  }

  const shooter = shooterId === 'player' ? state.player : state.enemy;
  if (shooter.shieldActive) {
    return false;
  }
  if (shooter.ammo <= 0 || shooter.shotCooldownRemainingMs > 0) {
    return false;
  }

  shooter.ammo -= 1;
  shooter.shotsFired += 1;
  shooter.shotCooldownRemainingMs =
    shooterId === 'player'
      ? config.combat.playerShotCooldownMs
      : config.combat.enemyShotCooldownMs;
  return true;
}

export type HitResolution = 'ignored' | 'blocked' | 'damaged';

export function applyProjectileHit(
  state: MatchState,
  attackerId: FighterId,
  targetId: FighterId,
  config: GameConfig,
  damage = config.combat.projectileDamage,
): HitResolution {
  if (state.phase !== 'playing' || attackerId === targetId) {
    return 'ignored';
  }

  const attacker = attackerId === 'player' ? state.player : state.enemy;
  const target = targetId === 'player' ? state.player : state.enemy;

  if (target.shieldActive) {
    target.shotsBlocked += 1;
    target.shieldEnergy = clamp(
      target.shieldEnergy - config.combat.shieldBlockEnergyCost,
      0,
      target.shieldMaxEnergy,
    );
    target.shieldRechargeDelayRemainingMs = config.combat.shieldRechargeDelayMs;

    if (target.shieldEnergy <= 0) {
      target.shieldActive = false;
      target.shieldDepletedLock = true;
    }
    return 'blocked';
  }

  attacker.shotsHit += 1;
  target.hp = clamp(target.hp - Math.max(0, damage), 0, target.maxHp);
  resolveMatchOutcome(state, false);
  return 'damaged';
}

export function resolveMatchOutcome(
  state: MatchState,
  timedOut: boolean,
): void {
  if (state.phase !== 'playing') {
    return;
  }

  if (state.player.hp <= 0 && state.enemy.hp <= 0) {
    state.phase = 'draw';
    state.endReason = 'ko';
  } else if (state.enemy.hp <= 0) {
    state.phase = 'victory';
    state.endReason = 'ko';
  } else if (state.player.hp <= 0) {
    state.phase = 'defeat';
    state.endReason = 'ko';
  } else if (timedOut) {
    if (state.player.hp > state.enemy.hp) {
      state.phase = 'victory';
      state.endReason = 'timeout_hp';
    } else if (state.player.hp < state.enemy.hp) {
      state.phase = 'defeat';
      state.endReason = 'timeout_hp';
    } else {
      state.phase = 'draw';
      state.endReason = 'timeout_draw';
    }
  }

  if (state.phase !== 'playing') {
    state.player.shieldActive = false;
    state.enemy.shieldActive = false;
  }
}

function toFighterSnapshot(fighter: FighterState): FighterSnapshot {
  return {
    hp: Math.round(fighter.hp),
    maxHp: fighter.maxHp,
    ammo: fighter.ammo,
    maxAmmo: fighter.maxAmmo,
    shieldEnergy: Math.round(fighter.shieldEnergy),
    shieldMaxEnergy: fighter.shieldMaxEnergy,
    shieldActive: fighter.shieldActive,
    shieldLocked: fighter.shieldDepletedLock,
    shotsFired: fighter.shotsFired,
    shotsHit: fighter.shotsHit,
    shotsBlocked: fighter.shotsBlocked,
  };
}

const DEFAULT_CPU_STATUS: CpuStatusSnapshot = {
  difficulty: 'normal',
  behaviorState: 'approach',
  strategy: 'balanced',
};

export function toMatchSnapshot(
  state: MatchState,
  activeInputSource: InputSourceMode = 'keyboard-mouse',
  cpu: CpuStatusSnapshot = DEFAULT_CPU_STATUS,
): MatchSnapshot {
  return {
    phase: state.phase,
    endReason: state.endReason,
    timeRemainingSeconds: Math.ceil(state.timeRemainingMs / 1000),
    player: toFighterSnapshot(state.player),
    enemy: toFighterSnapshot(state.enemy),
    activeInputSource,
    cpu,
  };
}
