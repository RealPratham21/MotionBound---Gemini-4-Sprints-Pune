import { describe, expect, it } from 'vitest';
import { GestureInput } from './GestureInput';

describe('GestureInput adapter', () => {
  it('latches one-shot jump and shoot edges across 60 FPS samples and neutralizes on staleness', () => {
    let fakeNow = 1000;
    const adapter = new GestureInput({
      staleTimeoutMs: 300,
      now: () => fakeNow,
    });

    adapter.pushFrame(
      {
        move: 0.75,
        jump: true,
        shield: false,
        aimX: 900,
        aimY: 250,
        shoot: true,
      },
      fakeNow,
    );

    // First sample consumes both one-shot edges
    const first = adapter.sample(16);
    expect(first.move).toBe(0.75);
    expect(first.jump).toBe(true);
    expect(first.shoot).toBe(true);
    expect(first.aimX).toBe(900);
    expect(first.aimY).toBe(250);

    // Second sample at 60 FPS keeps continuous move/aim but clears one-shot flags
    fakeNow += 16;
    const second = adapter.sample(16);
    expect(second.move).toBe(0.75);
    expect(second.jump).toBe(false);
    expect(second.shoot).toBe(false);

    // After staleness timeout with no new gesture frame, continuous actions neutralize
    fakeNow += 400;
    const stale = adapter.sample(16);
    expect(stale.move).toBe(0);
    expect(stale.shield).toBe(false);
    expect(stale.jump).toBe(false);
    expect(stale.shoot).toBe(false);
    expect(stale.aimX).toBe(900);
    expect(stale.aimY).toBe(250);
  });

  it('smoothly interpolates aim across 60 FPS samples and snaps cleanly when firing', () => {
    let fakeNow = 1000;
    const adapter = new GestureInput({
      aimLerpTauMs: 50,
      now: () => fakeNow,
    });

    // Initial push sets starting aim
    adapter.pushFrame(
      { move: 0, jump: false, shield: false, aimX: 400, aimY: 360, shoot: false },
      fakeNow,
    );
    expect(adapter.sample(16).aimX).toBe(400);

    // Move aim target right by 400px -> single 16ms tick eases smoothly instead of teleporting
    fakeNow += 50;
    adapter.pushFrame(
      { move: 0, jump: false, shield: false, aimX: 800, aimY: 360, shoot: false },
      fakeNow,
    );
    const mid = adapter.sample(16);
    expect(mid.aimX).toBeGreaterThan(450);
    expect(mid.aimX).toBeLessThan(700);

    // Firing snaps directly to the locked shot target
    fakeNow += 50;
    adapter.pushFrame(
      { move: 0, jump: false, shield: false, aimX: 780, aimY: 340, shoot: true },
      fakeNow,
    );
    const shot = adapter.sample(16);
    expect(shot.shoot).toBe(true);
    expect(shot.aimX).toBe(780);
    expect(shot.aimY).toBe(340);
  });
});
