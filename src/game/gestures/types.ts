import type { PlayerInput } from '../types';

export type HandSide = 'left' | 'right';

export type MediaPipeHandedness = 'Left' | 'Right';

export type RightHandShootState = 'unarmed' | 'armed' | 'fired';

export type ShootTriggerMode = 'pinch' | 'fist';

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface HandLandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HandDetection {
  handedness: MediaPipeHandedness;
  handednessScore: number;
  palm: NormalizedPoint;
  gesture: string;
  gestureScore: number;
  landmarks?: HandLandmarkPoint[];
}

export interface GestureCalibration {
  calibrated: boolean;
  mirrorCamera: boolean;
  invertHandedness: boolean;
  leftNeutral: NormalizedPoint;
  rightNeutral: NormalizedPoint;
  leftMoveRangeX: number;
  leftDeadZoneX: number;
  rightAimHalfSpanX: number;
  rightAimHalfSpanY: number;
  aimSensitivity: number; // 0.5 (calmer) to 1.5 (faster), default 1.0
  shootTriggerMode: ShootTriggerMode;
}

export interface GestureInterpreterConfig {
  arenaWidth: number;
  arenaHeight: number;
  frameAspectRatio: number;
  minHandednessConfidence: number;
  minGestureConfidence: number;
  leftSmoothingTauMs: number;
  rightSmoothingMinTauMs: number;
  rightSmoothingMaxTauMs: number;
  rightJitterDeadband: number;
  rightFastSpeedThreshold: number;
  jumpVelocityThreshold: number; // normalized frame-heights per second
  jumpMinDeltaY: number; // minimum upward travel per step
  jumpCooldownMs: number;
  shieldEngageDebounceMs: number;
  shieldReleaseDebounceMs: number;
  shootArmStableMs: number;
  shootFireStableMs: number;
  pinchCloseRatio: number; // thumb-index distance / palmScale to trigger shoot
  pinchInstantCloseRatio: number; // unmistakable touching tips -> instant fire when armed
  pinchOpenRatio: number; // thumb-index distance / palmScale to rearm
  pinchFireStableMs: number;
  pinchArmStableMs: number;
  calibrationDurationMs: number;
  calibrationMinSamples: number;
  maxStepDtMs: number;
}

export interface HandTrackingStatus {
  tracked: boolean;
  gesture: string;
  gestureScore: number;
  palm: NormalizedPoint | null; // display-space (mirrored if mirrorCamera)
  actionLabel: string;
}

export interface CalibrationStatus {
  state: 'idle' | 'calibrating' | 'calibrated';
  progress: number; // 0..1
  message: string;
  handednessAutoFlipped: boolean;
}

export interface GestureFrameOutput {
  input: PlayerInput;
  left: HandTrackingStatus;
  right: HandTrackingStatus;
  rightShootState: RightHandShootState;
  calibrationStatus: CalibrationStatus;
}

export type WebcamTrackerLifecycle =
  | 'idle'
  | 'loading-model'
  | 'requesting-camera'
  | 'running'
  | 'error';

export interface WebcamStatusSnapshot {
  lifecycle: WebcamTrackerLifecycle;
  errorMessage: string | null;
  delegate: 'GPU' | 'CPU' | null;
  inferenceFps: number;
  left: HandTrackingStatus;
  right: HandTrackingStatus;
  rightShootState: RightHandShootState;
  calibrationStatus: CalibrationStatus;
  calibration: GestureCalibration;
}
