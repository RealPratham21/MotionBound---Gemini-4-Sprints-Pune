import type { CpuDifficulty } from '../ai/types';
import type { GeminiTtsVoice } from '../forge/types';
import type { InputSourceMode, MatchEndReason, MatchPhase } from '../types';

export type BanterEventType =
  | 'match_start'
  | 'player_miss_streak'
  | 'player_platform_whiff'
  | 'player_shield_turtle'
  | 'player_shield_break'
  | 'player_out_of_ammo'
  | 'player_jump_spam'
  | 'player_took_hits'
  | 'player_landed_streak'
  | 'comeback_tension'
  | 'periodic_check'
  | 'match_end';

export type CombatTelemetryEvent =
  | { type: 'match_started' }
  | { type: 'player_jump' }
  | { type: 'player_shot_fired' }
  | { type: 'player_out_of_ammo' }
  | { type: 'player_shot_cover' }
  | { type: 'player_shot_missed' }
  | { type: 'player_shot_hit'; outcome: 'damaged' | 'blocked' }
  | { type: 'player_shield_break' }
  | { type: 'enemy_shot_fired' }
  | { type: 'enemy_shot_hit'; outcome: 'damaged' | 'blocked' };

export interface BanterRosterContext {
  playerName: string;
  playerTitle?: string;
  playerDescription?: string;
  rivalName: string;
  rivalTitle?: string;
  rivalPersona?: string;
  rivalVoice?: GeminiTtsVoice;
}

export interface BanterTelemetryPayload {
  matchId: string;
  event: BanterEventType;
  phase: Exclude<MatchPhase, 'ready'>;
  endReason: MatchEndReason;
  inputMode: InputSourceMode;
  cpuDifficulty: CpuDifficulty;
  cpuState: string;
  timeRemainingSeconds: number;
  player: {
    hp: number;
    maxHp: number;
    ammo: number;
    maxAmmo: number;
    shieldEnergy: number;
    shieldLocked: boolean;
    shotsFired: number;
    shotsHit: number;
    shotsMissed: number;
    shotsIntoCover: number;
    shotsBlockedByEnemy: number;
    missStreak: number;
    hitStreak: number;
    jumps: number;
    shieldBlocks: number;
    shieldBreaks: number;
    tookHitStreak: number;
  };
  enemy: {
    hp: number;
    maxHp: number;
    ammo: number;
    maxAmmo: number;
    shieldEnergy: number;
    shieldLocked: boolean;
    shotsFired: number;
    shotsHit: number;
    shotsBlockedByPlayer: number;
  };
  recentLines: string[];
  includeAudio: boolean;
  roster?: BanterRosterContext;
}

export interface BanterResponsePayload {
  dialogue: string;
  style: string;
  event: BanterEventType;
  source: 'gemini-live' | 'local-fallback';
  audioStatus: 'gemini-tts' | 'text-only' | 'muted' | 'fallback';
  audioBase64?: string;
  audioMimeType?: string;
  model?: string;
  ttsModel?: string;
  latencyMs: number;
  callsUsed: number;
  maxCallsPerMatch: number;
  fallbackReason?: string;
}

export interface HealthResponsePayload {
  ok: true;
  aiConfigured: boolean;
  banterModel: string;
  ttsModel: string;
  maxCallsPerMatch: number;
}

export type BanterConnectionStatus =
  | 'checking'
  | 'ai-ready'
  | 'gemini-live-voice'
  | 'gemini-live-text'
  | 'local-fallback'
  | 'offline';

export interface BanterDisplayState {
  status: BanterConnectionStatus;
  speaker: string;
  dialogue: string;
  style: string;
  isLoading: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  lastEvent: BanterEventType | null;
  callsUsed: number;
  maxCallsPerMatch: number;
  latencyMs: number | null;
  modelLabel: string | null;
  detailNote: string | null;
}
