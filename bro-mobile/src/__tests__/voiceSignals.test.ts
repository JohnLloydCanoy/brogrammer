import {
  CONFIRM_TIMEOUT_MS,
  VOICE_CUES,
  createVoiceState,
  expireVoiceConfirmation,
  formatPairingGreeting,
  getMicStatusPill,
  processVoiceUtterance,
} from "../services/voiceSignals";

describe("voice signal-word state machine", () => {
  it("never dispatches dictation, Send alone, or wrong confirmation phrases (Safety Rule)", () => {
    let state = createVoiceState("shell");

    // Dictation appends to draft and never dispatches.
    const dict = processVoiceUtterance(state, "git status", 1000);
    state = dict.nextState;
    expect(state.draft).toBe("git status");
    expect(dict.effects).toEqual([{ type: "set_draft", draft: "git status" }]);

    // "Sent" STT variant enters confirmation without dispatching.
    const sendPrompt = processVoiceUtterance(state, "Sent.", 2000);
    state = sendPrompt.nextState;
    expect(state.flowState).toBe("confirm_send");
    expect(sendPrompt.spokenCue).toBe(VOICE_CUES.sendConfirm);
    expect(sendPrompt.effects).toEqual([]);

    // Non-confirmation speech inside confirm_send does not dispatch.
    const wrong = processVoiceUtterance(state, "Yes please", 3000);
    state = wrong.nextState;
    expect(state.flowState).toBe("confirm_send");
    expect(wrong.effects).toEqual([]);

    // Exact confirmation (accepting "sent" variant) dispatches and clears draft.
    const confirmed = processVoiceUtterance(state, "Yes, I want to sent!", 4000);
    expect(confirmed.effects).toEqual([
      { type: "dispatch_command", text: "git status", mode: "shell" },
    ]);
    expect(confirmed.nextState.flowState).toBe("normal");
    expect(confirmed.nextState.draft).toBe("");
  });

  it("rejects Send and Edit when draft is empty", () => {
    const state = createVoiceState("agent");
    const emptySend = processVoiceUtterance(state, "Send", 1000);
    expect(emptySend.nextState.flowState).toBe("normal");
    expect(emptySend.spokenCue).toBe(VOICE_CUES.emptyDraft);
    expect(emptySend.effects).toEqual([]);

    const emptyEdit = processVoiceUtterance(state, "Edit", 1100);
    expect(emptyEdit.nextState.flowState).toBe("normal");
    expect(emptyEdit.spokenCue).toBe(VOICE_CUES.emptyDraft);
    expect(emptyEdit.effects).toEqual([]);
  });

  it("handles Edit instruction capture without modifying draft or sending", () => {
    let state = createVoiceState("agent");
    state = processVoiceUtterance(state, "fix login bug", 1000).nextState;

    const editStart = processVoiceUtterance(state, "Edit", 2000);
    state = editStart.nextState;
    expect(state.flowState).toBe("edit_instruction");
    expect(editStart.spokenCue).toBe(VOICE_CUES.editPrompt);

    const instr = processVoiceUtterance(state, "also check expired tokens", 3000);
    expect(instr.nextState.flowState).toBe("normal");
    expect(instr.nextState.draft).toBe("fix login bug");
    expect(instr.effects).toEqual([
      {
        type: "request_edit_revision",
        currentDraft: "fix login bug",
        editInstruction: "also check expired tokens",
      },
    ]);
  });

  it("formats Plan mode drafts without auto-sending and supports Shell/Agent/Clear/Cancel", () => {
    let state = createVoiceState("shell");

    // Arm Plan mode while draft is empty, then dictate.
    const armed = processVoiceUtterance(state, "Plan mode", 1000);
    state = armed.nextState;
    expect(armed.spokenCue).toBe(VOICE_CUES.planMode);
    expect(armed.effects).toEqual([]);

    const dictated = processVoiceUtterance(state, "refactor auth module", 2000);
    state = dictated.nextState;
    expect(state.draft).toBe("/plan refactor auth module");
    expect(dictated.effects).toEqual([{ type: "set_draft", draft: "/plan refactor auth module" }]);

    // Mode switching.
    const toAgent = processVoiceUtterance(state, "Agent mode", 3000);
    state = toAgent.nextState;
    expect(toAgent.effects).toEqual([{ type: "set_mode", mode: "agent" }]);
    expect(toAgent.spokenCue).toBe(VOICE_CUES.agentMode);

    const toShell = processVoiceUtterance(state, "Shell mode", 4000);
    state = toShell.nextState;
    expect(toShell.effects).toEqual([{ type: "set_mode", mode: "shell" }]);
    expect(toShell.spokenCue).toBe(VOICE_CUES.shellMode);

    // Clear / Start over wipes draft.
    const cleared = processVoiceUtterance(state, "Start over", 5000);
    state = cleared.nextState;
    expect(state.draft).toBe("");
    expect(cleared.effects).toEqual([{ type: "set_draft", draft: "" }]);
    expect(cleared.spokenCue).toBe(VOICE_CUES.cleared);

    // Plan mode on existing draft prefixes once without duplicating.
    state = processVoiceUtterance(state, "add caching", 6000).nextState;
    const planExisting = processVoiceUtterance(state, "Plan mode", 7000);
    expect(planExisting.nextState.draft).toBe("/plan add caching");
    const planAgain = processVoiceUtterance(planExisting.nextState, "Plan mode", 8000);
    expect(planAgain.nextState.draft).toBe("/plan add caching");
  });

  it("handles Cancel/No without losing draft across confirmation and edit states", () => {
    let state = createVoiceState("agent");
    state = processVoiceUtterance(state, "keep this draft", 1000).nextState;

    const sendState = processVoiceUtterance(state, "Send", 2000).nextState;
    const cancelSend = processVoiceUtterance(sendState, "No", 3000);
    expect(cancelSend.nextState.flowState).toBe("normal");
    expect(cancelSend.nextState.draft).toBe("keep this draft");
    expect(cancelSend.spokenCue).toBe(VOICE_CUES.cancelled);
    expect(cancelSend.effects).toEqual([]);

    const editState = processVoiceUtterance(cancelSend.nextState, "Edit", 4000).nextState;
    const cancelEdit = processVoiceUtterance(editState, "Cancel", 5000);
    expect(cancelEdit.nextState.flowState).toBe("normal");
    expect(cancelEdit.nextState.draft).toBe("keep this draft");
    expect(cancelEdit.spokenCue).toBe(VOICE_CUES.cancelled);
  });

  it("requires explicit confirmation for Stop and Stop this session now, and auto-times out after 10s", () => {
    const base = processVoiceUtterance(createVoiceState("shell"), "keep me", 1000).nextState;

    // Stop flow.
    const askStop = processVoiceUtterance(base, "Stop", 2000);
    expect(askStop.nextState.flowState).toBe("confirm_stop");
    expect(askStop.spokenCue).toBe(VOICE_CUES.stopConfirm);
    const confirmStop = processVoiceUtterance(askStop.nextState, "YES, I want to stop", 5000);
    expect(confirmStop.effects).toEqual([{ type: "stop_active" }]);
    expect(confirmStop.nextState.flowState).toBe("normal");

    // Stop this session now flow.
    const askEnd = processVoiceUtterance(base, "Stop this session now", 2000);
    expect(askEnd.nextState.flowState).toBe("confirm_stop_session");
    expect(askEnd.spokenCue).toBe(VOICE_CUES.stopSessionConfirm);
    const confirmEnd = processVoiceUtterance(askEnd.nextState, "Yes, stop this session now", 6000);
    expect(confirmEnd.effects).toEqual([{ type: "stop_session_now" }]);

    // 10-second auto-timeout preserves draft and never dispatches.
    const askSend = processVoiceUtterance(base, "Send", 10_000).nextState;
    expect(expireVoiceConfirmation(askSend, 10_000 + CONFIRM_TIMEOUT_MS - 1)).toBeNull();
    const expired = expireVoiceConfirmation(askSend, 10_000 + CONFIRM_TIMEOUT_MS);
    expect(expired).not.toBeNull();
    expect(expired?.nextState.flowState).toBe("normal");
    expect(expired?.nextState.draft).toBe("keep me");
    expect(expired?.spokenCue).toBe(VOICE_CUES.confirmTimeout);

    // Late confirmation at/after timeout is rejected.
    const lateConfirm = processVoiceUtterance(
      askSend,
      "Yes, I want to send",
      10_000 + CONFIRM_TIMEOUT_MS,
    );
    expect(lateConfirm.effects).toEqual([]);
    expect(lateConfirm.spokenCue).toBe(VOICE_CUES.confirmTimeout);
  });
});

describe("pairing greeting and mic status pill", () => {
  it("formats personalized pairing greeting and renders expected status pills", () => {
    expect(formatPairingGreeting("Alex")).toBe("Paired and listening, Alex.");
    expect(formatPairingGreeting("   ")).toBe("Paired and listening.");
    expect(formatPairingGreeting()).toBe("Paired and listening.");

    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "normal",
        speaking: false,
        remainingSec: 0,
      }).label,
    ).toBe("Listening");
    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "edit_instruction",
        speaking: false,
        remainingSec: 0,
      }).label,
    ).toBe("Edit Mode");
    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "confirm_send",
        speaking: false,
        remainingSec: 9,
      }).label,
    ).toBe("Confirm Send (9s)");
    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "confirm_stop",
        speaking: false,
        remainingSec: 10,
      }).label,
    ).toBe("Confirm Stop (10s)");
    expect(
      getMicStatusPill({
        recorderStatus: "paused",
        flowState: "normal",
        speaking: true,
        remainingSec: 0,
      }).label,
    ).toBe("Speaking");
    expect(
      getMicStatusPill({
        recorderStatus: "paused",
        flowState: "normal",
        speaking: false,
        remainingSec: 0,
      }).label,
    ).toBe("Paused");
  });
});
