import { describe, expect, it } from 'vitest';
import {
  computePalmCenter,
  DEFAULT_GESTURE_CALIBRATION,
  GestureInterpreter,
} from './GestureInterpreter';
import type { HandDetection } from './types';

function makePhysicalHand(
  side: 'left' | 'right',
  displayX: number,
  displayY: number,
  gesture = 'Open_Palm',
  gestureScore = 0.9,
  invertHandedness = true,
): HandDetection {
  // Convert display (mirrored) X back into raw camera X
  const rawX = 1 - displayX;
  const handedness = invertHandedness
    ? side === 'left'
      ? 'Right'
      : 'Left'
    : side === 'left'
      ? 'Left'
      : 'Right';

  return {
    handedness,
    handednessScore: 0.95,
    palm: { x: rawX, y: displayY },
    gesture,
    gestureScore,
  };
}

describe('GestureInterpreter', () => {
  it('computes rigid palm center from wrist and MCP landmarks', () => {
    const landmarks = Array.from({ length: 21 }, (_, idx) => ({
      x: idx === 0 || idx === 5 || idx === 9 || idx === 13 || idx === 17 ? 0.4 : 0.99,
      y: idx === 0 || idx === 5 || idx === 9 || idx === 13 || idx === 17 ? 0.6 : 0.01,
    }));
    const center = computePalmCenter(landmarks);
    expect(center).toEqual({ x: 0.4, y: 0.6 });
  });

  it('distinguishes hands by handedness label regardless of array index', () => {
    const interpreter = new GestureInterpreter();
    const leftHand = makePhysicalHand('left', 0.16, 0.58, 'Open_Palm');
    const rightHand = makePhysicalHand('right', 0.8, 0.45, 'Open_Palm');

    // Pass right hand first at index 0, left hand second at index 1
    const out1 = interpreter.processFrame([rightHand, leftHand], 100);
    expect(out1.left.tracked).toBe(true);
    expect(out1.right.tracked).toBe(true);
    expect(out1.input.move).toBeLessThan(-0.5);

    // Only right hand present at index 0 -> left hand must be neutralized
    const out2 = interpreter.processFrame([rightHand], 150);
    expect(out2.left.tracked).toBe(false);
    expect(out2.right.tracked).toBe(true);
    expect(out2.input.move).toBe(0);
    expect(out2.input.shield).toBe(false);
  });

  it('applies left-hand neutral dead zone and smooth horizontal movement', () => {
    const interpreter = new GestureInterpreter();
    const neutralX = DEFAULT_GESTURE_CALIBRATION.leftNeutral.x;

    // Inside dead zone -> zero movement
    const inside = interpreter.processFrame(
      [makePhysicalHand('left', neutralX + 0.015, 0.58)],
      100,
    );
    expect(inside.input.move).toBe(0);

    // Move clearly right of neutral -> positive move
    let movedRight = 0;
    for (let t = 150; t <= 350; t += 50) {
      const res = interpreter.processFrame(
        [makePhysicalHand('left', neutralX + 0.15, 0.58)],
        t,
      );
      movedRight = res.input.move;
    }
    expect(movedRight).toBeGreaterThan(0.8);
    expect(movedRight).toBeLessThanOrEqual(1);
  });

  it('triggers jump only on quick upward velocity with cooldown and never on reacquisition', () => {
    const interpreter = new GestureInterpreter();

    // Baseline frame
    expect(
      interpreter.processFrame([makePhysicalHand('left', 0.28, 0.6)], 100).input
        .jump,
    ).toBe(false);

    // Slow upward movement (0.01 over 50ms = 0.2/s < threshold) -> no jump
    expect(
      interpreter.processFrame([makePhysicalHand('left', 0.28, 0.59)], 150)
        .input.jump,
    ).toBe(false);

    // Quick upward flick (0.08 over 50ms = 1.6/s) -> triggers jump
    expect(
      interpreter.processFrame([makePhysicalHand('left', 0.28, 0.51)], 200)
        .input.jump,
    ).toBe(true);

    // Immediate second quick flick during cooldown -> suppressed
    expect(
      interpreter.processFrame([makePhysicalHand('left', 0.28, 0.42)], 250)
        .input.jump,
    ).toBe(false);

    // After cooldown expires, a quick flick triggers again
    interpreter.processFrame([makePhysicalHand('left', 0.28, 0.62)], 650);
    expect(
      interpreter.processFrame([makePhysicalHand('left', 0.28, 0.52)], 700)
        .input.jump,
    ).toBe(true);

    // Hand lost, then reacquired much higher after cooldown -> must NOT jump
    interpreter.processFrame([], 1200);
    expect(
      interpreter.processFrame([makePhysicalHand('left', 0.28, 0.25)], 1250)
        .input.jump,
    ).toBe(false);
  });

  it('debounces left-hand shield and neutralizes immediately on hand loss', () => {
    const interpreter = new GestureInterpreter();

    // 1 noisy Closed_Fist frame should NOT engage shield
    expect(
      interpreter.processFrame(
        [makePhysicalHand('left', 0.28, 0.58, 'Closed_Fist')],
        100,
      ).input.shield,
    ).toBe(false);

    // 2nd consecutive Closed_Fist frame (50ms >= debounce) engages shield
    expect(
      interpreter.processFrame(
        [makePhysicalHand('left', 0.28, 0.58, 'Closed_Fist')],
        150,
      ).input.shield,
    ).toBe(true);

    // Losing the hand clears shield immediately (no debounce wait)
    const lost = interpreter.processFrame([], 200);
    expect(lost.input.shield).toBe(false);
    expect(lost.left.tracked).toBe(false);
  });

  it('fires one shot on stable open->fist edge, freezes aim while closed, and prevents phantom shots on reacquisition', () => {
    const interpreter = new GestureInterpreter({
      arenaWidth: 1280,
      arenaHeight: 720,
    });

    // Entering frame already in Closed_Fist must NOT cause a phantom shot
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, 0.52, 'Closed_Fist')],
        100,
      ).input.shoot,
    ).toBe(false);
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, 0.52, 'Closed_Fist')],
        160,
      ).input.shoot,
    ).toBe(false);

    // Show stable Open_Palm at calibrated center -> arms right hand and aims center
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      220,
    );
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      270,
    );
    const armed = interpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      320,
    );
    expect(armed.rightShootState).toBe('armed');
    expect(armed.input.aimX).toBeCloseTo(640, 0);
    expect(armed.input.aimY).toBeCloseTo(360, 0);

    // Clench fist while hand drifts significantly -> aim MUST stay frozen at (640, 360)
    const fist1 = interpreter.processFrame(
      [makePhysicalHand('right', 0.88, 0.7, 'Closed_Fist')],
      370,
    );
    expect(fist1.input.shoot).toBe(false);
    expect(fist1.input.aimX).toBeCloseTo(640, 0);
    expect(fist1.input.aimY).toBeCloseTo(360, 0);

    const fist2 = interpreter.processFrame(
      [makePhysicalHand('right', 0.9, 0.75, 'Closed_Fist')],
      420,
    );
    expect(fist2.input.shoot).toBe(true);
    expect(fist2.rightShootState).toBe('fired');
    expect(fist2.input.aimX).toBeCloseTo(640, 0);
    expect(fist2.input.aimY).toBeCloseTo(360, 0);

    // Continuing to hold fist must NOT auto-fire
    const heldFist = interpreter.processFrame(
      [makePhysicalHand('right', 0.9, 0.75, 'Closed_Fist')],
      470,
    );
    expect(heldFist.input.shoot).toBe(false);

    // Reopen palm stably -> rearms
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      520,
    );
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      570,
    );
    const rearmed = interpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      620,
    );
    expect(rearmed.rightShootState).toBe('armed');

    // Lose right hand while armed, then reacquire directly in Closed_Fist -> NO phantom shot
    interpreter.processFrame([], 670);
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, 0.52, 'Closed_Fist')],
        720,
      ).input.shoot,
    ).toBe(false);
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, 0.52, 'Closed_Fist')],
        780,
      ).input.shoot,
    ).toBe(false);
  });

  it('calibrates neutral positions and auto-corrects pre-mirrored handedness', () => {
    const interpreter = new GestureInterpreter({
      calibrationDurationMs: 250,
      calibrationMinSamples: 4,
    });

    interpreter.startCalibration();

    // Simulate a pre-mirrored camera where MediaPipe's raw labels are NOT inverted:
    // physical left hand (displayX=0.25) arrives labeled 'Left', physical right (0.75) labeled 'Right'.
    let lastOut = interpreter.processFrame([], 0);
    for (let i = 1; i <= 6; i += 1) {
      const t = i * 50;
      const preMirroredLeft: HandDetection = {
        handedness: 'Left',
        handednessScore: 0.95,
        palm: { x: 1 - 0.25, y: 0.6 },
        gesture: 'Open_Palm',
        gestureScore: 0.9,
      };
      const preMirroredRight: HandDetection = {
        handedness: 'Right',
        handednessScore: 0.95,
        palm: { x: 1 - 0.75, y: 0.48 },
        gesture: 'Open_Palm',
        gestureScore: 0.9,
      };
      lastOut = interpreter.processFrame(
        [preMirroredLeft, preMirroredRight],
        t,
      );
      // Actions are suppressed during calibration
      expect(lastOut.input.move).toBe(0);
      expect(lastOut.input.shoot).toBe(false);
      expect(lastOut.input.jump).toBe(false);
    }

    const cal = interpreter.getCalibration();
    expect(cal.calibrated).toBe(true);
    expect(cal.invertHandedness).toBe(false);
    expect(cal.leftNeutral.x).toBeCloseTo(0.25, 2);
    expect(cal.rightNeutral.x).toBeCloseTo(0.75, 2);
    expect(lastOut.calibrationStatus.handednessAutoFlipped).toBe(true);
  });

  it('supports simultaneous left movement and right aim + shoot', () => {
    const interpreter = new GestureInterpreter();

    // Arm right hand while left hand moves left
    for (let t = 100; t <= 250; t += 50) {
      interpreter.processFrame(
        [
          makePhysicalHand('left', 0.14, 0.58, 'Open_Palm'),
          makePhysicalHand('right', 0.88, 0.38, 'Open_Palm'),
        ],
        t,
      );
    }

    // Close right fist to fire while left hand keeps moving left
    interpreter.processFrame(
      [
        makePhysicalHand('left', 0.14, 0.58, 'Open_Palm'),
        makePhysicalHand('right', 0.88, 0.38, 'Closed_Fist'),
      ],
      300,
    );
    const shotFrame = interpreter.processFrame(
      [
        makePhysicalHand('left', 0.14, 0.58, 'Open_Palm'),
        makePhysicalHand('right', 0.88, 0.38, 'Closed_Fist'),
      ],
      350,
    );

    expect(shotFrame.input.move).toBeLessThan(-0.8);
    expect(shotFrame.input.shoot).toBe(true);
    expect(shotFrame.input.aimX).toBeGreaterThan(900);
    expect(shotFrame.input.aimY).toBeLessThan(260);
  });

  it('filters right-hand micro-jitter and scales range with aimSensitivity', () => {
    const interpreter = new GestureInterpreter({
      arenaWidth: 1280,
      arenaHeight: 720,
    });

    // Establish baseline aim at right neutral
    const base = interpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      100,
    );
    expect(base.input.aimX).toBeCloseTo(640, 0);

    // Sub-deadband tremor (0.002 < 0.004) should NOT jitter the crosshair
    const jitter = interpreter.processFrame(
      [makePhysicalHand('right', 0.722, 0.521, 'Open_Palm')],
      150,
    );
    expect(jitter.input.aimX).toBeCloseTo(base.input.aimX, 3);
    expect(jitter.input.aimY).toBeCloseTo(base.input.aimY, 3);

    // Lower sensitivity (0.5x) should move crosshair half as far for the same hand offset
    interpreter.setAimSensitivity(0.5);
    const lowSens = interpreter.processFrame(
      [makePhysicalHand('right', 0.84, 0.52, 'Open_Palm')],
      200,
    );
    const deltaLow = lowSens.input.aimX - 640;

    const highSensInterpreter = new GestureInterpreter({
      arenaWidth: 1280,
      arenaHeight: 720,
    });
    highSensInterpreter.processFrame(
      [makePhysicalHand('right', 0.72, 0.52, 'Open_Palm')],
      100,
    );
    highSensInterpreter.setAimSensitivity(1.5);
    const highSens = highSensInterpreter.processFrame(
      [makePhysicalHand('right', 0.84, 0.52, 'Open_Palm')],
      200,
    );
    const deltaHigh = highSens.input.aimX - 640;

    expect(deltaHigh).toBeGreaterThan(deltaLow * 2);
  });
});
