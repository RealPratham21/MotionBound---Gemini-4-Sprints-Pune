import type { RefObject } from 'react';
import type {
  ShootTriggerMode,
  WebcamStatusSnapshot,
} from '../game/gestures/types';
import type { InputSourceMode } from '../game/types';

interface WebcamPanelProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  status: WebcamStatusSnapshot;
  activeInputMode: InputSourceMode;
  onEnableWebcam: () => void;
  onStopWebcam: () => void;
  onStartCalibration: () => void;
  onCancelCalibration: () => void;
  onToggleSwapHands: () => void;
  onChangeAimSensitivity: (sensitivity: number) => void;
  onChangeShootTriggerMode: (mode: ShootTriggerMode) => void;
  onSelectInputMode: (mode: InputSourceMode) => void;
}

function getLifecycleText(status: WebcamStatusSnapshot): string {
  switch (status.lifecycle) {
    case 'idle':
      return 'Camera off';
    case 'loading-model':
      return 'Loading MediaPipe model...';
    case 'requesting-camera':
      return 'Requesting webcam permission...';
    case 'running':
      return status.delegate
        ? `${status.delegate} · ${status.inferenceFps || '--'} FPS`
        : 'Tracking active';
    case 'error':
      return 'Error';
  }
}

export function WebcamPanel({
  videoRef,
  canvasRef,
  status,
  activeInputMode,
  onEnableWebcam,
  onStopWebcam,
  onStartCalibration,
  onCancelCalibration,
  onToggleSwapHands,
  onChangeAimSensitivity,
  onChangeShootTriggerMode,
  onSelectInputMode,
}: WebcamPanelProps) {
  const isBusy =
    status.lifecycle === 'loading-model' ||
    status.lifecycle === 'requesting-camera';
  const isRunning = status.lifecycle === 'running';
  const isCalibrating = status.calibrationStatus.state === 'calibrating';

  return (
    <aside className="webcam-panel">
      <div className="webcam-header">
        <div>
          <div className="panel-title">HAND TRACKING</div>
          <div className="panel-meta">{getLifecycleText(status)}</div>
        </div>
        {isRunning ? (
          <button
            type="button"
            className="btn ghost danger"
            onClick={onStopWebcam}
          >
            Stop Cam
          </button>
        ) : (
          <button
            type="button"
            className="btn primary small"
            onClick={onEnableWebcam}
            disabled={isBusy}
          >
            {isBusy ? 'Starting...' : 'Enable Cam'}
          </button>
        )}
      </div>

      <div className="input-mode-toggle" role="group" aria-label="Control Mode">
        <button
          type="button"
          className={`mode-btn ${activeInputMode === 'gesture' ? 'active' : ''}`}
          onClick={() => onSelectInputMode('gesture')}
          disabled={!isRunning}
          title={
            isRunning
              ? 'Control fighter with two hands'
              : 'Enable webcam first to use hand gestures'
          }
        >
          Webcam Gestures
        </button>
        <button
          type="button"
          className={`mode-btn ${activeInputMode === 'keyboard-mouse' ? 'active' : ''}`}
          onClick={() => onSelectInputMode('keyboard-mouse')}
        >
          Keyboard + Mouse
        </button>
      </div>

      <div className="webcam-viewport">
        <video
          ref={videoRef}
          className="webcam-hidden-video"
          playsInline
          muted
          autoPlay
        />
        <canvas ref={canvasRef} className="webcam-canvas" />
        {!isRunning && (
          <div className="webcam-placeholder">
            {isBusy ? (
              <span>{getLifecycleText(status)}</span>
            ) : (
              <>
                <strong>Webcam stays local</strong>
                <span>
                  Click <b>Enable Cam</b> to start two-hand tracking. No video
                  leaves your browser.
                </span>
              </>
            )}
          </div>
        )}
        {isCalibrating && (
          <div className="calibration-banner">
            <span>{status.calibrationStatus.message}</span>
            <div className="bar-track slim">
              <div
                className="bar-fill shield"
                style={{
                  width: `${Math.round(status.calibrationStatus.progress * 100)}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {status.errorMessage && (
        <div className="webcam-error" role="alert">
          {status.errorMessage}
        </div>
      )}

      <div className="webcam-actions">
        {isCalibrating ? (
          <button
            type="button"
            className="btn ghost"
            onClick={onCancelCalibration}
          >
            Cancel Calibration
          </button>
        ) : (
          <button
            type="button"
            className="btn ghost"
            onClick={onStartCalibration}
            disabled={!isRunning}
          >
            {status.calibration.calibrated ? 'Recalibrate (2s)' : 'Calibrate (2s)'}
          </button>
        )}
        <button
          type="button"
          className="btn ghost"
          onClick={onToggleSwapHands}
          disabled={!isRunning}
          title="Flip Left/Right hand mapping if your camera driver pre-mirrors video"
        >
          Swap L/R
        </button>
      </div>

      <div className="calibration-note">{status.calibrationStatus.message}</div>

      <div className="trigger-mode-row">
        <span className="trigger-label">Fire Trigger</span>
        <div className="trigger-toggle" role="group" aria-label="Right Hand Fire Trigger">
          <button
            type="button"
            className={`trigger-btn ${status.calibration.shootTriggerMode === 'pinch' ? 'active' : ''}`}
            onClick={() => onChangeShootTriggerMode('pinch')}
          >
            Pinch
          </button>
          <button
            type="button"
            className={`trigger-btn ${status.calibration.shootTriggerMode === 'fist' ? 'active' : ''}`}
            onClick={() => onChangeShootTriggerMode('fist')}
          >
            Fist
          </button>
        </div>
      </div>

      <label className="sensitivity-control">
        <div className="sensitivity-head">
          <span>Right-Hand Aim Sensitivity</span>
          <strong>{Math.round(status.calibration.aimSensitivity * 100)}%</strong>
        </div>
        <input
          type="range"
          min={0.5}
          max={2.0}
          step={0.05}
          value={status.calibration.aimSensitivity}
          onChange={(e) => onChangeAimSensitivity(Number(e.target.value))}
        />
      </label>

      <div className="hand-status-grid">
        <div
          className={`hand-card ${status.left.tracked ? 'tracked-left' : 'lost'}`}
        >
          <div className="hand-card-head">
            <span className="hand-tag left">LEFT HAND</span>
            <span className="hand-state">
              {isRunning
                ? status.left.tracked
                  ? 'TRACKED'
                  : 'LOST'
                : 'OFF'}
            </span>
          </div>
          <div className="hand-action">{status.left.actionLabel}</div>
          <div className="hand-raw">
            Pose: {status.left.gesture}
            {status.left.tracked && status.left.gestureScore > 0
              ? ` (${Math.round(status.left.gestureScore * 100)}%)`
              : ''}
          </div>
        </div>

        <div
          className={`hand-card ${status.right.tracked ? 'tracked-right' : 'lost'}`}
        >
          <div className="hand-card-head">
            <span className="hand-tag right">RIGHT HAND</span>
            <span className="hand-state">
              {isRunning
                ? status.right.tracked
                  ? 'TRACKED'
                  : 'LOST'
                : 'OFF'}
            </span>
          </div>
          <div className="hand-action">{status.right.actionLabel}</div>
          <div className="hand-raw">
            Pose: {status.right.gesture}
            {status.right.tracked && status.right.gestureScore > 0
              ? ` (${Math.round(status.right.gestureScore * 100)}%)`
              : ''}
          </div>
        </div>
      </div>

      <div className="gesture-guide">
        <div className="guide-row">
          <span className="hand-tag left">L</span>
          <span>Slide left/right = Move · Flick up = Jump · Fist = Shield</span>
        </div>
        <div className="guide-row">
          <span className="hand-tag right">R</span>
          <span>
            {status.calibration.shootTriggerMode === 'pinch'
              ? 'Move hand = Aim · Thumb+Index Pinch = 1 Shot · Release = Rearm'
              : 'Open palm = Aim · Palm→Fist = 1 Shot · Reopen = Rearm'}
          </span>
        </div>
      </div>
    </aside>
  );
}
