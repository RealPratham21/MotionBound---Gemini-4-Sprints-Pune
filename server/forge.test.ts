import { describe, expect, it, vi } from 'vitest';
import {
  GeminiForgeService,
  buildLocalForgedFighters,
  validateForgeRequest,
} from './forgeService.js';
import {
  DEFAULT_PLAYER_PROFILE,
  DEFAULT_RIVAL_PROFILE,
} from './forgeTypes.js';
import {
  GeminiBanterService,
  type GenAiInteractionsClient,
} from './geminiBanterService.js';
import type { BanterTelemetryRequest } from './types.js';
import { validateBanterRequest } from './validation.js';

describe('Fighter Forge validation and local fallback', () => {
  it('sanitizes names and descriptions safely', () => {
    const res = validateForgeRequest({
      playerName: '  Nova_99!! <script>  ',
      playerDescription: '  neon cyber ninja\nwith gold visor  ',
      rivalName: 'Lord   Vex-2',
      rivalDescription: 'smug purple wizard king',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.playerName).toBe('Nova_99 script');
      expect(res.data.playerDescription).toBe('neon cyber ninja with gold visor');
      expect(res.data.rivalName).toBe('Lord Vex-2');
      expect(res.data.rivalDescription).toBe('smug purple wizard king');
    }
  });

  it('rejects non-object payloads', () => {
    expect(validateForgeRequest(null).ok).toBe(false);
    expect(validateForgeRequest([]).ok).toBe(false);
    expect(validateForgeRequest('hello').ok).toBe(false);
  });

  it('infers matching visual traits and bounded strategy locally', () => {
    const forged = buildLocalForgedFighters({
      playerName: 'KAI',
      playerDescription: 'neon green cyber samurai with jetpack',
      rivalName: 'MALAKOR',
      rivalDescription: 'aggressive crimson demon king with wings',
    });

    expect(forged.player.name).toBe('KAI');
    expect(forged.player.headgear).toBe('samurai');
    expect(forged.player.accessory).toBe('jetpack');
    expect(forged.rival.name).toBe('MALAKOR');
    expect(forged.rival.headgear).toBe('crown');
    expect(forged.rival.accessory).toBe('wings');
    expect(forged.rival.strategyProfile.strategy).toBe('aggressive');
    expect(forged.rival.strategyProfile.aggression).toBeGreaterThanOrEqual(0.25);
    expect(forged.rival.strategyProfile.aggression).toBeLessThanOrEqual(0.85);
  });
});

describe('GeminiForgeService', () => {
  it('skips Gemini API completely when both descriptions are blank while preserving custom names', async () => {
    const createMock = vi.fn();
    const service = new GeminiForgeService({
      clientOverride: { interactions: { create: createMock } },
    });

    const res = await service.forgeFighters({
      playerName: 'PRATHAM',
      playerDescription: '',
      rivalName: 'SHADOW',
      rivalDescription: '',
    });

    expect(res.source).toBe('default');
    expect(createMock).not.toHaveBeenCalled();
    expect(res.player.name).toBe('PRATHAM');
    expect(res.player.headgear).toBe(DEFAULT_PLAYER_PROFILE.headgear);
    expect(res.rival.name).toBe('SHADOW');
    expect(res.rival.headgear).toBe(DEFAULT_RIVAL_PROFILE.headgear);
  });

  it('parses live Gemini forge JSON, clamps aggression, sanitizes invalid hex, and preserves explicit user names', async () => {
    const createMock = vi.fn().mockResolvedValueOnce({
      output_text: JSON.stringify({
        player: {
          name: 'IGNORED_NAME',
          title: 'Neon Phantom',
          headgear: 'visor',
          accessory: 'scarf',
          palette: {
            primary: '#00ff88',
            highlight: '#aaffdd',
            shadow: '#006644',
            skin: 'not-a-hex',
            eyes: '#ffff00',
            accent: '#ff00aa',
            boots: '#112233',
            projectileCore: '#00ffcc',
            projectileGlow: '#ccffee',
            shieldColor: '#00ffaa',
          },
        },
        rival: {
          name: 'ARCANUS',
          title: 'Smug Arcane Monarch',
          headgear: 'wizard_hat',
          accessory: 'cape',
          palette: {
            primary: '#7c3aed',
            highlight: '#c084fc',
            shadow: '#4c1d95',
            skin: '#2e1065',
            eyes: '#fde047',
            accent: '#facc15',
            boots: '#1e1b4b',
            projectileCore: '#a855f7',
            projectileGlow: '#f3e8ff',
            shieldColor: '#c084fc',
          },
          persona:
            'Pompous purple wizard king who mocks every missed shot as primitive alchemy.',
          voice: 'Charon',
          strategyProfile: {
            strategy: 'defensive',
            preferredAction: 'shield',
            aggression: 9.9,
          },
        },
      }),
    });

    const service = new GeminiForgeService({
      clientOverride: { interactions: { create: createMock } },
    });

    const res = await service.forgeFighters({
      playerName: 'PRATHAM',
      playerDescription: 'neon green cyber ninja',
      rivalName: '',
      rivalDescription: 'smug purple wizard king',
    });

    expect(res.source).toBe('gemini-live');
    expect(createMock).toHaveBeenCalledTimes(1);
    // Explicit player name wins over model name
    expect(res.player.name).toBe('PRATHAM');
    // Invalid hex falls back cleanly to default skin hex
    expect(res.player.palette.skin).toBe(DEFAULT_PLAYER_PROFILE.palette.skin);
    expect(res.player.palette.primary).toBe('#00ff88');
    expect(res.player.headgear).toBe('visor');

    // Blank rival name accepts model-invented name
    expect(res.rival.name).toBe('ARCANUS');
    expect(res.rival.headgear).toBe('wizard_hat');
    expect(res.rival.voice).toBe('Charon');
    // Aggression strictly clamped to fair ceiling 0.85
    expect(res.rival.strategyProfile.aggression).toBe(0.85);
  });

  it('falls back cleanly when API key is missing', async () => {
    const service = new GeminiForgeService({ apiKey: '' });
    const res = await service.forgeFighters({
      playerName: 'NOVA',
      playerDescription: 'golden paladin with halo',
      rivalName: '',
      rivalDescription: '',
    });

    expect(res.source).toBe('local-fallback');
    expect(res.fallbackReason).toBe('missing_api_key');
    expect(res.player.name).toBe('NOVA');
    expect(res.player.accessory).toBe('halo');
    expect(res.rival.name).toBe(DEFAULT_RIVAL_PROFILE.name);
  });
});

describe('Roster-aware Banter integration', () => {
  it('validates custom roster context and routes rival persona, names, and TTS voice to Gemini', async () => {
    const payload = {
      matchId: 'm_forge_test',
      event: 'player_miss_streak',
      phase: 'playing',
      endReason: null,
      inputMode: 'keyboard-mouse',
      cpuDifficulty: 'normal',
      cpuState: 'shield',
      timeRemainingSeconds: 70,
      player: {
        hp: 80,
        maxHp: 100,
        ammo: 15,
        maxAmmo: 20,
        shieldEnergy: 100,
        shieldLocked: false,
        shotsFired: 5,
        shotsHit: 1,
        shotsMissed: 4,
        shotsIntoCover: 1,
        shotsBlockedByEnemy: 0,
        missStreak: 4,
        hitStreak: 0,
        jumps: 2,
        shieldBlocks: 0,
        shieldBreaks: 0,
        tookHitStreak: 0,
      },
      enemy: {
        hp: 90,
        maxHp: 100,
        ammo: 18,
        maxAmmo: 20,
        shieldEnergy: 100,
        shieldLocked: false,
        shotsFired: 2,
        shotsHit: 1,
        shotsBlockedByPlayer: 0,
      },
      recentLines: [],
      includeAudio: true,
      roster: {
        playerName: 'PRATHAM',
        playerTitle: 'Neon Phantom',
        rivalName: 'ARCANUS',
        rivalTitle: 'Smug Arcane Monarch',
        rivalPersona: 'Pompous purple wizard king who mocks missed spells.',
        rivalVoice: 'Charon',
      },
    };

    const validated = validateBanterRequest(payload);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const createMock = vi
      .fn()
      .mockResolvedValueOnce({
        output_text: JSON.stringify({
          dialogue: 'Four missed bolts, Pratham? Even my apprentices aim better.',
          spokenText:
            '<laugh> Four missed bolts, Pratham? Even my apprentices aim better.',
          style: 'pompous regal scoff',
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

    const banter = new GeminiBanterService({ clientOverride: client });
    const res = await banter.generateBanter(
      validated.data as BanterTelemetryRequest,
      1,
    );

    expect(res.source).toBe('gemini-live');
    expect(res.audioStatus).toBe('gemini-tts');
    expect(String(createMock.mock.calls[0][0].system_instruction)).toContain(
      'ARCANUS',
    );
    expect(String(createMock.mock.calls[0][0].system_instruction)).toContain(
      'PRATHAM',
    );
    expect(String(createMock.mock.calls[0][0].input)).toContain('PRATHAM');
    expect(createMock.mock.calls[1][0]).toMatchObject({
      generation_config: {
        speech_config: [{ voice: 'Charon' }],
      },
    });
  });
});
