import type { PlatformDef, PlayerInput } from '../types';
import type {
  CpuBehaviorState,
  CpuDifficulty,
  CpuDifficultyPreset,
  CpuPerception,
  CpuStrategyProfile,
  IncomingProjectileInfo,
} from './types';

export const CPU_DIFFICULTY_PRESETS: Record<CpuDifficulty, CpuDifficultyPreset> = {
  easy: {
    decisionIntervalMs: 420,
    reactionDelayMs: 400,
    fireIntervalMs: 2600,
    aimSpreadRad: 0.38,
    dodgeChance: 0.15,
    moveSpeedScale: 0.52,
    retreatHpRatio: 0.25,
    threatHorizonSec: 0.38,
    shieldHoldMs: 260,
    dodgeHoldMs: 240,
  },
  normal: {
    decisionIntervalMs: 220,
    reactionDelayMs: 185,
    fireIntervalMs: 1350,
    aimSpreadRad: 0.18,
    dodgeChance: 0.58,
    moveSpeedScale: 0.8,
    retreatHpRatio: 0.35,
    threatHorizonSec: 0.52,
    shieldHoldMs: 330,
    dodgeHoldMs: 300,
  },
  hard: {
    decisionIntervalMs: 125,
    reactionDelayMs: 75,
    fireIntervalMs: 720,
    aimSpreadRad: 0.06,
    dodgeChance: 0.92,
    moveSpeedScale: 1.0,
    retreatHpRatio: 0.42,
    threatHorizonSec: 0.65,
    shieldHoldMs: 380,
    dodgeHoldMs: 330,
  },
};

export const DEFAULT_CPU_STRATEGY_PROFILE: CpuStrategyProfile = {
  strategy: 'balanced',
  preferredAction: 'approach',
  aggression: 0.5,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export interface ProjectileThreat {
  projectile: IncomingProjectileInfo;
  timeToImpactSec: number;
  closestDistance: number;
}

/**
 * Finds the soonest incoming player projectile on a collision course with the CPU.
 */
export function findMostDangerousProjectile(
  selfX: number,
  selfY: number,
  projectiles: IncomingProjectileInfo[],
  threatHorizonSec: number,
  dangerRadius = 64,
): ProjectileThreat | null {
  let best: ProjectileThreat | null = null;

  for (const proj of projectiles) {
    const speedSq = proj.vx * proj.vx + proj.vy * proj.vy;
    if (speedSq < 1) {
      continue;
    }

    const dx = selfX - proj.x;
    const dy = selfY - proj.y;
    const t = (dx * proj.vx + dy * proj.vy) / speedSq;

    if (t <= 0 || t > threatHorizonSec) {
      continue;
    }

    const closestX = proj.x + proj.vx * t;
    const closestY = proj.y + proj.vy * t;
    const closestDistance = Math.hypot(selfX - closestX, selfY - closestY);

    if (closestDistance <= dangerRadius) {
      if (!best || t < best.timeToImpactSec) {
        best = {
          projectile: proj,
          timeToImpactSec: t,
          closestDistance,
        };
      }
    }
  }

  return best;
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;

  const clip = (p: number, q: number): boolean => {
    if (p === 0) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  return (
    clip(-dx, x1 - minX) &&
    clip(dx, maxX - x1) &&
    clip(-dy, y1 - minY) &&
    clip(dy, maxY - y1) &&
    t0 <= t1
  );
}

/**
 * Checks whether any raised platform blocks a direct shot from (x1, y1) to (x2, y2).
 */
export function hasClearLineOfSight(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  platforms: PlatformDef[],
): boolean {
  for (const plat of platforms) {
    const halfW = plat.width / 2;
    const halfH = plat.height / 2;
    if (
      segmentIntersectsRect(
        x1,
        y1,
        x2,
        y2,
        plat.x - halfW,
        plat.y - halfH,
        plat.x + halfW,
        plat.y + halfH,
      )
    ) {
      return false;
    }
  }
  return true;
}

export interface CpuControllerOptions {
  difficulty?: CpuDifficulty;
  strategyProfile?: Partial<CpuStrategyProfile>;
  rng?: () => number;
}

/**
 * Deterministic local CPU rival controller.
 * Runs a tactical state machine (dodge, shield, retreat, attack, approach) at a
 * bounded decision rate with human-like reaction delay and imperfect aim.
 * Outputs the exact same PlayerInput structure as the human player.
 */
export class CpuController {
  private difficulty: CpuDifficulty;
  private strategyProfile: CpuStrategyProfile;
  private readonly rng: () => number;

  private behaviorState: CpuBehaviorState = 'approach';
  private decisionCooldownMs = 0;
  private firePacingRemainingMs = 450;
  private defensiveHoldRemainingMs = 0;
  private threatReactionRemainingMs = 0;
  private threatTracked = false;
  private threatEvaluated = false;
  private jumpCooldownMs = 0;
  private strafeTimerMs = 0;
  private strafeDirection = -1;

  private currentMove = 0;
  private currentShield = false;
  private currentAimX = 220;
  private currentAimY = 560;

  constructor(options: CpuControllerOptions = {}) {
    this.difficulty = options.difficulty ?? 'normal';
    this.strategyProfile = {
      ...DEFAULT_CPU_STRATEGY_PROFILE,
      ...options.strategyProfile,
      aggression: clamp(
        options.strategyProfile?.aggression ??
          DEFAULT_CPU_STRATEGY_PROFILE.aggression,
        0,
        1,
      ),
    };
    this.rng = options.rng ?? Math.random;
  }

  getDifficulty(): CpuDifficulty {
    return this.difficulty;
  }

  setDifficulty(difficulty: CpuDifficulty): void {
    this.difficulty = difficulty;
  }

  getStrategyProfile(): CpuStrategyProfile {
    return { ...this.strategyProfile };
  }

  setStrategyProfile(profile: Partial<CpuStrategyProfile>): void {
    this.strategyProfile = {
      strategy: profile.strategy ?? this.strategyProfile.strategy,
      preferredAction:
        profile.preferredAction ?? this.strategyProfile.preferredAction,
      aggression: clamp(
        profile.aggression ?? this.strategyProfile.aggression,
        0,
        1,
      ),
    };
  }

  getBehaviorState(): CpuBehaviorState {
    return this.behaviorState;
  }

  reset(): void {
    this.behaviorState = 'approach';
    this.decisionCooldownMs = 120;
    // Opening grace period scaled by difficulty so players can settle their hands
    this.firePacingRemainingMs =
      this.difficulty === 'easy'
        ? 1600
        : this.difficulty === 'normal'
          ? 850
          : 550;
    this.defensiveHoldRemainingMs = 0;
    this.threatReactionRemainingMs = 0;
    this.threatTracked = false;
    this.threatEvaluated = false;
    this.jumpCooldownMs = 0;
    this.strafeTimerMs = 0;
    this.strafeDirection = -1;
    this.currentMove = 0;
    this.currentShield = false;
    this.currentAimX = 220;
    this.currentAimY = 560;
  }

  update(perception: CpuPerception, rawDtMs: number): PlayerInput {
    const dtMs = Math.max(0, Math.min(rawDtMs, 100));
    const preset = CPU_DIFFICULTY_PRESETS[this.difficulty];

    this.decisionCooldownMs = Math.max(0, this.decisionCooldownMs - dtMs);
    this.firePacingRemainingMs = Math.max(0, this.firePacingRemainingMs - dtMs);
    this.defensiveHoldRemainingMs = Math.max(
      0,
      this.defensiveHoldRemainingMs - dtMs,
    );
    this.jumpCooldownMs = Math.max(0, this.jumpCooldownMs - dtMs);
    this.strafeTimerMs = Math.max(0, this.strafeTimerMs - dtMs);

    let jump = false;
    let shoot = false;

    // Continuously scan incoming projectiles so reaction delay begins promptly
    const threat = findMostDangerousProjectile(
      perception.self.x,
      perception.self.y,
      perception.incomingProjectiles,
      preset.threatHorizonSec,
    );

    if (threat) {
      if (!this.threatTracked) {
        this.threatTracked = true;
        this.threatEvaluated = false;
        this.threatReactionRemainingMs = preset.reactionDelayMs;
      } else {
        this.threatReactionRemainingMs = Math.max(
          0,
          this.threatReactionRemainingMs - dtMs,
        );
      }
    } else {
      this.threatTracked = false;
      this.threatEvaluated = false;
      this.threatReactionRemainingMs = 0;
    }

    // Priority 1: React to a dangerous incoming projectile once reaction delay expires
    if (
      threat &&
      !this.threatEvaluated &&
      this.threatReactionRemainingMs <= 0 &&
      this.defensiveHoldRemainingMs <= 0
    ) {
      this.threatEvaluated = true;
      const defenseBonus =
        this.strategyProfile.strategy === 'defensive' ||
        this.strategyProfile.strategy === 'evasive' ||
        this.strategyProfile.preferredAction === 'dodge' ||
        this.strategyProfile.preferredAction === 'shield'
          ? this.difficulty === 'easy'
            ? 0.05
            : 0.14
          : 0;
      const effectiveDodgeChance = clamp(
        preset.dodgeChance + defenseBonus,
        0.1,
        0.96,
      );

      if (this.rng() <= effectiveDodgeChance) {
        const defenseOutcome = this.enterDefensiveAction(
          perception,
          threat,
          preset,
        );
        jump = defenseOutcome.jump;
      }
    }

    // Maintain active shield/dodge stance for its short hold window
    if (this.defensiveHoldRemainingMs > 0) {
      if (this.behaviorState === 'shield') {
        const canStillShield =
          !perception.self.shieldLocked && perception.self.shieldEnergy > 5;
        if (!canStillShield) {
          this.currentShield = false;
          this.defensiveHoldRemainingMs = 0;
        } else {
          this.currentShield = true;
        }
      } else {
        this.currentShield = false;
      }

      return {
        move: this.currentMove,
        jump,
        shield: this.currentShield,
        aimX: this.currentAimX,
        aimY: this.currentAimY,
        shoot: false,
      };
    }

    // Defensive window ended; release shield before next tactical tick
    this.currentShield = false;

    // Periodic tactical decision tick (independent of 60 FPS frame rate)
    if (this.decisionCooldownMs <= 0) {
      this.decisionCooldownMs = preset.decisionIntervalMs;
      const decision = this.makeTacticalDecision(perception, preset);
      this.currentMove = decision.move;
      this.currentShield = decision.shield;
      if (decision.jump) {
        jump = true;
      }
      if (decision.shoot) {
        shoot = true;
        this.currentAimX = decision.aimX;
        this.currentAimY = decision.aimY;
      } else {
        // Keep aim tracking loosely toward the player between shots
        this.currentAimX = perception.player.x;
        this.currentAimY = perception.player.y;
      }
    }

    return {
      move: this.currentMove,
      jump,
      shield: this.currentShield,
      aimX: this.currentAimX,
      aimY: this.currentAimY,
      shoot,
    };
  }

  private enterDefensiveAction(
    perception: CpuPerception,
    threat: ProjectileThreat,
    preset: CpuDifficultyPreset,
  ): { jump: boolean } {
    const canShield =
      !perception.self.shieldLocked && perception.self.shieldEnergy >= 22;

    const prefersShield =
      this.strategyProfile.preferredAction === 'shield' ||
      this.strategyProfile.strategy === 'defensive';
    const prefersDodge =
      this.strategyProfile.preferredAction === 'dodge' ||
      this.strategyProfile.strategy === 'evasive';

    const shieldProbability = prefersShield
      ? 0.78
      : prefersDodge
        ? 0.25
        : threat.timeToImpactSec < 0.22 || !perception.self.grounded
          ? 0.75
          : 0.45;

    if (canShield && this.rng() < shieldProbability) {
      this.behaviorState = 'shield';
      this.currentShield = true;
      this.currentMove = 0;
      this.defensiveHoldRemainingMs = preset.shieldHoldMs;
      return { jump: false };
    }

    // Dodge: jump if grounded + sidestep away from nearest wall / projectile vector
    this.behaviorState = 'dodge';
    this.currentShield = false;
    this.defensiveHoldRemainingMs = preset.dodgeHoldMs;

    const escapeDir = this.chooseSafeEscapeDirection(
      perception,
      Math.sign(perception.self.x - threat.projectile.x) || 1,
    );
    this.currentMove = escapeDir * preset.moveSpeedScale;

    let shouldJump = false;
    if (perception.self.grounded && this.jumpCooldownMs <= 0) {
      shouldJump = true;
      this.jumpCooldownMs = 480;
    }

    return { jump: shouldJump };
  }

  private makeTacticalDecision(
    perception: CpuPerception,
    preset: CpuDifficultyPreset,
  ): {
    move: number;
    jump: boolean;
    shield: boolean;
    shoot: boolean;
    aimX: number;
    aimY: number;
  } {
    const { self, player } = perception;
    const dxToPlayer = player.x - self.x;
    const dyToPlayer = player.y - self.y;
    const distance = Math.hypot(dxToPlayer, dyToPlayer);
    const dirToPlayer = Math.sign(dxToPlayer) || -1;

    const hpRatio = self.maxHp > 0 ? self.hp / self.maxHp : 0;
    const aggression = this.strategyProfile.aggression;
    const strategy = this.strategyProfile.strategy;
    const preferredAction = this.strategyProfile.preferredAction;

    const effectiveRetreatRatio = clamp(
      preset.retreatHpRatio +
        (strategy === 'defensive' || preferredAction === 'retreat' ? 0.14 : 0) -
        (strategy === 'aggressive' ? 0.14 : 0),
      0.15,
      0.6,
    );

    const clearShot = hasClearLineOfSight(
      self.x,
      self.y - 6,
      player.x,
      player.y,
      perception.platforms,
    );

    const canAttemptShot =
      self.ammo > 0 &&
      self.shotCooldownRemainingMs <= 0 &&
      this.firePacingRemainingMs <= 0 &&
      distance >= 85 &&
      distance <= 1040 &&
      clearShot;

    // Priority 2: Retreat when HP is low (with available space) or out of ammo
    const awayDir = -dirToPlayer;
    const spaceInRetreatDir = this.getSpaceInDirection(perception, awayDir);
    const wantsRetreat =
      (hpRatio <= effectiveRetreatRatio && spaceInRetreatDir > 110) ||
      (self.ammo === 0 && distance < 520);

    if (wantsRetreat) {
      this.behaviorState = 'retreat';
      const moveDir = this.chooseSafeEscapeDirection(perception, awayDir);
      let jump = false;

      // Hop over corners or onto a platform if backed close to a wall
      if (
        self.grounded &&
        this.jumpCooldownMs <= 0 &&
        (spaceInRetreatDir < 170 || this.rng() < 0.18)
      ) {
        jump = true;
        this.jumpCooldownMs = 650;
      }

      // Opportunistic parting shot while retreating (skip on Easy so retreats feel fair)
      if (
        this.difficulty !== 'easy' &&
        canAttemptShot &&
        aggression >= 0.3 &&
        !player.shieldActive
      ) {
        const aim = this.computeImperfectAim(perception, preset);
        this.scheduleNextFireWindow(preset);
        return {
          move: moveDir * preset.moveSpeedScale,
          jump,
          shield: false,
          shoot: true,
          aimX: aim.x,
          aimY: aim.y,
        };
      }

      return {
        move: moveDir * preset.moveSpeedScale,
        jump,
        shield: false,
        shoot: false,
        aimX: player.x,
        aimY: player.y,
      };
    }

    // Priority 3: Attack when in range, cooldown permits, and line of sight is clear
    const baseWillingness =
      this.difficulty === 'easy'
        ? 0.68
        : this.difficulty === 'hard'
          ? 0.94
          : 0.85;
    const attackWillingness =
      preferredAction === 'attack' || strategy === 'aggressive'
        ? Math.min(0.96, baseWillingness + 0.08)
        : player.shieldActive
          ? this.difficulty === 'easy'
            ? 0.25
            : 0.35 // Avoid wasting too much ammo directly into an active player shield
          : baseWillingness;

    if (canAttemptShot && this.rng() <= attackWillingness) {
      this.behaviorState = 'attack';
      const aim = this.computeImperfectAim(perception, preset);
      this.scheduleNextFireWindow(preset);

      // Keep light movement while attacking instead of standing completely frozen
      const move = this.computePositioningMove(
        perception,
        preset,
        dirToPlayer,
        distance,
        clearShot,
      );

      return {
        move: move * 0.7,
        jump: false,
        shield: false,
        shoot: true,
        aimX: aim.x,
        aimY: aim.y,
      };
    }

    // Priority 4: Approach / reposition cleanly across floor and platforms
    this.behaviorState = 'approach';
    const move = this.computePositioningMove(
      perception,
      preset,
      dirToPlayer,
      distance,
      clearShot,
    );

    let jump = false;
    if (self.grounded && this.jumpCooldownMs <= 0) {
      const playerAbove = dyToPlayer < -95;
      const blockedLow = !clearShot && Math.abs(dxToPlayer) < 520;
      const nearWallBackingUp =
        Math.sign(move) !== 0 &&
        this.getSpaceInDirection(perception, Math.sign(move)) < 95;
      const baseHopChance =
        strategy === 'evasive' || preferredAction === 'dodge' ? 0.28 : 0.14;
      const hopChance =
        this.difficulty === 'easy' ? baseHopChance * 0.35 : baseHopChance;

      if (
        playerAbove ||
        blockedLow ||
        nearWallBackingUp ||
        this.rng() < hopChance
      ) {
        jump = true;
        this.jumpCooldownMs = 620;
      }
    }

    return {
      move,
      jump,
      shield: false,
      shoot: false,
      aimX: player.x,
      aimY: player.y,
    };
  }

  private computePositioningMove(
    perception: CpuPerception,
    preset: CpuDifficultyPreset,
    dirToPlayer: number,
    distance: number,
    clearShot: boolean,
  ): number {
    const { strategy, aggression } = this.strategyProfile;

    let minRange = 300;
    let maxRange = 540;
    if (strategy === 'aggressive') {
      minRange = 200;
      maxRange = 400;
    } else if (strategy === 'defensive' || strategy === 'evasive') {
      minRange = 430;
      maxRange = 680;
    }

    // Shift preferred engagement band slightly closer as aggression rises
    const shift = (aggression - 0.5) * 140;
    minRange = clamp(minRange - shift, 160, 560);
    maxRange = clamp(maxRange - shift, minRange + 120, 760);

    if (!clearShot) {
      // Shift horizontally to clear an obstructing platform
      if (this.strafeTimerMs <= 0) {
        this.strafeDirection = this.chooseSafeEscapeDirection(
          perception,
          dirToPlayer,
        );
        this.strafeTimerMs = 480;
      }
      return this.strafeDirection * preset.moveSpeedScale;
    }

    if (distance > maxRange) {
      return dirToPlayer * preset.moveSpeedScale;
    }

    if (distance < minRange) {
      const backDir = this.chooseSafeEscapeDirection(perception, -dirToPlayer);
      return backDir * preset.moveSpeedScale;
    }

    // Inside preferred range: gentle micro-strafe so rival stays mobile
    if (this.strafeTimerMs <= 0) {
      const roll = this.rng();
      this.strafeDirection = roll < 0.42 ? -1 : roll < 0.84 ? 1 : 0;
      this.strafeTimerMs = 450 + this.rng() * 400;
    }

    if (
      this.strafeDirection !== 0 &&
      this.getSpaceInDirection(perception, this.strafeDirection) < 100
    ) {
      this.strafeDirection = -this.strafeDirection;
    }

    return this.strafeDirection * preset.moveSpeedScale * 0.65;
  }

  private computeImperfectAim(
    perception: CpuPerception,
    preset: CpuDifficultyPreset,
  ): { x: number; y: number } {
    const originX = perception.self.x;
    const originY = perception.self.y - 6;

    // Predictive lead only on hard difficulty
    const leadSec = this.difficulty === 'hard' ? 0.15 : 0;
    const targetX = perception.player.x + perception.player.vx * leadSec;
    const targetY = perception.player.y + perception.player.vy * leadSec * 0.5;

    const baseAngle = Math.atan2(targetY - originY, targetX - originX);

    // Moving player widens CPU error for fair, readable combat (especially rewarding dodging on Easy)
    const playerSpeed = Math.hypot(perception.player.vx, perception.player.vy);
    const motionSpreadBonus =
      playerSpeed > 180
        ? this.difficulty === 'easy'
          ? 0.08
          : this.difficulty === 'hard'
            ? 0.025
            : 0.04
        : 0;
    const maxSpread = preset.aimSpreadRad + motionSpreadBonus;
    const offsetAngle = (this.rng() * 2 - 1) * maxSpread;
    const finalAngle = baseAngle + offsetAngle;

    const aimDist = Math.max(220, Math.hypot(targetX - originX, targetY - originY));
    return {
      x: clamp(originX + Math.cos(finalAngle) * aimDist, 0, perception.arenaWidth),
      y: clamp(originY + Math.sin(finalAngle) * aimDist, 0, perception.arenaHeight),
    };
  }

  private scheduleNextFireWindow(preset: CpuDifficultyPreset): void {
    // Keep forged rival aggression from secretly speeding Easy mode into Normal/Hard
    const paceFactor =
      this.difficulty === 'easy'
        ? 0.85 + this.strategyProfile.aggression * 0.2 // 0.85..1.05
        : 0.75 + this.strategyProfile.aggression * 0.5; // 0.75..1.25
    const jitter = 0.85 + this.rng() * 0.3;
    this.firePacingRemainingMs = Math.round(
      (preset.fireIntervalMs / paceFactor) * jitter,
    );
  }

  private getSpaceInDirection(perception: CpuPerception, dir: number): number {
    const usableMinX = perception.wallThickness + 24;
    const usableMaxX = perception.arenaWidth - perception.wallThickness - 24;
    if (dir < 0) {
      return Math.max(0, perception.self.x - usableMinX);
    }
    return Math.max(0, usableMaxX - perception.self.x);
  }

  private chooseSafeEscapeDirection(
    perception: CpuPerception,
    preferredDir: number,
  ): number {
    const dir = preferredDir >= 0 ? 1 : -1;
    if (this.getSpaceInDirection(perception, dir) >= 120) {
      return dir;
    }
    return -dir;
  }
}
