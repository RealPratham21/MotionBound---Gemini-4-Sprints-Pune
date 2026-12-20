import { describe, expect, it } from 'vitest';
import {
  ARENA_AIM_NEUTRAL_Y_RATIO,
  computePalmCenter,
  computePinchRatio,
  computeRightAimBox,
  countExtendedFingers,
  DEFAULT_GESTURE_CALIBRATION,
  GestureInterpreter,
} from './GestureInterpreter';
import type { HandDetection, HandLandmarkPoint } from './types';

function makeHandLandmarks(
  rawX: number,
  y: number,
  options: { pinched?: boolean; fingersOpen?: boolean } = {},
): HandLandmarkPoint[] {
  const { pinched = false, fingersOpen = true } = options;
  const pts: HandLandmarkPoint[] = Array.from({ length: 21 }, () => ({
    x: rawX,
    y,
  }));

  // Rigid palm landmarks around (rawX, y) with vertical palmScale ≈ 0.14
  pts[0] = { x: rawX, y: y + 0.08 }; // wrist
  pts[5] = { x: rawX - 0.03, y: y - 0.02 }; // index MCP
  pts[9] = { x: rawX, y: y - 0.06 }; // middle MCP
  pts[13] = { x: rawX + 0.025, y: y - 0.05 }; // ring MCP
  pts[17] = { x: rawX + 0.05, y: y - 0.02 }; // pinky MCP

  // PIP and fingertip positions for 4 non-thumb fingers
  const fingerPairs: Array<[number, number, number]> = [
    [6, 8, -0.03],
    [10, 12, 0],
    [14, 16, 0.025],
    [18, 20, 0.05],
  ];
  for (const [pipIdx, tipIdx, xOff] of fingerPairs) {
    pts[pipIdx] = { x: rawX + xOff, y: y - 0.09 };
    pts[tipIdx] = fingersOpen
      ? { x: rawX + xOff, y: y - 0.16 }
      : { x: rawX + xOff, y: y - 0.02 };
  }

  // Thumb tip (4) vs index tip (8)
  if (pinched) {
    pts[4] = { x: pts[8].x + 0.006, y: pts[8].y + 0.008 };
  } else {
    pts[4] = { x: rawX - 0.085, y: y - 0.04 };
  }

  return pts;
}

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
    const interpreter = new GestureInterpreter(
      {
        arenaWidth: 1280,
        arenaHeight: 720,
      },
      { shootTriggerMode: 'fist' },
    );

    const neutralY = DEFAULT_GESTURE_CALIBRATION.rightNeutral.y;
    const expectedNeutralAimY = 720 * ARENA_AIM_NEUTRAL_Y_RATIO;

    // Entering frame already in Closed_Fist must NOT cause a phantom shot
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, neutralY, 'Closed_Fist')],
        100,
      ).input.shoot,
    ).toBe(false);
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, neutralY, 'Closed_Fist')],
        160,
      ).input.shoot,
    ).toBe(false);

    // Show stable Open_Palm at calibrated center -> arms right hand and aims at combat horizon
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      220,
    );
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      270,
    );
    const armed = interpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      320,
    );
    expect(armed.rightShootState).toBe('armed');
    expect(armed.input.aimX).toBeCloseTo(640, 0);
    expect(armed.input.aimY).toBeCloseTo(expectedNeutralAimY, 0);

    // Clench fist while hand drifts significantly -> aim MUST stay frozen at neutral combat horizon
    const fist1 = interpreter.processFrame(
      [makePhysicalHand('right', 0.88, 0.7, 'Closed_Fist')],
      370,
    );
    expect(fist1.input.shoot).toBe(false);
    expect(fist1.input.aimX).toBeCloseTo(640, 0);
    expect(fist1.input.aimY).toBeCloseTo(expectedNeutralAimY, 0);

    const fist2 = interpreter.processFrame(
      [makePhysicalHand('right', 0.9, 0.75, 'Closed_Fist')],
      420,
    );
    expect(fist2.input.shoot).toBe(true);
    expect(fist2.rightShootState).toBe('fired');
    expect(fist2.input.aimX).toBeCloseTo(640, 0);
    expect(fist2.input.aimY).toBeCloseTo(expectedNeutralAimY, 0);

    // Continuing to hold fist must NOT auto-fire
    const heldFist = interpreter.processFrame(
      [makePhysicalHand('right', 0.9, 0.75, 'Closed_Fist')],
      470,
    );
    expect(heldFist.input.shoot).toBe(false);

    // Reopen palm stably -> rearms
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      520,
    );
    interpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      570,
    );
    const rearmed = interpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      620,
    );
    expect(rearmed.rightShootState).toBe('armed');

    // Lose right hand while armed, then reacquire directly in Closed_Fist -> NO phantom shot
    interpreter.processFrame([], 670);
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, neutralY, 'Closed_Fist')],
        720,
      ).input.shoot,
    ).toBe(false);
    expect(
      interpreter.processFrame(
        [makePhysicalHand('right', 0.72, neutralY, 'Closed_Fist')],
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
    const interpreter = new GestureInterpreter({}, { shootTriggerMode: 'fist' });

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

    const neutralY = DEFAULT_GESTURE_CALIBRATION.rightNeutral.y;

    // Establish baseline aim at right neutral
    const base = interpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      100,
    );
    expect(base.input.aimX).toBeCloseTo(640, 0);

    // Sub-deadband tremor (hypot ~0.002 < 0.0035) should NOT jitter the crosshair
    const jitter = interpreter.processFrame(
      [makePhysicalHand('right', 0.7215, neutralY + 0.001, 'Open_Palm')],
      150,
    );
    expect(jitter.input.aimX).toBeCloseTo(base.input.aimX, 3);
    expect(jitter.input.aimY).toBeCloseTo(base.input.aimY, 3);

    // Lower sensitivity (0.5x) should move crosshair much less than high sensitivity (1.5x)
    interpreter.setAimSensitivity(0.5);
    const lowSens = interpreter.processFrame(
      [makePhysicalHand('right', 0.62, neutralY, 'Open_Palm')],
      200,
    );
    const deltaLow = 640 - lowSens.input.aimX;

    const highSensInterpreter = new GestureInterpreter({
      arenaWidth: 1280,
      arenaHeight: 720,
    });
    highSensInterpreter.processFrame(
      [makePhysicalHand('right', 0.72, neutralY, 'Open_Palm')],
      100,
    );
    highSensInterpreter.setAimSensitivity(1.5);
    const highSens = highSensInterpreter.processFrame(
      [makePhysicalHand('right', 0.62, neutralY, 'Open_Palm')],
      200,
    );
    const deltaHigh = 640 - highSens.input.aimX;

    expect(deltaHigh).toBeGreaterThan(deltaLow * 2);
  });

  it('pinch mode (default): aims smoothly, fires once on pinch, blocks phantom shots, and rearms cleanly on release', () => {
    const interpreter = new GestureInterpreter({
      arenaWidth: 1280,
      arenaHeight: 720,
    });
    expect(interpreter.getCalibration().shootTriggerMode).toBe('pinch');

    const makePinchHand = (
      displayX: number,
      displayY: number,
      pinched: boolean,
    ): HandDetection => ({
      handedness: 'Left', // inverted -> physical right hand
      handednessScore: 0.95,
      palm: { x: 1 - displayX, y: displayY },
      gesture: 'None', // Even when MediaPipe says None, pinch works cleanly
      gestureScore: 0,
      landmarks: makeHandLandmarks(1 - displayX, displayY, {
        pinched,
        fingersOpen: true,
      }),
    });

    // Verify geometry helpers directly
    const openLandmarks = makeHandLandmarks(0.28, 0.52, { pinched: false });
    const pinchedLandmarks = makeHandLandmarks(0.28, 0.52, { pinched: true });
    expect(computePinchRatio(openLandmarks)!).toBeGreaterThan(0.5);
    expect(computePinchRatio(pinchedLandmarks)!).toBeLessThan(0.25);
    expect(countExtendedFingers(openLandmarks)).toBe(4);

    const neutralY = DEFAULT_GESTURE_CALIBRATION.rightNeutral.y;
    const expectedNeutralAimY = 720 * ARENA_AIM_NEUTRAL_Y_RATIO;

    // Entering frame already pinched must NOT trigger a phantom shot
    expect(
      interpreter.processFrame([makePinchHand(0.72, neutralY, true)], 100).input
        .shoot,
    ).toBe(false);
    expect(
      interpreter.processFrame([makePinchHand(0.72, neutralY, true)], 160).input
        .shoot,
    ).toBe(false);

    // Separate fingers to arm and aim at neutral combat horizon
    interpreter.processFrame([makePinchHand(0.72, neutralY, false)], 220);
    const armed = interpreter.processFrame(
      [makePinchHand(0.72, neutralY, false)],
      270,
    );
    expect(armed.rightShootState).toBe('armed');
    expect(armed.input.aimX).toBeCloseTo(640, 0);
    expect(armed.input.aimY).toBeCloseTo(expectedNeutralAimY, 0);

    // Pinch fires 1 shot and freezes aim even if hand shifts slightly
    const fired = interpreter.processFrame(
      [makePinchHand(0.85, 0.7, true)],
      320,
    );
    expect(fired.input.shoot).toBe(true);
    expect(fired.rightShootState).toBe('fired');
    expect(fired.input.aimX).toBeCloseTo(640, 0);
    expect(fired.input.aimY).toBeCloseTo(expectedNeutralAimY, 0);

    // Holding pinch does NOT auto-fire
    expect(
      interpreter.processFrame([makePinchHand(0.85, 0.7, true)], 370).input
        .shoot,
    ).toBe(false);

    // Releasing pinch immediately rearms for snappy follow-up shots
    const released = interpreter.processFrame(
      [makePinchHand(0.72, neutralY, false)],
      420,
    );
    expect(released.rightShootState).toBe('armed');

    // Second pinch fires cleanly
    const secondShot = interpreter.processFrame(
      [makePinchHand(0.72, neutralY, true)],
      470,
    );
    expect(secondShot.input.shoot).toBe(true);
  });

  it('fist mode rearms cleanly via finger landmarks even when MediaPipe outputs None', () => {
    const interpreter = new GestureInterpreter(
      { arenaWidth: 1280, arenaHeight: 720 },
      { shootTriggerMode: 'fist' },
    );

    const openWithNoneLabel: HandDetection = {
      handedness: 'Left',
      handednessScore: 0.95,
      palm: { x: 1 - 0.72, y: 0.52 },
      gesture: 'None',
      gestureScore: 0.1,
      landmarks: makeHandLandmarks(1 - 0.72, 0.52, { fingersOpen: true }),
    };

    // Arm via landmark-confirmed open hand even if canned classifier says None
    interpreter.processFrame([openWithNoneLabel], 100);
    const armed = interpreter.processFrame([openWithNoneLabel], 160);
    expect(armed.rightShootState).toBe('armed');

    // Close fist to fire
    const fistDet: HandDetection = {
      handedness: 'Left',
      handednessScore: 0.95,
      palm: { x: 1 - 0.72, y: 0.52 },
      gesture: 'Closed_Fist',
      gestureScore: 0.85,
      landmarks: makeHandLandmarks(1 - 0.72, 0.52, { fingersOpen: false }),
    };
    const fired = interpreter.processFrame([fistDet], 220);
    expect(fired.input.shoot).toBe(true);
    expect(fired.rightShootState).toBe('fired');

    // Unfist with MediaPipe hesitating on "None" -> still rearms smoothly without stalling
    interpreter.processFrame([openWithNoneLabel], 280);
    const rearmed = interpreter.processFrame([openWithNoneLabel], 340);
    expect(rearmed.rightShootState).toBe('armed');
  });

  it('reaches ground-level aim easily inside visible camera bounds even when calibrated low', () => {
    const interpreter = new GestureInterpreter(
      { arenaWidth: 1280, arenaHeight: 720 },
      { rightNeutral: { x: 0.72, y: 0.76 }, aimSensitivity: 1.0 },
    );

    const box = computeRightAimBox(interpreter.getCalibration());
    expect(box.bottomY).toBeLessThanOrEqual(0.86);

    // Drop hand only to bottomY (0.86 — comfortably inside camera frame) and verify ground reach
    let aimY = 0;
    for (let t = 100; t <= 400; t += 50) {
      aimY = interpreter.processFrame(
        [makePhysicalHand('right', 0.72, box.bottomY, 'Open_Palm')],
        t,
      ).input.aimY;
    }
    expect(aimY).toBeGreaterThanOrEqual(660);
  });

  it('engages left-hand shield via closed-fist landmarks even when MediaPipe outputs None', () => {
    const interpreter = new GestureInterpreter();
    const closedNoneHand: HandDetection = {
      handedness: 'Right', // inverted -> physical left hand
      handednessScore: 0.95,
      palm: { x: 1 - 0.28, y: 0.58 },
      gesture: 'None',
      gestureScore: 0.1,
      landmarks: makeHandLandmarks(1 - 0.28, 0.58, { fingersOpen: false }),
    };

    expect(interpreter.processFrame([closedNoneHand], 100).input.shield).toBe(
      false,
    );
    expect(interpreter.processFrame([closedNoneHand], 160).input.shield).toBe(
      true,
    );
  });

  it('does not trigger accidental jumps during fast horizontal left-hand strafing', () => {
    const interpreter = new GestureInterpreter();
    interpreter.processFrame([makePhysicalHand('left', 0.28, 0.58)], 100);
    // Large horizontal dash (+0.14) with minor accidental upward lift (-0.04)
    const strafe = interpreter.processFrame(
      [makePhysicalHand('left', 0.42, 0.54)],
      150,
    );
    expect(strafe.input.jump).toBe(false);
  });
});
