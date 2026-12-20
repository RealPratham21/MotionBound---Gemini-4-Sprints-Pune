import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServerApp } from './app.js';
import { GeminiForgeService } from './forgeService.js';
import { GeminiBanterService } from './geminiBanterService.js';
import { BanterBudgetGuard } from './rateLimiter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');

const maxCallsPerMatch = Math.max(
  1,
  Math.min(30, Number(process.env.BANTER_MAX_CALLS_PER_MATCH || 15)),
);

const banterService = new GeminiBanterService({
  apiKey: process.env.GEMINI_API_KEY,
  banterModel: process.env.GEMINI_BANTER_MODEL,
  ttsModel: process.env.GEMINI_TTS_MODEL,
  ttsVoice: process.env.GEMINI_TTS_VOICE,
  maxCallsPerMatch,
});

const forgeService = new GeminiForgeService({
  apiKey: process.env.GEMINI_API_KEY,
  model: process.env.GEMINI_BANTER_MODEL,
});

const budgetGuard = new BanterBudgetGuard({
  maxCallsPerMatch,
});

const app = createServerApp({
  banterService,
  forgeService,
  budgetGuard,
  staticDir: distDir,
});

const isProd = process.env.NODE_ENV === 'production';
const rawPort = isProd
  ? process.env.PORT || '8080'
  : process.env.API_PORT || process.env.PORT || '8787';
const port = Number(rawPort) || 8787;
const host = '0.0.0.0';

app.listen(port, host, () => {
  const models = banterService.getModelInfo();
  console.log(
    `[motionbound-server] listening on http://${host}:${port} | ai=${
      banterService.isConfigured() ? 'LIVE' : 'MISSING_API_KEY'
    } | banter=${models.banterModel} | tts=${models.ttsModel}`,
  );
});
