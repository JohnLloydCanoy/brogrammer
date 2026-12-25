import { NativeModules, TurboModuleRegistry } from "react-native";
import {
  formatLocalModelPrompt,
  type LocalModelId,
  type LocalModelSpec,
} from "../../constants/localModels";
import {
  VOICE_ACTION_ARRAY_GBNF,
  VOICE_AGENT_SYSTEM_PROMPT,
  VOICE_CONFIRMATION_GBNF,
  VOICE_CONFIRMATION_SYSTEM_PROMPT,
  formatVoiceAgentUserMessage,
  formatVoiceConfirmationUserMessage,
  type VoiceConfirmTarget,
  type VoiceLiveStateSnapshot,
} from "../../constants/voiceAgentRules";
import {
  parseVoiceActionResponse,
  parseVoiceConfirmationResponse,
  type ParseVoiceActionsResult,
  type ParseVoiceConfirmationResult,
} from "../voice/voiceAgentParser";
import {
  LIVE_VOICE_GBNF,
  LIVE_VOICE_SYSTEM_PROMPT,
  computeLiveVoiceMaxTokens,
  formatLiveVoiceUserMessage,
  parseLiveVoiceResponse,
  type LiveVoicePromptInput,
  type ParseLiveVoiceResult,
} from "../voice/speechCleaner";

export const LOCAL_LLM_UNAVAILABLE_MESSAGE =
  "On-device AI voice requires a Development Build APK (llama.rn is unavailable in Expo Go). You can continue typing below.";

export const DEFAULT_LLM_N_CTX = 1536;
export const DEFAULT_LLM_KV_CACHE_TYPE = "q8_0" as const;
export const DEFAULT_LLM_N_GPU_LAYERS = 0;
export const DEFAULT_LLM_TEMPERATURE = 0.1;
export const DEFAULT_ACTION_MAX_TOKENS = 256;
export const DEFAULT_CONFIRM_MAX_TOKENS = 24;

export interface NativeLlmRuntime {
  nativeModules?: Record<string, unknown>;
  turboModuleRegistry?: { get?: (name: string) => unknown };
}

export type LocalLlmStatus = "unloaded" | "loading" | "ready" | "error";

export interface LlamaInitParams {
  model: string;
  n_ctx?: number;
  cache_type_k?: "f16" | "q8_0" | "q4_0";
  cache_type_v?: "f16" | "q8_0" | "q4_0";
  n_gpu_layers?: number;
  use_mlock?: boolean;
}

export interface LlamaCompletionParams {
  prompt: string;
  grammar?: string;
  n_predict?: number;
  temperature?: number;
  stop?: string[];
}

export interface LlamaCompletionResult {
  text: string;
}

export interface LlamaLikeContext {
  completion(params: LlamaCompletionParams): Promise<LlamaCompletionResult>;
  release(): Promise<void>;
}

export interface LocalLlmDeps {
  initLlama?: (params: LlamaInitParams) => Promise<LlamaLikeContext>;
  isNativeAvailable?: () => boolean;
  nCtx?: number;
  kvCacheType?: "f16" | "q8_0" | "q4_0";
  nGpuLayers?: number;
}

interface LlamaRequiredModule {
  initLlama: (params: LlamaInitParams) => Promise<LlamaLikeContext>;
}

/** Return true when the `RNLlama` native module is linked (false in Expo Go). */
export function isNativeLlmAvailable(runtime?: NativeLlmRuntime): boolean {
  const mods =
    runtime?.nativeModules ?? (NativeModules as Record<string, unknown> | undefined);
  const turbo = runtime?.turboModuleRegistry ?? TurboModuleRegistry;
  return Boolean(turbo?.get?.("RNLlama") ?? mods?.RNLlama);
}

async function defaultInitLlama(params: LlamaInitParams): Promise<LlamaLikeContext> {
  // Load llama.rn lazily so Expo Go never crashes evaluating native JSI bindings.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require("llama.rn") as LlamaRequiredModule;
  return mod.initLlama(params);
}

export class LocalLlmEngine {
  private readonly deps: LocalLlmDeps;
  private status: LocalLlmStatus = "unloaded";
  private context: LlamaLikeContext | null = null;
  private loadedModel: LocalModelSpec | null = null;
  private loadedUri: string | null = null;
  private loadPromise: Promise<void> | null = null;
  private inferenceQueue: Promise<unknown> = Promise.resolve();

  constructor(deps: LocalLlmDeps = {}) {
    this.deps = deps;
  }

  getStatus(): LocalLlmStatus {
    return this.status;
  }

  getLoadedModelId(): LocalModelId | null {
    return this.loadedModel?.id ?? null;
  }

  async ensureLoaded(model: LocalModelSpec, fileUri: string): Promise<void> {
    if (
      this.context !== null &&
      this.status === "ready" &&
      this.loadedModel?.id === model.id &&
      this.loadedUri === fileUri
    ) {
      return;
    }

    if (this.loadPromise !== null) {
      await this.loadPromise;
      if (
        this.context !== null &&
        this.status === "ready" &&
        this.loadedModel?.id === model.id &&
        this.loadedUri === fileUri
      ) {
        return;
      }
    }

    const nativeOk = (this.deps.isNativeAvailable ?? isNativeLlmAvailable)();
    if (!nativeOk) {
      this.status = "error";
      throw new Error(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    }

    if (this.context !== null) {
      await this.unload();
    }

    this.status = "loading";
    const initFn = this.deps.initLlama ?? defaultInitLlama;
    const kvType = this.deps.kvCacheType ?? DEFAULT_LLM_KV_CACHE_TYPE;

    const pending = initFn({
      model: fileUri,
      n_ctx: this.deps.nCtx ?? DEFAULT_LLM_N_CTX,
      cache_type_k: kvType,
      cache_type_v: kvType,
      n_gpu_layers: this.deps.nGpuLayers ?? DEFAULT_LLM_N_GPU_LAYERS,
      use_mlock: false,
    })
      .then((ctx) => {
        this.context = ctx;
        this.loadedModel = model;
        this.loadedUri = fileUri;
        this.status = "ready";
      })
      .catch((err) => {
        this.context = null;
        this.loadedModel = null;
        this.loadedUri = null;
        this.status = "error";
        throw err;
      })
      .finally(() => {
        if (this.loadPromise === pending) {
          this.loadPromise = null;
        }
      });

    this.loadPromise = pending;
    await pending;
  }

  async unload(): Promise<void> {
    if (this.loadPromise !== null) {
      try {
        await this.loadPromise;
      } catch {
        // Load failure already cleared context/model state.
      }
    }

    try {
      await this.inferenceQueue;
    } catch {
      // Caller of the failed completion already observed its error.
    }

    const ctx = this.context;
    this.context = null;
    this.loadedModel = null;
    this.loadedUri = null;
    this.status = "unloaded";

    if (ctx !== null) {
      await ctx.release();
    }
  }

  async complete(params: {
    systemPrompt: string;
    userMessage: string;
    grammar?: string;
    nPredict?: number;
    temperature?: number;
  }): Promise<string> {
    const run = this.inferenceQueue.then(async () => {
      if (this.context === null || this.loadedModel === null || this.status !== "ready") {
        throw new Error("Local LLM is not loaded.");
      }
      const prompt = formatLocalModelPrompt(
        this.loadedModel.template,
        params.systemPrompt,
        params.userMessage,
      );
      const result = await this.context.completion({
        prompt,
        grammar: params.grammar,
        n_predict: params.nPredict ?? DEFAULT_ACTION_MAX_TOKENS,
        temperature: params.temperature ?? DEFAULT_LLM_TEMPERATURE,
        stop: [...this.loadedModel.stopTokens],
      });
      return result.text;
    });

    this.inferenceQueue = run.catch(() => undefined);
    return run;
  }

  async inferActions(
    snapshot: VoiceLiveStateSnapshot,
    transcript: string,
  ): Promise<ParseVoiceActionsResult> {
    const text = await this.complete({
      systemPrompt: VOICE_AGENT_SYSTEM_PROMPT,
      userMessage: formatVoiceAgentUserMessage(snapshot, transcript),
      grammar: VOICE_ACTION_ARRAY_GBNF,
      nPredict: DEFAULT_ACTION_MAX_TOKENS,
      temperature: DEFAULT_LLM_TEMPERATURE,
    });
    return parseVoiceActionResponse(text, { mode: snapshot.mode });
  }

  async inferConfirmation(
    awaitingConfirm: Exclude<VoiceConfirmTarget, "none">,
    draft: string,
    transcript: string,
  ): Promise<ParseVoiceConfirmationResult> {
    const text = await this.complete({
      systemPrompt: VOICE_CONFIRMATION_SYSTEM_PROMPT,
      userMessage: formatVoiceConfirmationUserMessage(
        awaitingConfirm,
        draft,
        transcript,
      ),
      grammar: VOICE_CONFIRMATION_GBNF,
      nPredict: DEFAULT_CONFIRM_MAX_TOKENS,
      temperature: DEFAULT_LLM_TEMPERATURE,
    });
    return parseVoiceConfirmationResponse(text);
  }

  async inferLiveVoice(params: LiveVoicePromptInput): Promise<ParseLiveVoiceResult> {
    const combined = [params.draft, params.input].filter(Boolean).join(" ");
    const text = await this.complete({
      systemPrompt: LIVE_VOICE_SYSTEM_PROMPT,
      userMessage: formatLiveVoiceUserMessage(params),
      grammar: LIVE_VOICE_GBNF,
      nPredict: computeLiveVoiceMaxTokens(combined),
      temperature: DEFAULT_LLM_TEMPERATURE,
    });
    return parseLiveVoiceResponse(text);
  }
}
