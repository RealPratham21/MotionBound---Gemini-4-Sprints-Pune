import { GoogleGenAI } from '@google/genai';
import {
  BANTER_JSON_SCHEMA,
  buildBanterSystemInstruction,
  buildBanterUserPrompt,
} from './prompts.js';
import type { BanterApiResponse, BanterTelemetryRequest } from './types.js';
import {
  buildLocalFallbackBanter,
  parseAndValidateModelOutput,
} from './validation.js';

export interface MinimalInteractionResult {
  output_text?: string;
  output_audio?: {
    data?: string;
    mime_type?: string;
  };
}

export interface GenAiInteractionsClient {
  interactions: {
    create(params: Record<string, unknown>): Promise<MinimalInteractionResult>;
  };
}

export interface GeminiBanterServiceConfig {
  apiKey?: string;
  banterModel?: string;
  ttsModel?: string;
  ttsVoice?: string;
  textTimeoutMs?: number;
  ttsTimeoutMs?: number;
  maxCallsPerMatch?: number;
  clientOverride?: GenAiInteractionsClient | null;
}

const DEFAULT_BANTER_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const DEFAULT_TTS_VOICE = 'Puck';
const DEFAULT_TEXT_TIMEOUT_MS = 4_500;
const DEFAULT_TTS_TIMEOUT_MS = 7_500;

function isUsableApiKey(key: string | undefined): key is string {
  if (!key) return false;
  const trimmed = key.trim();
  if (!trimmed) return false;
  const lowered = trimmed.toLowerCase();
  if (
    lowered === 'your_gemini_api_key_here' ||
    lowered.startsWith('your_') ||
    lowered === 'changeme'
  ) {
    return false;
  }
  return true;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label}_timeout`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export class GeminiBanterService {
  private readonly client: GenAiInteractionsClient | null;
  private readonly banterModel: string;
  private readonly ttsModel: string;
  private readonly ttsVoice: string;
  private readonly textTimeoutMs: number;
  private readonly ttsTimeoutMs: number;
  private readonly maxCallsPerMatch: number;

  constructor(config: GeminiBanterServiceConfig = {}) {
    this.banterModel = config.banterModel?.trim() || DEFAULT_BANTER_MODEL;
    this.ttsModel = config.ttsModel?.trim() || DEFAULT_TTS_MODEL;
    this.ttsVoice = config.ttsVoice?.trim() || DEFAULT_TTS_VOICE;
    this.textTimeoutMs = config.textTimeoutMs ?? DEFAULT_TEXT_TIMEOUT_MS;
    this.ttsTimeoutMs = config.ttsTimeoutMs ?? DEFAULT_TTS_TIMEOUT_MS;
    this.maxCallsPerMatch = config.maxCallsPerMatch ?? 15;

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

  isConfigured(): boolean {
    return this.client !== null;
  }

  getModelInfo(): { banterModel: string; ttsModel: string } {
    return {
      banterModel: this.banterModel,
      ttsModel: this.ttsModel,
    };
  }

  async generateBanter(
    telemetry: BanterTelemetryRequest,
    callsUsed: number,
  ): Promise<BanterApiResponse> {
    const startedAt = Date.now();

    if (!this.client) {
      return this.makeFallbackResponse(
        telemetry,
        callsUsed,
        startedAt,
        'missing_api_key',
      );
    }

    let parsedText: { dialogue: string; spokenText: string; style: string };
    try {
      const textInteraction = await withTimeout(
        this.client.interactions.create({
          model: this.banterModel,
          system_instruction: buildBanterSystemInstruction(telemetry),
          input: buildBanterUserPrompt(telemetry),
          store: false,
          generation_config: {
            thinking_level: 'minimal',
            max_output_tokens: 140,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: BANTER_JSON_SCHEMA,
          },
        }),
        this.textTimeoutMs,
        'banter_text',
      );

      const validated = parseAndValidateModelOutput(
        textInteraction.output_text,
        telemetry.recentLines,
      );
      if (!validated.ok) {
        return this.makeFallbackResponse(
          telemetry,
          callsUsed,
          startedAt,
          `invalid_output:${validated.reason}`,
        );
      }
      parsedText = validated.data;
    } catch (err) {
      const reason =
        err instanceof Error && err.message.endsWith('_timeout')
          ? 'text_timeout'
          : 'gemini_text_error';
      console.warn(
        `[banter] Text generation fallback (${reason}):`,
        err instanceof Error ? err.message : String(err),
      );
      return this.makeFallbackResponse(telemetry, callsUsed, startedAt, reason);
    }

    if (!telemetry.includeAudio) {
      return {
        dialogue: parsedText.dialogue,
        style: parsedText.style,
        event: telemetry.event,
        source: 'gemini-live',
        audioStatus: 'muted',
        model: this.banterModel,
        ttsModel: this.ttsModel,
        latencyMs: Date.now() - startedAt,
        callsUsed,
        maxCallsPerMatch: this.maxCallsPerMatch,
      };
    }

    try {
      const selectedVoice = telemetry.roster?.rivalVoice || this.ttsVoice;
      const ttsParams: Record<string, unknown> = {
        model: this.ttsModel,
        api_version: 'v1beta',
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice: selectedVoice }],
        },
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text: parsedText.spokenText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: parsedText.style,
                  },
                ],
              },
            ],
          },
        ],
      };

      const ttsInteraction = await withTimeout(
        this.client.interactions.create(ttsParams),
        this.ttsTimeoutMs,
        'banter_tts',
      );

      const audioBase64 = ttsInteraction.output_audio?.data;
      const audioMimeType =
        ttsInteraction.output_audio?.mime_type || 'audio/wav';

      if (audioBase64 && audioBase64.length > 0) {
        return {
          dialogue: parsedText.dialogue,
          style: parsedText.style,
          event: telemetry.event,
          source: 'gemini-live',
          audioStatus: 'gemini-tts',
          audioBase64,
          audioMimeType,
          model: this.banterModel,
          ttsModel: this.ttsModel,
          latencyMs: Date.now() - startedAt,
          callsUsed,
          maxCallsPerMatch: this.maxCallsPerMatch,
        };
      }
    } catch (err) {
      const detail =
        err && typeof err === 'object' && 'body' in err
          ? JSON.stringify((err as { body?: unknown }).body)
          : err instanceof Error
            ? err.message
            : String(err);
      console.warn('[banter] TTS failed, returning live text-only:', detail);
    }

    return {
      dialogue: parsedText.dialogue,
      style: parsedText.style,
      event: telemetry.event,
      source: 'gemini-live',
      audioStatus: 'text-only',
      model: this.banterModel,
      ttsModel: this.ttsModel,
      latencyMs: Date.now() - startedAt,
      callsUsed,
      maxCallsPerMatch: this.maxCallsPerMatch,
    };
  }

  private makeFallbackResponse(
    telemetry: BanterTelemetryRequest,
    callsUsed: number,
    startedAt: number,
    fallbackReason: string,
  ): BanterApiResponse {
    const fallback = buildLocalFallbackBanter(telemetry);
    return {
      dialogue: fallback.dialogue,
      style: fallback.style,
      event: telemetry.event,
      source: 'local-fallback',
      audioStatus: telemetry.includeAudio ? 'fallback' : 'muted',
      model: this.banterModel,
      ttsModel: this.ttsModel,
      latencyMs: Date.now() - startedAt,
      callsUsed,
      maxCallsPerMatch: this.maxCallsPerMatch,
      fallbackReason,
    };
  }
}
