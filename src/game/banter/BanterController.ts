import type { FighterProfile, RivalFighterProfile } from '../forge/types';
import type { MatchSnapshot } from '../types';
import { BanterAudioPlayer } from './BanterAudioPlayer';
import { BanterTelemetryTracker } from './BanterTelemetryTracker';
import type {
  BanterConnectionStatus,
  BanterDisplayState,
  BanterEventType,
  BanterResponsePayload,
  BanterRosterContext,
  CombatTelemetryEvent,
  HealthResponsePayload,
} from './types';

export interface BanterControllerOptions {
  onStateChange: (state: BanterDisplayState) => void;
  fetchImpl?: typeof fetch;
  audioPlayer?: BanterAudioPlayer;
  tracker?: BanterTelemetryTracker;
  apiBaseUrl?: string;
  now?: () => number;
}

const DEFAULT_IDLE_LINE =
  'Start a match and I will commentate your every mistake live.';

function formatFallbackNote(reason?: string): string | null {
  switch (reason) {
    case 'missing_api_key':
      return 'Add GEMINI_API_KEY in .env for live AI voice';
    case 'match_cap_reached':
      return 'Per-match AI call budget reached — local banter active';
    case 'rate_limited':
      return 'Rate limit hit — local banter active';
    case 'text_timeout':
      return 'Gemini timed out — local banter active';
    case 'gemini_text_error':
      return 'Gemini request failed — local banter active';
    default:
      return reason ? 'Local fallback active' : null;
  }
}

export class BanterController {
  private readonly onStateChange: (state: BanterDisplayState) => void;
  private readonly fetchImpl: typeof fetch;
  private readonly audioPlayer: BanterAudioPlayer;
  private readonly tracker: BanterTelemetryTracker;
  private readonly apiBaseUrl: string;
  private readonly now: () => number;

  private matchGeneration = 0;
  private inFlightController: AbortController | null = null;
  private recentLines: string[] = [];
  private roster?: BanterRosterContext;
  private disposed = false;

  private state: BanterDisplayState = {
    status: 'checking',
    speaker: 'VEX',
    dialogue: DEFAULT_IDLE_LINE,
    style: '',
    isLoading: false,
    isSpeaking: false,
    isMuted: false,
    lastEvent: null,
    callsUsed: 0,
    maxCallsPerMatch: 15,
    latencyMs: null,
    modelLabel: null,
    detailNote: null,
  };

  constructor(options: BanterControllerOptions) {
    this.onStateChange = options.onStateChange;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.tracker = options.tracker ?? new BanterTelemetryTracker();
    this.apiBaseUrl = (options.apiBaseUrl ?? '').replace(/\/$/, '');
    this.now = options.now ?? (() => Date.now());
    this.audioPlayer =
      options.audioPlayer ??
      new BanterAudioPlayer({
        onSpeakingChange: (speaking) => {
          if (this.disposed) return;
          if (this.state.isSpeaking !== speaking) {
            this.updateState({ isSpeaking: speaking });
          }
        },
      });
  }

  getState(): BanterDisplayState {
    return this.state;
  }

  async checkHealth(): Promise<void> {
    try {
      const response = await this.fetchImpl(`${this.apiBaseUrl}/api/health`, {
        method: 'GET',
      });
      if (!response.ok) {
        this.updateState({
          status: 'offline',
          detailNote: 'Banter server unavailable — combat continues offline',
        });
        return;
      }
      const data = (await response.json()) as HealthResponsePayload;
      if (this.disposed) return;
      this.updateState({
        status: data.aiConfigured ? 'ai-ready' : 'local-fallback',
        maxCallsPerMatch: data.maxCallsPerMatch || 15,
        modelLabel: `${data.banterModel} + ${data.ttsModel}`,
        detailNote: data.aiConfigured
          ? null
          : 'Add GEMINI_API_KEY in .env for live Gemini banter & voice',
      });
    } catch {
      if (this.disposed) return;
      this.updateState({
        status: 'offline',
        detailNote: 'Banter server unreachable — combat continues offline',
      });
    }
  }

  setMuted(muted: boolean): void {
    this.audioPlayer.setMuted(muted);
    this.updateState({ isMuted: muted, isSpeaking: muted ? false : this.state.isSpeaking });
  }

  toggleMute(): void {
    this.setMuted(!this.state.isMuted);
  }

  setRoster(player: FighterProfile, rival: RivalFighterProfile): void {
    this.roster = {
      playerName: player.name,
      playerTitle: player.title,
      playerDescription: player.description,
      rivalName: rival.name,
      rivalTitle: rival.title,
      rivalPersona: rival.persona,
      rivalVoice: rival.voice,
    };
    this.updateState({
      speaker: rival.name.toUpperCase(),
    });
  }

  resetForNewMatch(): void {
    this.matchGeneration += 1;
    this.abortInFlight();
    this.audioPlayer.stop();
    this.tracker.reset();
    this.recentLines = [];

    const preservedStatus: BanterConnectionStatus =
      this.state.status === 'offline'
        ? 'offline'
        : this.state.status === 'local-fallback'
          ? 'local-fallback'
          : this.state.status === 'checking'
            ? 'checking'
            : 'ai-ready';

    this.updateState({
      status: preservedStatus,
      dialogue: DEFAULT_IDLE_LINE,
      style: '',
      isLoading: false,
      isSpeaking: false,
      lastEvent: null,
      callsUsed: 0,
      latencyMs: null,
    });
  }

  handleCombatEvent(event: CombatTelemetryEvent): void {
    if (this.disposed) return;
    if (event.type === 'match_started') {
      this.resetForNewMatch();
      return;
    }
    this.tracker.recordEvent(event);
  }

  handleSnapshot(snapshot: MatchSnapshot): void {
    if (this.disposed || snapshot.phase === 'ready') {
      return;
    }

    const trigger = this.tracker.evaluateTrigger(snapshot, this.now());
    if (!trigger) {
      return;
    }

    if (this.inFlightController) {
      if (trigger === 'match_end') {
        this.abortInFlight();
      } else {
        return;
      }
    }

    this.dispatchBanter(trigger, snapshot);
  }

  dispose(): void {
    this.disposed = true;
    this.matchGeneration += 1;
    this.abortInFlight();
    this.audioPlayer.stop();
  }

  private dispatchBanter(
    event: BanterEventType,
    snapshot: MatchSnapshot,
  ): void {
    const nowMs = this.now();
    this.tracker.markDispatched(event, snapshot, nowMs);

    const generation = this.matchGeneration;
    const controller = new AbortController();
    this.inFlightController = controller;

    const payload = this.tracker.buildPayload(
      event,
      snapshot,
      this.recentLines,
      !this.state.isMuted,
      this.roster,
    );

    this.updateState({ isLoading: true });

    void this.fetchImpl(`${this.apiBaseUrl}/api/banter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = (await response.json()) as BanterResponsePayload;
        if (this.disposed || this.matchGeneration !== generation) {
          return;
        }
        if (this.inFlightController === controller) {
          this.inFlightController = null;
        }

        if (!data || typeof data.dialogue !== 'string' || !data.dialogue.trim()) {
          this.updateState({
            isLoading: false,
            status: 'offline',
            detailNote: 'Invalid server response — combat unaffected',
          });
          return;
        }

        this.recentLines = [...this.recentLines, data.dialogue].slice(-8);

        let nextStatus: BanterConnectionStatus = 'local-fallback';
        if (data.source === 'gemini-live') {
          nextStatus =
            data.audioStatus === 'gemini-tts'
              ? 'gemini-live-voice'
              : 'gemini-live-text';
        }

        const detailNote =
          data.source === 'gemini-live'
            ? data.audioStatus === 'text-only'
              ? 'Live Gemini roast (TTS unavailable — browser voice/subtitles)'
              : null
            : formatFallbackNote(data.fallbackReason);

        this.updateState({
          status: nextStatus,
          dialogue: data.dialogue,
          style: data.style || '',
          isLoading: false,
          lastEvent: data.event,
          callsUsed: data.callsUsed,
          maxCallsPerMatch: data.maxCallsPerMatch || this.state.maxCallsPerMatch,
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : null,
          modelLabel:
            data.model && data.ttsModel
              ? `${data.model} + ${data.ttsModel}`
              : this.state.modelLabel,
          detailNote,
        });

        if (!this.state.isMuted) {
          void this.audioPlayer.play({
            dialogue: data.dialogue,
            audioBase64: data.audioBase64,
            audioMimeType: data.audioMimeType,
          });
        }
      })
      .catch((err: unknown) => {
        if (this.disposed || this.matchGeneration !== generation) {
          return;
        }
        if (this.inFlightController === controller) {
          this.inFlightController = null;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          this.updateState({ isLoading: false });
          return;
        }
        this.updateState({
          isLoading: false,
          status: 'offline',
          detailNote: 'Banter server unreachable — combat continues offline',
        });
      });
  }

  private abortInFlight(): void {
    if (this.inFlightController) {
      this.inFlightController.abort();
      this.inFlightController = null;
    }
  }

  private updateState(patch: Partial<BanterDisplayState>): void {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.state);
  }
}
