import { useEffect, useRef, useState } from 'react';
import Phaser from 'phaser';
import { BanterBar } from './components/BanterBar';
import { WebcamPanel } from './components/WebcamPanel';
import type { CpuDifficulty } from './game/ai/types';
import { RetroBgm } from './game/audio/RetroBgm';
import { RetroSfx } from './game/audio/RetroSfx';
import { BanterController } from './game/banter/BanterController';
import type { BanterDisplayState } from './game/banter/types';
import { DEFAULT_GAME_CONFIG } from './game/config';
import {
  DEFAULT_PLAYER_PROFILE,
  DEFAULT_RIVAL_PROFILE,
  buildInstantDefaultRoster,
  forgeFightersApi,
  type FighterProfile,
  type RivalFighterProfile,
} from './game/forge/types';
import { WebcamGestureTracker } from './game/gestures/WebcamGestureTracker';
import type {
  ShootTriggerMode,
  WebcamStatusSnapshot,
} from './game/gestures/types';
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

function getOutcomeReason(snapshot: MatchSnapshot, rivalName: string): string {
  const rival = rivalName.toUpperCase();
  if (snapshot.endReason === 'ko') {
    if (snapshot.phase === 'victory') return `${rival} knocked out.`;
    if (snapshot.phase === 'defeat') return `You were knocked out by ${rival}.`;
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

const DIFFICULTY_OPTIONS: ReadonlyArray<{ value: CpuDifficulty; label: string }> = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
];

const INITIAL_SNAPSHOT: MatchSnapshot = toMatchSnapshot(
  createMatchState(DEFAULT_GAME_CONFIG, 'ready'),
  'keyboard-mouse',
);

export function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const sceneRef = useRef<ArenaScene | null>(null);
  const gestureInputRef = useRef<GestureInput | null>(null);
  const trackerRef = useRef<WebcamGestureTracker | null>(null);
  const banterRef = useRef<BanterController | null>(null);
  const sfxRef = useRef<RetroSfx | null>(null);
  const bgmRef = useRef<RetroBgm | null>(null);

  const [snapshot, setSnapshot] = useState<MatchSnapshot>(INITIAL_SNAPSHOT);
  const [bgmMuted, setBgmMuted] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [playerNameInput, setPlayerNameInput] = useState('');
  const [playerDescInput, setPlayerDescInput] = useState('');
  const [rivalNameInput, setRivalNameInput] = useState('');
  const [rivalDescInput, setRivalDescInput] = useState('');
  const [playerProfile, setPlayerProfile] = useState<FighterProfile>(
    DEFAULT_PLAYER_PROFILE,
  );
  const [rivalProfile, setRivalProfile] = useState<RivalFighterProfile>(
    DEFAULT_RIVAL_PROFILE,
  );
  const [isForging, setIsForging] = useState(false);
  const [forgeNote, setForgeNote] = useState<string | null>(null);
  const lastForgedKeyRef = useRef<string>('');
  const [banterState, setBanterState] = useState<BanterDisplayState>(() => {
    const temp = new BanterController({ onStateChange: () => undefined });
    return temp.getState();
  });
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

    const banter = new BanterController({
      onStateChange: (nextBanter) => setBanterState(nextBanter),
    });
    banterRef.current = banter;
    setBanterState(banter.getState());
    void banter.checkHealth();

    const sfx = new RetroSfx();
    sfxRef.current = sfx;

    const bgm = new RetroBgm();
    bgmRef.current = bgm;

    const scene = new ArenaScene({
      onSnapshot: (next) => {
        setSnapshot(next);
        banter.handleSnapshot(next);
      },
      onCombatEvent: (event) => banter.handleCombatEvent(event),
      gestureInput,
      sfx,
      initialInputMode: 'keyboard-mouse',
      initialCpuDifficulty: 'normal',
    });
    sceneRef.current = scene;

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: container,
      width: DEFAULT_GAME_CONFIG.arena.width,
      height: DEFAULT_GAME_CONFIG.arena.height,
      backgroundColor: '#6f8cff',
      pixelArt: true,
      roundPixels: true,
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
      banter.dispose();
      banterRef.current = null;
      bgm.dispose();
      bgmRef.current = null;
      sfx.dispose();
      sfxRef.current = null;
      tracker.dispose();
      trackerRef.current = null;
      gestureInputRef.current = null;
      sceneRef.current = null;
      game.destroy(true);
    };
  }, []);

  // Auto-duck BGM smoothly whenever Gemini's spoken rival voice is talking
  useEffect(() => {
    bgmRef.current?.setDucked(banterState.isSpeaking);
  }, [banterState.isSpeaking]);

  // Sync BGM tempo (Final 20s Hurry Up!) and phase transitions
  useEffect(() => {
    const bgm = bgmRef.current;
    if (!bgm) return;
    if (snapshot.phase === 'playing') {
      bgm.setSoftMode(false);
      bgm.setHurryUp(snapshot.timeRemainingSeconds <= 20);
      if (!bgm.isPlaying()) {
        bgm.start(false);
      }
    } else if (
      snapshot.phase === 'victory' ||
      snapshot.phase === 'defeat' ||
      snapshot.phase === 'draw'
    ) {
      bgm.stop();
    } else if (snapshot.phase === 'ready') {
      bgm.setHurryUp(false);
      bgm.setSoftMode(true);
    }
  }, [snapshot.phase, snapshot.timeRemainingSeconds]);

  const handleStart = async () => {
    if (isForging) return;

    // Unlock Web Audio BGM synchronously inside the user gesture
    bgmRef.current?.setSoftMode(true);
    bgmRef.current?.start(false);

    const pName = playerNameInput.trim();
    const pDesc = playerDescInput.trim();
    const rName = rivalNameInput.trim();
    const rDesc = rivalDescInput.trim();
    const forgeKey = `${pName}|${pDesc}|${rName}|${rDesc}`;

    let nextPlayer = playerProfile;
    let nextRival = rivalProfile;

    if (!pDesc && !rDesc) {
      const defaults = buildInstantDefaultRoster(pName, rName);
      nextPlayer = defaults.player;
      nextRival = defaults.rival;
      lastForgedKeyRef.current = forgeKey;
      setForgeNote(null);
    } else if (forgeKey !== lastForgedKeyRef.current) {
      setIsForging(true);
      setForgeNote('Forging custom pixel fighters with Gemini…');
      try {
        const result = await forgeFightersApi({
          playerName: pName,
          playerDescription: pDesc,
          rivalName: rName,
          rivalDescription: rDesc,
        });
        nextPlayer = result.player;
        nextRival = result.rival;
        lastForgedKeyRef.current = forgeKey;
        setForgeNote(null);
      } finally {
        setIsForging(false);
      }
    }

    setPlayerProfile(nextPlayer);
    setRivalProfile(nextRival);
    sceneRef.current?.setFighterProfiles(nextPlayer, nextRival);
    banterRef.current?.setRoster(nextPlayer, nextRival);
    bgmRef.current?.setSoftMode(false);
    bgmRef.current?.setHurryUp(false);
    bgmRef.current?.start(true);
    trackerRef.current?.resetTransientState();
    sceneRef.current?.start();
  };

  const handleResetForgeInputs = () => {
    setPlayerNameInput('');
    setPlayerDescInput('');
    setRivalNameInput('');
    setRivalDescInput('');
    setForgeNote(null);
    lastForgedKeyRef.current = '';
    setPlayerProfile(DEFAULT_PLAYER_PROFILE);
    setRivalProfile(DEFAULT_RIVAL_PROFILE);
    sceneRef.current?.setFighterProfiles(
      DEFAULT_PLAYER_PROFILE,
      DEFAULT_RIVAL_PROFILE,
    );
    banterRef.current?.setRoster(DEFAULT_PLAYER_PROFILE, DEFAULT_RIVAL_PROFILE);
  };

  const handleEditFighters = () => {
    banterRef.current?.resetForNewMatch();
    trackerRef.current?.resetTransientState();
    bgmRef.current?.setHurryUp(false);
    bgmRef.current?.setSoftMode(true);
    bgmRef.current?.start(false);
    sceneRef.current?.returnToReady();
  };

  const handleRestart = () => {
    trackerRef.current?.resetTransientState();
    bgmRef.current?.setSoftMode(false);
    bgmRef.current?.setHurryUp(false);
    bgmRef.current?.start(true);
    sceneRef.current?.restartMatch();
  };

  const handleDifficultyChange = (difficulty: CpuDifficulty) => {
    sceneRef.current?.setCpuDifficulty(difficulty);
  };

  const handleToggleBanterMute = () => {
    banterRef.current?.toggleMute();
  };

  const handleToggleBgmMute = () => {
    const bgm = bgmRef.current;
    if (!bgm) return;
    const nextMuted = bgm.toggleMute();
    setBgmMuted(nextMuted);
    if (!nextMuted && !bgm.isPlaying()) {
      bgm.setSoftMode(snapshot.phase === 'ready');
      bgm.start(false);
    }
  };

  const handleToggleSfxMute = () => {
    const sfx = sfxRef.current;
    if (!sfx) return;
    setSfxMuted(sfx.toggleMute());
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

  const handleChangeShootTriggerMode = (mode: ShootTriggerMode) => {
    trackerRef.current?.setShootTriggerMode(mode);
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
  const enemyShieldPct =
    (snapshot.enemy.shieldEnergy / snapshot.enemy.shieldMaxEnergy) * 100;

  const hasCustomForgeInput =
    playerNameInput.trim().length > 0 ||
    playerDescInput.trim().length > 0 ||
    rivalNameInput.trim().length > 0 ||
    rivalDescInput.trim().length > 0;

  return (
    <div className="app-shell">
      <header className="hud-bar">
        <div className="fighter-hud">
          <div className="hud-label-row">
            <span
              className="fighter-name player"
              style={{ color: playerProfile.palette.highlight }}
              title={playerProfile.title}
            >
              {playerProfile.name.toUpperCase()} · P1
            </span>
            <span className="hud-number">
              {snapshot.player.hp}/{snapshot.player.maxHp} HP
            </span>
          </div>
          <div className="bar-track segmented">
            <div
              className="bar-fill player-hp"
              style={{ width: `${playerHpPct}%` }}
            />
          </div>
          <div className="sub-stats">
            <span className="ammo-readout">
              <span
                className="ammo-orb player"
                style={{ backgroundColor: playerProfile.palette.projectileGlow }}
                aria-hidden="true"
              />
              x<strong>{snapshot.player.ammo}</strong>/{snapshot.player.maxAmmo}
            </span>
            <span className={snapshot.player.shieldLocked ? 'warn' : ''}>
              Shield: <strong>{snapshot.player.shieldEnergy}%</strong>
              {snapshot.player.shieldActive
                ? ' (ACTIVE)'
                : snapshot.player.shieldLocked
                  ? ' (BROKEN)'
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
          <span className="world-tag">WORLD 1-1</span>
          <div className="timer">
            {formatClock(snapshot.timeRemainingSeconds)}
          </div>
          <div className="phase-pill">
            {snapshot.activeInputSource === 'gesture'
              ? 'GESTURE MODE'
              : 'KEYBOARD MODE'}
          </div>
        </div>

        <div className="fighter-hud right">
          <div className="hud-label-row">
            <span className="hud-number">
              {snapshot.enemy.hp}/{snapshot.enemy.maxHp} HP
            </span>
            <span className="fighter-name-group">
              <span className="cpu-tactic-pill">
                {snapshot.cpu.behaviorState.toUpperCase()}
              </span>
              <span
                className="fighter-name enemy"
                style={{ color: rivalProfile.palette.highlight }}
                title={`${rivalProfile.title} · Voice: ${rivalProfile.voice}`}
              >
                {rivalProfile.name.toUpperCase()} · CPU
              </span>
            </span>
          </div>
          <div className="bar-track segmented">
            <div
              className="bar-fill enemy-hp"
              style={{ width: `${enemyHpPct}%` }}
            />
          </div>
          <div className="sub-stats right">
            <span className={snapshot.enemy.shieldLocked ? 'warn' : ''}>
              Shield: <strong>{snapshot.enemy.shieldEnergy}%</strong>
              {snapshot.enemy.shieldActive
                ? ' (ACTIVE)'
                : snapshot.enemy.shieldLocked
                  ? ' (BROKEN)'
                  : ''}
            </span>
            <span className="ammo-readout">
              <span
                className="ammo-orb enemy"
                style={{ backgroundColor: rivalProfile.palette.projectileGlow }}
                aria-hidden="true"
              />
              x<strong>{snapshot.enemy.ammo}</strong>/{snapshot.enemy.maxAmmo}
            </span>
          </div>
          <div className="bar-track slim">
            <div
              className={`bar-fill enemy-shield ${snapshot.enemy.shieldLocked ? 'locked' : ''}`}
              style={{ width: `${enemyShieldPct}%` }}
            />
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
              <div className="overlay-card forge-card">
                <span className="overlay-badge">WORLD 1-1 · OVERWORLD ARENA</span>
                <h1>MOTIONBOUND: RIVALS</h1>
                <p className="subtitle">
                  16-Bit Gesture Duel vs Gemini-Voiced Rival
                </p>

                <div className="forge-section">
                  <div className="forge-header">
                    <span className="forge-title">
                      AI FIGHTER FORGE <span className="forge-opt">(Optional)</span>
                    </span>
                    {hasCustomForgeInput ? (
                      <button
                        type="button"
                        className="forge-reset-btn"
                        onClick={handleResetForgeInputs}
                        disabled={isForging}
                      >
                        Reset Defaults
                      </button>
                    ) : (
                      <span className="forge-hint">
                        Leave blank for default BOLT vs VEX
                      </span>
                    )}
                  </div>

                  <div className="forge-grid">
                    <div className="forge-col player">
                      <span className="forge-col-label player">YOUR FIGHTER · P1</span>
                      <input
                        type="text"
                        className="forge-input"
                        placeholder="Name (default: BOLT)"
                        maxLength={16}
                        value={playerNameInput}
                        onChange={(e) => setPlayerNameInput(e.target.value)}
                        disabled={isForging}
                        aria-label="Your fighter name"
                      />
                      <input
                        type="text"
                        className="forge-input"
                        placeholder="Look/vibe (e.g. cyber ninja, gold visor)"
                        maxLength={140}
                        value={playerDescInput}
                        onChange={(e) => setPlayerDescInput(e.target.value)}
                        disabled={isForging}
                        aria-label="Your fighter description"
                      />
                    </div>

                    <div className="forge-col enemy">
                      <span className="forge-col-label enemy">RIVAL · CPU</span>
                      <input
                        type="text"
                        className="forge-input"
                        placeholder="Name (default: VEX)"
                        maxLength={16}
                        value={rivalNameInput}
                        onChange={(e) => setRivalNameInput(e.target.value)}
                        disabled={isForging}
                        aria-label="Rival fighter name"
                      />
                      <input
                        type="text"
                        className="forge-input"
                        placeholder="Look & style (e.g. smug purple wizard king)"
                        maxLength={140}
                        value={rivalDescInput}
                        onChange={(e) => setRivalDescInput(e.target.value)}
                        disabled={isForging}
                        aria-label="Rival fighter description"
                      />
                    </div>
                  </div>
                  {forgeNote && <p className="forge-status">{forgeNote}</p>}
                </div>

                <div className="difficulty-picker">
                  <span className="difficulty-label">CPU Difficulty</span>
                  <div className="difficulty-group" role="group" aria-label="CPU Difficulty">
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`diff-btn ${snapshot.cpu.difficulty === opt.value ? 'active' : ''}`}
                        onClick={() => handleDifficultyChange(opt.value)}
                        disabled={isForging}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overlay-actions">
                  {webcamStatus.lifecycle !== 'running' && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={handleEnableWebcam}
                      disabled={
                        isForging ||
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
                    onClick={() => void handleStart()}
                    disabled={isForging}
                  >
                    {isForging ? 'Forging Fighters…' : 'Start Match'}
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
                <p className="subtitle">
                  {getOutcomeReason(snapshot, rivalProfile.name)}
                </p>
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
                <div className="overlay-actions">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={handleEditFighters}
                  >
                    Edit Fighters
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={handleRestart}
                  >
                    Restart Match
                  </button>
                </div>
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
          onChangeShootTriggerMode={handleChangeShootTriggerMode}
          onSelectInputMode={handleSelectInputMode}
        />
      </div>

      <BanterBar
        banter={banterState}
        bgmMuted={bgmMuted}
        sfxMuted={sfxMuted}
        onToggleMute={handleToggleBanterMute}
        onToggleBgmMute={handleToggleBgmMute}
        onToggleSfxMute={handleToggleSfxMute}
      />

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
          <div className="footer-difficulty" role="group" aria-label="CPU Difficulty">
            <span className="footer-diff-label">CPU:</span>
            {DIFFICULTY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`diff-btn compact ${snapshot.cpu.difficulty === opt.value ? 'active' : ''}`}
                onClick={() => handleDifficultyChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn ghost"
            onClick={handleEditFighters}
            disabled={snapshot.phase === 'ready'}
          >
            Fighters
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
