import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_GAME_CONFIG } from '../config';
import { createMatchState, toMatchSnapshot } from '../rules';
import type { MatchSnapshot } from '../types';
import { BanterAudioPlayer } from './BanterAudioPlayer';
import { BanterController } from './BanterController';
import { BanterTelemetryTracker } from './BanterTelemetryTracker';
import type { BanterDisplayState } from './types';

function makeSnapshot(
  phase: MatchSnapshot['phase'] = 'playing',
  overrides?: {
    playerHp?: number;
    enemyHp?: number;
    playerAmmo?: number;
    shotsFired?: number;
  },
): MatchSnapshot {
  const state = createMatchState(DEFAULT_GAME_CONFIG, phase);
  if (overrides?.playerHp !== undefined) state.player.hp = overrides.playerHp;
  if (overrides?.enemyHp !== undefined) state.enemy.hp = overrides.enemyHp;
  if (overrides?.playerAmmo !== undefined)
    state.player.ammo = overrides.playerAmmo;
  if (overrides?.shotsFired !== undefined)
    state.player.shotsFired = overrides.shotsFired;
  return toMatchSnapshot(state, 'gesture');
}

describe('BanterTelemetryTracker', () => {
  it('fires match_start once, enforces cooldown, and triggers on miss streaks and shield breaks', () => {
    const tracker = new BanterTelemetryTracker({ minEventIntervalMs: 5000 });
    const playing = makeSnapshot('playing', { shotsFired: 4 });

    expect(tracker.evaluateTrigger(playing, 1000)).toBe('match_start');
    tracker.markDispatched('match_start', playing, 1000);

    // Record 3 misses right away — still inside cooldown
    tracker.recordEvent({ type: 'player_shot_missed' });
    tracker.recordEvent({ type: 'player_shot_missed' });
    tracker.recordEvent({ type: 'player_shot_missed' });
    expect(tracker.evaluateTrigger(playing, 3000)).toBeNull();

    // After cooldown expires, miss streak fires
    expect(tracker.evaluateTrigger(playing, 6500)).toBe('player_miss_streak');
    tracker.markDispatched('player_miss_streak', playing, 6500);

    // Shield break has higher priority after cooldown
    tracker.recordEvent({ type: 'player_shield_break' });
    expect(tracker.evaluateTrigger(playing, 12_000)).toBe(
      'player_shield_break',
    );
  });

  it('fires match_end immediately bypassing cooldown', () => {
    const tracker = new BanterTelemetryTracker({ minEventIntervalMs: 10_000 });
    const playing = makeSnapshot('playing');
    tracker.markDispatched('match_start', playing, 1000);

    const defeat = makeSnapshot('defeat', { playerHp: 0, enemyHp: 60 });
    expect(tracker.evaluateTrigger(defeat, 1500)).toBe('match_end');
    tracker.markDispatched('match_end', defeat, 1500);
    expect(tracker.evaluateTrigger(defeat, 2000)).toBeNull();
  });
});

describe('BanterController', () => {
  it('enforces single in-flight request and ignores stale responses after restart', async () => {
    const states: BanterDisplayState[] = [];
    let resolveFirst!: (res: Response) => void;
    const firstPromise = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });

    const fetchMock = vi.fn().mockImplementation(() => firstPromise);
    const audioPlayer = new BanterAudioPlayer({
      onSpeakingChange: () => undefined,
    });
    const playSpy = vi.spyOn(audioPlayer, 'play').mockResolvedValue();

    let clock = 1000;
    const controller = new BanterController({
      onStateChange: (s) => states.push(s),
      fetchImpl: fetchMock as unknown as typeof fetch,
      audioPlayer,
      now: () => clock,
    });

    const playing = makeSnapshot('playing');
    controller.handleSnapshot(playing);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second snapshot while first is still in flight should NOT trigger another fetch
    clock = 15_000;
    controller.handleCombatEvent({ type: 'player_shield_break' });
    controller.handleSnapshot(playing);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Restart match BEFORE first response resolves
    controller.resetForNewMatch();

    resolveFirst(
      new Response(
        JSON.stringify({
          dialogue: 'Stale line from old match.',
          style: 'smug',
          event: 'match_start',
          source: 'gemini-live',
          audioStatus: 'gemini-tts',
          latencyMs: 300,
          callsUsed: 1,
          maxCallsPerMatch: 15,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(controller.getState().dialogue).not.toBe(
      'Stale line from old match.',
    );
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('aborts in-flight mid-match request when match_end arrives and plays end roast', async () => {
    let firstSignal: AbortSignal | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        firstSignal = init?.signal as AbortSignal | undefined;
        return new Promise<Response>((_resolve, reject) => {
          firstSignal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      })
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            dialogue: 'Sixty HP left—better hit restart.',
            style: 'smug laugh',
            event: 'match_end',
            source: 'gemini-live',
            audioStatus: 'gemini-tts',
            audioBase64: 'UklGRg==',
            audioMimeType: 'audio/wav',
            latencyMs: 420,
            callsUsed: 2,
            maxCallsPerMatch: 15,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const audioPlayer = new BanterAudioPlayer({
      onSpeakingChange: () => undefined,
    });
    const playSpy = vi.spyOn(audioPlayer, 'play').mockResolvedValue();

    const controller = new BanterController({
      onStateChange: () => undefined,
      fetchImpl: fetchMock as unknown as typeof fetch,
      audioPlayer,
      now: () => 2000,
    });

    controller.handleSnapshot(makeSnapshot('playing'));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    controller.handleSnapshot(
      makeSnapshot('defeat', { playerHp: 0, enemyHp: 60 }),
    );
    expect(firstSignal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.waitFor(() => {
      expect(controller.getState().dialogue).toBe(
        'Sixty HP left—better hit restart.',
      );
    });
    expect(controller.getState().status).toBe('gemini-live-voice');
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it('handles offline server errors gracefully without throwing', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const controller = new BanterController({
      onStateChange: () => undefined,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await controller.checkHealth();
    expect(controller.getState().status).toBe('offline');
  });
});
