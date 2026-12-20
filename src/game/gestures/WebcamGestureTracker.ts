import {
  FilesetResolver,
  GestureRecognizer,
  type GestureRecognizerResult,
} from '@mediapipe/tasks-vision';
import type { GestureInput } from '../input/GestureInput';
import {
  computePalmCenter,
  computeRightAimBox,
  GestureInterpreter,
} from './GestureInterpreter';
import type {
  GestureCalibration,
  HandDetection,
  HandLandmarkPoint,
  HandTrackingStatus,
  ShootTriggerMode,
  WebcamStatusSnapshot,
  WebcamTrackerLifecycle,
} from './types';

const LOCAL_WASM_BASE_PATH = '/mediapipe/wasm';
const OFFICIAL_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

const EMPTY_HAND_STATUS: HandTrackingStatus = {
  tracked: false,
  gesture: 'None',
  gestureScore: 0,
  palm: null,
  actionLabel: 'IDLE',
};

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export function extractHandDetections(
  result: GestureRecognizerResult,
): HandDetection[] {
  const detections: HandDetection[] = [];
  const count = result.landmarks.length;

  for (let i = 0; i < count; i += 1) {
    const landmarks = result.landmarks[i];
    const handednessEntry = result.handedness?.[i]?.[0];
    if (!landmarks || !handednessEntry) {
      continue;
    }

    const label = handednessEntry.categoryName;
    if (label !== 'Left' && label !== 'Right') {
      continue;
    }

    const palm = computePalmCenter(landmarks);
    if (!palm) {
      continue;
    }

    const gestureEntry = result.gestures?.[i]?.[0];

    detections.push({
      handedness: label,
      handednessScore: handednessEntry.score ?? 0,
      palm,
      gesture: gestureEntry?.categoryName ?? 'None',
      gestureScore: gestureEntry?.score ?? 0,
      landmarks,
    });
  }

  return detections;
}

export interface WebcamGestureTrackerOptions {
  gestureInput: GestureInput;
  onStatusChange: (status: WebcamStatusSnapshot) => void;
  targetInferenceFps?: number;
  modelAssetUrl?: string;
}

/**
 * Manages user-initiated webcam capture, local MediaPipe GestureRecognizer
 * inference (VIDEO mode, 2 hands, throttled to ~20 FPS), live canvas overlay
 * rendering, and clean resource teardown.
 */
export class WebcamGestureTracker {
  private readonly gestureInput: GestureInput;
  private readonly onStatusChange: (status: WebcamStatusSnapshot) => void;
  private readonly interpreter: GestureInterpreter;
  private readonly targetIntervalMs: number;
  private readonly modelAssetUrl: string;

  private recognizer: GestureRecognizer | null = null;
  private delegate: 'GPU' | 'CPU' | null = null;
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private canvasElement: HTMLCanvasElement | null = null;

  private rafId: number | null = null;
  private lifecycle: WebcamTrackerLifecycle = 'idle';
  private errorMessage: string | null = null;
  private lastInferenceMs = 0;
  private lastVideoTime = -1;
  private lastVideoTimestampMs = 0;
  private inferenceCountWindow = 0;
  private fpsWindowStartMs = 0;
  private inferenceFps = 0;

  private lastLeftStatus: HandTrackingStatus = { ...EMPTY_HAND_STATUS };
  private lastRightStatus: HandTrackingStatus = { ...EMPTY_HAND_STATUS };
  private lastRightShootState: WebcamStatusSnapshot['rightShootState'] =
    'unarmed';
  private lastStatusEmitMs = 0;
  private lastStatusKey = '';
  private startSequence = 0;

  constructor(options: WebcamGestureTrackerOptions) {
    this.gestureInput = options.gestureInput;
    this.onStatusChange = options.onStatusChange;
    this.interpreter = new GestureInterpreter();
    this.targetIntervalMs = Math.round(
      1000 / Math.max(10, Math.min(30, options.targetInferenceFps ?? 20)),
    );
    this.modelAssetUrl =
      options.modelAssetUrl ??
      (import.meta.env.VITE_MEDIAPIPE_MODEL_URL as string | undefined) ??
      OFFICIAL_MODEL_ASSET_URL;
  }

  attachElements(
    video: HTMLVideoElement | null,
    canvas: HTMLCanvasElement | null,
  ): void {
    this.videoElement = video;
    this.canvasElement = canvas;
  }

  getSnapshot(): WebcamStatusSnapshot {
    return {
      lifecycle: this.lifecycle,
      errorMessage: this.errorMessage,
      delegate: this.delegate,
      inferenceFps: this.inferenceFps,
      left: this.lastLeftStatus,
      right: this.lastRightStatus,
      rightShootState: this.lastRightShootState,
      calibrationStatus: this.interpreter.getCalibrationStatus(),
      calibration: this.interpreter.getCalibration(),
    };
  }

  async start(): Promise<boolean> {
    if (
      this.lifecycle === 'running' ||
      this.lifecycle === 'loading-model' ||
      this.lifecycle === 'requesting-camera'
    ) {
      return this.lifecycle === 'running';
    }

    const seq = ++this.startSequence;
    this.errorMessage = null;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.lifecycle = 'error';
      this.errorMessage =
        'Webcam API unavailable. Use localhost or HTTPS in a modern browser.';
      this.emitStatus(true);
      return false;
    }

    try {
      this.lifecycle = 'loading-model';
      this.emitStatus(true);
      await this.ensureRecognizerLoaded();

      if (seq !== this.startSequence) {
        return false;
      }

      this.lifecycle = 'requesting-camera';
      this.emitStatus(true);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 360 },
          frameRate: { ideal: 24, max: 30 },
          facingMode: 'user',
        },
        audio: false,
      });

      if (seq !== this.startSequence) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }

      this.stream = stream;
      const video = this.videoElement;
      if (!video) {
        throw new Error('Webcam preview video element is not mounted.');
      }

      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();

      if (seq !== this.startSequence) {
        this.stopStream();
        return false;
      }

      this.interpreter.resetTransientState();
      this.gestureInput.reset();
      this.lastInferenceMs = 0;
      this.lastVideoTime = -1;
      this.inferenceCountWindow = 0;
      this.fpsWindowStartMs = performance.now();
      this.inferenceFps = 0;
      this.lifecycle = 'running';
      this.emitStatus(true);

      this.rafId = window.requestAnimationFrame(this.tick);
      return true;
    } catch (error) {
      this.stopStream();
      this.lifecycle = 'error';
      this.errorMessage = this.formatStartError(error);
      this.emitStatus(true);
      return false;
    }
  }

  stop(): void {
    this.startSequence += 1;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.stopStream();
    this.interpreter.cancelCalibration();
    this.interpreter.resetTransientState();
    this.gestureInput.reset();
    this.clearCanvas();
    this.lastLeftStatus = { ...EMPTY_HAND_STATUS };
    this.lastRightStatus = { ...EMPTY_HAND_STATUS };
    this.lastRightShootState = 'unarmed';
    this.inferenceFps = 0;
    this.lifecycle = 'idle';
    this.errorMessage = null;
    this.emitStatus(true);
  }

  dispose(): void {
    this.stop();
    if (this.recognizer) {
      try {
        this.recognizer.close();
      } catch {
        // Ignore cleanup errors during teardown
      }
      this.recognizer = null;
      this.delegate = null;
    }
  }

  startCalibration(): void {
    if (this.lifecycle !== 'running') {
      return;
    }
    this.interpreter.startCalibration();
    this.gestureInput.reset();
    this.emitStatus(true);
  }

  cancelCalibration(): void {
    this.interpreter.cancelCalibration();
    this.emitStatus(true);
  }

  resetCalibration(): void {
    this.interpreter.resetCalibration();
    this.gestureInput.reset();
    this.emitStatus(true);
  }

  toggleInvertHandedness(): void {
    this.interpreter.toggleInvertHandedness();
    this.gestureInput.reset();
    this.emitStatus(true);
  }

  setAimSensitivity(sensitivity: number): void {
    this.interpreter.setAimSensitivity(sensitivity);
    this.emitStatus(true);
  }

  setShootTriggerMode(mode: ShootTriggerMode): void {
    this.interpreter.setShootTriggerMode(mode);
    this.gestureInput.reset();
    this.emitStatus(true);
  }

  resetTransientState(): void {
    this.interpreter.resetTransientState();
    this.gestureInput.reset();
  }

  private async ensureRecognizerLoaded(): Promise<void> {
    if (this.recognizer) {
      return;
    }

    const vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_BASE_PATH);

    const commonOptions = {
      runningMode: 'VIDEO' as const,
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    };

    try {
      this.recognizer = await GestureRecognizer.createFromOptions(vision, {
        ...commonOptions,
        baseOptions: {
          modelAssetPath: this.modelAssetUrl,
          delegate: 'GPU',
        },
      });
      this.delegate = 'GPU';
    } catch {
      // Gracefully fall back to CPU delegate if WebGL delegate fails to initialize
      this.recognizer = await GestureRecognizer.createFromOptions(vision, {
        ...commonOptions,
        baseOptions: {
          modelAssetPath: this.modelAssetUrl,
          delegate: 'CPU',
        },
      });
      this.delegate = 'CPU';
    }
  }

  private readonly tick = (nowMs: number): void => {
    if (this.lifecycle !== 'running') {
      return;
    }

    const video = this.videoElement;
    const recognizer = this.recognizer;

    if (
      video &&
      recognizer &&
      video.readyState >= 2 &&
      video.videoWidth > 0 &&
      video.videoHeight > 0 &&
      nowMs - this.lastInferenceMs >= this.targetIntervalMs &&
      video.currentTime !== this.lastVideoTime
    ) {
      this.lastInferenceMs = nowMs;
      this.lastVideoTime = video.currentTime;

      const timestampMs = Math.max(
        Math.round(nowMs),
        this.lastVideoTimestampMs + 1,
      );
      this.lastVideoTimestampMs = timestampMs;

      try {
        const result = recognizer.recognizeForVideo(video, timestampMs);
        const detections = extractHandDetections(result);
        const frameOutput = this.interpreter.processFrame(
          detections,
          timestampMs,
        );

        this.gestureInput.pushFrame(frameOutput.input, nowMs);

        this.lastLeftStatus = frameOutput.left;
        this.lastRightStatus = frameOutput.right;
        this.lastRightShootState = frameOutput.rightShootState;

        this.drawPreview(
          video,
          detections,
          this.interpreter.getCalibration(),
          frameOutput.left,
          frameOutput.right,
        );

        // Update rolling inference FPS roughly every second
        this.inferenceCountWindow += 1;
        const windowElapsed = nowMs - this.fpsWindowStartMs;
        if (windowElapsed >= 1000) {
          this.inferenceFps = Math.round(
            (this.inferenceCountWindow * 1000) / windowElapsed,
          );
          this.inferenceCountWindow = 0;
          this.fpsWindowStartMs = nowMs;
        }

        this.emitStatus(false, nowMs);
      } catch (error) {
        this.stop();
        this.lifecycle = 'error';
        this.errorMessage =
          error instanceof Error
            ? `Tracking error: ${error.message}`
            : 'Unexpected gesture tracking error.';
        this.emitStatus(true);
        return;
      }
    }

    this.rafId = window.requestAnimationFrame(this.tick);
  };

  private drawPreview(
    video: HTMLVideoElement,
    detections: HandDetection[],
    calibration: GestureCalibration,
    leftStatus: HandTrackingStatus,
    rightStatus: HandTrackingStatus,
  ): void {
    const canvas = this.canvasElement;
    if (!canvas) {
      return;
    }

    const width = video.videoWidth;
    const height = video.videoHeight;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    // Draw webcam frame (mirrored if mirrorCamera is enabled)
    ctx.save();
    if (calibration.mirrorCamera) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();

    // Draw subtle calibration guides in display space
    this.drawCalibrationGuides(ctx, width, height, calibration);

    // Draw hand skeletons + handedness labels in display space
    for (const det of detections) {
      if (!det.landmarks || det.handednessScore < 0.55) {
        continue;
      }
      const isLeft = calibration.invertHandedness
        ? det.handedness === 'Right'
        : det.handedness === 'Left';
      const accent = isLeft ? '#4bd8ff' : '#ff9f5a';
      const label = isLeft
        ? `L: ${leftStatus.actionLabel}`
        : `R: ${rightStatus.actionLabel}`;

      this.drawHandSkeleton(
        ctx,
        det.landmarks,
        width,
        height,
        calibration.mirrorCamera,
        accent,
        label,
        !isLeft && calibration.shootTriggerMode === 'pinch',
        rightStatus.gesture === 'Pinch',
      );
    }
  }

  private drawCalibrationGuides(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    calibration: GestureCalibration,
  ): void {
    // Left neutral dead zone + horizontal travel band
    const lx = calibration.leftNeutral.x * width;
    const ly = calibration.leftNeutral.y * height;
    const deadW = calibration.leftDeadZoneX * 2 * width;
    const rangeW = calibration.leftMoveRangeX * 2 * width;

    ctx.save();
    ctx.strokeStyle = 'rgba(75, 216, 255, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(lx - rangeW / 2, ly - 32, rangeW, 64);

    ctx.fillStyle = 'rgba(75, 216, 255, 0.12)';
    ctx.fillRect(lx - deadW / 2, ly - 32, deadW, 64);

    ctx.fillStyle = 'rgba(75, 216, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(lx, ly, 4, 0, Math.PI * 2);
    ctx.fill();

    // Right aim mapping box (exact camera-safe zone matching mapRightPalmToArena)
    const box = computeRightAimBox(calibration);
    const rx = box.neutralX * width;
    const ry = box.neutralY * height;
    const boxLeft = box.minX * width;
    const boxTop = box.topY * height;
    const aimW = (box.maxX - box.minX) * width;
    const aimH = (box.bottomY - box.topY) * height;

    ctx.strokeStyle = 'rgba(255, 159, 90, 0.55)';
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(boxLeft, boxTop, aimW, aimH);
    ctx.setLineDash([]);

    // Subtle combat-horizon crosshair guide inside the aim box
    ctx.strokeStyle = 'rgba(255, 159, 90, 0.28)';
    ctx.beginPath();
    ctx.moveTo(boxLeft, ry);
    ctx.lineTo(boxLeft + aimW, ry);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 159, 90, 0.9)';
    ctx.beginPath();
    ctx.arc(rx, ry, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHandSkeleton(
    ctx: CanvasRenderingContext2D,
    landmarks: HandLandmarkPoint[],
    width: number,
    height: number,
    mirrorCamera: boolean,
    color: string,
    label: string,
    highlightPinch: boolean,
    isPinched: boolean,
  ): void {
    const toX = (x: number) => (mirrorCamera ? 1 - x : x) * width;
    const toY = (y: number) => y * height;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;

    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const start = landmarks[startIdx];
      const end = landmarks[endIdx];
      if (!start || !end) continue;
      ctx.beginPath();
      ctx.moveTo(toX(start.x), toY(start.y));
      ctx.lineTo(toX(end.x), toY(end.y));
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    for (const pt of landmarks) {
      ctx.beginPath();
      ctx.arc(toX(pt.x), toY(pt.y), 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    if (highlightPinch && landmarks[4] && landmarks[8]) {
      const tx = toX(landmarks[4].x);
      const ty = toY(landmarks[4].y);
      const ix = toX(landmarks[8].x);
      const iy = toY(landmarks[8].y);
      const pinchColor = isPinched ? '#ffd166' : '#7cf0ff';

      ctx.strokeStyle = pinchColor;
      ctx.lineWidth = isPinched ? 3.5 : 2;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(ix, iy);
      ctx.stroke();

      ctx.fillStyle = pinchColor;
      ctx.beginPath();
      ctx.arc(tx, ty, 5, 0, Math.PI * 2);
      ctx.arc(ix, iy, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    const palm = computePalmCenter(landmarks);
    if (palm) {
      const px = toX(palm.x);
      const py = toY(palm.y);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = 'bold 12px monospace';
      const textWidth = ctx.measureText(label).width;
      const boxX = Math.max(4, Math.min(width - textWidth - 14, px - textWidth / 2 - 5));
      const boxY = Math.max(20, py - 24);
      ctx.fillStyle = 'rgba(9, 13, 24, 0.82)';
      ctx.fillRect(boxX, boxY - 14, textWidth + 10, 18);
      ctx.fillStyle = color;
      ctx.fillText(label, boxX + 5, boxY - 1);
    }
    ctx.restore();
  }

  private stopStream(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.srcObject = null;
    }
  }

  private clearCanvas(): void {
    const canvas = this.canvasElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  private emitStatus(force: boolean, nowMs = performance.now()): void {
    const snapshot = this.getSnapshot();
    const calProgressBucket = Math.round(snapshot.calibrationStatus.progress * 20);
    const key = [
      snapshot.lifecycle,
      snapshot.errorMessage ?? '',
      snapshot.delegate ?? '',
      snapshot.inferenceFps,
      snapshot.left.tracked ? 1 : 0,
      snapshot.left.gesture,
      snapshot.left.actionLabel,
      snapshot.right.tracked ? 1 : 0,
      snapshot.right.gesture,
      snapshot.right.actionLabel,
      snapshot.rightShootState,
      snapshot.calibrationStatus.state,
      calProgressBucket,
      snapshot.calibration.invertHandedness ? 1 : 0,
      Math.round(snapshot.calibration.aimSensitivity * 100),
      snapshot.calibration.shootTriggerMode,
    ].join('|');

    if (force || (key !== this.lastStatusKey && nowMs - this.lastStatusEmitMs >= 70)) {
      this.lastStatusKey = key;
      this.lastStatusEmitMs = nowMs;
      this.onStatusChange(snapshot);
    }
  }

  private formatStartError(error: unknown): string {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError') {
        return 'Camera permission denied. Allow webcam access or use Keyboard + Mouse.';
      }
      if (error.name === 'NotFoundError') {
        return 'No webcam found on this device. You can still use Keyboard + Mouse.';
      }
      if (error.name === 'NotReadableError') {
        return 'Webcam is busy in another app. Close the other app and try again.';
      }
    }
    if (error instanceof Error) {
      return `Could not start webcam tracking: ${error.message}`;
    }
    return 'Could not start webcam tracking.';
  }
}
