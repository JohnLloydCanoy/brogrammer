import { requireOptionalNativeModule } from "expo";
import { Linking, Platform } from "react-native";
import type {
  ExpoSpeechRecognitionErrorEvent,
  ExpoSpeechRecognitionNativeEventMap,
  ExpoSpeechRecognitionOptions,
  ExpoSpeechRecognitionResultEvent,
} from "expo-speech-recognition";

import {
  MIN_SEND_CONFIDENCE,
  MIN_STT_CONFIDENCE,
  OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE,
  isConfidenceAcceptable,
} from "../../constants/voiceAgentRules";

export const DEFAULT_STT_LOCALE = "en-US";
export {
  MIN_STT_CONFIDENCE,
  MIN_SEND_CONFIDENCE,
  OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE,
  isConfidenceAcceptable,
};
export const NORMAL_RESTART_DELAY_MS = 250;
export const RAPID_EMPTY_SESSION_MS = 1500;
export const STABLE_SESSION_MS = 3000;
export const MAX_RAPID_EMPTY_CONTINUOUS_SESSIONS = 3;
export const SPEECH_END_SETTLE_TIMEOUT_MS = 1200;
export const TRANSIENT_BACKOFF_MS = [500, 1000, 2000, 4000] as const;
export const MAX_CONSECUTIVE_TRANSIENT_ERRORS = 5;

export const OFFLINE_STT_UNAVAILABLE_MESSAGE =
  "Offline voice is unavailable in Expo Go. Use a Development Build APK for voice, or type commands below.";
export const OFFLINE_SPEECH_PACK_MISSING_MESSAGE =
  "Offline English speech pack is missing on this device. Install it in Android Speech settings to use hands-free voice, or keep typing below.";
export const STANDARD_STT_FALLBACK_NOTICE =
  "Offline English speech pack unavailable — using standard Android speech recognition.";

export interface SttTranscriptionResult {
  text: string;
  confidence: number;
  isFinal: boolean;
}

export interface SpeechSubscription {
  remove: () => void;
}

export type SpeechListenerEventName =
  | "start"
  | "end"
  | "speechstart"
  | "speechend"
  | "result"
  | "error"
  | "nomatch";

export interface SpeechRecognitionAdapter {
  start(options: ExpoSpeechRecognitionOptions): void;
  stop(): void;
  abort(): void;
  requestPermissionsAsync(): Promise<{ granted: boolean }>;
  supportsOnDeviceRecognition(): boolean;
  isRecognitionAvailable(): boolean;
  getSupportedLocales(options: Record<string, unknown>): Promise<{
    locales: string[];
    installedLocales: string[];
  }>;
  androidTriggerOfflineModelDownload?: (options: {
    locale: string;
  }) => Promise<{ status: string; message: string }>;
  addListener<K extends SpeechListenerEventName>(
    eventName: K,
    listener: (event: ExpoSpeechRecognitionNativeEventMap[K]) => void,
  ): SpeechSubscription;
}

export interface NativeSttRuntime {
  getOptionalNativeModule?: (name: string) => unknown;
}

export type OfflinePackCheckResult =
  | { ok: true }
  | { ok: false; reason: "unsupported" | "pack_missing"; message: string };

export type OfflinePackInstallResult =
  | { ok: true; method: "android_download"; status: string; message: string }
  | { ok: true; method: "settings"; status: "opened_settings"; message: string }
  | { ok: false; error: string };

export type SpeechPackPrepareStatus =
  | "ready"
  | "scheduled"
  | "triggered"
  | "unsupported"
  | "fallback"
  | "unavailable";

export interface SpeechPackPrepareResult {
  status: SpeechPackPrepareStatus;
  message: string;
}

export interface ContinuousSttCallbacks {
  onUtterance: (result: SttTranscriptionResult) => void;
  onInterimTranscript?: (text: string) => void;
  onSpeechStateChange?: (speaking: boolean) => void;
  onLowConfidenceDropped?: (result: SttTranscriptionResult) => void;
  onOfflinePackMissing?: (
    message: string,
    reason?: "unsupported" | "pack_missing",
  ) => void;
  onSttFallback?: (reason: "unsupported" | "pack_missing", message: string) => void;
  onError?: (error: Error) => void;
}

export interface SttDependencies {
  speechModule?: SpeechRecognitionAdapter;
  isNativeAvailable?: () => boolean;
  locale?: string;
  minConfidence?: number;
  normalRestartDelayMs?: number;
  transientBackoffMs?: readonly number[];
  maxTransientErrors?: number;
  platformOs?: string;
  requireOfflineSpeech?: boolean;
}

interface SpeechRecognitionRequiredModule {
  ExpoSpeechRecognitionModule: SpeechRecognitionAdapter;
}

function getDefaultSpeechAdapter(): SpeechRecognitionAdapter {
  // Load lazily so Expo Go and Node Jest never trigger eager requireNativeModule().
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require("expo-speech-recognition") as SpeechRecognitionRequiredModule;
  return mod.ExpoSpeechRecognitionModule;
}

/** Return true when the ExpoSpeechRecognition native module is linked (false in Expo Go). */
export function isNativeSttAvailable(runtime?: NativeSttRuntime): boolean {
  const getter = runtime?.getOptionalNativeModule ?? requireOptionalNativeModule;
  return Boolean(getter("ExpoSpeechRecognition"));
}

/** Return true if any installed offline locale is English (`en`, `en-US`, `en_GB`, etc.). */
export function hasInstalledEnglishLocale(installedLocales: readonly string[]): boolean {
  return installedLocales.some((locale) => /^en(?:$|[-_])/i.test(locale.trim()));
}

/** Verify on-device recognition support and installed English offline speech pack. */
export async function checkOfflineEnglishSpeechPack(
  adapter: SpeechRecognitionAdapter = getDefaultSpeechAdapter(),
): Promise<OfflinePackCheckResult> {
  if (!adapter.isRecognitionAvailable() || !adapter.supportsOnDeviceRecognition()) {
    return {
      ok: false,
      reason: "unsupported",
      message: OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE,
    };
  }

  try {
    const { installedLocales } = await adapter.getSupportedLocales({});
    if (
      Array.isArray(installedLocales) &&
      installedLocales.length > 0 &&
      !hasInstalledEnglishLocale(installedLocales)
    ) {
      return {
        ok: false,
        reason: "pack_missing",
        message: OFFLINE_SPEECH_PACK_MISSING_MESSAGE,
      };
    }
  } catch {
    // Android 12 and some OEM speech services throw or omit installedLocales;
    // start({ requiresOnDeviceRecognition: true }) enforces offline-only at runtime.
  }

  return { ok: true };
}

/** Trigger Android offline English speech-pack download or open device settings. */
export async function triggerOfflineSpeechPackInstall(
  adapter?: SpeechRecognitionAdapter,
  openSettings: () => Promise<void> = () => Linking.openSettings(),
  platformOs: string = Platform.OS,
  options: { openSettingsOnly?: boolean } = {},
): Promise<OfflinePackInstallResult> {
  const speech = adapter ?? (isNativeSttAvailable() ? getDefaultSpeechAdapter() : undefined);

  if (
    !options.openSettingsOnly &&
    platformOs === "android" &&
    speech?.androidTriggerOfflineModelDownload
  ) {
    try {
      const res = await speech.androidTriggerOfflineModelDownload({
        locale: DEFAULT_STT_LOCALE,
      });
      return {
        ok: true,
        method: "android_download",
        status: res.status || "opened_dialog",
        message:
          res.message || "Opened offline English speech-pack installer.",
      };
    } catch {
      // Fall through to opening device settings when direct download dialog is unavailable.
    }
  }

  try {
    await openSettings();
    return {
      ok: true,
      method: "settings",
      status: "opened_settings",
      message: "Opened device settings to install the offline English speech pack.",
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not open speech settings.",
    };
  }
}

/**
 * Non-fatally check and trigger Android offline English speech-pack download
 * during unified Resources Download without navigating away to OS settings.
 */
export async function prepareOfflineEnglishSpeechPack(
  adapter?: SpeechRecognitionAdapter,
  platformOs: string = Platform.OS,
): Promise<SpeechPackPrepareResult> {
  const speech = adapter ?? (isNativeSttAvailable() ? getDefaultSpeechAdapter() : undefined);
  if (!speech) {
    return {
      status: "unavailable",
      message: "Speech recognition requires a Development Build APK.",
    };
  }

  const check = await checkOfflineEnglishSpeechPack(speech);
  if (check.ok) {
    return {
      status: "ready",
      message: "Offline English speech pack ready.",
    };
  }

  if (check.reason === "unsupported") {
    return {
      status: "unsupported",
      message:
        "On-device speech pack unavailable on this phone; standard Android speech will be used.",
    };
  }

  if (platformOs === "android" && speech.androidTriggerOfflineModelDownload) {
    try {
      const res = await speech.androidTriggerOfflineModelDownload({
        locale: DEFAULT_STT_LOCALE,
      });
      if (res.status === "download_success") {
        return {
          status: "ready",
          message: "Offline English speech pack downloaded.",
        };
      }
      if (res.status === "download_scheduled") {
        return {
          status: "scheduled",
          message: "Offline English speech pack download scheduled in background.",
        };
      }
      return {
        status: "triggered",
        message:
          res.message || "Opened Android offline English speech-pack installer.",
      };
    } catch {
      // Fall through to non-fatal adaptive fallback notice.
    }
  }

  return {
    status: "fallback",
    message:
      "Offline English speech pack could not be downloaded automatically; standard Android speech will be used.",
  };
}

export class OfflineSttEngine {
  private readonly deps: SttDependencies;
  private readonly locale: string;
  private readonly minConfidence: number;
  private readonly normalRestartDelayMs: number;
  private readonly transientBackoffMs: readonly number[];
  private readonly maxTransientErrors: number;

  private callbacks: ContinuousSttCallbacks | null = null;
  private subscriptions: SpeechSubscription[] = [];
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private speechEndSettleTimer: ReturnType<typeof setTimeout> | null = null;

  private running = false;
  private paused = false;
  private mutedForTts = false;
  private pausedForProcessing = false;
  private recognizing = false;
  private speechActive = false;
  private hasInterimText = false;
  private requireOfflineSpeech: boolean;
  private useOnDeviceRecognition = true;
  private useContinuousRecognition = true;
  private receivedResultInSession = false;
  private attemptedStandardFallback = false;
  private fallbackNotifiedThisRun = false;
  private muteEpoch = 0;
  private sessionEpoch = 0;
  private pendingEnds = 0;
  private sessionStartedAt = 0;
  private consecutiveRapidEmptySessions = 0;
  private consecutiveTransientErrors = 0;

  constructor(deps: SttDependencies = {}) {
    this.deps = deps;
    this.locale = deps.locale ?? DEFAULT_STT_LOCALE;
    this.minConfidence = deps.minConfidence ?? MIN_STT_CONFIDENCE;
    this.normalRestartDelayMs = deps.normalRestartDelayMs ?? NORMAL_RESTART_DELAY_MS;
    this.transientBackoffMs = deps.transientBackoffMs ?? TRANSIENT_BACKOFF_MS;
    this.maxTransientErrors =
      deps.maxTransientErrors ?? MAX_CONSECUTIVE_TRANSIENT_ERRORS;
    this.requireOfflineSpeech = deps.requireOfflineSpeech ?? false;
  }

  setRequireOfflineSpeech(required: boolean): void {
    this.requireOfflineSpeech = required;
  }

  private getAdapter(): SpeechRecognitionAdapter {
    return this.deps.speechModule ?? getDefaultSpeechAdapter();
  }

  private isGated(): boolean {
    return this.mutedForTts || this.pausedForProcessing;
  }

  private clearRestartTimer(): void {
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private clearSpeechEndSettleTimer(): void {
    if (this.speechEndSettleTimer !== null) {
      clearTimeout(this.speechEndSettleTimer);
      this.speechEndSettleTimer = null;
    }
  }

  private setSpeechActive(next: boolean): void {
    if (this.speechActive === next) {
      return;
    }
    this.speechActive = next;
    this.callbacks?.onSpeechStateChange?.(next);
  }

  private clearInterim(): void {
    this.clearSpeechEndSettleTimer();
    this.hasInterimText = false;
    this.callbacks?.onInterimTranscript?.("");
  }

  private recordSessionEnded(): { rapidEmpty: boolean } {
    const elapsed =
      this.sessionStartedAt > 0 ? Date.now() - this.sessionStartedAt : Infinity;
    if (this.receivedResultInSession || elapsed >= STABLE_SESSION_MS) {
      this.consecutiveRapidEmptySessions = 0;
      this.consecutiveTransientErrors = 0;
      return { rapidEmpty: false };
    }
    if (!this.receivedResultInSession && elapsed < RAPID_EMPTY_SESSION_MS) {
      this.consecutiveRapidEmptySessions += 1;
      return { rapidEmpty: true };
    }
    return { rapidEmpty: false };
  }

  private computeRestartDelay(baseDelayMs: number, rapidEmpty: boolean): number {
    if (rapidEmpty && this.consecutiveRapidEmptySessions >= 2) {
      const idx = Math.min(
        this.consecutiveRapidEmptySessions - 2,
        this.transientBackoffMs.length - 1,
      );
      return this.transientBackoffMs[idx] ?? baseDelayMs;
    }
    return baseDelayMs;
  }

  private maybeFallbackFromContinuous(forceFallback: boolean): boolean {
    if (
      this.useContinuousRecognition &&
      !this.receivedResultInSession &&
      (forceFallback ||
        this.consecutiveRapidEmptySessions >= MAX_RAPID_EMPTY_CONTINUOUS_SESSIONS)
    ) {
      this.useContinuousRecognition = false;
      this.consecutiveRapidEmptySessions = 0;
      this.consecutiveTransientErrors = 0;
      return true;
    }
    return false;
  }

  private removeListeners(): void {
    for (const sub of this.subscriptions) {
      sub.remove();
    }
    this.subscriptions = [];
  }

  private stopLoopInternal(): void {
    this.running = false;
    this.paused = false;
    this.recognizing = false;
    this.muteEpoch += 1;
    this.pendingEnds = 0;
    this.consecutiveRapidEmptySessions = 0;
    this.sessionStartedAt = 0;
    this.clearRestartTimer();
    this.clearSpeechEndSettleTimer();
    this.setSpeechActive(false);
    this.clearInterim();
    this.removeListeners();
  }

  private startRecognitionTurn(): void {
    if (!this.running || this.paused || this.isGated() || this.recognizing) {
      return;
    }
    const adapter = this.getAdapter();
    this.sessionEpoch = this.muteEpoch;
    this.sessionStartedAt = Date.now();
    this.receivedResultInSession = false;
    this.hasInterimText = false;
    this.clearSpeechEndSettleTimer();
    this.recognizing = true;
    adapter.start({
      lang: this.locale,
      requiresOnDeviceRecognition: this.useOnDeviceRecognition,
      interimResults: true,
      continuous: this.useContinuousRecognition,
      addsPunctuation: true,
    });
  }

  private scheduleRestart(delayMs: number): void {
    if (!this.running || this.paused || this.isGated() || this.restartTimer !== null) {
      return;
    }
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.startRecognitionTurn();
    }, delayMs);
  }

  private handleResultEvent = (event: ExpoSpeechRecognitionResultEvent): void => {
    if (
      !this.running ||
      this.paused ||
      this.isGated() ||
      this.sessionEpoch !== this.muteEpoch
    ) {
      return;
    }

    this.receivedResultInSession = true;
    const best = event.results[0];
    const text = best?.transcript?.trim() ?? "";

    if (!event.isFinal) {
      if (text) {
        this.clearSpeechEndSettleTimer();
        this.hasInterimText = true;
        this.setSpeechActive(true);
        this.callbacks?.onInterimTranscript?.(text);
      }
      return;
    }

    this.clearSpeechEndSettleTimer();
    this.setSpeechActive(false);
    this.clearInterim();
    if (!text) {
      return;
    }

    const confidence = typeof best.confidence === "number" ? best.confidence : -1;
    const result: SttTranscriptionResult = { text, confidence, isFinal: true };
    if (!isConfidenceAcceptable(confidence, this.minConfidence)) {
      this.callbacks?.onLowConfidenceDropped?.(result);
      return;
    }

    this.consecutiveTransientErrors = 0;
    this.consecutiveRapidEmptySessions = 0;
    this.callbacks?.onUtterance(result);
  };

  private handleErrorEvent = (event: ExpoSpeechRecognitionErrorEvent): void => {
    if (!this.running) {
      return;
    }
    if (event.error === "aborted") {
      return;
    }
    const wasRecognizing = this.recognizing;
    this.recognizing = false;
    if (wasRecognizing) {
      // Android onError() always emits a trailing "end" event asynchronously.
      this.pendingEnds += 1;
    }
    this.clearSpeechEndSettleTimer();
    this.setSpeechActive(false);
    this.clearInterim();

    if (event.error === "no-speech" || event.error === "speech-timeout") {
      const { rapidEmpty } = this.recordSessionEnded();
      if (this.maybeFallbackFromContinuous(false)) {
        this.scheduleRestart(this.normalRestartDelayMs);
        return;
      }
      this.scheduleRestart(
        this.computeRestartDelay(this.normalRestartDelayMs, rapidEmpty),
      );
      return;
    }

    if (
      event.error === "language-not-supported" ||
      event.error === "service-not-allowed"
    ) {
      if (
        !this.requireOfflineSpeech &&
        this.useOnDeviceRecognition &&
        !this.attemptedStandardFallback
      ) {
        this.useOnDeviceRecognition = false;
        this.attemptedStandardFallback = true;
        if (!this.fallbackNotifiedThisRun) {
          this.fallbackNotifiedThisRun = true;
          this.callbacks?.onSttFallback?.(
            "pack_missing",
            STANDARD_STT_FALLBACK_NOTICE,
          );
        }
        this.scheduleRestart(this.normalRestartDelayMs);
        return;
      }

      const cb = this.callbacks;
      this.stopLoopInternal();
      if (this.requireOfflineSpeech) {
        cb?.onOfflinePackMissing?.(
          OFFLINE_SPEECH_PACK_MISSING_MESSAGE,
          "pack_missing",
        );
        cb?.onError?.(new Error(OFFLINE_SPEECH_PACK_MISSING_MESSAGE));
      } else {
        cb?.onError?.(
          new Error(
            event.message ||
              "Speech recognition is not supported on this device.",
          ),
        );
      }
      return;
    }

    if (event.error === "not-allowed") {
      const cb = this.callbacks;
      this.stopLoopInternal();
      cb?.onError?.(
        new Error("Microphone or speech recognition permission was denied."),
      );
      return;
    }

    if (
      (event.error === "audio-capture" || event.error === "client") &&
      this.maybeFallbackFromContinuous(true)
    ) {
      this.scheduleRestart(this.normalRestartDelayMs);
      return;
    }

    this.consecutiveTransientErrors += 1;
    if (this.consecutiveTransientErrors >= this.maxTransientErrors) {
      const cb = this.callbacks;
      this.stopLoopInternal();
      cb?.onError?.(
        new Error(
          event.message ||
            "Speech recognition stopped after repeated errors. Tap Mic to retry.",
        ),
      );
      return;
    }

    const idx = Math.min(
      this.consecutiveTransientErrors - 1,
      this.transientBackoffMs.length - 1,
    );
    const delayMs = this.transientBackoffMs[idx] ?? this.normalRestartDelayMs;
    this.scheduleRestart(delayMs);
  };

  private registerListeners(adapter: SpeechRecognitionAdapter): void {
    this.removeListeners();
    this.subscriptions = [
      adapter.addListener("start", () => {
        this.recognizing = true;
        this.pendingEnds = 0;
        this.sessionStartedAt = Date.now();
      }),
      adapter.addListener("speechstart", () => {
        // Ignore raw Android speechstart noise so the orb only turns green on verified interim words.
      }),
      adapter.addListener("speechend", () => {
        if (!this.hasInterimText) {
          this.setSpeechActive(false);
          return;
        }
        this.clearSpeechEndSettleTimer();
        this.speechEndSettleTimer = setTimeout(() => {
          this.speechEndSettleTimer = null;
          this.setSpeechActive(false);
          this.clearInterim();
        }, SPEECH_END_SETTLE_TIMEOUT_MS);
      }),
      adapter.addListener("result", this.handleResultEvent),
      adapter.addListener("nomatch", () => {
        this.clearSpeechEndSettleTimer();
        this.setSpeechActive(false);
        this.clearInterim();
        if (!this.useContinuousRecognition) {
          this.recognizing = false;
          this.scheduleRestart(this.normalRestartDelayMs);
        }
      }),
      adapter.addListener("error", this.handleErrorEvent),
      adapter.addListener("end", () => {
        if (this.pendingEnds > 0) {
          this.pendingEnds -= 1;
          return;
        }
        this.recognizing = false;
        this.clearSpeechEndSettleTimer();
        this.setSpeechActive(false);
        this.clearInterim();
        const { rapidEmpty } = this.recordSessionEnded();
        if (this.maybeFallbackFromContinuous(false)) {
          this.scheduleRestart(this.normalRestartDelayMs);
          return;
        }
        this.scheduleRestart(
          this.computeRestartDelay(this.normalRestartDelayMs, rapidEmpty),
        );
      }),
    ];
  }

  async startContinuous(callbacks: ContinuousSttCallbacks): Promise<void> {
    if (this.running) {
      return;
    }

    const nativeOk = (this.deps.isNativeAvailable ?? isNativeSttAvailable)();
    if (!nativeOk) {
      throw new Error(OFFLINE_STT_UNAVAILABLE_MESSAGE);
    }

    const adapter = this.getAdapter();
    const perm = await adapter.requestPermissionsAsync();
    if (!perm.granted) {
      throw new Error("Microphone permission is required for voice commands.");
    }

    this.useContinuousRecognition = true;
    this.receivedResultInSession = false;
    this.attemptedStandardFallback = false;
    this.fallbackNotifiedThisRun = false;
    const packCheck = await checkOfflineEnglishSpeechPack(adapter);
    if (!packCheck.ok) {
      if (this.requireOfflineSpeech) {
        callbacks.onOfflinePackMissing?.(packCheck.message, packCheck.reason);
        throw new Error(packCheck.message);
      }
      if (!adapter.isRecognitionAvailable()) {
        throw new Error("Speech recognition is not available on this device.");
      }
      this.useOnDeviceRecognition = false;
      this.attemptedStandardFallback = true;
      this.fallbackNotifiedThisRun = true;
      callbacks.onSttFallback?.(packCheck.reason, STANDARD_STT_FALLBACK_NOTICE);
    } else {
      this.useOnDeviceRecognition = true;
    }

    this.callbacks = callbacks;
    this.running = true;
    this.paused = false;
    this.recognizing = false;
    this.pendingEnds = 0;
    this.sessionStartedAt = 0;
    this.consecutiveRapidEmptySessions = 0;
    this.consecutiveTransientErrors = 0;
    this.muteEpoch += 1;

    this.registerListeners(adapter);
    if (!this.isGated()) {
      this.startRecognitionTurn();
    }
  }

  pauseContinuous(): void {
    if (!this.running || this.paused) {
      return;
    }
    this.paused = true;
    this.muteEpoch += 1;
    this.clearRestartTimer();
    this.clearSpeechEndSettleTimer();
    this.setSpeechActive(false);
    this.clearInterim();
    if (this.recognizing) {
      this.recognizing = false;
      this.pendingEnds += 1;
      this.getAdapter().abort();
    }
  }

  async resumeContinuous(): Promise<void> {
    if (!this.running || !this.paused) {
      return;
    }
    this.paused = false;
    this.pausedForProcessing = false;
    this.consecutiveTransientErrors = 0;
    if (!this.isGated()) {
      this.startRecognitionTurn();
    }
  }

  async stopContinuous(): Promise<SttTranscriptionResult | null> {
    if (!this.running) {
      return null;
    }
    const wasRecognizing = this.recognizing;
    this.stopLoopInternal();
    this.callbacks = null;
    if (wasRecognizing) {
      this.getAdapter().abort();
    }
    return null;
  }

  cancelRecording(): void {
    const wasRecognizing = this.recognizing;
    this.stopLoopInternal();
    this.callbacks = null;
    if (wasRecognizing) {
      this.getAdapter().abort();
    }
  }

  setMutedForTts(muted: boolean): void {
    if (this.mutedForTts === muted) {
      return;
    }
    const wasGated = this.isGated();
    this.mutedForTts = muted;
    this.syncGateTransition(wasGated);
  }

  setPausedForProcessing(paused: boolean): void {
    if (this.pausedForProcessing === paused) {
      return;
    }
    const wasGated = this.isGated();
    this.pausedForProcessing = paused;
    this.syncGateTransition(wasGated);
  }

  private syncGateTransition(wasGated: boolean): void {
    const nowGated = this.isGated();
    if (!wasGated && nowGated) {
      this.muteEpoch += 1;
      this.clearRestartTimer();
      this.clearSpeechEndSettleTimer();
      this.setSpeechActive(false);
      this.clearInterim();
      if (this.recognizing) {
        this.recognizing = false;
        this.pendingEnds += 1;
        this.getAdapter().abort();
      }
      return;
    }

    if (wasGated && !nowGated && this.running && !this.paused) {
      this.scheduleRestart(this.normalRestartDelayMs);
    }
  }

  async release(): Promise<void> {
    this.cancelRecording();
  }
}
