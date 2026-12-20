import type { GeminiTtsVoice } from './forgeTypes.js';

export const BANTER_EVENT_TYPES = [
  'match_start',
  'player_miss_streak',
  'player_platform_whiff',
  'player_shield_turtle',
  'player_shield_break',
  'player_out_of_ammo',
  'player_jump_spam',
  'player_took_hits',
  'player_landed_streak',
  'comeback_tension',
  'periodic_check',
  'match_end',
] as const;

export type BanterEventType = (typeof BANTER_EVENT_TYPES)[number];

export type BanterMatchPhase = 'playing' | 'victory' | 'defeat' | 'draw';
export type BanterEndReason = 'ko' | 'timeout_hp' | 'timeout_draw' | null;
export type BanterInputMode = 'gesture' | 'keyboard-mouse';
export type BanterDifficulty = 'easy' | 'normal' | 'hard';

export interface PlayerBanterStats {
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
}

export interface EnemyBanterStats {
  hp: number;
  maxHp: number;
  ammo: number;
  maxAmmo: number;
  shieldEnergy: number;
  shieldLocked: boolean;
  shotsFired: number;
  shotsHit: number;
  shotsBlockedByPlayer: number;
}

export interface BanterRosterContext {
  playerName: string;
  playerTitle?: string;
  playerDescription?: string;
  rivalName: string;
  rivalTitle?: string;
  rivalPersona?: string;
  rivalVoice?: GeminiTtsVoice;
}

export interface BanterTelemetryRequest {
  matchId: string;
  event: BanterEventType;
  phase: BanterMatchPhase;
  endReason: BanterEndReason;
  inputMode: BanterInputMode;
  cpuDifficulty: BanterDifficulty;
  cpuState: string;
  timeRemainingSeconds: number;
  player: PlayerBanterStats;
  enemy: EnemyBanterStats;
  recentLines: string[];
  includeAudio: boolean;
  roster?: BanterRosterContext;
}

export type BanterSource = 'gemini-live' | 'local-fallback';
export type BanterAudioStatus = 'gemini-tts' | 'text-only' | 'muted' | 'fallback';

export interface BanterApiResponse {
  dialogue: string;
  style: string;
  event: BanterEventType;
  source: BanterSource;
  audioStatus: BanterAudioStatus;
  audioBase64?: string;
  audioMimeType?: string;
  model?: string;
  ttsModel?: string;
  latencyMs: number;
  callsUsed: number;
  maxCallsPerMatch: number;
  fallbackReason?: string;
}

export interface HealthApiResponse {
  ok: true;
  aiConfigured: boolean;
  banterModel: string;
  ttsModel: string;
  maxCallsPerMatch: number;
}
