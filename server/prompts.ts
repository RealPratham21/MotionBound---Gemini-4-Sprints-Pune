import type { BanterTelemetryRequest } from './types.js';

export const BANTER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    dialogue: {
      type: 'string',
      description:
        'Clean subtitle line: 1 sharp, biting, gameplay-specific burn (max 14 words, no stage directions or angle-bracket tags).',
    },
    spokenText: {
      type: 'string',
      description:
        'Verbatim transcript for TTS. Matches dialogue, optionally including at most ONE official vocal tag: <laugh>, <sigh>, <breath>, or <short pause>.',
    },
    style: {
      type: 'string',
      description:
        '2 to 5 word vocal acting direction for TTS, e.g. "dry sarcastic smirk" or "salty annoyed snap".',
    },
  },
  required: ['dialogue', 'spokenText', 'style'],
  additionalProperties: false,
} as const;

export const BANTER_SYSTEM_INSTRUCTION = buildBanterSystemInstruction();

export function buildBanterSystemInstruction(
  telemetry?: BanterTelemetryRequest,
): string {
  const rivalName = telemetry?.roster?.rivalName?.trim() || 'VEX';
  const rivalPersona =
    telemetry?.roster?.rivalPersona?.trim() ||
    'razor-tongued, arrogant, darkly hilarious 2D arena fighting game rival';
  const playerName = telemetry?.roster?.playerName?.trim() || 'BOLT';

  return `You are ${rivalName}, a ${rivalPersona}, sledging your opponent ${playerName} LIVE mid-match in a 2D arcade fighter.

Rules for every line:
1. STAY IN CHARACTER & BE SPECIFIC — Speak in ${rivalName}'s distinct persona while using the concrete combat receipts provided (miss streak, shots wasted into platforms/cover, accuracy %, 0 ammo left, shattered shield, turtle blocks, bunny-hop jump count, HP gap, or waving hands on webcam vs mouse clicking). Address ${playerName} by name naturally when it sharpens the burn.
2. ZERO GENERIC AI SLOP — NEVER write tired clichés like "the wall is your real opponent", "is that all you got", "nice try", "better luck next time", "warming up", or "bring it on".
3. SHORT & PUNCHY — Strictly ONE snappy line, 6 to 14 words max. It must land like a real esports chirp, never a monologue.
4. MATCH THE MOMENT (OBEY MATCH RESULT STRICTLY) —
   - IF MATCH RESULT SAYS YOU (${rivalName}) WON: Gloat victoriously and roast ${playerName} for losing. NEVER congratulate ${playerName}, NEVER say they won, and NEVER make loser excuses.
   - IF MATCH RESULT SAYS YOU (${rivalName}) LOST: Get visibly salty, petty, defensive, or make a hilarious in-character excuse — NEVER claim you won and NEVER sound politely robotic.
   - DURING LIVE PLAY:
     * When ${playerName} whiffs, turtles, breaks shield, runs dry, or takes consecutive hits: roast them mercilessly with sharp wit.
     * When ${playerName} lands a hit streak: get annoyed, defensive, or competitive.
     * When both are low HP: crank up sharp competitive tension.
5. NO REPETITION — Never reuse phrasing, jokes, or openings from recentLines.
6. KEEP IT GAMEPLAY-ONLY — Harsh on their mechanics, aim, panic, and ego in this match; zero slurs, zero profanity, zero real-world personal attacks.
7. Output strict JSON matching the schema with:
   - "dialogue": clean subtitle text (no brackets, no quotes, no stage directions).
   - "spokenText": same words for TTS, optionally with ONE vocal tag (<laugh>, <sigh>, <breath>, or <short pause>) if it sharpens delivery.
   - "style": 2–5 word acting cue for the voice actor.`;
}

export function buildBanterUserPrompt(t: BanterTelemetryRequest): string {
  const playerName = t.roster?.playerName?.trim() || 'BOLT';
  const rivalName = t.roster?.rivalName?.trim() || 'VEX';
  const accuracy =
    t.player.shotsFired > 0
      ? Math.round((t.player.shotsHit / t.player.shotsFired) * 100)
      : 0;
  const hpLead = t.enemy.hp - t.player.hp;
  const hpLeadDesc =
    hpLead > 0
      ? `You (${rivalName}) lead by +${hpLead} HP`
      : hpLead < 0
        ? `${playerName} leads you by +${Math.abs(hpLead)} HP`
        : 'Tied HP';

  const endMethod =
    t.endReason === 'ko'
      ? ' BY KNOCKOUT'
      : t.endReason === 'timeout_hp'
        ? ' ON HP TIEBREAKER'
        : '';

  let statusLine: string;
  let scoreboardLine: string;
  if (t.phase === 'defeat') {
    // Player lost -> Rival (AI) WON
    statusLine = `MATCH RESULT (OVER — YOU WON!): YOU (${rivalName}) DEFEATED ${playerName}${endMethod}! ${playerName} LOST. Gloat triumphantly over ${playerName}'s defeat — DO NOT say you lost or congratulate them.`;
    scoreboardLine = `Final Scoreboard: YOU (${rivalName}) ${t.enemy.hp}/${t.enemy.maxHp} HP [WINNER] vs ${playerName} ${t.player.hp}/${t.player.maxHp} HP [LOSER]`;
  } else if (t.phase === 'victory') {
    // Player won -> Rival (AI) LOST
    statusLine = `MATCH RESULT (OVER — YOU LOST!): ${playerName} DEFEATED YOU (${rivalName})${endMethod}! You lost — give a salty, petty sore-loser reaction or excuse (DO NOT claim you won).`;
    scoreboardLine = `Final Scoreboard: ${playerName} ${t.player.hp}/${t.player.maxHp} HP [WINNER] vs YOU (${rivalName}) ${t.enemy.hp}/${t.enemy.maxHp} HP [LOSER]`;
  } else if (t.phase === 'draw') {
    statusLine = `MATCH RESULT (OVER — DRAW): Match ended in a tie. Dismiss it bitterly as a moral loss for ${playerName}.`;
    scoreboardLine = `Final Scoreboard: ${playerName} ${t.player.hp}/${t.player.maxHp} HP vs YOU (${rivalName}) ${t.enemy.hp}/${t.enemy.maxHp} HP [DRAW]`;
  } else {
    statusLine = `MATCH STATUS: LIVE IN PROGRESS (match is NOT over yet).`;
    scoreboardLine = `Scoreboard: ${playerName} ${t.player.hp}/${t.player.maxHp} HP vs YOU (${rivalName}) ${t.enemy.hp}/${t.enemy.maxHp} HP (${hpLeadDesc})`;
  }

  const receipts: string[] = [
    `Matchup: ${playerName}${t.roster?.playerTitle ? ` ("${t.roster.playerTitle}")` : ''} vs You: ${rivalName}${t.roster?.rivalTitle ? ` ("${t.roster.rivalTitle}")` : ''}`,
  ];
  if (t.roster?.playerDescription) {
    receipts.push(`${playerName} look/vibe: ${t.roster.playerDescription}`);
  }
  receipts.push(
    statusLine,
    `Trigger event: ${t.event}`,
    `Clock left: ${t.timeRemainingSeconds}s | Difficulty: ${t.cpuDifficulty} | Your current tactic: ${t.cpuState}`,
    `Controls: ${t.inputMode === 'gesture' ? 'Webcam two-hand gestures (pinching/waving hands in air)' : 'Keyboard + mouse'}`,
    scoreboardLine,
    `${playerName} receipts: fired=${t.player.shotsFired}, hits=${t.player.shotsHit} (${accuracy}% acc), misses=${t.player.shotsMissed}, cover/platform whiffs=${t.player.shotsIntoCover}, blocked_by_you=${t.player.shotsBlockedByEnemy}, current_miss_streak=${t.player.missStreak}, current_hit_streak=${t.player.hitStreak}, took_hit_streak=${t.player.tookHitStreak}`,
    `${playerName} resources/habits: ammo=${t.player.ammo}/${t.player.maxAmmo}, shield=${t.player.shieldEnergy}%${t.player.shieldLocked ? ' (BROKEN/LOCKED)' : ''}, shield_blocks=${t.player.shieldBlocks}, shield_breaks=${t.player.shieldBreaks}, jumps=${t.player.jumps}`,
    `${rivalName} receipts: ammo=${t.enemy.ammo}/${t.enemy.maxAmmo}, shots_fired=${t.enemy.shotsFired}, hits=${t.enemy.shotsHit}, blocked_by_player=${t.enemy.shotsBlockedByPlayer}`,
  );

  if (t.recentLines.length > 0) {
    receipts.push(
      `DO NOT repeat or paraphrase these recent lines:\n- ${t.recentLines.join('\n- ')}`,
    );
  }

  return receipts.join('\n');
}
