/**
 * Zero-dependency Web Audio 8-bit chiptune SFX synthesizer.
 * Produces crisp retro square/triangle/noise game effects without external audio files
 * and keeps volume balanced so Gemini's spoken rival voice remains clear.
 */
export class RetroSfx {
  private ctx: AudioContext | null = null;
  private muted = false;
  private readonly masterGainLevel: number;

  constructor(masterGainLevel = 0.14) {
    this.masterGainLevel = masterGainLevel;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  }

  playJump(): void {
    this.playToneSweep({
      type: 'square',
      startHz: 240,
      endHz: 620,
      durationSec: 0.13,
      gain: 0.9,
    });
  }

  playPlayerShoot(): void {
    this.playToneSweep({
      type: 'square',
      startHz: 840,
      endHz: 240,
      durationSec: 0.09,
      gain: 0.75,
    });
  }

  playEnemyShoot(): void {
    this.playToneSweep({
      type: 'sawtooth',
      startHz: 460,
      endHz: 150,
      durationSec: 0.1,
      gain: 0.55,
    });
  }

  playHit(): void {
    this.playToneSweep({
      type: 'square',
      startHz: 210,
      endHz: 70,
      durationSec: 0.14,
      gain: 1.0,
    });
    this.playNoiseBurst(0.08, 0.7);
  }

  playBlock(): void {
    this.playNoteSequence(
      [
        { hz: 880, durationSec: 0.05 },
        { hz: 1320, durationSec: 0.07 },
      ],
      'triangle',
      0.9,
    );
  }

  playShieldBreak(): void {
    this.playNoteSequence(
      [
        { hz: 920, durationSec: 0.05 },
        { hz: 620, durationSec: 0.05 },
        { hz: 390, durationSec: 0.07 },
        { hz: 210, durationSec: 0.12 },
      ],
      'square',
      0.95,
    );
    this.playNoiseBurst(0.18, 0.85);
  }

  playNoAmmo(): void {
    this.playToneSweep({
      type: 'triangle',
      startHz: 170,
      endHz: 120,
      durationSec: 0.06,
      gain: 0.65,
    });
  }

  playCoverImpact(): void {
    this.playToneSweep({
      type: 'triangle',
      startHz: 260,
      endHz: 110,
      durationSec: 0.055,
      gain: 0.45,
    });
  }

  playStart(): void {
    this.playNoteSequence(
      [
        { hz: 523.25, durationSec: 0.07 },
        { hz: 659.25, durationSec: 0.07 },
        { hz: 783.99, durationSec: 0.07 },
        { hz: 1046.5, durationSec: 0.14 },
      ],
      'square',
      0.85,
    );
  }

  playVictory(): void {
    this.playNoteSequence(
      [
        { hz: 523.25, durationSec: 0.09 },
        { hz: 659.25, durationSec: 0.09 },
        { hz: 783.99, durationSec: 0.09 },
        { hz: 1046.5, durationSec: 0.14 },
        { hz: 783.99, durationSec: 0.09 },
        { hz: 1046.5, durationSec: 0.28 },
      ],
      'square',
      0.9,
    );
  }

  playDefeat(): void {
    this.playNoteSequence(
      [
        { hz: 392.0, durationSec: 0.13 },
        { hz: 369.99, durationSec: 0.13 },
        { hz: 349.23, durationSec: 0.13 },
        { hz: 311.13, durationSec: 0.28 },
      ],
      'square',
      0.85,
    );
  }

  playDraw(): void {
    this.playNoteSequence(
      [
        { hz: 440, durationSec: 0.1 },
        { hz: 415.3, durationSec: 0.1 },
        { hz: 392, durationSec: 0.2 },
      ],
      'triangle',
      0.8,
    );
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') {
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
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private playToneSweep(opts: {
    type: OscillatorType;
    startHz: number;
    endHz: number;
    durationSec: number;
    gain: number;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.startHz, now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(30, opts.endHz),
      now + opts.durationSec,
    );

    const peak = this.masterGainLevel * opts.gain;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + opts.durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + opts.durationSec + 0.01);
  }

  private playNoteSequence(
    notes: ReadonlyArray<{ hz: number; durationSec: number }>,
    type: OscillatorType,
    gainScale: number,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    let offset = ctx.currentTime;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(note.hz, offset);

      const peak = this.masterGainLevel * gainScale;
      gain.gain.setValueAtTime(peak, offset);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        offset + Math.max(0.03, note.durationSec),
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(offset);
      osc.stop(offset + note.durationSec + 0.01);
      offset += note.durationSec * 0.92;
    }
  }

  private playNoiseBurst(durationSec: number, gainScale: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(this.masterGainLevel * gainScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + durationSec + 0.01);
  }
}
