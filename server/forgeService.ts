import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_PLAYER_PROFILE,
  DEFAULT_RIVAL_PROFILE,
  FIGHTER_ACCESSORIES,
  FIGHTER_HEADGEARS,
  GEMINI_TTS_VOICES,
  type FighterAccessory,
  type FighterHeadgear,
  type FighterProfile,
  type FighterVisualPalette,
  type ForgeApiResponse,
  type ForgePreferredAction,
  type ForgeRequestInput,
  type ForgeStrategy,
  type GeminiTtsVoice,
  type RivalFighterProfile,
} from './forgeTypes.js';
import type { GenAiInteractionsClient } from './geminiBanterService.js';

const HEADGEAR_SET = new Set<string>(FIGHTER_HEADGEARS);
const ACCESSORY_SET = new Set<string>(FIGHTER_ACCESSORIES);
const VOICE_SET = new Set<string>(GEMINI_TTS_VOICES);
const STRATEGY_SET = new Set<string>(['aggressive', 'defensive', 'balanced']);
const ACTION_SET = new Set<string>([
  'attack',
  'dodge',
  'shield',
  'retreat',
  'approach',
]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const DEFAULT_FORGE_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_FORGE_TIMEOUT_MS = 5_500;

function isUsableApiKey(key: string | undefined): key is string {
  if (!key) return false;
  const trimmed = key.trim();
  if (!trimmed) return false;
  const lowered = trimmed.toLowerCase();
  return (
    lowered !== 'your_gemini_api_key_here' &&
    !lowered.startsWith('your_') &&
    lowered !== 'changeme'
  );
}

export function sanitizeFighterName(raw: unknown, maxLen = 16): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[^a-zA-Z0-9 ._-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeDescription(raw: unknown, maxLen = 160): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function validateForgeRequest(
  body: unknown,
): { ok: true; data: ForgeRequestInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const rec = body as Record<string, unknown>;
  return {
    ok: true,
    data: {
      playerName: sanitizeFighterName(rec.playerName, 16),
      playerDescription: sanitizeDescription(rec.playerDescription, 160),
      rivalName: sanitizeFighterName(rec.rivalName, 16),
      rivalDescription: sanitizeDescription(rec.rivalDescription, 160),
    },
  };
}

function pickHex(value: unknown, fallback: string): string {
  if (typeof value === 'string' && HEX_COLOR_RE.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function normalizePalette(
  raw: unknown,
  fallback: FighterVisualPalette,
): FighterVisualPalette {
  const rec = asRecord(raw);
  if (!rec) return { ...fallback };
  return {
    primary: pickHex(rec.primary, fallback.primary),
    highlight: pickHex(rec.highlight, fallback.highlight),
    shadow: pickHex(rec.shadow, fallback.shadow),
    skin: pickHex(rec.skin, fallback.skin),
    eyes: pickHex(rec.eyes, fallback.eyes),
    accent: pickHex(rec.accent, fallback.accent),
    boots: pickHex(rec.boots, fallback.boots),
    projectileCore: pickHex(rec.projectileCore, fallback.projectileCore),
    projectileGlow: pickHex(rec.projectileGlow, fallback.projectileGlow),
    shieldColor: pickHex(rec.shieldColor, fallback.shieldColor),
  };
}

function clampAggression(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0.25, Math.min(0.85, Math.round(value * 100) / 100));
}

function normalizePlayerProfile(
  raw: unknown,
  explicitName: string,
  userDescription: string,
): FighterProfile {
  const rec = asRecord(raw);
  const base = DEFAULT_PLAYER_PROFILE;
  const generatedName = sanitizeFighterName(rec?.name, 16);
  const name = explicitName || generatedName || base.name;
  const title = sanitizeDescription(rec?.title, 36) || base.title;
  const headgear: FighterHeadgear =
    typeof rec?.headgear === 'string' && HEADGEAR_SET.has(rec.headgear)
      ? (rec.headgear as FighterHeadgear)
      : base.headgear;
  const accessory: FighterAccessory =
    typeof rec?.accessory === 'string' && ACCESSORY_SET.has(rec.accessory)
      ? (rec.accessory as FighterAccessory)
      : base.accessory;
  const palette = normalizePalette(rec?.palette, base.palette);

  return {
    name,
    title,
    description: userDescription || base.description,
    headgear,
    accessory,
    palette,
  };
}

function normalizeRivalProfile(
  raw: unknown,
  explicitName: string,
  userDescription: string,
): RivalFighterProfile {
  const rec = asRecord(raw);
  const base = DEFAULT_RIVAL_PROFILE;
  const generatedName = sanitizeFighterName(rec?.name, 16);
  const name = explicitName || generatedName || base.name;
  const title = sanitizeDescription(rec?.title, 36) || base.title;
  const headgear: FighterHeadgear =
    typeof rec?.headgear === 'string' && HEADGEAR_SET.has(rec.headgear)
      ? (rec.headgear as FighterHeadgear)
      : base.headgear;
  const accessory: FighterAccessory =
    typeof rec?.accessory === 'string' && ACCESSORY_SET.has(rec.accessory)
      ? (rec.accessory as FighterAccessory)
      : base.accessory;
  const palette = normalizePalette(rec?.palette, base.palette);
  const persona = sanitizeDescription(rec?.persona, 180) || base.persona;
  const voice: GeminiTtsVoice =
    typeof rec?.voice === 'string' && VOICE_SET.has(rec.voice)
      ? (rec.voice as GeminiTtsVoice)
      : base.voice;

  const stratRec = asRecord(rec?.strategyProfile);
  const strategy: ForgeStrategy =
    typeof stratRec?.strategy === 'string' && STRATEGY_SET.has(stratRec.strategy)
      ? (stratRec.strategy as ForgeStrategy)
      : base.strategyProfile.strategy;
  const preferredAction: ForgePreferredAction =
    typeof stratRec?.preferredAction === 'string' &&
    ACTION_SET.has(stratRec.preferredAction)
      ? (stratRec.preferredAction as ForgePreferredAction)
      : base.strategyProfile.preferredAction;
  const aggression = clampAggression(
    stratRec?.aggression,
    base.strategyProfile.aggression,
  );

  return {
    name,
    title,
    description: userDescription || base.description,
    headgear,
    accessory,
    palette,
    persona,
    voice,
    strategyProfile: {
      strategy,
      preferredAction,
      aggression,
    },
  };
}

function inferPaletteFromKeywords(
  text: string,
  fallback: FighterVisualPalette,
): FighterVisualPalette {
  const lower = text.toLowerCase();
  if (/(purple|violet|wizard|mage|arcane|shadow|void)/.test(lower)) {
    return {
      ...fallback,
      primary: '#7c3aed',
      highlight: '#c084fc',
      shadow: '#4c1d95',
      accent: '#facc15',
      projectileCore: '#a855f7',
      projectileGlow: '#e9d5ff',
      shieldColor: '#c084fc',
    };
  }
  if (/(green|neon|toxic|cyber|jade|emerald|forest|frog)/.test(lower)) {
    return {
      ...fallback,
      primary: '#16a34a',
      highlight: '#4ade80',
      shadow: '#14532d',
      accent: '#facc15',
      projectileCore: '#22c55e',
      projectileGlow: '#86efac',
      shieldColor: '#4ade80',
    };
  }
  if (/(gold|king|royal|sun|solar|angel|holy|paladin)/.test(lower)) {
    return {
      ...fallback,
      primary: '#eab308',
      highlight: '#fef08a',
      shadow: '#854d0e',
      accent: '#ef4444',
      projectileCore: '#f59e0b',
      projectileGlow: '#fef08a',
      shieldColor: '#fde047',
    };
  }
  if (/(ice|frost|snow|frozen|glacial|winter)/.test(lower)) {
    return {
      ...fallback,
      primary: '#0ea5e9',
      highlight: '#bae6fd',
      shadow: '#0c4a6e',
      accent: '#ffffff',
      projectileCore: '#38bdf8',
      projectileGlow: '#e0f2fe',
      shieldColor: '#7dd3fc',
    };
  }
  if (/(fire|flame|lava|inferno|demon|dragon|crimson|red)/.test(lower)) {
    return {
      ...fallback,
      primary: '#dc2626',
      highlight: '#fb923c',
      shadow: '#7f1d1d',
      accent: '#fde047',
      projectileCore: '#f97316',
      projectileGlow: '#fde047',
      shieldColor: '#fb923c',
    };
  }
  if (/(black|dark|stealth|ninja|phantom|obsidian)/.test(lower)) {
    return {
      ...fallback,
      primary: '#334155',
      highlight: '#64748b',
      shadow: '#0f172a',
      accent: '#22d3ee',
      eyes: '#22d3ee',
      projectileCore: '#06b6d4',
      projectileGlow: '#a5f3fc',
      shieldColor: '#22d3ee',
    };
  }
  return { ...fallback };
}

function inferHeadgear(text: string, fallback: FighterHeadgear): FighterHeadgear {
  const lower = text.toLowerCase();
  if (/(wizard|mage|witch|sorcerer)/.test(lower)) return 'wizard_hat';
  if (/(king|queen|royal|crown|prince|emperor)/.test(lower)) return 'crown';
  if (/(ninja|assassin|rogue|hood|shadow)/.test(lower)) return 'hood';
  if (/(samurai|shogun|ronin|katana)/.test(lower)) return 'samurai';
  if (/(cyber|robot|mech|visor|sci-fi|tron|laser)/.test(lower)) return 'visor';
  if (/(punk|mohawk|brawler|rebel)/.test(lower)) return 'mohawk';
  if (/(demon|devil|dragon|horn|oni|boss)/.test(lower)) return 'horns';
  if (/(cap|plumber|hero|skater)/.test(lower)) return 'cap';
  return fallback;
}

function inferAccessory(
  text: string,
  fallback: FighterAccessory,
): FighterAccessory {
  const lower = text.toLowerCase();
  if (/(wing|angel|dragon|fairy|bird|phoenix)/.test(lower)) return 'wings';
  if (/(halo|holy|saint|celestial)/.test(lower)) return 'halo';
  if (/(jetpack|robot|mech|cyber|astronaut|space)/.test(lower)) return 'jetpack';
  if (/(cape|cloak|king|wizard|pirate|vampire|knight)/.test(lower)) return 'cape';
  if (/(scarf|ninja|speed|wind)/.test(lower)) return 'scarf';
  return fallback;
}

export function buildLocalForgedFighters(input: ForgeRequestInput): {
  player: FighterProfile;
  rival: RivalFighterProfile;
} {
  const player: FighterProfile = input.playerDescription
    ? {
        name: input.playerName || DEFAULT_PLAYER_PROFILE.name,
        title: input.playerDescription.slice(0, 32),
        description: input.playerDescription,
        headgear: inferHeadgear(
          input.playerDescription,
          DEFAULT_PLAYER_PROFILE.headgear,
        ),
        accessory: inferAccessory(
          input.playerDescription,
          DEFAULT_PLAYER_PROFILE.accessory,
        ),
        palette: inferPaletteFromKeywords(
          input.playerDescription,
          DEFAULT_PLAYER_PROFILE.palette,
        ),
      }
    : {
        ...DEFAULT_PLAYER_PROFILE,
        name: input.playerName || DEFAULT_PLAYER_PROFILE.name,
        palette: { ...DEFAULT_PLAYER_PROFILE.palette },
      };

  const rivalLower = input.rivalDescription.toLowerCase();
  const rivalStrategy: ForgeStrategy = /(aggressive|rush|berserk|fierce|hyper|fast|relentless)/.test(
    rivalLower,
  )
    ? 'aggressive'
    : /(defensive|tank|shield|patient|cautious|turtle|calculated)/.test(
          rivalLower,
        )
      ? 'defensive'
      : 'balanced';
  const rivalAction: ForgePreferredAction =
    rivalStrategy === 'aggressive'
      ? 'attack'
      : rivalStrategy === 'defensive'
        ? 'shield'
        : /(agile|dodge|ninja|quick|nimble)/.test(rivalLower)
          ? 'dodge'
          : 'attack';
  const rivalAggression =
    rivalStrategy === 'aggressive'
      ? 0.78
      : rivalStrategy === 'defensive'
        ? 0.34
        : 0.52;
  const rivalVoice: GeminiTtsVoice = /(dark|deep|demon|knight|samurai|villain|boss)/.test(
    rivalLower,
  )
    ? 'Charon'
    : /(fierce|wild|berserk|dragon|punk|pirate)/.test(rivalLower)
      ? 'Fenrir'
      : /(queen|sorceress|angel|ice|royal|cool)/.test(rivalLower)
        ? 'Kore'
        : 'Puck';

  const rival: RivalFighterProfile = input.rivalDescription
    ? {
        name: input.rivalName || DEFAULT_RIVAL_PROFILE.name,
        title: input.rivalDescription.slice(0, 32),
        description: input.rivalDescription,
        headgear: inferHeadgear(
          input.rivalDescription,
          DEFAULT_RIVAL_PROFILE.headgear,
        ),
        accessory: inferAccessory(
          input.rivalDescription,
          DEFAULT_RIVAL_PROFILE.accessory,
        ),
        palette: inferPaletteFromKeywords(
          input.rivalDescription,
          DEFAULT_RIVAL_PROFILE.palette,
        ),
        persona: `In-character arena rival embodying: ${input.rivalDescription}. Sharp, witty, competitive trash-talk.`,
        voice: rivalVoice,
        strategyProfile: {
          strategy: rivalStrategy,
          preferredAction: rivalAction,
          aggression: rivalAggression,
        },
      }
    : {
        ...DEFAULT_RIVAL_PROFILE,
        name: input.rivalName || DEFAULT_RIVAL_PROFILE.name,
        palette: { ...DEFAULT_RIVAL_PROFILE.palette },
        strategyProfile: { ...DEFAULT_RIVAL_PROFILE.strategyProfile },
      };

  return { player, rival };
}

const PALETTE_SCHEMA = {
  type: 'object',
  properties: {
    primary: { type: 'string', description: 'Hex color #rrggbb for main outfit/armor.' },
    highlight: { type: 'string', description: 'Brighter hex color #rrggbb for top highlights.' },
    shadow: { type: 'string', description: 'Darker hex color #rrggbb for shading.' },
    skin: { type: 'string', description: 'Hex color #rrggbb for face/mask base.' },
    eyes: { type: 'string', description: 'High-contrast hex color #rrggbb for eyes/visor glow.' },
    accent: { type: 'string', description: 'Vibrant accent hex color #rrggbb for scarf/cape/emblem.' },
    boots: { type: 'string', description: 'Hex color #rrggbb for pants/boots.' },
    projectileCore: { type: 'string', description: 'Hex color #rrggbb for projectile core.' },
    projectileGlow: { type: 'string', description: 'Bright hex color #rrggbb for projectile outer glow.' },
    shieldColor: { type: 'string', description: 'Hex color #rrggbb for energy shield bubble.' },
  },
  required: [
    'primary',
    'highlight',
    'shadow',
    'skin',
    'eyes',
    'accent',
    'boots',
    'projectileCore',
    'projectileGlow',
    'shieldColor',
  ],
  additionalProperties: false,
} as const;

const FORGE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    player: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short punchy arcade name (max 14 chars).' },
        title: { type: 'string', description: 'Short 2-4 word epithet.' },
        headgear: { type: 'string', enum: [...FIGHTER_HEADGEARS] },
        accessory: { type: 'string', enum: [...FIGHTER_ACCESSORIES] },
        palette: PALETTE_SCHEMA,
      },
      required: ['name', 'title', 'headgear', 'accessory', 'palette'],
      additionalProperties: false,
    },
    rival: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short punchy arcade rival name (max 14 chars).' },
        title: { type: 'string', description: 'Short 2-4 word rival epithet.' },
        headgear: { type: 'string', enum: [...FIGHTER_HEADGEARS] },
        accessory: { type: 'string', enum: [...FIGHTER_ACCESSORIES] },
        palette: PALETTE_SCHEMA,
        persona: {
          type: 'string',
          description:
            '1-2 concise sentences describing how this rival trash-talks in character during combat.',
        },
        voice: { type: 'string', enum: [...GEMINI_TTS_VOICES] },
        strategyProfile: {
          type: 'object',
          properties: {
            strategy: { type: 'string', enum: ['aggressive', 'defensive', 'balanced'] },
            preferredAction: {
              type: 'string',
              enum: ['attack', 'dodge', 'shield', 'retreat', 'approach'],
            },
            aggression: {
              type: 'number',
              description: 'Bounded combat aggression from 0.25 (cautious) to 0.85 (relentless).',
            },
          },
          required: ['strategy', 'preferredAction', 'aggression'],
          additionalProperties: false,
        },
      },
      required: [
        'name',
        'title',
        'headgear',
        'accessory',
        'palette',
        'persona',
        'voice',
        'strategyProfile',
      ],
      additionalProperties: false,
    },
  },
  required: ['player', 'rival'],
  additionalProperties: false,
} as const;

const FORGE_SYSTEM_INSTRUCTION = `You are the 16-bit Arcade Fighter Forge for Motionbound: Rivals.
Turn the player's optional character descriptions into vivid, high-contrast 16-bit pixel-art fighter configs (original characters only — never copy copyrighted names).

Rules:
- Use bold, distinct, readable #rrggbb hex colors that pop cleanly against a bright sky-blue arena (#7c98ff).
- Make Player and Rival color palettes clearly contrast each other so they are unmistakable mid-fight.
- If the user provided an explicit name, preserve it verbatim. If blank, invent a punchy 1-2 word arcade name (max 12 chars).
- For the Rival's voice:
  - "Puck": snarky, playful, cocky trickster
  - "Fenrir": wild, fierce, high-energy brawler/pirate/beast
  - "Charon": deep, cold, menacing dark lord/samurai/mech
  - "Kore": sharp, regal, composed strategist/sorceress
- Set Rival's strategyProfile fairly (aggression between 0.25 and 0.85) matching their described combat vibe.
- Keep persona competitive, witty, and gameplay-focused (zero slurs or profanity).`;

function stripFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('forge_timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export interface GeminiForgeServiceConfig {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  clientOverride?: GenAiInteractionsClient | null;
}

export class GeminiForgeService {
  private readonly client: GenAiInteractionsClient | null;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(config: GeminiForgeServiceConfig = {}) {
    this.model = config.model?.trim() || DEFAULT_FORGE_MODEL;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_FORGE_TIMEOUT_MS;
    if (config.clientOverride !== undefined) {
      this.client = config.clientOverride;
    } else if (isUsableApiKey(config.apiKey)) {
      this.client = new GoogleGenAI({
        apiKey: config.apiKey.trim(),
        apiVersion: 'v1beta',
        httpOptions: { apiVersion: 'v1beta' },
      }) as unknown as GenAiInteractionsClient;
    } else {
      this.client = null;
    }
  }

  async forgeFighters(input: ForgeRequestInput): Promise<ForgeApiResponse> {
    const startedAt = Date.now();
    const hasPlayerDesc = input.playerDescription.length > 0;
    const hasRivalDesc = input.rivalDescription.length > 0;

    // Fast path: neither character described — instant defaults (still honoring custom names!)
    if (!hasPlayerDesc && !hasRivalDesc) {
      const defaults = buildLocalForgedFighters(input);
      return {
        player: defaults.player,
        rival: defaults.rival,
        source: 'default',
        latencyMs: Date.now() - startedAt,
      };
    }

    if (!this.client) {
      const fallback = buildLocalForgedFighters(input);
      return {
        player: fallback.player,
        rival: fallback.rival,
        source: 'local-fallback',
        model: this.model,
        latencyMs: Date.now() - startedAt,
        fallbackReason: 'missing_api_key',
      };
    }

    const promptLines = [
      `PLAYER: name="${input.playerName || '(invent if described, else BOLT)'}", description="${input.playerDescription || '(DEFAULT — keep BOLT cyan cap + red scarf)'}"`,
      `RIVAL: name="${input.rivalName || '(invent if described, else VEX)'}", description="${input.rivalDescription || '(DEFAULT — keep VEX crimson horns + flame cape)'}"`,
    ];

    try {
      const interaction = await withTimeout(
        this.client.interactions.create({
          model: this.model,
          system_instruction: FORGE_SYSTEM_INSTRUCTION,
          input: promptLines.join('\n'),
          store: false,
          generation_config: {
            thinking_level: 'minimal',
            max_output_tokens: 650,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: FORGE_JSON_SCHEMA,
          },
        }),
        this.timeoutMs,
      );

      const rawText = interaction.output_text;
      if (!rawText || !rawText.trim()) {
        throw new Error('empty_forge_output');
      }
      const parsed = asRecord(JSON.parse(stripFences(rawText)));
      if (!parsed) {
        throw new Error('invalid_forge_json');
      }

      const player = hasPlayerDesc
        ? normalizePlayerProfile(
            parsed.player,
            input.playerName,
            input.playerDescription,
          )
        : {
            ...DEFAULT_PLAYER_PROFILE,
            name: input.playerName || DEFAULT_PLAYER_PROFILE.name,
            palette: { ...DEFAULT_PLAYER_PROFILE.palette },
          };

      const rival = hasRivalDesc
        ? normalizeRivalProfile(
            parsed.rival,
            input.rivalName,
            input.rivalDescription,
          )
        : {
            ...DEFAULT_RIVAL_PROFILE,
            name: input.rivalName || DEFAULT_RIVAL_PROFILE.name,
            palette: { ...DEFAULT_RIVAL_PROFILE.palette },
            strategyProfile: { ...DEFAULT_RIVAL_PROFILE.strategyProfile },
          };

      return {
        player,
        rival,
        source: 'gemini-live',
        model: this.model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      const reason =
        err instanceof Error && err.message === 'forge_timeout'
          ? 'timeout'
          : 'gemini_forge_error';
      console.warn(
        `[forge] Falling back to local fighter composer (${reason}):`,
        err instanceof Error ? err.message : String(err),
      );
      const fallback = buildLocalForgedFighters(input);
      return {
        player: fallback.player,
        rival: fallback.rival,
        source: 'local-fallback',
        model: this.model,
        latencyMs: Date.now() - startedAt,
        fallbackReason: reason,
      };
    }
  }
}
