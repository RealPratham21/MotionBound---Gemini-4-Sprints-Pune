import { useEffect, useRef, useState } from 'react';
import Phaser from 'phaser';
import { WebcamPanel } from './components/WebcamPanel';
import { DEFAULT_GAME_CONFIG } from './game/config';
import { WebcamGestureTracker } from './game/gestures/WebcamGestureTracker';
import type { WebcamStatusSnapshot } from './game/gestures/types';
import { GestureInput } from './game/input/GestureInput';
import { createMatchState, toMatchSnapshot } from './game/rules';
import { ArenaScene } from './game/scenes/ArenaScene';
import type { InputSourceMode, MatchSnapshot } from './game/types';

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getOutcomeLabel(snapshot: MatchSnapshot): string {
  if (snapshot.phase === 'victory') return 'VICTORY';
  if (snapshot.phase === 'defeat') return 'DEFEAT';
  if (snapshot.phase === 'draw') return 'DRAW';
  return '';
}

function getOutcomeReason(snapshot: MatchSnapshot): string {
  if (snapshot.endReason === 'ko') {
    if (snapshot.phase === 'victory') return 'Target dummy knocked out.';
    if (snapshot.phase === 'defeat') return 'Player HP reached 0.';
    return 'Double knockout.';
  }
  if (snapshot.endReason === 'timeout_hp') {
    return 'Time expired — decided by remaining HP.';
  }
  if (snapshot.endReason === 'timeout_draw') {
    return 'Time expired — equal HP.';
  }
  return '';
}

const INITIAL_SNAPSHOT: MatchSnapshot = toMatchSnapshot(
  createMatchState(DEFAULT_GAME_CONFIG, 'ready'),
  0,
  'keyboard-mouse',
);

export function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const sceneRef = useRef<ArenaScene | null>(null);
  const gestureInputRef = useRef<GestureInput | null>(null);
  const trackerRef = useRef<WebcamGestureTracker | null>(null);

  const [snapshot, setSnapshot] = useState<MatchSnapshot>(INITIAL_SNAPSHOT);
  const [webcamStatus, setWebcamStatus] = useState<WebcamStatusSnapshot>(() => {
    const tempTracker = new WebcamGestureTracker({
      gestureInput: new GestureInput(),
      onStatusChange: () => undefined,
    });
    return tempTracker.getSnapshot();
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const gestureInput = new GestureInput({
      initialAimX: DEFAULT_GAME_CONFIG.fighter.enemySpawn.x,
      initialAimY: DEFAULT_GAME_CONFIG.fighter.enemySpawn.y - 20,
    });
    gestureInputRef.current = gestureInput;

    const tracker = new WebcamGestureTracker({
      gestureInput,
      onStatusChange: (nextStatus) => setWebcamStatus(nextStatus),
      targetInferenceFps: 20,
    });
    tracker.attachElements(videoRef.current, canvasRef.current);
    trackerRef.current = tracker;
    setWebcamStatus(tracker.getSnapshot());

    const scene = new ArenaScene({
      onSnapshot: (next) => setSnapshot(next),
      gestureInput,
      initialInputMode: 'keyboard-mouse',
    });
    sceneRef.current = scene;

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: container,
      width: DEFAULT_GAME_CONFIG.arena.width,
      height: DEFAULT_GAME_CONFIG.arena.height,
      backgroundColor: '#111626',
      physics: {
        default: 'arcade',
        arcade: {
          debug: false,
        },
      },
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      scene: [scene],
    });

    return () => {
      tracker.dispose();
      trackerRef.current = null;
      gestureInputRef.current = null;
      sceneRef.current = null;
      game.destroy(true);
    };
  }, []);

  const handleStart = () => {
    trackerRef.current?.resetTransientState();
    sceneRef.current?.start();
  };

  const handleRestart = () => {
    trackerRef.current?.resetTransientState();
    sceneRef.current?.restartMatch();
  };

  const handleDebugShot = () => {
    sceneRef.current?.fireDebugEnemyShot();
  };

  const handleEnableWebcam = async () => {
    const tracker = trackerRef.current;
    if (!tracker) return;
    tracker.attachElements(videoRef.current, canvasRef.current);
    const started = await tracker.start();
    if (started) {
      sceneRef.current?.setInputMode('gesture');
    }
  };

  const handleStopWebcam = () => {
    trackerRef.current?.stop();
    sceneRef.current?.setInputMode('keyboard-mouse');
  };

  const handleStartCalibration = () => {
    trackerRef.current?.startCalibration();
  };

  const handleCancelCalibration = () => {
    trackerRef.current?.cancelCalibration();
  };

  const handleToggleSwapHands = () => {
    trackerRef.current?.toggleInvertHandedness();
  };

  const handleChangeAimSensitivity = (sensitivity: number) => {
    trackerRef.current?.setAimSensitivity(sensitivity);
  };

  const handleSelectInputMode = (mode: InputSourceMode) => {
    if (mode === 'gesture' && webcamStatus.lifecycle !== 'running') {
      return;
    }
    sceneRef.current?.setInputMode(mode);
  };

  const isEnded =
    snapshot.phase === 'victory' ||
    snapshot.phase === 'defeat' ||
    snapshot.phase === 'draw';

  const playerHpPct = (snapshot.player.hp / snapshot.player.maxHp) * 100;
  const enemyHpPct = (snapshot.enemy.hp / snapshot.enemy.maxHp) * 100;
  const shieldPct =
    (snapshot.player.shieldEnergy / snapshot.player.shieldMaxEnergy) * 100;

  return (
    <div className="app-shell">
      <header className="hud-bar">
        <div className="fighter-hud">
          <div className="hud-label-row">
            <span className="fighter-name player">PLAYER</span>
            <span className="hud-number">
              {snapshot.player.hp} / {snapshot.player.maxHp} HP
            </span>
          </div>
          <div className="bar-track">
            <div
              className="bar-fill player-hp"
              style={{ width: `${playerHpPct}%` }}
            />
          </div>
          <div className="sub-stats">
            <span>
              Ammo: <strong>{snapshot.player.ammo}</strong>/
              {snapshot.player.maxAmmo}
            </span>
            <span className={snapshot.player.shieldLocked ? 'warn' : ''}>
              Shield: <strong>{snapshot.player.shieldEnergy}%</strong>
              {snapshot.player.shieldActive
                ? ' (ACTIVE)'
                : snapshot.player.shieldLocked
                  ? ' (RECHARGING)'
                  : ''}
            </span>
          </div>
          <div className="bar-track slim">
            <div
              className={`bar-fill shield ${snapshot.player.shieldLocked ? 'locked' : ''}`}
              style={{ width: `${shieldPct}%` }}
            />
          </div>
        </div>

        <div className="center-hud">
          <div className="timer">
            {formatClock(snapshot.timeRemainingSeconds)}
          </div>
          <div className="phase-pill">
            {snapshot.activeInputSource === 'gesture'
              ? 'GESTURE INPUT'
              : 'KEYBOARD FALLBACK'}
          </div>
        </div>

        <div className="fighter-hud right">
          <div className="hud-label-row">
            <span className="hud-number">
              {snapshot.enemy.hp} / {snapshot.enemy.maxHp} HP
            </span>
            <span className="fighter-name enemy">DUMMY ENEMY</span>
          </div>
          <div className="bar-track">
            <div
              className="bar-fill enemy-hp"
              style={{ width: `${enemyHpPct}%` }}
            />
          </div>
          <div className="sub-stats right">
            <span>Passive test target</span>
            <span>
              Hits taken: <strong>{snapshot.player.shotsHit}</strong>
            </span>
          </div>
        </div>
      </header>

      <div className="stage-layout">
        <main className="arena-frame">
          <div
            ref={mountRef}
            className={`phaser-mount ${snapshot.activeInputSource === 'keyboard-mouse' ? 'hide-cursor' : ''}`}
          />

          {snapshot.phase === 'ready' && (
            <div className="overlay">
              <div className="overlay-card">
                <h1>Motionbound: Rivals</h1>
                <p className="subtitle">
                  Phase 2 — Two-Hand Webcam Gestures + Keyboard Fallback
                </p>
                <p className="note">
                  Enable your webcam on the right to calibrate both hands, or
                  start right away with keyboard &amp; mouse. Enemy stays passive
                  until Phase 3.
                </p>
                <div className="overlay-actions">
                  {webcamStatus.lifecycle !== 'running' && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={handleEnableWebcam}
                      disabled={
                        webcamStatus.lifecycle === 'loading-model' ||
                        webcamStatus.lifecycle === 'requesting-camera'
                      }
                    >
                      Enable Webcam First
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn primary"
                    onClick={handleStart}
                  >
                    Start Match
                  </button>
                </div>
              </div>
            </div>
          )}

          {isEnded && (
            <div className="overlay">
              <div className="overlay-card">
                <h1 className={`outcome ${snapshot.phase}`}>
                  {getOutcomeLabel(snapshot)}
                </h1>
                <p className="subtitle">{getOutcomeReason(snapshot)}</p>
                <div className="stats-grid">
                  <div>
                    <span className="stat-label">Shots Fired</span>
                    <strong>{snapshot.player.shotsFired}</strong>
                  </div>
                  <div>
                    <span className="stat-label">Hits</span>
                    <strong>{snapshot.player.shotsHit}</strong>
                  </div>
                  <div>
                    <span className="stat-label">Blocked</span>
                    <strong>{snapshot.player.shotsBlocked}</strong>
                  </div>
                  <div>
                    <span className="stat-label">Time Left</span>
                    <strong>{formatClock(snapshot.timeRemainingSeconds)}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  onClick={handleRestart}
                >
                  Restart Match
                </button>
              </div>
            </div>
          )}
        </main>

        <WebcamPanel
          videoRef={videoRef}
          canvasRef={canvasRef}
          status={webcamStatus}
          activeInputMode={snapshot.activeInputSource}
          onEnableWebcam={handleEnableWebcam}
          onStopWebcam={handleStopWebcam}
          onStartCalibration={handleStartCalibration}
          onCancelCalibration={handleCancelCalibration}
          onToggleSwapHands={handleToggleSwapHands}
          onChangeAimSensitivity={handleChangeAimSensitivity}
          onSelectInputMode={handleSelectInputMode}
        />
      </div>

      <footer className="controls-bar">
        <div className="controls-list">
          <span>
            <kbd>A</kbd>/<kbd>D</kbd> Move
          </span>
          <span>
            <kbd>W</kbd>/<kbd>Space</kbd> Jump
          </span>
          <span>
            <kbd>Mouse</kbd> Aim
          </span>
          <span>
            <kbd>L-Click</kbd> 1-Shot
          </span>
          <span>
            <kbd>Shift</kbd>/<kbd>R-Click</kbd> Shield
          </span>
          <span>
            <kbd>R</kbd> Restart
          </span>
        </div>
        <div className="sandbox-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={handleDebugShot}
            disabled={snapshot.phase !== 'playing'}
            title="Debug helper: fires one projectile from the passive dummy toward you"
          >
            Test Enemy Shot (E)
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={handleRestart}
            disabled={snapshot.phase === 'ready'}
          >
            Restart
          </button>
        </div>
      </footer>
    </div>
  );
}
