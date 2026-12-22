import { executeVoiceActions } from "../services/voice/voiceAgentExecutor";
import { createVoiceAppActions } from "../services/voice/voiceAppActions";

function createTestRegistry() {
  const handlers = {
    setDraft: jest.fn(),
    polishDraft: jest.fn(),
    clearDraft: jest.fn(),
    switchMode: jest.fn(),
    switchAgentMode: jest.fn(),
    openModal: jest.fn(),
    closeModal: jest.fn(),
    newChat: jest.fn(),
    sendMessage: jest.fn(() => true),
    requestConfirmation: jest.fn(),
    cancelTask: jest.fn(),
    endSession: jest.fn(),
    stopListening: jest.fn(),
    toggleSpeaker: jest.fn(),
    stopSpeaking: jest.fn(),
  };
  return { handlers, registry: createVoiceAppActions(handlers) };
}

describe("voiceAgentExecutor", () => {
  it("ignores no_op silently without banners or spoken cues", () => {
    const { handlers, registry } = createTestRegistry();
    const res = executeVoiceActions(
      [{ type: "no_op" }],
      {
        mode: "agent",
        agentMode: "safe",
        draft: "",
        taskRunning: false,
        sttConfidence: 0.9,
      },
      registry,
    );

    expect(res.silent).toBe(true);
    expect(res.executed).toEqual([]);
    expect(res.statusBanner).toBeNull();
    expect(res.spokenCue).toBeNull();
    expect(handlers.setDraft).not.toHaveBeenCalled();
  });

  it("chains switch_mode -> set_draft -> send_message sequentially and pauses for confirmation", () => {
    const { handlers, registry } = createTestRegistry();
    const res = executeVoiceActions(
      [
        { type: "switch_mode", mode: "shell" },
        { type: "set_draft", text: "git status" },
        { type: "send_message" },
        { type: "open_modal", modal: "files" },
      ],
      {
        mode: "agent",
        agentMode: "safe",
        draft: "",
        taskRunning: false,
        sttConfidence: 0.85,
      },
      registry,
    );

    expect(handlers.switchMode).toHaveBeenCalledWith("shell");
    expect(handlers.setDraft).toHaveBeenCalledWith("git status");
    expect(handlers.requestConfirmation).toHaveBeenCalledWith(
      "send_message",
      "git status",
    );
    // Trailing actions after confirmation gate are halted
    expect(handlers.openModal).not.toHaveBeenCalled();
    expect(handlers.sendMessage).not.toHaveBeenCalled();
    expect(res.pendingConfirmation).toBe("send_message");
    expect(res.finalMode).toBe("shell");
    expect(res.finalDraft).toBe("git status");
    expect(res.statusBanner).toBe("Switched to Shell mode · Draft updated · Confirm send?");
  });

  it("blocks send_message on empty draft, running task, and low STT confidence", () => {
    const { handlers, registry } = createTestRegistry();

    const empty = executeVoiceActions(
      [{ type: "send_message" }],
      { mode: "agent", agentMode: "safe", draft: "   ", taskRunning: false, sttConfidence: 0.95 },
      registry,
    );
    expect(empty.blockedReason).toBe("empty_draft");
    expect(handlers.requestConfirmation).not.toHaveBeenCalled();

    const running = executeVoiceActions(
      [{ type: "send_message" }],
      { mode: "agent", agentMode: "safe", draft: "hi", taskRunning: true, sttConfidence: 0.95 },
      registry,
    );
    expect(running.blockedReason).toBe("task_running");
    expect(handlers.requestConfirmation).not.toHaveBeenCalled();

    const lowConf = executeVoiceActions(
      [{ type: "send_message" }],
      { mode: "agent", agentMode: "safe", draft: "hi", taskRunning: false, sttConfidence: 0.62 },
      registry,
    );
    expect(lowConf.blockedReason).toBe("low_confidence");
    expect(handlers.requestConfirmation).not.toHaveBeenCalled();

    // Unavailable confidence (-1) passes through to confirmation
    const unavailableConf = executeVoiceActions(
      [{ type: "send_message" }],
      { mode: "agent", agentMode: "safe", draft: "hi", taskRunning: false, sttConfidence: -1 },
      registry,
    );
    expect(unavailableConf.blockedReason).toBeNull();
    expect(unavailableConf.pendingConfirmation).toBe("send_message");
  });

  it("executes UI, audio, and stop_listening actions and gates end_session", () => {
    const { handlers, registry } = createTestRegistry();

    const res = executeVoiceActions(
      [
        { type: "switch_agent_mode", agent_mode: "auto" },
        { type: "polish_draft", text: "Fix unit tests" },
        { type: "open_modal", modal: "plans" },
        { type: "close_modal" },
        { type: "toggle_speaker", muted: true },
        { type: "stop_speaking" },
        { type: "cancel_task" },
        { type: "stop_listening" },
      ],
      {
        mode: "agent",
        agentMode: "safe",
        draft: "fix unit test",
        taskRunning: false,
        sttConfidence: 0.9,
      },
      registry,
    );

    expect(res.stoppedListening).toBe(true);
    expect(res.finalAgentMode).toBe("auto");
    expect(res.finalDraft).toBe("Fix unit tests");
    expect(handlers.switchAgentMode).toHaveBeenCalledWith("auto");
    expect(handlers.polishDraft).toHaveBeenCalledWith("Fix unit tests");
    expect(handlers.openModal).toHaveBeenCalledWith("plans");
    expect(handlers.closeModal).toHaveBeenCalledTimes(1);
    expect(handlers.toggleSpeaker).toHaveBeenCalledWith(true);
    expect(handlers.stopSpeaking).toHaveBeenCalledTimes(1);
    expect(handlers.cancelTask).toHaveBeenCalledTimes(1);
    expect(handlers.stopListening).toHaveBeenCalledTimes(1);

    const endRes = executeVoiceActions(
      [{ type: "end_session" }],
      {
        mode: "agent",
        agentMode: "safe",
        draft: "",
        taskRunning: false,
        sttConfidence: 0.9,
      },
      registry,
    );
    expect(endRes.pendingConfirmation).toBe("end_session");
    expect(handlers.endSession).not.toHaveBeenCalled();
    expect(handlers.requestConfirmation).toHaveBeenCalledWith("end_session", "");
  });
});
