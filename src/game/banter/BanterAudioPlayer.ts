export interface BanterAudioCallbacks {
  onSpeakingChange: (speaking: boolean) => void;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const normalizedMime =
    mimeType === 'audio/mp3' ? 'audio/mpeg' : mimeType || 'audio/wav';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: normalizedMime });
}

/**
 * Non-blocking rival voice player.
 * Plays Gemini TTS audio clips with strict single-voice replacement (never overlapping)
 * and falls back cleanly to browser SpeechSynthesis if TTS audio is unavailable.
 */
export class BanterAudioPlayer {
  private readonly callbacks: BanterAudioCallbacks;
  private muted = false;
  private currentAudio: HTMLAudioElement | null = null;
  private currentObjectUrl: string | null = null;
  private playToken = 0;

  constructor(callbacks: BanterAudioCallbacks) {
    this.callbacks = callbacks;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stop();
    }
  }

  stop(): void {
    this.playToken += 1;
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
        this.currentAudio.onended = null;
        this.currentAudio.onerror = null;
      } catch {
        // Ignore media element cleanup errors
      }
      this.currentAudio = null;
    }
    if (this.currentObjectUrl) {
      try {
        URL.revokeObjectURL(this.currentObjectUrl);
      } catch {
        // Ignore URL cleanup errors
      }
      this.currentObjectUrl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech synthesis cancel errors
      }
    }
    this.callbacks.onSpeakingChange(false);
  }

  async play(options: {
    dialogue: string;
    audioBase64?: string;
    audioMimeType?: string;
  }): Promise<void> {
    this.stop();
    if (this.muted) {
      return;
    }

    const token = this.playToken;

    if (options.audioBase64 && typeof Audio !== 'undefined') {
      try {
        const blob = base64ToBlob(
          options.audioBase64,
          options.audioMimeType || 'audio/wav',
        );
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.preload = 'auto';

        this.currentAudio = audio;
        this.currentObjectUrl = url;

        const finish = () => {
          if (this.playToken !== token) return;
          this.cleanupCurrentAudio();
          this.callbacks.onSpeakingChange(false);
        };

        audio.onended = finish;
        audio.onerror = () => {
          if (this.playToken !== token) return;
          this.cleanupCurrentAudio();
          this.speakWithBrowserSynthesis(options.dialogue, token);
        };

        this.callbacks.onSpeakingChange(true);
        await audio.play();
        return;
      } catch {
        if (this.playToken !== token) return;
        this.cleanupCurrentAudio();
        this.callbacks.onSpeakingChange(false);
      }
    }

    this.speakWithBrowserSynthesis(options.dialogue, token);
  }

  private speakWithBrowserSynthesis(text: string, token: number): void {
    if (
      this.muted ||
      this.playToken !== token ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      this.callbacks.onSpeakingChange(false);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.08;
      utterance.pitch = 0.94;
      utterance.onstart = () => {
        if (this.playToken === token) {
          this.callbacks.onSpeakingChange(true);
        }
      };
      utterance.onend = () => {
        if (this.playToken === token) {
          this.callbacks.onSpeakingChange(false);
        }
      };
      utterance.onerror = () => {
        if (this.playToken === token) {
          this.callbacks.onSpeakingChange(false);
        }
      };
      window.speechSynthesis.speak(utterance);
    } catch {
      this.callbacks.onSpeakingChange(false);
    }
  }

  private cleanupCurrentAudio(): void {
    if (this.currentAudio) {
      this.currentAudio.onended = null;
      this.currentAudio.onerror = null;
      this.currentAudio = null;
    }
    if (this.currentObjectUrl) {
      try {
        URL.revokeObjectURL(this.currentObjectUrl);
      } catch {
        // Ignore cleanup errors
      }
      this.currentObjectUrl = null;
    }
  }
}
