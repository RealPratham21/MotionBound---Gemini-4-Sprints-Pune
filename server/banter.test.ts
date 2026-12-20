import { describe, expect, it, vi } from 'vitest';
import {
  GeminiBanterService,
  type GenAiInteractionsClient,
} from './geminiBanterService.js';
import { buildBanterUserPrompt } from './prompts.js';
import { BanterBudgetGuard } from './rateLimiter.js';
import type { BanterTelemetryRequest } from './types.js';
import {
  parseAndValidateModelOutput,
  validateBanterRequest,
} from './validation.js';

function makeValidTelemetry(
  overrides: Partial<BanterTelemetryRequest> = {},
): BanterTelemetryRequest {
  return {
    matchId: 'm_test_01',
    event: 'player_miss_streak',
    phase: 'playing',
    endReason: null,
    inputMode: 'gesture',
    cpuDifficulty: 'normal',
    cpuState: 'attack',
    timeRemainingSeconds: 64,
    player: {
      hp: 80,
      maxHp: 100,
      ammo: 14,
      maxAmmo: 20,
      shieldEnergy: 90,
      shieldLocked: false,
      shotsFired: 6,
      shotsHit: 1,
      shotsMissed: 4,
      shotsIntoCover: 2,
      shotsBlockedByEnemy: 1,
      missStreak: 4,
      hitStreak: 0,
      jumps: 3,
      shieldBlocks: 1,
      shieldBreaks: 0,
      tookHitStreak: 1,
    },
    enemy: {
      hp: 90,
      maxHp: 100,
      ammo: 16,
      maxAmmo: 20,
      shieldEnergy: 100,
      shieldLocked: false,
      shotsFired: 4,
      shotsHit: 2,
      shotsBlockedByPlayer: 1,
    },
    recentLines: [],
    includeAudio: true,
    ...overrides,
  };
}

describe('server banter validation', () => {
  it('accepts valid telemetry and clamps out-of-range numbers', () => {
    const res = validateBanterRequest({
      ...makeValidTelemetry(),
      timeRemainingSeconds: 99999,
      player: {
        ...makeValidTelemetry().player,
        hp: -50,
        shieldEnergy: 250,
      },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.timeRemainingSeconds).toBe(600);
      expect(res.data.player.hp).toBe(0);
      expect(res.data.player.shieldEnergy).toBe(100);
    }
  });

  it('rejects invalid matchId or unknown event type', () => {
    const badId = validateBanterRequest({
      ...makeValidTelemetry(),
      matchId: '!!bad!!',
    });
    expect(badId.ok).toBe(false);

    const badEvent = validateBanterRequest({
      ...makeValidTelemetry(),
      event: 'not_a_real_event',
    });
    expect(badEvent.ok).toBe(false);
  });

  it('parses strict JSON, strips tags from subtitles, and preserves vocal tag for TTS', () => {
    const parsed = parseAndValidateModelOutput(
      '```json\n{"dialogue":"Four straight whiffs <laugh> and you call that aiming?","spokenText":"<laugh> Four straight whiffs and you call that aiming?","style":"dry sarcastic laugh"}\n```',
      [],
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.dialogue).toBe(
        'Four straight whiffs and you call that aiming?',
      );
      expect(parsed.data.spokenText).toContain('<laugh>');
      expect(parsed.data.style).toBe('dry sarcastic laugh');
    }
  });

  it('rejects cliché slop, duplicate recent lines, and malformed JSON', () => {
    const cliche = parseAndValidateModelOutput(
      JSON.stringify({
        dialogue: 'At this point, the wall is your real opponent.',
        spokenText: 'At this point, the wall is your real opponent.',
        style: 'smug',
      }),
    );
    expect(cliche.ok).toBe(false);

    const dup = parseAndValidateModelOutput(
      JSON.stringify({
        dialogue: 'Four whiffs straight? My shadow has more bullets than me.',
        spokenText: 'Four whiffs straight? My shadow has more bullets than me.',
        style: 'dry',
      }),
      ['Four whiffs straight? My shadow has more bullets than me.'],
    );
    expect(dup.ok).toBe(false);

    const malformed = parseAndValidateModelOutput('{not json');
    expect(malformed.ok).toBe(false);
  });
});

describe('BanterBudgetGuard', () => {
  it('enforces per-match call cap and isolates separate matches', () => {
    const guard = new BanterBudgetGuard({ maxCallsPerMatch: 2 });
    expect(guard.consumeMatchCall('match_a', 1000).allowed).toBe(true);
    expect(guard.consumeMatchCall('match_a', 2000).allowed).toBe(true);
    expect(guard.consumeMatchCall('match_a', 3000).allowed).toBe(false);
    expect(guard.consumeMatchCall('match_b', 3000).allowed).toBe(true);
  });

  it('enforces per-IP sliding window limit', () => {
    const guard = new BanterBudgetGuard({
      ipWindowMs: 10_000,
      maxRequestsPerIpWindow: 2,
    });
    expect(guard.checkAndConsumeIp('1.2.3.4', 1000).allowed).toBe(true);
    expect(guard.checkAndConsumeIp('1.2.3.4', 2000).allowed).toBe(true);
    expect(guard.checkAndConsumeIp('1.2.3.4', 3000).allowed).toBe(false);
    expect(guard.checkAndConsumeIp('1.2.3.4', 12_000).allowed).toBe(true);
  });
});

describe('GeminiBanterService', () => {
  it('returns local-fallback when API key is missing or placeholder', async () => {
    const service = new GeminiBanterService({
      apiKey: 'your_gemini_api_key_here',
    });
    expect(service.isConfigured()).toBe(false);

    const res = await service.generateBanter(makeValidTelemetry(), 1);
    expect(res.source).toBe('local-fallback');
    expect(res.fallbackReason).toBe('missing_api_key');
    expect(res.dialogue.length).toBeGreaterThan(5);
  });

  it('generates live banter text and Gemini TTS audio on the happy path', async () => {
    const createMock = vi
      .fn()
      .mockResolvedValueOnce({
        output_text: JSON.stringify({
          dialogue: 'Four straight whiffs waving at air—your posture is tragic.',
          spokenText:
            '<laugh> Four straight whiffs waving at air—your posture is tragic.',
          style: 'dry mocking smirk',
        }),
      })
      .mockResolvedValueOnce({
        output_audio: {
          data: 'UklGRg==',
          mime_type: 'audio/wav',
        },
      });

    const client: GenAiInteractionsClient = {
      interactions: { create: createMock },
    };

    const service = new GeminiBanterService({
      banterModel: 'gemini-3.5-flash-lite',
      ttsModel: 'gemini-3.8-flash-lite-tts',
      clientOverride: client,
    });

    const res = await service.generateBanter(makeValidTelemetry(), 2);

    expect(res.source).toBe('gemini-live');
    expect(res.audioStatus).toBe('gemini-tts');
    expect(res.audioBase64).toBe('UklGRg==');
    expect(res.audioMimeType).toBe('audio/wav');
    expect(res.dialogue).toBe(
      'Four straight whiffs waving at air—your posture is tragic.',
    );
    expect(createMock).toHaveBeenCalledTimes(2);
    expect(createMock.mock.calls[0][0]).toMatchObject({
      model: 'gemini-3.5-flash-lite',
      generation_config: { thinking_level: 'minimal' },
    });
    expect(createMock.mock.calls[1][0]).toMatchObject({
      model: 'gemini-3.8-flash-lite-tts',
      api_version: 'v1beta',
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [{ voice: 'Puck' }],
      },
    });
  });

  it('degrades gracefully to live text-only when TTS call fails', async () => {
    const createMock = vi
      .fn()
      .mockResolvedValueOnce({
        output_text: JSON.stringify({
          dialogue: 'Sixteen percent accuracy? Donate those bullets to charity.',
          spokenText:
            'Sixteen percent accuracy? Donate those bullets to charity.',
          style: 'cold sarcastic deadpan',
        }),
      })
      .mockRejectedValueOnce(new Error('tts_unavailable'));

    const service = new GeminiBanterService({
      clientOverride: { interactions: { create: createMock } },
    });

    const res = await service.generateBanter(makeValidTelemetry(), 1);
    expect(res.source).toBe('gemini-live');
    expect(res.audioStatus).toBe('text-only');
    expect(res.audioBase64).toBeUndefined();
    expect(res.dialogue).toContain('Sixteen percent');
  });

  it('skips TTS call when includeAudio is false', async () => {
    const createMock = vi.fn().mockResolvedValueOnce({
      output_text: JSON.stringify({
        dialogue: 'Muted me so your ego stops bruising?',
        spokenText: 'Muted me so your ego stops bruising?',
        style: 'amused smirk',
      }),
    });

    const service = new GeminiBanterService({
      clientOverride: { interactions: { create: createMock } },
    });

    const res = await service.generateBanter(
      makeValidTelemetry({ includeAudio: false }),
      1,
    );
    expect(res.source).toBe('gemini-live');
    expect(res.audioStatus).toBe('muted');
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('builds unmistakable rival-POV win/loss prompts on match end', () => {
    // Player lost (phase: 'defeat') => Rival WON
    const rivalWonPrompt = buildBanterUserPrompt(
      makeValidTelemetry({
        event: 'match_end_enemy_win',
        phase: 'defeat',
        endReason: 'ko',
        roster: {
          playerName: 'PRATHAMESH',
          rivalName: 'DALE',
        },
        player: { ...makeValidTelemetry().player, hp: 0 },
        enemy: { ...makeValidTelemetry().enemy, hp: 50 },
      }),
    );
    expect(rivalWonPrompt).toContain('YOU WON');
    expect(rivalWonPrompt).toContain('YOU (DALE) 50/100 HP [WINNER]');
    expect(rivalWonPrompt).toContain('PRATHAMESH 0/100 HP [LOSER]');
    expect(rivalWonPrompt).not.toContain('Match phase: defeat');

    // Player won (phase: 'victory') => Rival LOST
    const rivalLostPrompt = buildBanterUserPrompt(
      makeValidTelemetry({
        event: 'match_end_player_win',
        phase: 'victory',
        endReason: 'ko',
        roster: {
          playerName: 'PRATHAMESH',
          rivalName: 'DALE',
        },
        player: { ...makeValidTelemetry().player, hp: 60 },
        enemy: { ...makeValidTelemetry().enemy, hp: 0 },
      }),
    );
    expect(rivalLostPrompt).toContain('YOU LOST');
    expect(rivalLostPrompt).toContain('PRATHAMESH 60/100 HP [WINNER]');
    expect(rivalLostPrompt).toContain('YOU (DALE) 0/100 HP [LOSER]');
    expect(rivalLostPrompt).not.toContain('Match phase: victory');
  });
});
