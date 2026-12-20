import type { MatchSnapshot } from '../types';
import type {
  BanterEventType,
  BanterRosterContext,
  BanterTelemetryPayload,
  CombatTelemetryEvent,
} from './types';

export interface BanterTrackerConfig {
  minEventIntervalMs: number;
  periodicIntervalMs: number;
  missStreakThreshold: number;
  coverWhiffThreshold: number;
  shieldTurtleThreshold: number;
  tookHitsThreshold: number;
  hitStreakThreshold: number;
  jumpSpamThreshold: number;
}

const DEFAULT_TRACKER_CONFIG: BanterTrackerConfig = {
  minEventIntervalMs: 5_500,
  periodicIntervalMs: 9_500,
  missStreakThreshold: 3,
  coverWhiffThreshold: 3,
  shieldTurtleThreshold: 3,
  tookHitsThreshold: 2,
  hitStreakThreshold: 2,
  jumpSpamThreshold: 6,
};

export interface BanterCombatReceipts {
  shotsMissed: number;
  shotsIntoCover: number;
  shotsBlockedByEnemy: number;
  missStreak: number;
  hitStreak: number;
  tookHitStreak: number;
  jumps: number;
  shieldBlocks: number;
  shieldBreaks: number;
  enemyShotsFired: number;
  enemyShotsBlockedByPlayer: number;
}

function createEmptyReceipts(): BanterCombatReceipts {
  return {
    shotsMissed: 0,
    shotsIntoCover: 0,
    shotsBlockedByEnemy: 0,
    missStreak: 0,
    hitStreak: 0,
    tookHitStreak: 0,
    jumps: 0,
    shieldBlocks: 0,
    shieldBreaks: 0,
    enemyShotsFired: 0,
    enemyShotsBlockedByPlayer: 0,
  };
}

function generateMatchId(): string {
  const randomPart = Math.random().toString(36).slice(2, 8);
  return `m_${Date.now().toString(36)}_${randomPart}`;
}

/**
 * Pure telemetry accumulator & trigger policy for contextual rival sledging.
 * Tracks concrete combat receipts so every Gemini prompt has specific ammo.
 */
export class BanterTelemetryTracker {
  private readonly config: BanterTrackerConfig;
  private matchId: string;
  private receipts: BanterCombatReceipts = createEmptyReceipts();

  private lastBanterAtMs = -Infinity;
  private matchStartFired = false;
  private matchEndFired = false;
  private outOfAmmoFired = false;
  private comebackFired = false;
  private pendingShieldBreak = false;
  private pendingOutOfAmmo = false;

  private lastReportedCoverWhiffs = 0;
  private lastReportedShieldBlocks = 0;
  private lastReportedJumps = 0;
  private lastReportedMissTotal = 0;
  private lastReportedHitStreak = 0;
  private lastReportedTookHitStreak = 0;
  private lastActivityCount = 0;

  constructor(
    config: Partial<BanterTrackerConfig> = {},
    initialMatchId = generateMatchId(),
  ) {
    this.config = { ...DEFAULT_TRACKER_CONFIG, ...config };
    this.matchId = initialMatchId;
  }

  getMatchId(): string {
    return this.matchId;
  }

  getReceipts(): Readonly<BanterCombatReceipts> {
    return this.receipts;
  }

  reset(nextMatchId = generateMatchId()): void {
    this.matchId = nextMatchId;
    this.receipts = createEmptyReceipts();
    this.lastBanterAtMs = -Infinity;
    this.matchStartFired = false;
    this.matchEndFired = false;
    this.outOfAmmoFired = false;
    this.comebackFired = false;
    this.pendingShieldBreak = false;
    this.pendingOutOfAmmo = false;
    this.lastReportedCoverWhiffs = 0;
    this.lastReportedShieldBlocks = 0;
    this.lastReportedJumps = 0;
    this.lastReportedMissTotal = 0;
    this.lastReportedHitStreak = 0;
    this.lastReportedTookHitStreak = 0;
    this.lastActivityCount = 0;
  }

  recordEvent(event: CombatTelemetryEvent): void {
    switch (event.type) {
      case 'match_started':
        break;
      case 'player_jump':
        this.receipts.jumps += 1;
        break;
      case 'player_shot_fired':
        break;
      case 'player_out_of_ammo':
        if (!this.outOfAmmoFired) {
          this.pendingOutOfAmmo = true;
        }
        break;
      case 'player_shot_cover':
        this.receipts.shotsMissed += 1;
        this.receipts.shotsIntoCover += 1;
        this.receipts.missStreak += 1;
        this.receipts.hitStreak = 0;
        break;
      case 'player_shot_missed':
        this.receipts.shotsMissed += 1;
        this.receipts.missStreak += 1;
        this.receipts.hitStreak = 0;
        break;
      case 'player_shot_hit':
        if (event.outcome === 'damaged') {
          this.receipts.hitStreak += 1;
          this.receipts.missStreak = 0;
        } else {
          this.receipts.shotsBlockedByEnemy += 1;
          this.receipts.hitStreak = 0;
        }
        break;
      case 'player_shield_break':
        this.receipts.shieldBreaks += 1;
        this.pendingShieldBreak = true;
        break;
      case 'enemy_shot_fired':
        this.receipts.enemyShotsFired += 1;
        break;
      case 'enemy_shot_hit':
        if (event.outcome === 'damaged') {
          this.receipts.tookHitStreak += 1;
        } else {
          this.receipts.shieldBlocks += 1;
          this.receipts.enemyShotsBlockedByPlayer += 1;
          this.receipts.tookHitStreak = 0;
        }
        break;
    }
  }

  evaluateTrigger(
    snapshot: MatchSnapshot,
    nowMs: number,
  ): BanterEventType | null {
    if (snapshot.phase === 'ready') {
      return null;
    }

    if (
      snapshot.phase === 'victory' ||
      snapshot.phase === 'defeat' ||
      snapshot.phase === 'draw'
    ) {
      if (this.matchEndFired) {
        return null;
      }
      return 'match_end';
    }

    if (!this.matchStartFired) {
      return 'match_start';
    }

    const elapsed = nowMs - this.lastBanterAtMs;
    if (elapsed < this.config.minEventIntervalMs) {
      return null;
    }

    if (this.pendingShieldBreak) {
      return 'player_shield_break';
    }

    if (
      (this.pendingOutOfAmmo || snapshot.player.ammo <= 0) &&
      !this.outOfAmmoFired
    ) {
      return 'player_out_of_ammo';
    }

    if (
      this.receipts.missStreak >= this.config.missStreakThreshold &&
      this.receipts.shotsMissed > this.lastReportedMissTotal
    ) {
      return 'player_miss_streak';
    }

    if (
      this.receipts.shotsIntoCover >= this.config.coverWhiffThreshold &&
      this.receipts.shotsIntoCover - this.lastReportedCoverWhiffs >= 2
    ) {
      return 'player_platform_whiff';
    }

    if (
      this.receipts.tookHitStreak >= this.config.tookHitsThreshold &&
      this.receipts.tookHitStreak > this.lastReportedTookHitStreak
    ) {
      return 'player_took_hits';
    }

    if (
      this.receipts.hitStreak >= this.config.hitStreakThreshold &&
      this.receipts.hitStreak > this.lastReportedHitStreak
    ) {
      return 'player_landed_streak';
    }

    if (
      this.receipts.shieldBlocks >= this.config.shieldTurtleThreshold &&
      this.receipts.shieldBlocks - this.lastReportedShieldBlocks >= 2
    ) {
      return 'player_shield_turtle';
    }

    if (
      !this.comebackFired &&
      ((snapshot.player.hp <= 40 && snapshot.enemy.hp <= 40) ||
        (snapshot.player.hp <= 30 && this.receipts.hitStreak >= 1))
    ) {
      return 'comeback_tension';
    }

    if (
      this.receipts.jumps >= this.config.jumpSpamThreshold &&
      this.receipts.jumps - this.lastReportedJumps >= 4
    ) {
      return 'player_jump_spam';
    }

    const totalActivity =
      snapshot.player.shotsFired +
      this.receipts.enemyShotsFired +
      this.receipts.jumps +
      this.receipts.shieldBlocks;

    if (
      elapsed >= this.config.periodicIntervalMs &&
      totalActivity > this.lastActivityCount
    ) {
      return 'periodic_check';
    }

    return null;
  }

  markDispatched(
    event: BanterEventType,
    snapshot: MatchSnapshot,
    nowMs: number,
  ): void {
    this.lastBanterAtMs = nowMs;
    if (event === 'match_start') {
      this.matchStartFired = true;
    } else if (event === 'match_end') {
      this.matchEndFired = true;
    } else if (event === 'player_shield_break') {
      this.pendingShieldBreak = false;
    } else if (event === 'player_out_of_ammo') {
      this.pendingOutOfAmmo = false;
      this.outOfAmmoFired = true;
    } else if (event === 'comeback_tension') {
      this.comebackFired = true;
    }

    this.lastReportedMissTotal = this.receipts.shotsMissed;
    this.lastReportedCoverWhiffs = this.receipts.shotsIntoCover;
    this.lastReportedShieldBlocks = this.receipts.shieldBlocks;
    this.lastReportedJumps = this.receipts.jumps;
    this.lastReportedHitStreak = this.receipts.hitStreak;
    this.lastReportedTookHitStreak = this.receipts.tookHitStreak;
    this.lastActivityCount =
      snapshot.player.shotsFired +
      this.receipts.enemyShotsFired +
      this.receipts.jumps +
      this.receipts.shieldBlocks;
  }

  buildPayload(
    event: BanterEventType,
    snapshot: MatchSnapshot,
    recentLines: readonly string[],
    includeAudio: boolean,
    roster?: BanterRosterContext,
  ): BanterTelemetryPayload {
    const phase = snapshot.phase === 'ready' ? 'playing' : snapshot.phase;
    return {
      matchId: this.matchId,
      event,
      phase,
      endReason: snapshot.endReason,
      inputMode: snapshot.activeInputSource,
      cpuDifficulty: snapshot.cpu.difficulty,
      cpuState: snapshot.cpu.behaviorState,
      timeRemainingSeconds: snapshot.timeRemainingSeconds,
      player: {
        hp: snapshot.player.hp,
        maxHp: snapshot.player.maxHp,
        ammo: snapshot.player.ammo,
        maxAmmo: snapshot.player.maxAmmo,
        shieldEnergy: snapshot.player.shieldEnergy,
        shieldLocked: snapshot.player.shieldLocked,
        shotsFired: snapshot.player.shotsFired,
        shotsHit: snapshot.player.shotsHit,
        shotsMissed: this.receipts.shotsMissed,
        shotsIntoCover: this.receipts.shotsIntoCover,
        shotsBlockedByEnemy: this.receipts.shotsBlockedByEnemy,
        missStreak: this.receipts.missStreak,
        hitStreak: this.receipts.hitStreak,
        jumps: this.receipts.jumps,
        shieldBlocks: this.receipts.shieldBlocks,
        shieldBreaks: this.receipts.shieldBreaks,
        tookHitStreak: this.receipts.tookHitStreak,
      },
      enemy: {
        hp: snapshot.enemy.hp,
        maxHp: snapshot.enemy.maxHp,
        ammo: snapshot.enemy.ammo,
        maxAmmo: snapshot.enemy.maxAmmo,
        shieldEnergy: snapshot.enemy.shieldEnergy,
        shieldLocked: snapshot.enemy.shieldLocked,
        shotsFired: this.receipts.enemyShotsFired,
        shotsHit: snapshot.enemy.shotsHit,
        shotsBlockedByPlayer: this.receipts.enemyShotsBlockedByPlayer,
      },
      recentLines: recentLines.slice(-8),
      includeAudio,
      roster,
    };
  }
}
