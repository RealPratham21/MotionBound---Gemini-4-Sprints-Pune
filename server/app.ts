import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import {
  GeminiForgeService,
  buildLocalForgedFighters,
  validateForgeRequest,
} from './forgeService.js';
import type { ForgeApiResponse } from './forgeTypes.js';
import { GeminiBanterService } from './geminiBanterService.js';
import { BanterBudgetGuard } from './rateLimiter.js';
import type { BanterApiResponse, HealthApiResponse } from './types.js';
import {
  buildLocalFallbackBanter,
  validateBanterRequest,
} from './validation.js';

export interface CreateServerAppOptions {
  banterService: GeminiBanterService;
  forgeService?: GeminiForgeService;
  budgetGuard?: BanterBudgetGuard;
  staticDir?: string;
}

export function createServerApp(options: CreateServerAppOptions): Express {
  const app = express();
  const budgetGuard =
    options.budgetGuard ?? new BanterBudgetGuard({ maxCallsPerMatch: 15 });
  const forgeService = options.forgeService ?? new GeminiForgeService();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    const models = options.banterService.getModelInfo();
    const payload: HealthApiResponse = {
      ok: true,
      aiConfigured: options.banterService.isConfigured(),
      banterModel: models.banterModel,
      ttsModel: models.ttsModel,
      maxCallsPerMatch: budgetGuard.getMaxCallsPerMatch(),
    };
    res.json(payload);
  });

  app.post('/api/forge', async (req, res) => {
    const validated = validateForgeRequest(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const input = validated.data;
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const ipCheck = budgetGuard.checkAndConsumeIp(clientIp);
    if (!ipCheck.allowed) {
      res.setHeader(
        'Retry-After',
        String(ipCheck.retryAfterSeconds ?? 10),
      );
      const fallback = buildLocalForgedFighters(input);
      const payload: ForgeApiResponse = {
        player: fallback.player,
        rival: fallback.rival,
        source: 'local-fallback',
        latencyMs: 0,
        fallbackReason: 'rate_limited',
      };
      res.status(429).json(payload);
      return;
    }

    const result = await forgeService.forgeFighters(input);
    res.json(result);
  });

  app.post('/api/banter', async (req, res) => {
    const validated = validateBanterRequest(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const telemetry = validated.data;
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const ipCheck = budgetGuard.checkAndConsumeIp(clientIp);
    if (!ipCheck.allowed) {
      res.setHeader(
        'Retry-After',
        String(ipCheck.retryAfterSeconds ?? 10),
      );
      const fallback = buildLocalFallbackBanter(telemetry);
      const payload: BanterApiResponse = {
        dialogue: fallback.dialogue,
        style: fallback.style,
        event: telemetry.event,
        source: 'local-fallback',
        audioStatus: telemetry.includeAudio ? 'fallback' : 'muted',
        latencyMs: 0,
        callsUsed: 0,
        maxCallsPerMatch: budgetGuard.getMaxCallsPerMatch(),
        fallbackReason: 'rate_limited',
      };
      res.status(429).json(payload);
      return;
    }

    const matchCheck = budgetGuard.consumeMatchCall(telemetry.matchId);
    if (!matchCheck.allowed) {
      const fallback = buildLocalFallbackBanter(telemetry);
      const payload: BanterApiResponse = {
        dialogue: fallback.dialogue,
        style: fallback.style,
        event: telemetry.event,
        source: 'local-fallback',
        audioStatus: telemetry.includeAudio ? 'fallback' : 'muted',
        latencyMs: 0,
        callsUsed: matchCheck.callsUsed,
        maxCallsPerMatch: matchCheck.maxCallsPerMatch,
        fallbackReason: 'match_cap_reached',
      };
      res.status(200).json(payload);
      return;
    }

    const result = await options.banterService.generateBanter(
      telemetry,
      matchCheck.callsUsed,
    );
    res.json(result);
  });

  if (options.staticDir && fs.existsSync(options.staticDir)) {
    const indexHtmlPath = path.join(options.staticDir, 'index.html');
    app.use(express.static(options.staticDir));
    app.use((req, res, next) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api/') &&
        fs.existsSync(indexHtmlPath)
      ) {
        res.sendFile(indexHtmlPath);
        return;
      }
      next();
    });
  }

  return app;
}
