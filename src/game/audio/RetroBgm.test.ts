import { describe, expect, it } from 'vitest';
import { RetroBgm } from './RetroBgm';

describe('RetroBgm', () => {
  it('manages playback, mute, soft mode, and auto-ducking target gain cleanly', () => {
    const bgm = new RetroBgm(0.1);
    expect(bgm.isPlaying()).toBe(false);
    expect(bgm.getTargetGain()).toBe(0);

    bgm.start(true);
    expect(bgm.isPlaying()).toBe(true);
    expect(bgm.getTargetGain()).toBeCloseTo(0.1, 4);

    // Auto-ducking while Gemini TTS rival speaks
    bgm.setDucked(true);
    expect(bgm.isDucked()).toBe(true);
    expect(bgm.getTargetGain()).toBeLessThan(0.03);

    bgm.setDucked(false);
    expect(bgm.getTargetGain()).toBeCloseTo(0.1, 4);

    // Soft menu mode
    bgm.setSoftMode(true);
    expect(bgm.getTargetGain()).toBeCloseTo(0.06, 4);

    // Independent mute toggle
    expect(bgm.toggleMute()).toBe(true);
    expect(bgm.isMuted()).toBe(true);
    expect(bgm.getTargetGain()).toBe(0);

    expect(bgm.toggleMute()).toBe(false);
    expect(bgm.getTargetGain()).toBeCloseTo(0.06, 4);

    bgm.stop();
    expect(bgm.isPlaying()).toBe(false);
    expect(bgm.getTargetGain()).toBe(0);
    bgm.dispose();
  });

  it('speeds up tempo cleanly in Final 20s Hurry Up mode', () => {
    const bgm = new RetroBgm();
    const normalBpm = bgm.getTempoBpm();
    expect(bgm.isHurryUp()).toBe(false);

    bgm.setHurryUp(true);
    expect(bgm.isHurryUp()).toBe(true);
    expect(bgm.getTempoBpm()).toBeGreaterThan(normalBpm);

    bgm.stop();
    expect(bgm.isHurryUp()).toBe(false);
    expect(bgm.getTempoBpm()).toBe(normalBpm);
    bgm.dispose();
  });

  it('safely no-ops when Web Audio is unavailable in headless environments', () => {
    const bgm = new RetroBgm();
    expect(() => {
      bgm.start(true);
      bgm.setDucked(true);
      bgm.setHurryUp(true);
      bgm.setSoftMode(true);
      bgm.toggleMute();
      bgm.toggleMute();
      bgm.stop();
      bgm.dispose();
    }).not.toThrow();
  });
});
