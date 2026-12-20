/**
 * Zero-dependency Web Audio 16-bit upbeat overworld BGM sequencer.
 * 100% original bouncy arcade melody (64 eighth-note steps / 8 bars) with:
 * - Lookahead Web Audio clock scheduling (zero jitter under 60 FPS gameplay)
 * - Smooth auto-ducking while Gemini's spoken rival voice is playing
 * - Classic "Final 20s Hurry Up!" tempo boost
 * - Independent mute toggle & full cleanup on dispose
 */

const NOTE_HZ: Record<string, number> = {
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  B3: 246.94,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  Fs4: 369.99,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
};

// 64 eighth-note steps (8 bars in 4/4): cheerful, bouncy original overworld theme in C Major
// Bar 1 (C) -> Bar 2 (G) -> Bar 3 (Am) -> Bar 4 (F -> G)
// Bar 5 (C) -> Bar 6 (F) -> Bar 7 (Dm -> G) -> Bar 8 (C turnaround)
const LEAD_MELODY: ReadonlyArray<string | null> = [
  // Bar 1 (C major bounce)
  'E5', null, 'C5', 'E5', 'G5', null, 'E5', null,
  // Bar 2 (G major playful hop)
  'D5', null, 'B4', 'D5', 'G5', 'F5', 'D5', null,
  // Bar 3 (A minor bright climb)
  'C5', null, 'A4', 'C5', 'E5', null, 'C5', 'E5',
  // Bar 4 (F -> G lift)
  'F5', 'E5', 'D5', 'C5', 'D5', null, 'G4', null,
  // Bar 5 (C major sunny peak)
  'E5', null, 'G5', 'A5', 'G5', 'E5', 'C5', null,
  // Bar 6 (F major cheerful skip)
  'F5', null, 'A5', 'F5', 'C5', null, 'A4', 'C5',
  // Bar 7 (Dm -> G7 tension)
  'D5', 'E5', 'F5', 'D5', 'G5', null, 'F5', 'D5',
  // Bar 8 (C major home cadence + upbeat pickup)
  'C5', null, 'E5', 'G5', 'C5', null, 'G4', null,
];

// Soft harmony / arpeggio counter-voice (64 steps)
const HARMONY_LINE: ReadonlyArray<string | null> = [
  'C4', 'G4', 'E4', 'G4', 'C4', 'G4', 'E4', 'G4',
  'B3', 'G4', 'D4', 'G4', 'B3', 'G4', 'D4', 'G4',
  'A3', 'E4', 'C4', 'E4', 'A3', 'E4', 'C4', 'E4',
  'F3', 'C4', 'A4', 'C4', 'G3', 'D4', 'B4', 'D4',
  'C4', 'G4', 'E4', 'G4', 'C4', 'G4', 'E4', 'G4',
  'F3', 'C4', 'A4', 'C4', 'F3', 'C4', 'A4', 'C4',
  'D4', 'A4', 'F4', 'A4', 'G3', 'D4', 'B4', 'F4',
  'C4', 'G4', 'E4', 'G4', 'C4', null, 'G3', null,
];

// Bouncy oom-pah triangle bassline (64 steps)
const BASS_LINE: ReadonlyArray<string | null> = [
  'C3', null, 'G3', null, 'C3', null, 'G3', null,
  'G3', null, 'D3', null, 'G3', null, 'B3', null,
  'A3', null, 'E3', null, 'A3', null, 'E3', null,
  'F3', null, 'C3', null, 'G3', null, 'D3', null,
  'C3', null, 'G3', null, 'C3', null, 'E3', null,
  'F3', null, 'C3', null, 'F3', null, 'A3', null,
  'D3', null, 'A3', null, 'G3', null, 'B3', null,
  'C3', null, 'G3', null, 'C3', null, 'G3', null,
];

const NORMAL_BPM = 136;
const HURRY_BPM = 158;
const SCHEDULER_INTERVAL_MS = 30;
const LOOKAHEAD_SEC = 0.12;

export class RetroBgm {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private timerId: ReturnType<typeof setInterval> | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;

  private playing = false;
  private muted = false;
  private ducked = false;
  private hurryUp = false;
  private softMode = false;
  private readonly baseGainLevel: number;

  constructor(baseGainLevel = 0.08) {
    this.baseGainLevel = baseGainLevel;
  }

  isMuted(): boolean {
    return this.muted;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  isDucked(): boolean {
    return this.ducked;
  }

  isHurryUp(): boolean {
    return this.hurryUp;
  }

  getTempoBpm(): number {
    return this.hurryUp ? HURRY_BPM : NORMAL_BPM;
  }

  getTargetGain(): number {
    if (this.muted || !this.playing) return 0;
    let level = this.baseGainLevel;
    if (this.softMode) level *= 0.6;
    if (this.ducked) level *= 0.24;
    return level;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGainSmooth(0.06);
    if (muted) {
      this.stopScheduler();
    } else if (this.playing) {
      const ctx = this.ensureContext();
      if (ctx) {
        this.startScheduler(ctx);
      }
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setDucked(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    this.applyGainSmooth(ducked ? 0.07 : 0.16);
  }

  setHurryUp(hurry: boolean): void {
    this.hurryUp = hurry;
  }

  setSoftMode(soft: boolean): void {
    if (this.softMode === soft) return;
    this.softMode = soft;
    this.applyGainSmooth(0.15);
  }

  start(resetLoop = false): void {
    this.playing = true;
    if (resetLoop) {
      this.stepIndex = 0;
    }
    if (this.muted) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.applyGainSmooth(0.12);
    this.startScheduler(ctx);
  }

  stop(): void {
    this.playing = false;
    this.hurryUp = false;
    this.stopScheduler();
    this.applyGainSmooth(0.08);
  }

  dispose(): void {
    this.playing = false;
    this.stopScheduler();
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.masterGain = null;
    this.toneFilter = null;
    this.noiseBuffer = null;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0;

        // Warm low-pass filter keeps square waves bright & cheerful without ear fatigue
        this.toneFilter = this.ctx.createBiquadFilter();
        this.toneFilter.type = 'lowpass';
        this.toneFilter.frequency.value = 2600;
        this.toneFilter.Q.value = 0.7;

        this.toneFilter.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private applyGainSmooth(timeConstantSec: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.getTargetGain();
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, timeConstantSec);
  }

  private startScheduler(ctx: AudioContext): void {
    if (this.timerId !== null) return;
    this.nextStepTime = ctx.currentTime + 0.04;
    this.timerId = setInterval(() => {
      this.scheduleAhead();
    }, SCHEDULER_INTERVAL_MS);
  }

  private stopScheduler(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private scheduleAhead(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing || this.muted) return;
    if (ctx.state === 'suspended') return;

    // Prevent catch-up note bursts after tab switches
    if (this.nextStepTime < ctx.currentTime - 0.25) {
      this.nextStepTime = ctx.currentTime + 0.03;
    }

    const eighthSec = 60 / this.getTempoBpm() / 2;

    while (this.nextStepTime < ctx.currentTime + LOOKAHEAD_SEC) {
      this.scheduleStep(ctx, this.stepIndex, this.nextStepTime, eighthSec);
      this.stepIndex = (this.stepIndex + 1) % LEAD_MELODY.length;
      this.nextStepTime += eighthSec;
    }
  }

  private scheduleStep(
    ctx: AudioContext,
    step: number,
    time: number,
    stepDurationSec: number,
  ): void {
    if (!this.toneFilter) return;

    const lead = LEAD_MELODY[step];
    if (lead && NOTE_HZ[lead]) {
      this.playVoice(ctx, NOTE_HZ[lead], time, stepDurationSec * 0.72, 'square', 0.48);
    }

    const harmony = HARMONY_LINE[step];
    if (harmony && NOTE_HZ[harmony]) {
      this.playVoice(
        ctx,
        NOTE_HZ[harmony],
        time,
        stepDurationSec * 0.6,
        'triangle',
        0.34,
      );
    }

    const bass = BASS_LINE[step];
    if (bass && NOTE_HZ[bass]) {
      this.playVoice(ctx, NOTE_HZ[bass], time, stepDurationSec * 0.85, 'triangle', 0.72);
    }

    // Light playful arcade rhythm: soft kick on beats 1 & 3, crisp tick on offbeats
    const beatPos = step % 8;
    if (beatPos === 0 || beatPos === 4) {
      this.playKick(ctx, time);
    } else if (beatPos === 2 || beatPos === 6) {
      this.playHat(ctx, time, 0.22);
    } else if (beatPos === 7) {
      this.playHat(ctx, time, 0.12);
    }
  }

  private playVoice(
    ctx: AudioContext,
    hz: number,
    startTime: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
  ): void {
    if (!this.toneFilter) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      startTime + Math.max(0.04, durationSec),
    );

    osc.connect(gain);
    gain.connect(this.toneFilter);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  private playKick(ctx: AudioContext, startTime: number): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, startTime);
    osc.frequency.exponentialRampToValueAtTime(48, startTime + 0.075);

    gain.gain.setValueAtTime(0.45, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.085);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + 0.09);
  }

  private playHat(ctx: AudioContext, startTime: number, volume: number): void {
    if (!this.masterGain) return;
    if (!this.noiseBuffer) {
      const length = Math.max(1, Math.floor(ctx.sampleRate * 0.035));
      this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5500;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.032);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    src.start(startTime);
    src.stop(startTime + 0.036);
  }
}
