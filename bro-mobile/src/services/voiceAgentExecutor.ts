import type {
  VoiceActionType,
  VoiceAgentAction,
} from "../constants/voiceAgentRules";
import type { AgentMode, CommandMode } from "../types/protocol";
import { MIN_SEND_CONFIDENCE, isConfidenceAcceptable } from "./stt";
import type { VoiceAppActionRegistry } from "./voiceAppActions";

export interface VoiceExecutionContext {
  mode: CommandMode;
  agentMode: AgentMode;
  draft: string;
  taskRunning: boolean;
  sttConfidence: number;
  minSendConfidence?: number;
}

export type VoiceBlockedReason =
  | "empty_draft"
  | "task_running"
  | "low_confidence";

export interface VoiceExecutionSummary {
  executed: VoiceActionType[];
  pendingConfirmation: "send_message" | "end_session" | null;
  statusBanner: string | null;
  spokenCue: string | null;
  blockedReason: VoiceBlockedReason | null;
  silent: boolean;
  stoppedListening: boolean;
  finalDraft: string;
  finalMode: CommandMode;
  finalAgentMode: AgentMode;
}

const MODAL_LABELS: Record<string, string> = {
  files: "Files",
  plans: "Plans",
  sessions: "Sessions",
  models: "Models",
  settings: "Settings",
  slash: "Slash Commands",
};

/**
 * Execute an ordered array of GBNF-validated voice actions against the centralized
 * app action registry, enforcing send/end confirmation gates and silent `no_op`.
 */
export function executeVoiceActions(
  actions: readonly VoiceAgentAction[],
  context: VoiceExecutionContext,
  registry: VoiceAppActionRegistry,
): VoiceExecutionSummary {
  let currentDraft = context.draft;
  let currentMode = context.mode;
  let currentAgentMode = context.agentMode;
  const executed: VoiceActionType[] = [];
  const banners: string[] = [];

  let pendingConfirmation: "send_message" | "end_session" | null = null;
  let spokenCue: string | null = null;
  let blockedReason: VoiceBlockedReason | null = null;
  let stoppedListening = false;

  for (const action of actions) {
    if (action.type === "no_op") {
      continue;
    }

    if (action.type === "send_message") {
      if (!currentDraft.trim()) {
        blockedReason = "empty_draft";
        banners.push("Your draft is empty.");
        spokenCue = "Your draft is empty.";
        break;
      }
      if (context.taskRunning) {
        blockedReason = "task_running";
        banners.push("A task is already running.");
        spokenCue = "A task is already running.";
        break;
      }
      const minConf = context.minSendConfidence ?? MIN_SEND_CONFIDENCE;
      if (!isConfidenceAcceptable(context.sttConfidence, minConf)) {
        blockedReason = "low_confidence";
        banners.push("Low voice confidence — tap Send or repeat clearly.");
        spokenCue = null;
        break;
      }
      registry.requestConfirmation("send_message", currentDraft);
      executed.push("send_message");
      pendingConfirmation = "send_message";
      banners.push("Confirm send?");
      spokenCue = "Are we confirming send?";
      break;
    }

    if (action.type === "end_session") {
      registry.requestConfirmation("end_session", currentDraft);
      executed.push("end_session");
      pendingConfirmation = "end_session";
      banners.push("Confirm end session?");
      spokenCue = "Are you sure you want to end this session?";
      break;
    }

    executed.push(action.type);
    switch (action.type) {
      case "set_draft":
        currentDraft = action.text;
        registry.setDraft(action.text);
        banners.push("Draft updated");
        break;
      case "polish_draft":
        currentDraft = action.text;
        registry.polishDraft(action.text);
        banners.push("Draft polished");
        break;
      case "clear_draft":
        currentDraft = "";
        registry.clearDraft();
        banners.push("Draft cleared");
        break;
      case "switch_mode":
        currentMode = action.mode;
        registry.switchMode(action.mode);
        banners.push(
          action.mode === "shell" ? "Switched to Shell mode" : "Switched to Agent mode",
        );
        break;
      case "switch_agent_mode":
        currentAgentMode = action.agent_mode;
        registry.switchAgentMode(action.agent_mode);
        banners.push(
          action.agent_mode === "auto" ? "Agent set to Full-Auto" : "Agent set to Safe",
        );
        break;
      case "open_modal":
        registry.openModal(action.modal);
        banners.push(`Opened ${MODAL_LABELS[action.modal] ?? action.modal}`);
        break;
      case "close_modal":
        registry.closeModal();
        banners.push("Closed modal");
        break;
      case "new_chat":
        currentDraft = "";
        registry.newChat();
        banners.push("Started new chat");
        break;
      case "cancel_task":
        registry.cancelTask();
        banners.push("Cancelled running task");
        break;
      case "stop_listening":
        stoppedListening = true;
        registry.stopListening();
        banners.push("Stopped listening");
        break;
      case "toggle_speaker":
        registry.toggleSpeaker(action.muted);
        if (action.muted === true) {
          banners.push("Speaker muted");
        } else if (action.muted === false) {
          banners.push("Speaker unmuted");
        } else {
          banners.push("Toggled speaker");
        }
        break;
      case "stop_speaking":
        registry.stopSpeaking();
        banners.push("Stopped speaking");
        break;
    }
  }

  if (executed.length === 0 && blockedReason === null) {
    return {
      executed: [],
      pendingConfirmation: null,
      statusBanner: null,
      spokenCue: null,
      blockedReason: null,
      silent: true,
      stoppedListening: false,
      finalDraft: currentDraft,
      finalMode: currentMode,
      finalAgentMode: currentAgentMode,
    };
  }

  return {
    executed,
    pendingConfirmation,
    statusBanner: banners.length > 0 ? banners.join(" · ") : null,
    spokenCue,
    blockedReason,
    silent: false,
    stoppedListening,
    finalDraft: currentDraft,
    finalMode: currentMode,
    finalAgentMode: currentAgentMode,
  };
}
