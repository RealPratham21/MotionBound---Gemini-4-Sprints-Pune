import { describe, expect, it } from 'vitest';
import { RetroSfx } from './RetroSfx';

describe('RetroSfx', () => {
  it('handles mute state toggles cleanly', () => {
    const sfx = new RetroSfx();
    expect(sfx.isMuted()).toBe(false);
    expect(sfx.toggleMute()).toBe(true);
    expect(sfx.isMuted()).toBe(true);
    sfx.setMuted(false);
    expect(sfx.isMuted()).toBe(false);
  });

  it('safely no-ops all chiptune effects when Web Audio is unavailable', () => {
    const sfx = new RetroSfx();
    expect(() => {
      sfx.unlock();
      sfx.playStart();
      sfx.playJump();
      sfx.playPlayerShoot();
      sfx.playEnemyShoot();
      sfx.playHit();
      sfx.playBlock();
      sfx.playShieldBreak();
      sfx.playNoAmmo();
      sfx.playCoverImpact();
      sfx.playVictory();
      sfx.playDefeat();
      sfx.playDraw();
      sfx.dispose();
    }).not.toThrow();
  });
});
