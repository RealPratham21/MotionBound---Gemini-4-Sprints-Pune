import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG } from './config';
import {
  applyProjectileHit,
  createMatchState,
  resetMatchState,
  startMatch,
  stepMatchTimers,
  tryConsumeShot,
} from './rules';

describe('Phase 1 combat rules', () => {
  it('starts in ready phase and only allows actions after starting', () => {
    const state = createMatchState(DEFAULT_GAME_CONFIG);
    expect(state.phase).toBe('ready');
    expect(tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG)).toBe(false);

    startMatch(state);
    expect(state.phase).toBe('playing');
    expect(tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG)).toBe(true);
    expect(state.player.ammo).toBe(
      DEFAULT_GAME_CONFIG.combat.playerStartingAmmo - 1,
    );
  });

  it('enforces shot cooldown and constrained ammo', () => {
    const state = resetMatchState(DEFAULT_GAME_CONFIG, true);
    state.player.ammo = 2;

    expect(tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG)).toBe(true);
    // Blocked during cooldown
    expect(tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG)).toBe(false);

    stepMatchTimers(
      state,
      DEFAULT_GAME_CONFIG.combat.playerShotCooldownMs,
      false,
      false,
      DEFAULT_GAME_CONFIG,
    );
    expect(tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG)).toBe(true);
    expect(state.player.ammo).toBe(0);

    // Still blocked even after cooldown when ammo is depleted
    stepMatchTimers(
      state,
      DEFAULT_GAME_CONFIG.combat.playerShotCooldownMs,
      false,
      false,
      DEFAULT_GAME_CONFIG,
    );
    expect(tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG)).toBe(false);
  });

  it('drains, locks, delays, and recharges shield energy cleanly', () => {
    const state = resetMatchState(DEFAULT_GAME_CONFIG, true);

    // Hold shield long enough to fully deplete
    stepMatchTimers(state, 3500, true, false, DEFAULT_GAME_CONFIG);
    expect(state.player.shieldEnergy).toBe(0);
    expect(state.player.shieldActive).toBe(false);
    expect(state.player.shieldDepletedLock).toBe(true);

    // Still locked during recharge delay
    stepMatchTimers(
      state,
      DEFAULT_GAME_CONFIG.combat.shieldRechargeDelayMs - 50,
      true,
      false,
      DEFAULT_GAME_CONFIG,
    );
    expect(state.player.shieldEnergy).toBe(0);
    expect(state.player.shieldActive).toBe(false);

    // Recharges after delay and unlocks once reaching min re-engage threshold
    stepMatchTimers(state, 1200, false, false, DEFAULT_GAME_CONFIG);
    expect(state.player.shieldEnergy).toBeGreaterThanOrEqual(
      DEFAULT_GAME_CONFIG.combat.shieldMinReengageEnergy,
    );
    expect(state.player.shieldDepletedLock).toBe(false);
  });

  it('blocks incoming damage when shield is active and prevents shooting while shielding', () => {
    const state = resetMatchState(DEFAULT_GAME_CONFIG, true);
    stepMatchTimers(state, 100, true, false, DEFAULT_GAME_CONFIG);
    expect(state.player.shieldActive).toBe(true);

    // Cannot shoot with shield raised
    expect(tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG)).toBe(false);

    const energyBeforeBlock = state.player.shieldEnergy;
    const outcome = applyProjectileHit(
      state,
      'enemy',
      'player',
      DEFAULT_GAME_CONFIG,
    );

    expect(outcome).toBe('blocked');
    expect(state.player.hp).toBe(state.player.maxHp);
    expect(state.player.shotsBlocked).toBe(1);
    expect(state.player.shieldEnergy).toBeLessThan(energyBeforeBlock);
  });

  it('resolves victory, defeat, and draw on KO and timeout tiebreakers', () => {
    // KO victory
    const koWin = resetMatchState(DEFAULT_GAME_CONFIG, true);
    for (let i = 0; i < 10; i += 1) {
      applyProjectileHit(koWin, 'player', 'enemy', DEFAULT_GAME_CONFIG);
    }
    expect(koWin.phase).toBe('victory');
    expect(koWin.endReason).toBe('ko');

    // KO defeat
    const koLoss = resetMatchState(DEFAULT_GAME_CONFIG, true);
    applyProjectileHit(koLoss, 'enemy', 'player', DEFAULT_GAME_CONFIG, 100);
    expect(koLoss.phase).toBe('defeat');
    expect(koLoss.endReason).toBe('ko');

    // Timeout HP tiebreaker (player ahead)
    const timeoutWin = resetMatchState(DEFAULT_GAME_CONFIG, true);
    applyProjectileHit(timeoutWin, 'player', 'enemy', DEFAULT_GAME_CONFIG, 20);
    stepMatchTimers(
      timeoutWin,
      DEFAULT_GAME_CONFIG.combat.matchDurationSeconds * 1000,
      false,
      false,
      DEFAULT_GAME_CONFIG,
    );
    expect(timeoutWin.phase).toBe('victory');
    expect(timeoutWin.endReason).toBe('timeout_hp');

    // Timeout equal HP draw
    const timeoutDraw = resetMatchState(DEFAULT_GAME_CONFIG, true);
    stepMatchTimers(
      timeoutDraw,
      DEFAULT_GAME_CONFIG.combat.matchDurationSeconds * 1000,
      false,
      false,
      DEFAULT_GAME_CONFIG,
    );
    expect(timeoutDraw.phase).toBe('draw');
    expect(timeoutDraw.endReason).toBe('timeout_draw');
  });

  it('resets all transient match state cleanly on restart', () => {
    const state = resetMatchState(DEFAULT_GAME_CONFIG, true);
    tryConsumeShot(state, 'player', DEFAULT_GAME_CONFIG);
    applyProjectileHit(state, 'enemy', 'player', DEFAULT_GAME_CONFIG, 40);
    stepMatchTimers(state, 5000, true, false, DEFAULT_GAME_CONFIG);

    const reset = resetMatchState(DEFAULT_GAME_CONFIG, true);
    expect(reset.phase).toBe('playing');
    expect(reset.endReason).toBeNull();
    expect(reset.timeRemainingMs).toBe(
      DEFAULT_GAME_CONFIG.combat.matchDurationSeconds * 1000,
    );
    expect(reset.player.hp).toBe(DEFAULT_GAME_CONFIG.fighter.maxHp);
    expect(reset.player.ammo).toBe(
      DEFAULT_GAME_CONFIG.combat.playerStartingAmmo,
    );
    expect(reset.player.shieldEnergy).toBe(
      DEFAULT_GAME_CONFIG.combat.shieldMaxEnergy,
    );
    expect(reset.player.shieldActive).toBe(false);
    expect(reset.player.shotCooldownRemainingMs).toBe(0);
    expect(reset.player.shotsFired).toBe(0);
  });
});
