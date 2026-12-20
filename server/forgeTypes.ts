export const FIGHTER_HEADGEARS = [
  'cap',
  'horns',
  'crown',
  'hood',
  'visor',
  'wizard_hat',
  'samurai',
  'mohawk',
] as const;

export type FighterHeadgear = (typeof FIGHTER_HEADGEARS)[number];

export const FIGHTER_ACCESSORIES = [
  'none',
  'scarf',
  'cape',
  'wings',
  'jetpack',
  'halo',
] as const;

export type FighterAccessory = (typeof FIGHTER_ACCESSORIES)[number];

export const GEMINI_TTS_VOICES = ['Puck', 'Fenrir', 'Charon', 'Kore'] as const;

export type GeminiTtsVoice = (typeof GEMINI_TTS_VOICES)[number];

export type ForgeStrategy = 'aggressive' | 'defensive' | 'balanced';
export type ForgePreferredAction =
  | 'attack'
  | 'dodge'
  | 'shield'
  | 'retreat'
  | 'approach';

export interface FighterVisualPalette {
  primary: string;
  highlight: string;
  shadow: string;
  skin: string;
  eyes: string;
  accent: string;
  boots: string;
  projectileCore: string;
  projectileGlow: string;
  shieldColor: string;
}

export interface FighterProfile {
  name: string;
  title: string;
  description: string;
  headgear: FighterHeadgear;
  accessory: FighterAccessory;
  palette: FighterVisualPalette;
}

export interface RivalStrategyDirective {
  strategy: ForgeStrategy;
  preferredAction: ForgePreferredAction;
  aggression: number;
}

export interface RivalFighterProfile extends FighterProfile {
  persona: string;
  voice: GeminiTtsVoice;
  strategyProfile: RivalStrategyDirective;
}

export interface ForgeRequestInput {
  playerName: string;
  playerDescription: string;
  rivalName: string;
  rivalDescription: string;
}

export interface ForgeApiResponse {
  player: FighterProfile;
  rival: RivalFighterProfile;
  source: 'default' | 'gemini-live' | 'local-fallback';
  model?: string;
  latencyMs: number;
  fallbackReason?: string;
}

export const DEFAULT_PLAYER_PROFILE: FighterProfile = {
  name: 'BOLT',
  title: 'Overworld Striker',
  description: 'Nimble cyan arcade brawler with a white headband and red scarf.',
  headgear: 'cap',
  accessory: 'scarf',
  palette: {
    primary: '#1ca8f5',
    highlight: '#6be6ff',
    shadow: '#0f5c99',
    skin: '#ffd0a6',
    eyes: '#141824',
    accent: '#ff4f4f',
    boots: '#2b3a67',
    projectileCore: '#1ca8f5',
    projectileGlow: '#6be6ff',
    shieldColor: '#5ce1ff',
  },
};

export const DEFAULT_RIVAL_PROFILE: RivalFighterProfile = {
  name: 'VEX',
  title: 'Arrogant Arcade Nemesis',
  description: 'Crimson horned arena rival with glowing gold eyes and a flame cloak.',
  headgear: 'horns',
  accessory: 'cape',
  palette: {
    primary: '#e63939',
    highlight: '#ff7a59',
    shadow: '#8a1924',
    skin: '#352a45',
    eyes: '#ffd83d',
    accent: '#ff922b',
    boots: '#241c33',
    projectileCore: '#ff5538',
    projectileGlow: '#ffb020',
    shieldColor: '#ffb020',
  },
  persona:
    'Arrogant, darkly hilarious, razor-tongued arcade nemesis who roasts every mechanical mistake with dry esports wit.',
  voice: 'Puck',
  strategyProfile: {
    strategy: 'balanced',
    preferredAction: 'attack',
    aggression: 0.5,
  },
};
