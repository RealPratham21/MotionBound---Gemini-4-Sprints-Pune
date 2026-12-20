import {
  GEMINI_TTS_VOICES,
  type GeminiTtsVoice,
} from './forgeTypes.js';
import {
  sanitizeDescription,
  sanitizeFighterName,
} from './forgeService.js';
import {
  BANTER_EVENT_TYPES,
  type BanterDifficulty,
  type BanterEndReason,
  type BanterEventType,
  type BanterInputMode,
  type BanterMatchPhase,
  type BanterRosterContext,
  type BanterTelemetryRequest,
} from './types.js';

const VOICE_SET = new Set<string>(GEMINI_TTS_VOICES);

const EVENT_SET = new Set<string>(BANTER_EVENT_TYPES);
const PHASE_SET = new Set<string>(['playing', 'victory', 'defeat', 'draw']);
const END_REASON_SET = new Set<string>(['ko', 'timeout_hp', 'timeout_draw']);
const INPUT_MODE_SET = new Set<string>(['gesture', 'keyboard-mouse']);
const DIFFICULTY_SET = new Set<string>(['easy', 'normal', 'hard']);

const BANNED_CLICHE_SUBSTRINGS = [
  'wall is your',
  'is that all you got',
  'better luck next time',
  'nice try',
  'just warming up',
  'let the games begin',
  'bring it on',
];

const SAFE_VOCAL_TAG_PATTERN =
  /<(?:laugh|sigh|cough|breath|short pause)>/gi;
const ANY_ANGLE_TAG_PATTERN = /<[^>]+>/g;

export interface ParsedBanterOutput {
  dialogue: string;
  spokenText: string;
  style: string;
}

function clampInt(value: unknown, min: number, max: number, fallback = min): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

export function validateBanterRequest(
  body: unknown,
): { ok: true; data: BanterTelemetryRequest } | { ok: false; error: string } {
  const root = asRecord(body);
  if (!root) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const rawMatchId = typeof root.matchId === 'string' ? root.matchId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(rawMatchId)) {
    return { ok: false, error: 'Invalid or missing matchId.' };
  }

  const rawEvent = typeof root.event === 'string' ? root.event : '';
  if (!EVENT_SET.has(rawEvent)) {
    return { ok: false, error: 'Invalid banter event type.' };
  }

  const rawPhase = typeof root.phase === 'string' ? root.phase : 'playing';
  if (!PHASE_SET.has(rawPhase)) {
    return { ok: false, error: 'Invalid match phase.' };
  }

  let endReason: BanterEndReason = null;
  if (typeof root.endReason === 'string' && END_REASON_SET.has(root.endReason)) {
    endReason = root.endReason as BanterEndReason;
  }

  const inputMode: BanterInputMode =
    typeof root.inputMode === 'string' && INPUT_MODE_SET.has(root.inputMode)
      ? (root.inputMode as BanterInputMode)
      : 'keyboard-mouse';

  const cpuDifficulty: BanterDifficulty =
    typeof root.cpuDifficulty === 'string' && DIFFICULTY_SET.has(root.cpuDifficulty)
      ? (root.cpuDifficulty as BanterDifficulty)
      : 'normal';

  const cpuState =
    typeof root.cpuState === 'string'
      ? root.cpuState.trim().slice(0, 24) || 'approach'
      : 'approach';

  const playerRaw = asRecord(root.player);
  const enemyRaw = asRecord(root.enemy);
  if (!playerRaw || !enemyRaw) {
    return { ok: false, error: 'Missing player or enemy telemetry.' };
  }

  const recentLines: string[] = [];
  if (Array.isArray(root.recentLines)) {
    for (const item of root.recentLines.slice(-8)) {
      if (typeof item === 'string') {
        const cleaned = item.replace(/\s+/g, ' ').trim().slice(0, 140);
        if (cleaned) {
          recentLines.push(cleaned);
        }
      }
    }
  }

  let roster: BanterRosterContext | undefined;
  const rosterRaw = asRecord(root.roster);
  if (rosterRaw) {
    const playerName = sanitizeFighterName(rosterRaw.playerName, 16) || 'BOLT';
    const rivalName = sanitizeFighterName(rosterRaw.rivalName, 16) || 'VEX';
    const playerTitle = sanitizeDescription(rosterRaw.playerTitle, 40);
    const playerDescription = sanitizeDescription(rosterRaw.playerDescription, 160);
    const rivalTitle = sanitizeDescription(rosterRaw.rivalTitle, 40);
    const rivalPersona = sanitizeDescription(rosterRaw.rivalPersona, 200);
    const rivalVoice: GeminiTtsVoice | undefined =
      typeof rosterRaw.rivalVoice === 'string' && VOICE_SET.has(rosterRaw.rivalVoice)
        ? (rosterRaw.rivalVoice as GeminiTtsVoice)
        : undefined;
    roster = {
      playerName,
      playerTitle: playerTitle || undefined,
      playerDescription: playerDescription || undefined,
      rivalName,
      rivalTitle: rivalTitle || undefined,
      rivalPersona: rivalPersona || undefined,
      rivalVoice,
    };
  }

  return {
    ok: true,
    data: {
      matchId: rawMatchId,
      event: rawEvent as BanterEventType,
      phase: rawPhase as BanterMatchPhase,
      endReason,
      inputMode,
      cpuDifficulty,
      cpuState,
      timeRemainingSeconds: clampInt(root.timeRemainingSeconds, 0, 600, 90),
      player: {
        hp: clampInt(playerRaw.hp, 0, 1000, 100),
        maxHp: clampInt(playerRaw.maxHp, 1, 1000, 100),
        ammo: clampInt(playerRaw.ammo, 0, 200, 20),
        maxAmmo: clampInt(playerRaw.maxAmmo, 1, 200, 20),
        shieldEnergy: clampInt(playerRaw.shieldEnergy, 0, 100, 100),
        shieldLocked: Boolean(playerRaw.shieldLocked),
        shotsFired: clampInt(playerRaw.shotsFired, 0, 500, 0),
        shotsHit: clampInt(playerRaw.shotsHit, 0, 500, 0),
        shotsMissed: clampInt(playerRaw.shotsMissed, 0, 500, 0),
        shotsIntoCover: clampInt(playerRaw.shotsIntoCover, 0, 500, 0),
        shotsBlockedByEnemy: clampInt(playerRaw.shotsBlockedByEnemy, 0, 500, 0),
        missStreak: clampInt(playerRaw.missStreak, 0, 100, 0),
        hitStreak: clampInt(playerRaw.hitStreak, 0, 100, 0),
        jumps: clampInt(playerRaw.jumps, 0, 500, 0),
        shieldBlocks: clampInt(playerRaw.shieldBlocks, 0, 500, 0),
        shieldBreaks: clampInt(playerRaw.shieldBreaks, 0, 100, 0),
        tookHitStreak: clampInt(playerRaw.tookHitStreak, 0, 100, 0),
      },
      enemy: {
        hp: clampInt(enemyRaw.hp, 0, 1000, 100),
        maxHp: clampInt(enemyRaw.maxHp, 1, 1000, 100),
        ammo: clampInt(enemyRaw.ammo, 0, 200, 20),
        maxAmmo: clampInt(enemyRaw.maxAmmo, 1, 200, 20),
        shieldEnergy: clampInt(enemyRaw.shieldEnergy, 0, 100, 100),
        shieldLocked: Boolean(enemyRaw.shieldLocked),
        shotsFired: clampInt(enemyRaw.shotsFired, 0, 500, 0),
        shotsHit: clampInt(enemyRaw.shotsHit, 0, 500, 0),
        shotsBlockedByPlayer: clampInt(enemyRaw.shotsBlockedByPlayer, 0, 500, 0),
      },
      recentLines,
      includeAudio: root.includeAudio !== false,
      roster,
    },
  };
}

function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export function stripSpeechTags(text: string): string {
  return text
    .replace(ANY_ANGLE_TAG_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
}

function sanitizeSpokenText(rawSpoken: string, fallbackDialogue: string): string {
  const placeholders: string[] = [];
  const preserved = rawSpoken.replace(SAFE_VOCAL_TAG_PATTERN, (match) => {
    const token = `__VTAG_${placeholders.length}__`;
    placeholders.push(match.toLowerCase());
    return ` ${token} `;
  });

  let stripped = preserved
    .replace(ANY_ANGLE_TAG_PATTERN, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  placeholders.forEach((tag, idx) => {
    stripped = stripped.replace(`__VTAG_${idx}__`, tag);
  });

  stripped = stripped.replace(/\s+([.,!?;:])/g, '$1').trim();
  if (!stripped || stripSpeechTags(stripped).length < 4) {
    return fallbackDialogue;
  }
  return stripped.slice(0, 150);
}

function clampSentenceLength(text: string, maxChars = 120): string {
  const compact = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (compact.length <= maxChars) {
    return compact;
  }
  const sliced = compact.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

export function parseAndValidateModelOutput(
  rawText: string | undefined,
  recentLines: readonly string[] = [],
): { ok: true; data: ParsedBanterOutput } | { ok: false; reason: string } {
  if (!rawText || !rawText.trim()) {
    return { ok: false, reason: 'empty_output' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFences(rawText));
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }

  const record = asRecord(parsed);
  if (!record || typeof record.dialogue !== 'string') {
    return { ok: false, reason: 'missing_dialogue' };
  }

  const cleanedDialogue = clampSentenceLength(
    stripSpeechTags(record.dialogue).replace(/^["“]|["”]$/g, '').trim(),
  );

  if (cleanedDialogue.length < 4) {
    return { ok: false, reason: 'dialogue_too_short' };
  }

  const normalized = normalizeForComparison(cleanedDialogue);
  for (const cliché of BANNED_CLICHE_SUBSTRINGS) {
    if (normalized.includes(cliché)) {
      return { ok: false, reason: 'banned_cliche' };
    }
  }

  for (const prev of recentLines) {
    const prevNorm = normalizeForComparison(prev);
    if (prevNorm && (prevNorm === normalized || normalized.includes(prevNorm))) {
      return { ok: false, reason: 'duplicate_line' };
    }
  }

  const rawSpoken =
    typeof record.spokenText === 'string' && record.spokenText.trim()
      ? record.spokenText.replace(/^["“]|["”]$/g, '').trim()
      : cleanedDialogue;

  const spokenText = sanitizeSpokenText(rawSpoken, cleanedDialogue);

  const rawStyle =
    typeof record.style === 'string'
      ? record.style.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
      : '';
  const style = rawStyle ? rawStyle.slice(0, 64) : 'dry sarcastic smirk';

  return {
    ok: true,
    data: {
      dialogue: cleanedDialogue,
      spokenText,
      style,
    },
  };
}

export function buildLocalFallbackBanter(
  telemetry: BanterTelemetryRequest,
): ParsedBanterOutput {
  const { player, enemy, event, phase, inputMode, roster } = telemetry;
  const accuracy =
    player.shotsFired > 0
      ? Math.round((player.shotsHit / player.shotsFired) * 100)
      : 0;
  const isGesture = inputMode === 'gesture';
  const playerTag =
    roster?.playerName && roster.playerName.toUpperCase() !== 'BOLT'
      ? `${roster.playerName}, `
      : '';

  const candidatesByEvent: Record<BanterEventType, Array<{ line: string; style: string }>> = {
    match_start: [
      {
        line: isGesture
          ? `${playerTag}Both hands up already? Hope your aim is steadier than your posture.`
          : `${playerTag}Keyboard and mouse? Bold choice to lose with training wheels.`,
        style: 'cocky amused smirk',
      },
      {
        line: `${playerTag}Twenty bullets, ninety seconds, zero chance you survive my pace.`,
        style: 'cold smug confidence',
      },
    ],
    player_miss_streak: [
      {
        line: `${player.missStreak} whiffs straight—are you aiming at me or my shadow?`,
        style: 'dry sarcastic laugh',
      },
      {
        line: `${accuracy}% accuracy and dropping. You are donating bullets to the air.`,
        style: 'condescending deadpan',
      },
    ],
    player_platform_whiff: [
      {
        line: `${player.shotsIntoCover} shots into concrete. Did that ledge owe you money?`,
        style: 'amused mocking scoff',
      },
      {
        line: 'Keep blasting the platforms—maybe the floor will surrender for you.',
        style: 'dry biting sarcasm',
      },
    ],
    player_shield_turtle: [
      {
        line: `${player.shieldBlocks} blocks already. Going to fight back or just camp behind glass?`,
        style: 'impatient mocking sneer',
      },
      {
        line: 'Holding shield like it pays rent—your bar is melting.',
        style: 'smug taunting cadence',
      },
    ],
    player_shield_break: [
      {
        line: 'Shield shattered! Nowhere left to hide now—brace yourself.',
        style: 'gleeful ruthless triumph',
      },
      {
        line: 'There goes your safety blanket. Hope your dodge game exists.',
        style: 'sharp cocky laugh',
      },
    ],
    player_out_of_ammo: [
      {
        line: 'Zero bullets left! What is the plan now, mean glares?',
        style: 'delighted mocking laugh',
      },
      {
        line: `${player.shotsFired} shots burned and you are dry. I still have ${enemy.ammo}.`,
        style: 'cold smug gloating',
      },
    ],
    player_jump_spam: [
      {
        line: `${player.jumps} jumps and counting—is the floor lava or are you panicking?`,
        style: 'bemused sarcastic drawl',
      },
      {
        line: 'All that bunny-hopping just makes your landing spot free.',
        style: 'cold calculating smirk',
      },
    ],
    player_took_hits: [
      {
        line: `Down to ${player.hp} HP already. Did you forget you have a dodge button?`,
        style: 'smug ruthless taunt',
      },
      {
        line: `${player.tookHitStreak} clean hits in a row—you are catching bullets with your face.`,
        style: 'amused harsh scoff',
      },
    ],
    player_landed_streak: [
      {
        line: `${player.hitStreak} lucky tags and suddenly you think you are a prodigy?`,
        style: 'salty defensive snap',
      },
      {
        line: `Okay, ${enemy.hp} HP—cute streak. Now watch me lock in.`,
        style: 'irritated competitive grit',
      },
    ],
    comeback_tension: [
      {
        line: `${player.hp} to ${enemy.hp}—one clean read ends this right now.`,
        style: 'intense raspy focus',
      },
      {
        line: 'Still clinging on at low health? Stubbornness will not save you.',
        style: 'tense mocking edge',
      },
    ],
    periodic_check: [
      {
        line:
          player.hp < enemy.hp
            ? `${player.hp} to ${enemy.hp}—clock is ticking and you are still behind.`
            : `${player.hp} to ${enemy.hp}—do not get comfortable, you are wide open.`,
        style: 'dry competitive taunt',
      },
      {
        line: isGesture
          ? 'Arms getting tired yet? Your crosshair is drifting.'
          : `${player.ammo} shots left—better make one of them actually count.`,
        style: 'sarcastic cool smirk',
      },
    ],
    match_end:
      phase === 'victory'
        ? [
            {
              line: `${player.hp} HP left and you think that was clean? Rematch, right now.`,
              style: 'salty sore-loser scoff',
            },
            {
              line: 'Fine, take the round. My latency spiked on that last shot.',
              style: 'petty annoyed excuse',
            },
          ]
        : phase === 'defeat'
          ? [
              {
                line: `${enemy.hp} HP to spare. Next time try aiming before firing.`,
                style: 'smug victorious laugh',
              },
              {
                line: 'Lights out. Hit restart whenever your ego recovers.',
                style: 'cold triumphant smirk',
              },
            ]
          : [
              {
                line: 'A draw? Counting that as a moral loss for you.',
                style: 'dismissive annoyed scoff',
              },
            ],
  };

  const pool = candidatesByEvent[event] ?? candidatesByEvent.periodic_check;
  const recentSet = new Set(telemetry.recentLines.map(normalizeForComparison));
  const chosen =
    pool.find((entry) => !recentSet.has(normalizeForComparison(entry.line))) ??
    pool[0];

  return {
    dialogue: chosen.line,
    spokenText: chosen.line,
    style: chosen.style,
  };
}
