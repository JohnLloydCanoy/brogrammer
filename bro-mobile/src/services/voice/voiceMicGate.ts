import type { RecorderStatus } from "./voiceLifecycle";
import type { VoiceFlowState } from "./voiceSignals";
import { OFFLINE_STT_DEVICE_UNSUPPORTED_MESSAGE } from "../../constants/voiceAgentRules";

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

export type BannerTone = "info" | "warning" | "error";

export type ComposerBannerActionKind =
  | "install_offline_pack"
  | "open_settings"
  | "cancel_confirm";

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
  | { action: "start" }
  | { action: "resume" }
  | { action: "open_model_settings"; tone: "info"; message: string }
  | { action: "prompt_offline_pack"; tone: "warning"; message: string }
  | { action: "notice"; tone: BannerTone; message: string };

export interface ComposerBannerInput {
  validationError: string | null;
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
  if (!input.nativeLlmAvailable) {
    return { action: "notice", tone: "error", message: EXPO_GO_LLM_NOTICE };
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
  if (!input.activeModelId) {
    return {
      action: "open_model_settings",
      tone: "info",
      message: NO_MODEL_DOWNLOADED_NOTICE,
    };
  }
  if (input.recorderStatus === "paused") {
    return { action: "resume" };
  }
  return { action: "start" };
}

/** Resolve the highest-priority actionable status/warning/error banner for CommandComposer. */
export function resolveComposerBanner(
  input: ComposerBannerInput,
): ComposerBanner | null {
  if (input.validationError) {
    return { tone: "error", message: input.validationError };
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
