import { DEFAULT_GAME_CONFIG } from '../config';
import type { PlayerInput } from '../types';
import type {
  CalibrationStatus,
  GestureCalibration,
  GestureFrameOutput,
  GestureInterpreterConfig,
  HandDetection,
  HandLandmarkPoint,
  HandSide,
  HandTrackingStatus,
  NormalizedPoint,
  RightHandShootState,
  ShootTriggerMode,
} from './types';

// Wrist (0) + index/middle/ring/pinky MCP knuckles form a rigid palm core
// that stays stable when fingers curl or pinch.
const PALM_LANDMARK_INDICES = [0, 5, 9, 13, 17] as const;

const FINGER_TIP_PIP_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [8, 6],   // Index
  [12, 10], // Middle
  [16, 14], // Ring
  [20, 18], // Pinky
];

export const DEFAULT_GESTURE_CALIBRATION: GestureCalibration = {
  calibrated: false,
  mirrorCamera: true,
  // MediaPipe GestureRecognizer assumes mirrored selfie input; on raw unmirrored
  // getUserMedia video frames, physical left/right labels are inverted by default.
  invertHandedness: true,
  leftNeutral: { x: 0.28, y: 0.58 },
  rightNeutral: { x: 0.72, y: 0.54 },
  leftMoveRangeX: 0.105,
  leftDeadZoneX: 0.026,
  // Comfortable compact aim span so you reach every corner (especially ground level)
  // without dropping your hand near the edge of the webcam frame.
  rightAimHalfSpanX: 0.19,
  rightAimHalfSpanY: 0.13,
  aimSensitivity: 1.0,
  shootTriggerMode: 'pinch',
};

export const ARENA_AIM_MIN_Y_RATIO = 0.1; // ~72px (top sky)
export const ARENA_AIM_NEUTRAL_Y_RATIO = 0.71; // ~511px (natural fighting horizon between platforms & floor)
export const ARENA_AIM_MAX_Y_RATIO = 0.965; // ~695px (reaches cleanly below ground fighters)

export interface RightAimBox {
  minX: number;
  maxX: number;
  topY: number;
  bottomY: number;
  neutralX: number;
  neutralY: number;
}

/**
 * Computes the camera-safe right-hand aiming rectangle used identically by both
 * aim mapping and the webcam preview overlay. Keeps bottomY inside the visible
 * camera frame (<= 0.86) so aiming down at ground fighters never clips out of view.
 */
export function computeRightAimBox(calibration: GestureCalibration): RightAimBox {
  const sensitivity = clamp(calibration.aimSensitivity, 0.5, 2.0);
  const halfSpanX = calibration.rightAimHalfSpanX / sensitivity;
  const halfSpanY = calibration.rightAimHalfSpanY / sensitivity;

  const minX = clamp(calibration.rightNeutral.x - halfSpanX, 0.04, 0.88);
  const maxX = clamp(calibration.rightNeutral.x + halfSpanX, minX + 0.08, 0.96);
  const neutralX = clamp(calibration.rightNeutral.x, minX + 0.03, maxX - 0.03);

  const topY = clamp(calibration.rightNeutral.y - halfSpanY, 0.06, 0.76);
  const bottomY = clamp(calibration.rightNeutral.y + halfSpanY, topY + 0.08, 0.86);
  const neutralY = clamp(calibration.rightNeutral.y, topY + 0.03, bottomY - 0.03);

  return { minX, maxX, topY, bottomY, neutralX, neutralY };
}

export const DEFAULT_GESTURE_INTERPRETER_CONFIG: GestureInterpreterConfig = {
  arenaWidth: DEFAULT_GAME_CONFIG.arena.width,
  arenaHeight: DEFAULT_GAME_CONFIG.arena.height,
  frameAspectRatio: 16 / 9,
  minHandednessConfidence: 0.55,
  minGestureConfidence: 0.45,
  leftSmoothingTauMs: 35,
  // Snappy adaptive right-hand smoothing: responsive sweeps with steady micro-aim.
  rightSmoothingMinTauMs: 28,
  rightSmoothingMaxTauMs: 80,
  rightJitterDeadband: 0.0035,
  rightFastSpeedThreshold: 0.35,
  jumpVelocityThreshold: 0.72,
  jumpMinDeltaY: 0.016,
  jumpCooldownMs: 380,
  shieldEngageDebounceMs: 45,
  shieldReleaseDebounceMs: 85,
  shootArmStableMs: 45,
  shootFireStableMs: 35,
  pinchCloseRatio: 0.34,
  pinchInstantCloseRatio: 0.27,
  pinchOpenRatio: 0.5,
  pinchFireStableMs: 30,
  pinchArmStableMs: 40,
  calibrationDurationMs: 1600,
  calibrationMinSamples: 10,
  maxStepDtMs: 250,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function aspectDistance(
  a: HandLandmarkPoint,
  b: HandLandmarkPoint,
  aspectRatio: number,
): number {
  const dx = (a.x - b.x) * aspectRatio;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Returns scale-invariant thumb-tip (4) to index-tip (8) distance divided by
 * palm size, accounting for camera aspect ratio. Smaller values = tighter pinch.
 */
export function computePinchRatio(
  landmarks?: HandLandmarkPoint[],
  aspectRatio = 16 / 9,
): number | null {
  if (!landmarks || landmarks.length < 18) {
    return null;
  }
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const indexTip = landmarks[8];
  const middleMcp = landmarks[9];
  const pinkyMcp = landmarks[17];

  if (!wrist || !thumbTip || !indexMcp || !indexTip || !middleMcp || !pinkyMcp) {
    return null;
  }

  const palmLength = aspectDistance(wrist, middleMcp, aspectRatio);
  const palmWidth = aspectDistance(indexMcp, pinkyMcp, aspectRatio);
  const palmScale = Math.max(palmLength, palmWidth);
  if (palmScale < 0.02) {
    return null;
  }

  return aspectDistance(thumbTip, indexTip, aspectRatio) / palmScale;
}

/**
 * Counts how many of the 4 non-thumb fingers are extended based on tip vs PIP
 * distance from the wrist. Used as a fallback when MediaPipe's canned gesture
 * classifier outputs "None" during quick fist/unfist transitions.
 */
export function countExtendedFingers(
  landmarks?: HandLandmarkPoint[],
  aspectRatio = 16 / 9,
): number | null {
  if (!landmarks || landmarks.length < 21) {
    return null;
  }
  const wrist = landmarks[0];
  if (!wrist) {
    return null;
  }

  let extended = 0;
  for (const [tipIdx, pipIdx] of FINGER_TIP_PIP_PAIRS) {
    const tip = landmarks[tipIdx];
    const pip = landmarks[pipIdx];
    if (!tip || !pip) continue;
    const tipDist = aspectDistance(wrist, tip, aspectRatio);
    const pipDist = aspectDistance(wrist, pip, aspectRatio);
    if (tipDist > pipDist * 1.12) {
      extended += 1;
    }
  }
  return extended;
}

function emaSmooth(
  previous: NormalizedPoint,
  current: NormalizedPoint,
  dtMs: number,
  tauMs: number,
): NormalizedPoint {
  if (tauMs <= 0 || dtMs <= 0) {
    return { x: current.x, y: current.y };
  }
  const alpha = 1 - Math.exp(-dtMs / tauMs);
  return {
    x: previous.x + alpha * (current.x - previous.x),
    y: previous.y + alpha * (current.y - previous.y),
  };
}

export function computePalmCenter(
  landmarks: HandLandmarkPoint[],
): NormalizedPoint | null {
  if (landmarks.length === 0) {
    return null;
  }

  let sumX = 0;
  let sumY = 0;
  let count = 0;

  for (const idx of PALM_LANDMARK_INDICES) {
    const pt = landmarks[idx];
    if (pt) {
      sumX += pt.x;
      sumY += pt.y;
      count += 1;
    }
  }

  if (count === 0) {
    return { x: landmarks[0].x, y: landmarks[0].y };
  }

  return {
    x: sumX / count,
    y: sumY / count,
  };
}

interface CalibrationSample {
  left: NormalizedPoint;
  right: NormalizedPoint;
}

/**
 * Pure, deterministic interpreter converting MediaPipe hand detections into
 * the shared PlayerInput contract. Handles handedness mapping, mirroring,
 * calibration, smoothing, dead zones, time-based jump velocity, shield
 * debouncing, aim freezing, edge-triggered shooting, and hand-loss safety.
 */
export class GestureInterpreter {
  private readonly config: GestureInterpreterConfig;
  private calibration: GestureCalibration;

  private lastTimestampMs: number | null = null;

  // Left hand tracking state
  private leftSmoothed: NormalizedPoint | null = null;
  private leftPrevJumpX: number | null = null;
  private leftPrevJumpY: number | null = null;
  private jumpCooldownRemainingMs = 0;
  private leftShieldActive = false;
  private leftFistSeenPrevFrame = false;
  private leftFistStableMs = 0;
  private leftNonFistSeenPrevFrame = false;
  private leftNonFistStableMs = 0;

  // Right hand tracking state
  private rightSmoothed: NormalizedPoint | null = null;
  private lastValidAimX: number;
  private lastValidAimY: number;
  private prevStableAimX: number;
  private prevStableAimY: number;
  private hasPrevStableAim = false;
  private rightShootState: RightHandShootState = 'unarmed';
  private rightOpenSeenPrevFrame = false;
  private rightOpenStableMs = 0;
  private rightFistSeenPrevFrame = false;
  private rightFistStableMs = 0;

  // Calibration session state
  private calibrating = false;
  private calibrationElapsedMs = 0;
  private calibrationSamples: CalibrationSample[] = [];
  private handednessAutoFlipped = false;

  constructor(
    config: Partial<GestureInterpreterConfig> = {},
    calibration: Partial<GestureCalibration> = {},
  ) {
    this.config = { ...DEFAULT_GESTURE_INTERPRETER_CONFIG, ...config };
    this.calibration = {
      ...DEFAULT_GESTURE_CALIBRATION,
      leftNeutral: { ...DEFAULT_GESTURE_CALIBRATION.leftNeutral },
      rightNeutral: { ...DEFAULT_GESTURE_CALIBRATION.rightNeutral },
      ...calibration,
    };
    this.lastValidAimX = this.config.arenaWidth * 0.72;
    this.lastValidAimY = this.config.arenaHeight * 0.5;
    this.prevStableAimX = this.lastValidAimX;
    this.prevStableAimY = this.lastValidAimY;
  }

  getCalibration(): GestureCalibration {
    return {
      ...this.calibration,
      leftNeutral: { ...this.calibration.leftNeutral },
      rightNeutral: { ...this.calibration.rightNeutral },
    };
  }

  getCalibrationStatus(): CalibrationStatus {
    if (this.calibrating) {
      const progress = clamp(
        this.calibrationElapsedMs / this.config.calibrationDurationMs,
        0,
        1,
      );
      return {
        state: 'calibrating',
        progress,
        message: 'Hold both open palms comfortably in frame...',
        handednessAutoFlipped: this.handednessAutoFlipped,
      };
    }

    if (this.calibration.calibrated) {
      return {
        state: 'calibrated',
        progress: 1,
        message: this.handednessAutoFlipped
          ? 'Calibrated (auto-aligned camera handedness).'
          : 'Calibrated to your neutral hand positions.',
        handednessAutoFlipped: this.handednessAutoFlipped,
      };
    }

    return {
      state: 'idle',
      progress: 0,
      message: 'Using default zones. Calibrate for best comfort & aim.',
      handednessAutoFlipped: this.handednessAutoFlipped,
    };
  }

  startCalibration(): void {
    this.calibrating = true;
    this.calibrationElapsedMs = 0;
    this.calibrationSamples = [];
    this.handednessAutoFlipped = false;
    this.resetTransientState();
  }

  cancelCalibration(): void {
    this.calibrating = false;
    this.calibrationElapsedMs = 0;
    this.calibrationSamples = [];
  }

  resetCalibration(): void {
    this.calibrating = false;
    this.calibrationElapsedMs = 0;
    this.calibrationSamples = [];
    this.handednessAutoFlipped = false;
    this.calibration = {
      ...DEFAULT_GESTURE_CALIBRATION,
      leftNeutral: { ...DEFAULT_GESTURE_CALIBRATION.leftNeutral },
      rightNeutral: { ...DEFAULT_GESTURE_CALIBRATION.rightNeutral },
    };
    this.resetTransientState();
  }

  setInvertHandedness(invert: boolean): void {
    this.calibration.invertHandedness = invert;
    this.resetTransientState();
  }

  toggleInvertHandedness(): boolean {
    this.setInvertHandedness(!this.calibration.invertHandedness);
    return this.calibration.invertHandedness;
  }

  setMirrorCamera(mirror: boolean): void {
    this.calibration.mirrorCamera = mirror;
    this.resetTransientState();
  }

  setAimSensitivity(sensitivity: number): void {
    this.calibration.aimSensitivity = clamp(sensitivity, 0.5, 2.0);
  }

  setShootTriggerMode(mode: ShootTriggerMode): void {
    if (this.calibration.shootTriggerMode === mode) {
      return;
    }
    this.calibration.shootTriggerMode = mode;
    this.clearRightHandState();
  }

  resetTransientState(): void {
    this.lastTimestampMs = null;
    this.clearLeftHandState();
    this.clearRightHandState();
    this.jumpCooldownRemainingMs = 0;
  }

  processFrame(
    detections: HandDetection[],
    timestampMs: number,
  ): GestureFrameOutput {
    const rawDtMs =
      this.lastTimestampMs === null ? 0 : timestampMs - this.lastTimestampMs;
    const elapsedMs = rawDtMs > 0 ? rawDtMs : 0;
    const dtMs = Math.min(elapsedMs, this.config.maxStepDtMs);
    this.lastTimestampMs = timestampMs;

    if (this.jumpCooldownRemainingMs > 0 && elapsedMs > 0) {
      this.jumpCooldownRemainingMs = Math.max(
        0,
        this.jumpCooldownRemainingMs - elapsedMs,
      );
    }

    const { leftDet, rightDet } = this.selectHandsByHandedness(detections);

    const leftDisplayPalm = leftDet ? this.toDisplayPoint(leftDet.palm) : null;
    const rightDisplayPalm = rightDet
      ? this.toDisplayPoint(rightDet.palm)
      : null;

    // During calibration, collect neutral samples and suppress gameplay actions.
    if (this.calibrating) {
      const completed = this.stepCalibration(
        leftDisplayPalm,
        rightDisplayPalm,
        dtMs,
      );

      const calibrationStatus = this.getCalibrationStatus();
      if (!completed && (!leftDisplayPalm || !rightDisplayPalm)) {
        calibrationStatus.message =
          'Show BOTH hands clearly in the webcam preview to calibrate.';
      }

      return {
        input: {
          move: 0,
          jump: false,
          shield: false,
          aimX: this.lastValidAimX,
          aimY: this.lastValidAimY,
          shoot: false,
        },
        left: {
          tracked: leftDet !== null,
          gesture: leftDet?.gesture ?? 'None',
          gestureScore: leftDet?.gestureScore ?? 0,
          palm: leftDisplayPalm,
          actionLabel: leftDet ? 'CALIBRATING' : 'LOST',
        },
        right: {
          tracked: rightDet !== null,
          gesture: rightDet?.gesture ?? 'None',
          gestureScore: rightDet?.gestureScore ?? 0,
          palm: rightDisplayPalm,
          actionLabel: rightDet ? 'CALIBRATING' : 'LOST',
        },
        rightShootState: this.rightShootState,
        calibrationStatus,
      };
    }

    // Normal gameplay interpretation for each hand independently
    const leftResult = this.processLeftHand(
      leftDet,
      leftDisplayPalm,
      dtMs,
      elapsedMs,
    );
    const rightResult = this.processRightHand(rightDet, rightDisplayPalm, dtMs);

    const input: PlayerInput = {
      move: leftResult.move,
      jump: leftResult.jump,
      shield: leftResult.shield,
      aimX: rightResult.aimX,
      aimY: rightResult.aimY,
      shoot: rightResult.shoot,
    };

    return {
      input,
      left: leftResult.status,
      right: rightResult.status,
      rightShootState: this.rightShootState,
      calibrationStatus: this.getCalibrationStatus(),
    };
  }

  private selectHandsByHandedness(detections: HandDetection[]): {
    leftDet: HandDetection | null;
    rightDet: HandDetection | null;
  } {
    let leftDet: HandDetection | null = null;
    let rightDet: HandDetection | null = null;

    for (const det of detections) {
      if (det.handednessScore < this.config.minHandednessConfidence) {
        continue;
      }

      const side = this.mapHandednessToSide(det.handedness);
      if (side === 'left') {
        if (!leftDet || det.handednessScore > leftDet.handednessScore) {
          leftDet = det;
        }
      } else {
        if (!rightDet || det.handednessScore > rightDet.handednessScore) {
          rightDet = det;
        }
      }
    }

    return { leftDet, rightDet };
  }

  private mapHandednessToSide(label: 'Left' | 'Right'): HandSide {
    if (this.calibration.invertHandedness) {
      return label === 'Right' ? 'left' : 'right';
    }
    return label === 'Left' ? 'left' : 'right';
  }

  private toDisplayPoint(raw: NormalizedPoint): NormalizedPoint {
    return {
      x: this.calibration.mirrorCamera ? 1 - raw.x : raw.x,
      y: raw.y,
    };
  }

  private stepCalibration(
    leftPalm: NormalizedPoint | null,
    rightPalm: NormalizedPoint | null,
    dtMs: number,
  ): boolean {
    if (!leftPalm || !rightPalm) {
      return false;
    }

    this.calibrationSamples.push({ left: leftPalm, right: rightPalm });
    this.calibrationElapsedMs += dtMs > 0 ? dtMs : 50;

    if (
      this.calibrationElapsedMs < this.config.calibrationDurationMs ||
      this.calibrationSamples.length < this.config.calibrationMinSamples
    ) {
      return false;
    }

    let leftSumX = 0;
    let leftSumY = 0;
    let rightSumX = 0;
    let rightSumY = 0;

    for (const sample of this.calibrationSamples) {
      leftSumX += sample.left.x;
      leftSumY += sample.left.y;
      rightSumX += sample.right.x;
      rightSumY += sample.right.y;
    }

    const n = this.calibrationSamples.length;
    let leftNeutral: NormalizedPoint = { x: leftSumX / n, y: leftSumY / n };
    let rightNeutral: NormalizedPoint = { x: rightSumX / n, y: rightSumY / n };

    // If the camera driver already pre-mirrored the raw stream, MediaPipe's
    // handedness labels will be opposite our default assumption. When both hands
    // are held naturally in front of the user, the physical left hand sits to
    // the left of the physical right hand in mirrored display coordinates.
    if (leftNeutral.x > rightNeutral.x + 0.12) {
      this.calibration.invertHandedness = !this.calibration.invertHandedness;
      this.handednessAutoFlipped = true;
      const swapped = leftNeutral;
      leftNeutral = rightNeutral;
      rightNeutral = swapped;
    }

    this.calibration.leftNeutral = leftNeutral;
    this.calibration.rightNeutral = rightNeutral;
    this.calibration.calibrated = true;
    this.calibrating = false;
    this.calibrationElapsedMs = 0;
    this.calibrationSamples = [];
    this.resetTransientState();
    return true;
  }

  private clearLeftHandState(): void {
    this.leftSmoothed = null;
    this.leftPrevJumpX = null;
    this.leftPrevJumpY = null;
    this.leftShieldActive = false;
    this.leftFistSeenPrevFrame = false;
    this.leftFistStableMs = 0;
    this.leftNonFistSeenPrevFrame = false;
    this.leftNonFistStableMs = 0;
  }

  private clearRightHandState(): void {
    this.rightSmoothed = null;
    this.hasPrevStableAim = false;
    this.rightShootState = 'unarmed';
    this.rightOpenSeenPrevFrame = false;
    this.rightOpenStableMs = 0;
    this.rightFistSeenPrevFrame = false;
    this.rightFistStableMs = 0;
  }

  private processLeftHand(
    det: HandDetection | null,
    displayPalm: NormalizedPoint | null,
    dtMs: number,
    elapsedMs: number,
  ): {
    move: number;
    jump: boolean;
    shield: boolean;
    status: HandTrackingStatus;
  } {
    if (!det || !displayPalm) {
      this.clearLeftHandState();
      return {
        move: 0,
        jump: false,
        shield: false,
        status: {
          tracked: false,
          gesture: 'None',
          gestureScore: 0,
          palm: null,
          actionLabel: 'LOST',
        },
      };
    }

    const isReacquisition = this.leftSmoothed === null;
    if (isReacquisition) {
      this.leftSmoothed = { ...displayPalm };
      this.leftPrevJumpX = displayPalm.x;
      this.leftPrevJumpY = displayPalm.y;
    } else {
      this.leftSmoothed = emaSmooth(
        this.leftSmoothed!,
        displayPalm,
        dtMs,
        this.config.leftSmoothingTauMs,
      );
    }

    // Shield: debounced Closed_Fist on left hand (with landmark curl fallback so holding shield never flickers)
    const leftExtendedFingers = countExtendedFingers(
      det.landmarks,
      this.config.frameAspectRatio,
    );
    const isClosedFist =
      (det.gesture === 'Closed_Fist' &&
        det.gestureScore >= this.config.minGestureConfidence) ||
      (det.gesture !== 'Open_Palm' &&
        leftExtendedFingers !== null &&
        leftExtendedFingers === 0);

    if (isClosedFist) {
      this.leftNonFistSeenPrevFrame = false;
      this.leftNonFistStableMs = 0;
      if (this.leftFistSeenPrevFrame) {
        this.leftFistStableMs += dtMs;
        if (this.leftFistStableMs >= this.config.shieldEngageDebounceMs) {
          this.leftShieldActive = true;
        }
      } else {
        this.leftFistSeenPrevFrame = true;
        this.leftFistStableMs = 0;
      }
    } else {
      this.leftFistSeenPrevFrame = false;
      this.leftFistStableMs = 0;
      if (this.leftNonFistSeenPrevFrame) {
        this.leftNonFistStableMs += dtMs;
        if (this.leftNonFistStableMs >= this.config.shieldReleaseDebounceMs) {
          this.leftShieldActive = false;
        }
      } else {
        this.leftNonFistSeenPrevFrame = true;
        this.leftNonFistStableMs = 0;
      }
    }

    // Movement: horizontal offset from neutral with dead zone
    const dx = this.leftSmoothed.x - this.calibration.leftNeutral.x;
    const absDx = Math.abs(dx);
    let move = 0;
    if (absDx > this.calibration.leftDeadZoneX) {
      const span = Math.max(
        0.01,
        this.calibration.leftMoveRangeX - this.calibration.leftDeadZoneX,
      );
      const magnitude = clamp(
        (absDx - this.calibration.leftDeadZoneX) / span,
        0,
        1,
      );
      move = Math.sign(dx) * magnitude;
    }

    // Jump: time-based upward velocity on quick upward flick, with cooldown.
    // Never fires on reacquisition frame, after a large frame gap, during pure horizontal strafes, or while shielding.
    let jump = false;
    if (
      !isReacquisition &&
      this.leftPrevJumpY !== null &&
      this.leftPrevJumpX !== null &&
      elapsedMs >= 10 &&
      elapsedMs <= this.config.maxStepDtMs &&
      !this.leftShieldActive &&
      this.jumpCooldownRemainingMs <= 0
    ) {
      const upwardDelta = this.leftPrevJumpY - displayPalm.y;
      const horizontalDelta = Math.abs(displayPalm.x - this.leftPrevJumpX);
      const upwardVelocity = upwardDelta / (elapsedMs / 1000);
      if (
        upwardDelta >= this.config.jumpMinDeltaY &&
        upwardDelta >= horizontalDelta * 0.75 &&
        upwardVelocity >= this.config.jumpVelocityThreshold
      ) {
        jump = true;
        this.jumpCooldownRemainingMs = this.config.jumpCooldownMs;
      }
    }
    this.leftPrevJumpX = displayPalm.x;
    this.leftPrevJumpY = displayPalm.y;

    let actionLabel = 'NEUTRAL';
    if (this.leftShieldActive) {
      actionLabel = 'SHIELD';
    } else if (jump) {
      actionLabel = 'JUMP';
    } else if (move < -0.05) {
      actionLabel = 'MOVE LEFT';
    } else if (move > 0.05) {
      actionLabel = 'MOVE RIGHT';
    }

    return {
      move,
      jump,
      shield: this.leftShieldActive,
      status: {
        tracked: true,
        gesture: det.gesture,
        gestureScore: det.gestureScore,
        palm: { ...this.leftSmoothed },
        actionLabel,
      },
    };
  }

  private processRightHand(
    det: HandDetection | null,
    displayPalm: NormalizedPoint | null,
    dtMs: number,
  ): {
    aimX: number;
    aimY: number;
    shoot: boolean;
    status: HandTrackingStatus;
  } {
    if (!det || !displayPalm) {
      // Hand lost: neutralize shoot state to 'unarmed' so reacquisition
      // cannot trigger a phantom shot, while keeping last valid aim stable.
      this.clearRightHandState();
      return {
        aimX: this.lastValidAimX,
        aimY: this.lastValidAimY,
        shoot: false,
        status: {
          tracked: false,
          gesture: 'None',
          gestureScore: 0,
          palm: null,
          actionLabel: 'LOST',
        },
      };
    }

    if (this.calibration.shootTriggerMode === 'pinch') {
      return this.processRightHandPinch(det, displayPalm, dtMs);
    }
    return this.processRightHandFist(det, displayPalm, dtMs);
  }

  private updateRightHandAim(displayPalm: NormalizedPoint, dtMs: number): void {
    if (this.rightSmoothed === null) {
      this.rightSmoothed = { ...displayPalm };
    } else {
      const deltaX = displayPalm.x - this.rightSmoothed.x;
      const deltaY = displayPalm.y - this.rightSmoothed.y;
      const distance = Math.hypot(deltaX, deltaY);

      if (distance > this.config.rightJitterDeadband) {
        const speed = dtMs > 0 ? distance / (dtMs / 1000) : 0;
        const speedRatio = clamp(
          speed / Math.max(0.05, this.config.rightFastSpeedThreshold),
          0,
          1,
        );
        const adaptiveTauMs =
          this.config.rightSmoothingMaxTauMs -
          speedRatio *
            (this.config.rightSmoothingMaxTauMs -
              this.config.rightSmoothingMinTauMs);

        this.rightSmoothed = emaSmooth(
          this.rightSmoothed,
          displayPalm,
          dtMs,
          adaptiveTauMs,
        );
      }
    }

    // Preserve previous stable aim so pinching or clenching locks onto pre-trigger aim.
    const mapped = this.mapRightPalmToArena(this.rightSmoothed);
    if (this.hasPrevStableAim) {
      this.prevStableAimX = this.lastValidAimX;
      this.prevStableAimY = this.lastValidAimY;
    } else {
      this.prevStableAimX = mapped.x;
      this.prevStableAimY = mapped.y;
      this.hasPrevStableAim = true;
    }
    this.lastValidAimX = mapped.x;
    this.lastValidAimY = mapped.y;
  }

  private processRightHandPinch(
    det: HandDetection,
    displayPalm: NormalizedPoint,
    dtMs: number,
  ): {
    aimX: number;
    aimY: number;
    shoot: boolean;
    status: HandTrackingStatus;
  } {
    const pinchRatio = computePinchRatio(
      det.landmarks,
      this.config.frameAspectRatio,
    );

    const isPinched =
      pinchRatio !== null && pinchRatio <= this.config.pinchCloseRatio;
    const isInstantPinch =
      pinchRatio !== null && pinchRatio <= this.config.pinchInstantCloseRatio;
    const isOpen =
      pinchRatio !== null
        ? pinchRatio >= this.config.pinchOpenRatio
        : det.gesture === 'Open_Palm' &&
          det.gestureScore >= this.config.minGestureConfidence;

    const isFirstPinchFrame = isPinched && !this.rightFistSeenPrevFrame;

    if (isOpen) {
      this.rightFistSeenPrevFrame = false;
      this.rightFistStableMs = 0;
      if (this.rightOpenSeenPrevFrame) {
        this.rightOpenStableMs += dtMs;
      } else {
        this.rightOpenSeenPrevFrame = true;
        this.rightOpenStableMs = 0;
      }
    } else if (isPinched) {
      this.rightOpenSeenPrevFrame = false;
      this.rightOpenStableMs = 0;
      if (this.rightFistSeenPrevFrame) {
        this.rightFistStableMs += dtMs;
      } else {
        this.rightFistSeenPrevFrame = true;
        this.rightFistStableMs = 0;
      }
    } else {
      // Mid-transition between open and pinch: keep aim smooth, don't advance hold timers
      this.rightOpenSeenPrevFrame = false;
      this.rightOpenStableMs = 0;
      this.rightFistSeenPrevFrame = false;
      this.rightFistStableMs = 0;
    }

    // Freeze aim ONLY while actually pinched; resume smooth aiming immediately on release
    if (!isPinched) {
      this.updateRightHandAim(displayPalm, dtMs);
    }

    let shoot = false;
    if (this.rightShootState === 'unarmed') {
      // Require stable open fingers before first shot (blocks phantom shots on reacquisition)
      if (isOpen && this.rightOpenStableMs >= this.config.pinchArmStableMs) {
        this.rightShootState = 'armed';
      }
    } else if (this.rightShootState === 'armed') {
      if (isFirstPinchFrame && this.hasPrevStableAim) {
        this.lastValidAimX = this.prevStableAimX;
        this.lastValidAimY = this.prevStableAimY;
      }
      if (
        isInstantPinch ||
        (isPinched && this.rightFistStableMs >= this.config.pinchFireStableMs)
      ) {
        shoot = true;
        this.rightShootState = 'fired';
      }
    } else if (this.rightShootState === 'fired') {
      // Hysteresis: rearm cleanly as soon as thumb and index separate past pinchOpenRatio
      if (isOpen) {
        this.rightShootState = 'armed';
      }
    }

    let actionLabel = 'OPEN FINGERS';
    if (shoot) {
      actionLabel = 'FIRE!';
    } else if (this.rightShootState === 'armed') {
      actionLabel = isPinched ? 'PINCHING...' : 'PINCH TO SHOOT';
    } else if (this.rightShootState === 'fired') {
      actionLabel = 'RELEASE PINCH';
    }

    const gestureDisplay =
      pinchRatio !== null
        ? isPinched
          ? 'Pinch'
          : isOpen
            ? 'Open'
            : 'Mid'
        : det.gesture;

    return {
      aimX: this.lastValidAimX,
      aimY: this.lastValidAimY,
      shoot,
      status: {
        tracked: true,
        gesture: gestureDisplay,
        gestureScore: det.gestureScore,
        palm: this.rightSmoothed ? { ...this.rightSmoothed } : { ...displayPalm },
        actionLabel,
      },
    };
  }

  private processRightHandFist(
    det: HandDetection,
    displayPalm: NormalizedPoint,
    dtMs: number,
  ): {
    aimX: number;
    aimY: number;
    shoot: boolean;
    status: HandTrackingStatus;
  } {
    const extendedFingers = countExtendedFingers(
      det.landmarks,
      this.config.frameAspectRatio,
    );

    const nativeOpen =
      det.gesture === 'Open_Palm' &&
      det.gestureScore >= this.config.minGestureConfidence;
    const nativeClosed =
      det.gesture === 'Closed_Fist' &&
      det.gestureScore >= this.config.minGestureConfidence;

    // Prefer native MediaPipe labels; fall back to finger extension landmarks when
    // MediaPipe outputs "None" during quick fist/unfist transitions so aiming & rearming never stall.
    const isClosedFist =
      nativeClosed ||
      (det.gesture !== 'Open_Palm' &&
        extendedFingers !== null &&
        extendedFingers === 0);
    const isOpenPalm =
      nativeOpen ||
      (!isClosedFist && extendedFingers !== null && extendedFingers >= 3);

    const isFirstFistFrame = isClosedFist && !this.rightFistSeenPrevFrame;

    if (isOpenPalm) {
      this.rightFistSeenPrevFrame = false;
      this.rightFistStableMs = 0;
      if (this.rightOpenSeenPrevFrame) {
        this.rightOpenStableMs += dtMs;
      } else {
        this.rightOpenSeenPrevFrame = true;
        this.rightOpenStableMs = 0;
      }
    } else if (isClosedFist) {
      this.rightOpenSeenPrevFrame = false;
      this.rightOpenStableMs = 0;
      if (this.rightFistSeenPrevFrame) {
        this.rightFistStableMs += dtMs;
      } else {
        this.rightFistSeenPrevFrame = true;
        this.rightFistStableMs = 0;
      }
    } else {
      this.rightOpenSeenPrevFrame = false;
      this.rightOpenStableMs = 0;
      this.rightFistSeenPrevFrame = false;
      this.rightFistStableMs = 0;
    }

    // Freeze aim ONLY while closed fist; allow smooth aim tracking as soon as fingers open
    if (!isClosedFist && isOpenPalm) {
      this.updateRightHandAim(displayPalm, dtMs);
    }

    // One-shot open-palm -> closed-fist edge detection with smooth rearm.
    let shoot = false;
    if (this.rightShootState === 'unarmed') {
      if (isOpenPalm && this.rightOpenStableMs >= this.config.shootArmStableMs) {
        this.rightShootState = 'armed';
      }
    } else if (this.rightShootState === 'armed') {
      if (isFirstFistFrame && this.hasPrevStableAim) {
        this.lastValidAimX = this.prevStableAimX;
        this.lastValidAimY = this.prevStableAimY;
      }
      const highConfidenceFist =
        nativeClosed &&
        det.gestureScore >= 0.72 &&
        extendedFingers !== null &&
        extendedFingers <= 1;
      if (
        highConfidenceFist ||
        (isClosedFist && this.rightFistStableMs >= this.config.shootFireStableMs)
      ) {
        shoot = true;
        this.rightShootState = 'fired';
      }
    } else if (this.rightShootState === 'fired') {
      if (isOpenPalm && this.rightOpenStableMs >= this.config.shootArmStableMs) {
        this.rightShootState = 'armed';
      }
    }

    let actionLabel = 'SHOW OPEN PALM';
    if (shoot) {
      actionLabel = 'FIRE!';
    } else if (this.rightShootState === 'armed') {
      actionLabel = isClosedFist ? 'FIRING...' : 'ARMED (AIM)';
    } else if (this.rightShootState === 'fired') {
      actionLabel = 'OPEN TO REARM';
    }

    return {
      aimX: this.lastValidAimX,
      aimY: this.lastValidAimY,
      shoot,
      status: {
        tracked: true,
        gesture: det.gesture,
        gestureScore: det.gestureScore,
        palm: this.rightSmoothed ? { ...this.rightSmoothed } : { ...displayPalm },
        actionLabel,
      },
    };
  }

  private mapRightPalmToArena(palm: NormalizedPoint): NormalizedPoint {
    const box = computeRightAimBox(this.calibration);

    // Piecewise horizontal mapping centered on neutralX -> 0.5 arena width
    let nx: number;
    if (palm.x <= box.neutralX) {
      const spanLeft = Math.max(0.02, box.neutralX - box.minX);
      nx = clamp((palm.x - box.minX) / spanLeft, 0, 1) * 0.5;
    } else {
      const spanRight = Math.max(0.02, box.maxX - box.neutralX);
      nx = 0.5 + clamp((palm.x - box.neutralX) / spanRight, 0, 1) * 0.5;
    }

    // Combat-centered vertical mapping:
    // neutral hand -> natural fighting horizon (~71% down arena, between platforms & floor)
    // slight drop -> ground floor (~96.5% down arena) without leaving the camera frame
    // raise -> upper platforms & sky (~10% from top)
    let ny: number;
    if (palm.y <= box.neutralY) {
      const spanUp = Math.max(0.02, box.neutralY - box.topY);
      const tUp = clamp((palm.y - box.topY) / spanUp, 0, 1);
      ny =
        ARENA_AIM_MIN_Y_RATIO +
        tUp * (ARENA_AIM_NEUTRAL_Y_RATIO - ARENA_AIM_MIN_Y_RATIO);
    } else {
      const spanDown = Math.max(0.02, box.bottomY - box.neutralY);
      const tDown = clamp((palm.y - box.neutralY) / spanDown, 0, 1);
      ny =
        ARENA_AIM_NEUTRAL_Y_RATIO +
        tDown * (ARENA_AIM_MAX_Y_RATIO - ARENA_AIM_NEUTRAL_Y_RATIO);
    }

    return {
      x: nx * this.config.arenaWidth,
      y: ny * this.config.arenaHeight,
    };
  }
}
