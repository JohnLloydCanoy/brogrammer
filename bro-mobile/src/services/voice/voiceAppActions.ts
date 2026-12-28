import type {
  VoiceActiveModal,
  VoiceModalTarget,
} from "../../constants/voiceAgentRules";
import type { AgentMode, CommandMode } from "../../types/protocol";

export type ChatScreenModalType =
  | "none"
  | "settings"
  | "sessions"
  | "models"
  | "plans"
  | "fileTree"
  | "slash"
  | "endSession"
  | "liveConfirm";

export interface VoiceAppActionHandlers {
  setDraft: (text: string) => void;
  polishDraft: (text: string) => void;
  clearDraft: () => void;
  switchMode: (mode: CommandMode) => void;
  switchAgentMode: (agentMode: AgentMode) => void;
  openModal: (modal: VoiceModalTarget) => void;
  closeModal: () => void;
  newChat: () => void;
  sendMessage: (draft: string, mode: CommandMode) => boolean;
  requestConfirmation: (
    target: "send_message" | "end_session",
    draft: string,
  ) => void;
  cancelTask: () => void;
  endSession: () => void;
  stopListening: () => void;
  toggleSpeaker: (muted?: boolean) => void;
  stopSpeaking: () => void;
}

export type VoiceAppActionRegistry = Readonly<VoiceAppActionHandlers>;

/** Normalize ChatScreen's internal modal union into the AI snapshot modal enum. */
export function mapChatModalToVoiceModal(
  modalType: ChatScreenModalType,
): VoiceActiveModal {
  if (modalType === "fileTree") {
    return "files";
  }
  if (modalType === "endSession") {
    return "end_session";
  }
  if (modalType === "liveConfirm") {
    return "none";
  }
  return modalType;
}

/** Register all voice-callable app callbacks in one centralized typed bridge. */
export function createVoiceAppActions(
  handlers: VoiceAppActionHandlers,
): VoiceAppActionRegistry {
  return Object.freeze({ ...handlers });
}
