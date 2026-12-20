import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG } from '../config';
import {
  CPU_DIFFICULTY_PRESETS,
  CpuController,
  findMostDangerousProjectile,
  hasClearLineOfSight,
} from './CpuController';
import type { CpuPerception } from './types';

function makePerception(overrides: Partial<CpuPerception> = {}): CpuPerception {
  return {
    self: {
      x: 900,
      y: 580,
      vx: 0,
      vy: 0,
      grounded: true,
      hp: 100,
      maxHp: 100,
      ammo: 20,
      shieldEnergy: 100,
      shieldLocked: false,
      shieldActive: false,
      shotCooldownRemainingMs: 0,
      ...overrides.self,
    },
    player: {
      x: 340,
      y: 580,
      vx: 0,
      vy: 0,
      hp: 100,
      maxHp: 100,
      shieldActive: false,
      ...overrides.player,
    },
    incomingProjectiles: overrides.incomingProjectiles ?? [],
    arenaWidth: overrides.arenaWidth ?? DEFAULT_GAME_CONFIG.arena.width,
    arenaHeight: overrides.arenaHeight ?? DEFAULT_GAME_CONFIG.arena.height,
    wallThickness:
      overrides.wallThickness ?? DEFAULT_GAME_CONFIG.arena.wallThickness,
    platforms: overrides.platforms ?? DEFAULT_GAME_CONFIG.arena.platforms,
  };
}

function advanceCpu(
  cpu: CpuController,
  perception: CpuPerception,
  totalMs: number,
  stepMs = 50,
) {
  let last = cpu.update(perception, 0);
  let remaining = totalMs;
  while (remaining > 0) {
    const dt = Math.min(stepMs, remaining);
    last = cpu.update(perception, dt);
    remaining -= dt;
  }
  return last;
}

describe('CpuController', () => {
  it('identifies incoming projectile threats and ignores receding or off-target shots', () => {
    const threat = findMostDangerousProjectile(
      900,
      580,
      [
        // Moving away
        { x: 960, y: 580, vx: 760, vy: 0 },
        // Missing way overhead
        { x: 600, y: 200, vx: 760, vy: 0 },
        // Direct hit in ~0.26s
        { x: 700, y: 580, vx: 760, vy: 0 },
      ],
      0.55,
    );

    expect(threat).not.toBeNull();
    expect(threat?.projectile.x).toBe(700);
    expect(threat?.timeToImpactSec).toBeCloseTo(200 / 760, 2);
  });

  it('detects platform obstruction for line of sight', () => {
    const platforms = DEFAULT_GAME_CONFIG.arena.platforms;
    // Direct horizontal shot on the floor is clear
    expect(hasClearLineOfSight(900, 580, 340, 580, platforms)).toBe(true);
    // Shot crossing through the center raised platform at (640, 385) is blocked
    expect(hasClearLineOfSight(640, 260, 640, 520, platforms)).toBe(false);
  });

  it('waits for reaction delay then shields or dodges an incoming projectile', () => {
    const preset = CPU_DIFFICULTY_PRESETS.normal;
    // Fixed rng = 0.2 ensures dodge roll succeeds and shield is chosen when preferred
    const cpu = new CpuController({
      difficulty: 'normal',
      strategyProfile: {
        strategy: 'defensive',
        preferredAction: 'shield',
        aggression: 0.35,
      },
      rng: () => 0.2,
    });
    cpu.reset();

    const danger = makePerception({
      incomingProjectiles: [{ x: 650, y: 580, vx: 760, vy: 0 }],
    });

    // Immediate frame: reaction delay has NOT elapsed yet
    const immediate = cpu.update(danger, 16);
    expect(immediate.shield).toBe(false);

    // Advance past reactionDelayMs in realistic ticks -> CPU raises shield and suppresses shooting
    const reacted = advanceCpu(cpu, danger, preset.reactionDelayMs);
    expect(reacted.shield).toBe(true);
    expect(reacted.shoot).toBe(false);
    expect(cpu.getBehaviorState()).toBe('shield');
  });

  it('dodges with jump and movement when evasive strategy prefers dodging', () => {
    const preset = CPU_DIFFICULTY_PRESETS.normal;
    // rng = 0.6 is <= dodgeChance (0.72 + 0.14 = 0.86) and >= evasive shieldProb (0.25)
    const cpu = new CpuController({
      difficulty: 'normal',
      strategyProfile: {
        strategy: 'evasive',
        preferredAction: 'dodge',
        aggression: 0.5,
      },
      rng: () => 0.6,
    });
    cpu.reset();

    const danger = makePerception({
      incomingProjectiles: [{ x: 640, y: 580, vx: 760, vy: 0 }],
    });

    cpu.update(danger, 16);
    let sawJump = false;
    let remaining = preset.reactionDelayMs;
    let last = cpu.update(danger, 0);
    while (remaining > 0) {
      const dt = Math.min(50, remaining);
      last = cpu.update(danger, dt);
      if (last.jump) sawJump = true;
      remaining -= dt;
    }
    expect(cpu.getBehaviorState()).toBe('dodge');
    expect(last.shield).toBe(false);
    expect(sawJump).toBe(true);
    expect(Math.abs(last.move)).toBeGreaterThan(0.5);
  });

  it('retreats away from the player when HP is low and space is available', () => {
    const cpu = new CpuController({
      difficulty: 'normal',
      rng: () => 0.5,
    });
    cpu.reset();

    const lowHp = makePerception({
      self: {
        x: 760,
        y: 580,
        vx: 0,
        vy: 0,
        grounded: true,
        hp: 20,
        maxHp: 100,
        ammo: 10,
        shieldEnergy: 100,
        shieldLocked: false,
        shieldActive: false,
        shotCooldownRemainingMs: 500,
      },
      player: {
        x: 420,
        y: 580,
        vx: 0,
        vy: 0,
        hp: 90,
        maxHp: 100,
        shieldActive: false,
      },
    });

    // Advance past initial decision cooldown in realistic ticks
    const out = advanceCpu(cpu, lowHp, 150);
    expect(cpu.getBehaviorState()).toBe('retreat');
    // Player is to the left (420 < 760), so CPU retreats right (+move)
    expect(out.move).toBeGreaterThan(0.5);
  });

  it('fires one-shot projectiles with bounded spread and respects fire pacing', () => {
    // rng = 0.8 -> deterministic positive aim spread offset within [-spread, +spread]
    const cpu = new CpuController({
      difficulty: 'normal',
      rng: () => 0.8,
    });
    cpu.reset();

    const clearBattle = makePerception();

    // Opening grace period (~650ms) prevents instant frame-1 sniping
    const early = cpu.update(clearBattle, 150);
    expect(early.shoot).toBe(false);

    // Step until fire window opens
    let shotInput = early;
    for (let i = 0; i < 10; i += 1) {
      shotInput = cpu.update(clearBattle, 100);
      if (shotInput.shoot) break;
    }

    expect(shotInput.shoot).toBe(true);
    expect(cpu.getBehaviorState()).toBe('attack');
    // Aim should generally point left toward player (x < 900) and stay in arena bounds
    expect(shotInput.aimX).toBeLessThan(900);
    expect(shotInput.aimX).toBeGreaterThanOrEqual(0);
    expect(shotInput.aimY).toBeGreaterThanOrEqual(0);
    expect(shotInput.aimY).toBeLessThanOrEqual(DEFAULT_GAME_CONFIG.arena.height);

    // Next frame immediately after firing must NOT fire again
    const nextTick = cpu.update(clearBattle, 16);
    expect(nextTick.shoot).toBe(false);
  });

  it('approaches when out of range and resets all transient state cleanly', () => {
    const cpu = new CpuController({
      difficulty: 'normal',
      strategyProfile: {
        strategy: 'aggressive',
        preferredAction: 'approach',
        aggression: 0.9,
      },
      rng: () => 0.5,
    });
    cpu.reset();

    const farApart = makePerception({
      self: {
        x: 1120,
        y: 580,
        vx: 0,
        vy: 0,
        grounded: true,
        hp: 100,
        maxHp: 100,
        ammo: 0, // Prevent attack so it purely approaches/repositions? Wait: 0 ammo triggers retreat if <520, at 940 distance it approaches
        shieldEnergy: 100,
        shieldLocked: false,
        shieldActive: false,
        shotCooldownRemainingMs: 500,
      },
      player: {
        x: 180,
        y: 580,
        vx: 0,
        vy: 0,
        hp: 100,
        maxHp: 100,
        shieldActive: false,
      },
    });

    const out = advanceCpu(cpu, farApart, 150);
    expect(cpu.getBehaviorState()).toBe('approach');
    // Player is far to the left -> CPU moves left (-move)
    expect(out.move).toBeLessThan(-0.5);

    // Reset returns to clean baseline
    cpu.reset();
    expect(cpu.getBehaviorState()).toBe('approach');
    const afterReset = cpu.update(farApart, 16);
    expect(afterReset.shield).toBe(false);
    expect(afterReset.shoot).toBe(false);
  });

  it('scales difficulty clearly from forgiving Easy to balanced Normal to sharp Hard', () => {
    const { easy, normal, hard } = CPU_DIFFICULTY_PRESETS;

    // Easy should be significantly slower, less accurate, and far less dodgy than Normal and Hard
    expect(easy.fireIntervalMs).toBeGreaterThanOrEqual(2400);
    expect(easy.fireIntervalMs).toBeGreaterThan(normal.fireIntervalMs);
    expect(normal.fireIntervalMs).toBeGreaterThan(hard.fireIntervalMs);

    expect(easy.aimSpreadRad).toBeGreaterThan(normal.aimSpreadRad);
    expect(normal.aimSpreadRad).toBeGreaterThan(hard.aimSpreadRad);

    expect(easy.dodgeChance).toBeLessThanOrEqual(0.2);
    expect(easy.dodgeChance).toBeLessThan(normal.dodgeChance);
    expect(normal.dodgeChance).toBeLessThan(hard.dodgeChance);

    expect(easy.reactionDelayMs).toBeGreaterThan(normal.reactionDelayMs);
    expect(normal.reactionDelayMs).toBeGreaterThan(hard.reactionDelayMs);

    expect(easy.moveSpeedScale).toBeLessThan(normal.moveSpeedScale);
    expect(normal.moveSpeedScale).toBeLessThan(hard.moveSpeedScale);

    // Easy gives a generous opening grace window before taking its first shot
    const easyCpu = new CpuController({
      difficulty: 'easy',
      strategyProfile: {
        strategy: 'aggressive',
        preferredAction: 'attack',
        aggression: 0.85,
      },
      rng: () => 0.1,
    });
    easyCpu.reset();

    const clearBattle = makePerception();
    let firedEarly = false;
    for (let t = 0; t < 1400; t += 100) {
      if (easyCpu.update(clearBattle, 100).shoot) {
        firedEarly = true;
      }
    }
    expect(firedEarly).toBe(false);
  });
});
