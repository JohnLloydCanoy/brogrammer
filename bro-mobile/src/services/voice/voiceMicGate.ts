import type { RecorderStatus } from "./voiceLifecycle";
import type { VoiceFlowState } from "./voiceSignals";
import { OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE } from "../../constants/voiceAgentRules";
import type { TerminalChatState, TerminalProvider } from "../../types/protocol";
import type { LiveSendMode } from "./speechCleaner";

export const ACTION_BANNER_AUTO_CLEAR_MS = 4_000;

export const EXPO_GO_STT_NOTICE =
  "Offline voice is unavailable in Expo Go. Use a Development Build APK for voice, or type commands below.";
export const EXPO_GO_LLM_NOTICE =
  "On-device AI voice requires a Development Build APK (llama.rn is unavailable in Expo Go). You can continue typing below.";
export const OFFLINE_PACK_MISSING_NOTICE =
  "Offline English speech pack is missing on this device. Install it in Android Speech settings to use hands-free voice, or keep typing below.";
export const NO_MODEL_DOWNLOADED_NOTICE =
  "Pick and download resources in Settings → Resources Download to enable hands-free voice.";
export const MODEL_DOWNLOADING_NOTICE =
  "Resources are still downloading. You can keep typing while they finish.";
export const LIVE_VOICE_NO_LLM_HINT =
  "Live voice running with fast cleanup — download a local AI in Settings for smarter rewrites.";

export type BannerTone = "info" | "warning" | "error";

export type ComposerBannerActionKind =
  | "install_offline_pack"
  | "open_settings"
  | "cancel_confirm"
  | "dismiss_terminal_error";

export interface MicTapInput {
  flowState: VoiceFlowState;
  recorderStatus: RecorderStatus;
  isListening: boolean;
  nativeSttAvailable: boolean;
  nativeLlmAvailable: boolean;
  offlinePackMissing: boolean;
  activeModelId: string | null;
  downloadInProgress: boolean;
}

export type MicTapDecision =
  | { action: "confirm_send" }
  | { action: "confirm_end_session" }
  | { action: "pause" }
  | { action: "start"; notice?: string }
  | { action: "resume"; notice?: string }
  | { action: "open_model_settings"; tone: "info"; message: string }
  | { action: "prompt_offline_pack"; tone: "warning"; message: string }
  | { action: "notice"; tone: BannerTone; message: string };

export interface ComposerBannerInput {
  validationError: string | null;
  terminalError?: string | null;
  voiceError: string | null;
  modelLoadError: string | null;
  offlinePackMissing: boolean;
  offlinePackReason?: "unsupported" | "pack_missing" | null;
  offlinePackStatus?: string | null;
  voiceNotice: string | null;
  flowState: VoiceFlowState;
}

export interface ComposerBanner {
  tone: BannerTone;
  message: string;
  actionLabel?: string;
  actionKind?: ComposerBannerActionKind;
}

/**
 * Resolve the exact `0 ms` physical Mic-tap action or typing-first degradation
 * notice without invoking the LLM.
 */
export function resolveMicTapDecision(input: MicTapInput): MicTapDecision {
  if (input.flowState === "confirm_send") {
    return { action: "confirm_send" };
  }
  if (input.flowState === "confirm_end_session") {
    return { action: "confirm_end_session" };
  }
  if (input.isListening) {
    return { action: "pause" };
  }
  if (!input.nativeSttAvailable) {
    return { action: "notice", tone: "error", message: EXPO_GO_STT_NOTICE };
  }
  if (input.offlinePackMissing) {
    return {
      action: "prompt_offline_pack",
      tone: "warning",
      message: OFFLINE_PACK_MISSING_NOTICE,
    };
  }
  if (input.downloadInProgress) {
    return {
      action: "notice",
      tone: "info",
      message: MODEL_DOWNLOADING_NOTICE,
    };
  }
  const needsLlmHint = !input.nativeLlmAvailable || !input.activeModelId;
  const baseAction = input.recorderStatus === "paused" ? "resume" : "start";
  return needsLlmHint
    ? { action: baseAction, notice: LIVE_VOICE_NO_LLM_HINT }
    : { action: baseAction };
}

export interface AutoListenInput {
  nativeSttAvailable: boolean;
  nativeLlmAvailable: boolean;
  offlinePackMissing: boolean;
  activeModelId: string | null;
  downloadInProgress: boolean;
}

export type AutoListenDecision =
  | { action: "start"; warmLlm: boolean; notice?: string }
  | { action: "notice"; tone: BannerTone; message: string };

/** Resolve Auto-Listen startup behavior using the same typing-first rules as manual Live Mode. */
export function resolveAutoListenDecision(input: AutoListenInput): AutoListenDecision {
  const decision = resolveMicTapDecision({
    flowState: "normal",
    recorderStatus: "idle",
    isListening: false,
    ...input,
  });
  if (decision.action === "start" || decision.action === "resume") {
    const warmLlm = Boolean(input.nativeLlmAvailable && input.activeModelId);
    return decision.notice
      ? { action: "start", warmLlm, notice: decision.notice }
      : { action: "start", warmLlm };
  }
  if (decision.action === "prompt_offline_pack" || decision.action === "notice") {
    return { action: "notice", tone: decision.tone, message: decision.message };
  }
  return { action: "notice", tone: "info", message: LIVE_VOICE_NO_LLM_HINT };
}

/** Resolve the highest-priority actionable status/warning/error banner for CommandComposer. */
export function resolveComposerBanner(
  input: ComposerBannerInput,
): ComposerBanner | null {
  if (input.validationError) {
    return { tone: "error", message: input.validationError };
  }
  if (input.terminalError) {
    return {
      tone: "error",
      message: input.terminalError,
      actionLabel: "Dismiss",
      actionKind: "dismiss_terminal_error",
    };
  }
  if (input.offlinePackMissing) {
    const isUnsupported = input.offlinePackReason === "unsupported";
    const statusMessage = input.offlinePackStatus?.trim();
    const baseMessage = isUnsupported
      ? OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE
      : OFFLINE_PACK_MISSING_NOTICE;
    return {
      tone: "warning",
      message: statusMessage || baseMessage,
      actionLabel: isUnsupported ? "Open Settings" : "Install Offline Speech Pack",
      actionKind: isUnsupported ? "open_settings" : "install_offline_pack",
    };
  }
  if (input.modelLoadError) {
    return {
      tone: "error",
      message: input.modelLoadError,
      actionLabel: "Resources Settings",
      actionKind: "open_settings",
    };
  }
  if (input.voiceError) {
    return { tone: "error", message: input.voiceError };
  }
  if (
    input.flowState === "confirm_send" ||
    input.flowState === "confirm_end_session"
  ) {
    return {
      tone: "warning",
      message:
        input.voiceNotice ||
        (input.flowState === "confirm_send"
          ? "Confirm send?"
          : "Confirm end session?"),
      actionLabel: "Cancel",
      actionKind: "cancel_confirm",
    };
  }
  if (input.voiceNotice) {
    return { tone: "info", message: input.voiceNotice };
  }
  return null;
}

export type LiveCancelAction = "clear_draft" | "cancel_command" | "end_live";

export interface LiveCancelInput {
  draft: string;
  interimTranscript: string;
  isRestructuring: boolean;
  activeTaskId: string | null;
  activeProvider: TerminalProvider;
  activeChatState: TerminalChatState | null;
}

export function resolveLiveCancelAction(input: LiveCancelInput): LiveCancelAction {
  if (
    input.draft.trim().length > 0 ||
    input.interimTranscript.trim().length > 0 ||
    input.isRestructuring
  ) {
    return "clear_draft";
  }

  const turns = input.activeChatState?.turns;
  const lastTurn = turns && turns.length > 0 ? turns[turns.length - 1] : null;
  const effectiveProvider = input.activeChatState?.meta.provider ?? input.activeProvider;
  const hasActiveCommand =
    input.activeTaskId !== null ||
    lastTurn?.output?.kind === "loading" ||
    (effectiveProvider === "shell" && Boolean(input.activeChatState?.meta.is_alternate_buffer));

  return hasActiveCommand ? "cancel_command" : "end_live";
}

export function getLiveCancelAccessibilityLabel(action: LiveCancelAction): string {
  switch (action) {
    case "clear_draft":
      return "Clear voice draft";
    case "cancel_command":
      return "Cancel active command";
    case "end_live":
      return "End live voice session";
  }
}

export type LiveRightButtonMode = "send" | "cancel";

export function resolveLiveRightButtonMode(params: {
  sendMode: LiveSendMode;
  draft: string;
  interimTranscript: string;
}): LiveRightButtonMode {
  if (
    params.sendMode === "safe" &&
    (params.draft.trim().length > 0 || params.interimTranscript.trim().length > 0)
  ) {
    return "send";
  }
  return "cancel";
}
