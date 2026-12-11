import {
  CONFIRM_TIMEOUT_MS,
  VOICE_CUES,
  armVoiceConfirmation,
  confirmSendManually,
  createVoiceState,
  expireVoiceConfirmation,
  formatPairingGreeting,
  getMicStatusPill,
  getWhisperPrompt,
  parseSpokenChoiceNumber,
  processVoiceUtterance,
  stripWhisperNoiseTags,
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

  it("supports Start a plan triggers, connector phrases, and legacy Plan mode alias", () => {
    const armed = processVoiceUtterance(createVoiceState("agent"), "Start a plan", 1000);
    expect(armed.spokenCue).toBe("Ready to start a plan.");
    expect(armed.nextState.planPrefixArmed).toBe(true);
    expect(armed.effects).toEqual([]);

    const dictated = processVoiceUtterance(armed.nextState, "add dark mode", 2000);
    expect(dictated.nextState.draft).toBe("/plan add dark mode");
    expect(dictated.nextState.planPrefixArmed).toBe(false);

    expect(
      processVoiceUtterance(createVoiceState("agent"), "Start a plan refactor auth", 3000).nextState
        .draft,
    ).toBe("/plan refactor auth");
    expect(
      processVoiceUtterance(createVoiceState("agent"), "Start a plan to add dark mode", 3100)
        .nextState.draft,
    ).toBe("/plan add dark mode");
    expect(
      processVoiceUtterance(createVoiceState("agent"), "Start a plan for login flow", 3200)
        .nextState.draft,
    ).toBe("/plan login flow");
    expect(
      processVoiceUtterance(createVoiceState("agent"), "Start a plan format code", 3300).nextState
        .draft,
    ).toBe("/plan format code");
    expect(
      processVoiceUtterance(createVoiceState("agent"), "Start planning migrations", 3400).nextState
        .draft,
    ).toBe("/plan migrations");
    expect(
      processVoiceUtterance(createVoiceState("agent"), "Okay please start a plan add tests", 3500)
        .nextState.draft,
    ).toBe("/plan add tests");

    const withExisting = processVoiceUtterance(createVoiceState("agent"), "fix navbar", 4000)
      .nextState;
    const prefixed = processVoiceUtterance(withExisting, "Start a plan", 4100);
    expect(prefixed.nextState.draft).toBe("/plan fix navbar");
    expect(processVoiceUtterance(prefixed.nextState, "Start a plan", 4200).nextState.draft).toBe(
      "/plan fix navbar",
    );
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

  it("provides state-aware Whisper prompts without confirmation phrases in normal mode", () => {
    const normalPrompt = getWhisperPrompt("normal");
    expect(normalPrompt).toContain("Send it");
    expect(normalPrompt).toContain("Start a plan");
    expect(normalPrompt).not.toContain("Plan mode");
    expect(normalPrompt.toLowerCase()).not.toContain("yes, i want to send");

    expect(getWhisperPrompt("confirm_send")).toContain("Yes, I want to send that");
    expect(getWhisperPrompt("confirm_send")).toContain("Yes, send that");
    expect(getWhisperPrompt("confirm_send")).toContain("Yes, send it");
    expect(getWhisperPrompt("confirm_stop")).toContain("Yes, I want to stop");
    expect(getWhisperPrompt("confirm_stop_session")).toContain("Yes, stop this session now");
    expect(getWhisperPrompt("edit_instruction")).toBe("");
    expect(getWhisperPrompt("polishing_send")).toBe("");
  });

  it("strips Whisper noise tags before draft/signals and scopes prefixes strictly to signals", () => {
    expect(stripWhisperNoiseTags("  [BLANK_AUDIO]   (clicking)  ")).toBe("");
    expect(stripWhisperNoiseTags("[BLANK_AUDIO] check auth.ts (typing)")).toBe("check auth.ts");

    let state = createVoiceState("agent");
    // Standalone noise tags are ignored.
    const noiseOnly = processVoiceUtterance(state, "[BLANK_AUDIO] (coughing)", 1000);
    expect(noiseOnly.nextState).toEqual(state);
    expect(noiseOnly.effects).toEqual([]);

    // Noise tag before dictation strips cleanly.
    const cleanDict = processVoiceUtterance(state, "[BLANK_AUDIO] check auth.ts", 2000);
    state = cleanDict.nextState;
    expect(state.draft).toBe("check auth.ts");

    // Prefix stripped for signal matching, NOT for normal dictation.
    const normalPlease = processVoiceUtterance(state, "Please switch to the auth branch", 3000);
    state = normalPlease.nextState;
    expect(state.mode).toBe("agent");
    expect(state.draft).toBe("check auth.ts Please switch to the auth branch");

    const switchCmd = processVoiceUtterance(state, "Okay please switch to shell mode", 4000);
    state = switchCmd.nextState;
    expect(state.mode).toBe("shell");
    expect(switchCmd.effects).toEqual([{ type: "set_mode", mode: "shell" }]);

    // Prefix + Plan alias formats cleanly.
    const planAlias = processVoiceUtterance(
      createVoiceState("agent"),
      "Okay plain mode add login",
      5000,
    );
    expect(planAlias.nextState.draft).toBe("/plan add login");
    expect(planAlias.effects).toEqual([{ type: "set_draft", draft: "/plan add login" }]);

    // Noise tag before Send triggers confirmation cleanly.
    const tagSend = processVoiceUtterance(state, "[BLANK_AUDIO] Send", 6000);
    expect(tagSend.nextState.flowState).toBe("confirm_send");
  });

  it("handles 2-word triggers, safe phonetic aliases, and rejects sun/sand as Send", () => {
    let state = createVoiceState("agent");

    // Mode phonetic aliases.
    state = processVoiceUtterance(state, "shall mode", 1000).nextState;
    expect(state.mode).toBe("shell");
    state = processVoiceUtterance(state, "asian mode", 2000).nextState;
    expect(state.mode).toBe("agent");

    // Dictate draft; "sun" and "sand" must NOT trigger Send.
    state = processVoiceUtterance(state, "check weather", 3000).nextState;
    state = processVoiceUtterance(state, "sun", 3100).nextState;
    expect(state.flowState).toBe("normal");
    state = processVoiceUtterance(state, "sand", 3200).nextState;
    expect(state.flowState).toBe("normal");
    expect(state.draft).toBe("check weather sun sand");

    // "sen" triggers confirm_send when draft is non-empty (never auto-sends).
    const senPrompt = processVoiceUtterance(state, "Sen!", 4000);
    expect(senPrompt.nextState.flowState).toBe("confirm_send");
    expect(senPrompt.effects).toEqual([]);

    // "Never mind" cancels back to normal.
    const neverMind = processVoiceUtterance(senPrompt.nextState, "Never mind", 5000);
    expect(neverMind.nextState.flowState).toBe("normal");
    expect(neverMind.spokenCue).toBe(VOICE_CUES.cancelled);

    // "send it" / "send command" + confirmation variants ("yes i wanna send", "yes send it", "confirm send", "that" variants).
    for (const trigger of ["Send it", "Send command"]) {
      for (const confirm of [
        "Yes, I wanna send",
        "Yes, send it",
        "Confirm send",
        "Yes, I want to send that.",
        "Yes, send that!",
        "yes i wanna send that",
        "Yeah, send that",
      ]) {
        const ask = processVoiceUtterance(neverMind.nextState, trigger, 6000);
        expect(ask.nextState.flowState).toBe("confirm_send");
        const ok = processVoiceUtterance(ask.nextState, confirm, 7000);
        expect(ok.effects).toEqual([
          { type: "dispatch_command", text: "check weather sun sand", mode: "agent" },
        ]);
      }
    }

    // "Yes, send that" in normal mode never auto-dispatches.
    const strayConfirm = processVoiceUtterance(neverMind.nextState, "Yes, I want to send that", 7500);
    expect(strayConfirm.effects).toEqual([
      { type: "set_draft", draft: "check weather sun sand Yes, I want to send that" },
    ]);

    // "Clear draft" wipes draft.
    const cleared = processVoiceUtterance(neverMind.nextState, "Clear draft", 8000);
    expect(cleared.nextState.draft).toBe("");
    expect(cleared.spokenCue).toBe(VOICE_CUES.cleared);
  });

  it("allows Edit and Clear draft during confirm_send and blocks Send while taskRunning", () => {
    const base = processVoiceUtterance(createVoiceState("agent"), "inspect api", 1000).nextState;

    // Edit inside confirm_send transitions straight to edit_instruction.
    const ask1 = processVoiceUtterance(base, "Send it", 2000).nextState;
    const toEdit = processVoiceUtterance(ask1, "Edit", 3000);
    expect(toEdit.nextState.flowState).toBe("edit_instruction");
    expect(toEdit.nextState.confirmExpiresAt).toBeNull();
    expect(toEdit.spokenCue).toBe(VOICE_CUES.editPrompt);

    // Clear draft inside confirm_send wipes draft and returns to normal.
    const toClear = processVoiceUtterance(ask1, "Clear draft", 3000);
    expect(toClear.nextState.flowState).toBe("normal");
    expect(toClear.nextState.draft).toBe("");
    expect(toClear.effects).toEqual([{ type: "set_draft", draft: "" }]);
    expect(toClear.spokenCue).toBe(VOICE_CUES.cleared);

    // taskRunning blocks Send trigger without losing draft.
    const blockedTrigger = processVoiceUtterance(base, "Send it", 4000, { taskRunning: true });
    expect(blockedTrigger.nextState.flowState).toBe("normal");
    expect(blockedTrigger.nextState.draft).toBe("inspect api");
    expect(blockedTrigger.effects).toEqual([]);
    expect(blockedTrigger.spokenCue).toBe(VOICE_CUES.taskAlreadyRunning);

    // taskRunning also blocks dispatch if task started while in confirm_send.
    const blockedConfirm = processVoiceUtterance(ask1, "Yes, send it", 4000, { taskRunning: true });
    expect(blockedConfirm.nextState.flowState).toBe("normal");
    expect(blockedConfirm.nextState.draft).toBe("inspect api");
    expect(blockedConfirm.effects).toEqual([]);
    expect(blockedConfirm.spokenCue).toBe(VOICE_CUES.taskAlreadyRunning);
  });

  it("defaults createVoiceState to agent mode and manages polishing_send lifecycle", () => {
    const initial = createVoiceState();
    expect(initial.mode).toBe("agent");

    const withDraft = processVoiceUtterance(initial, "check auth module", 1000).nextState;
    const startPolish = processVoiceUtterance(withDraft, "Send it", 2000, {
      shouldPolishOnSend: true,
    });
    expect(startPolish.nextState.flowState).toBe("polishing_send");
    expect(startPolish.nextState.confirmExpiresAt).toBeNull();
    expect(startPolish.spokenCue).toBeUndefined();
    expect(startPolish.effects).toEqual([
      { type: "request_polish_for_send", draft: "check auth module", mode: "agent" },
    ]);

    // Ignores random chatter while polishing_send is active.
    const ignored = processVoiceUtterance(startPolish.nextState, "hello world", 2500);
    expect(ignored.nextState).toEqual(startPolish.nextState);
    expect(ignored.effects).toEqual([]);

    // Accepts Cancel while polishing_send.
    const cancelled = processVoiceUtterance(startPolish.nextState, "Cancel", 3000);
    expect(cancelled.nextState.flowState).toBe("normal");
    expect(cancelled.nextState.draft).toBe("check auth module");
    expect(cancelled.effects).toEqual([{ type: "cancel_polish" }]);
    expect(cancelled.spokenCue).toBe(VOICE_CUES.cancelled);

    // Accepts Clear draft while polishing_send.
    const cleared = processVoiceUtterance(startPolish.nextState, "Clear draft", 3000);
    expect(cleared.nextState.flowState).toBe("normal");
    expect(cleared.nextState.draft).toBe("");
    expect(cleared.effects).toEqual([
      { type: "cancel_polish" },
      { type: "set_draft", draft: "" },
    ]);
    expect(cleared.spokenCue).toBe(VOICE_CUES.cleared);
  });

  it("defers confirmation arming until post-TTS, pauses expiry during decode, reports Heard: on mismatch, and supports manual pill confirm", () => {
    const base = processVoiceUtterance(createVoiceState("agent"), "check tests", 1000).nextState;

    // Defer timer arming until TTS finishes.
    const deferred = processVoiceUtterance(base, "Send it", 2000, { deferConfirmTimer: true });
    expect(deferred.nextState.flowState).toBe("confirm_send");
    expect(deferred.nextState.confirmExpiresAt).toBeNull();
    expect(expireVoiceConfirmation(deferred.nextState, 50_000)).toBeNull();

    // Pre-arm pill renders 10s rather than 1s when remainingSec === 0.
    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "confirm_send",
        speaking: false,
        remainingSec: 0,
      }).label,
    ).toBe("Confirm Send (10s)");

    // armVoiceConfirmation sets 10s deadline once TTS completes (and no-ops if already armed or normal).
    const armed = armVoiceConfirmation(deferred.nextState, 4000);
    expect(armed.confirmExpiresAt).toBe(4000 + CONFIRM_TIMEOUT_MS);
    expect(armVoiceConfirmation(armed, 9000)).toBe(armed);
    expect(armVoiceConfirmation(base, 4000)).toBe(base);

    // Mismatched confirmation utterance returns neutral Heard: notice without leaving confirm_send.
    const mismatch = processVoiceUtterance(armed, "Yes maybe", 6000);
    expect(mismatch.nextState.flowState).toBe("confirm_send");
    expect(mismatch.notice).toBe('Heard: "Yes maybe"');
    expect(mismatch.effects).toEqual([]);

    // Active Whisper decode (pauseExpiry: true) still accepts valid confirmation at/after deadline.
    const decodedConfirm = processVoiceUtterance(
      armed,
      "Yes, send it",
      4000 + CONFIRM_TIMEOUT_MS + 100,
      { pauseExpiry: true },
    );
    expect(decodedConfirm.effects).toEqual([
      { type: "dispatch_command", text: "check tests", mode: "agent" },
    ]);
    expect(decodedConfirm.nextState.flowState).toBe("normal");
    expect(decodedConfirm.nextState.draft).toBe("");

    // Default (pauseExpiry: false) still expires late confirmations.
    const expiredConfirm = processVoiceUtterance(
      armed,
      "Yes, send it",
      4000 + CONFIRM_TIMEOUT_MS + 100,
    );
    expect(expiredConfirm.effects).toEqual([]);
    expect(expiredConfirm.spokenCue).toBe(VOICE_CUES.confirmTimeout);

    // Tap-to-confirm pill works in confirm_send, respects taskRunning, and no-ops in confirm_stop/normal.
    const blockedTap = confirmSendManually(armed, true);
    expect(blockedTap.effects).toEqual([]);
    expect(blockedTap.nextState.draft).toBe("check tests");
    expect(blockedTap.spokenCue).toBe(VOICE_CUES.taskAlreadyRunning);

    const manualTap = confirmSendManually(armed, false);
    expect(manualTap.effects).toEqual([
      { type: "dispatch_command", text: "check tests", mode: "agent" },
    ]);
    expect(manualTap.nextState.flowState).toBe("normal");
    expect(manualTap.nextState.draft).toBe("");

    const askStop = processVoiceUtterance(base, "Stop", 2000).nextState;
    expect(confirmSendManually(askStop).effects).toEqual([]);
    expect(confirmSendManually(base).effects).toEqual([]);
  });
});

describe("pairing greeting and mic status pill", () => {
  it("formats personalized pairing greeting and renders expected status pills", () => {
    expect(formatPairingGreeting("Alex")).toBe("Paired and listening, Alex.");
    expect(formatPairingGreeting("   ")).toBe("Paired and listening.");
    expect(formatPairingGreeting()).toBe("Paired and listening.");

    const listening = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
    });
    expect(listening).toEqual({
      label: "Listening",
      shortLabel: "Listening",
      color: "#34D399",
      bgColor: "#022C22",
      ringColor: "#34D399",
      tone: "calm",
    });

    const polishing = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
      polishing: true,
    });
    expect(polishing.label).toBe("Polishing...");
    expect(polishing.shortLabel).toBe("Polishing");
    expect(polishing.tone).toBe("active");

    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "polishing_send",
        speaking: false,
        remainingSec: 0,
      }).label,
    ).toBe("Polishing...");

    const editPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "edit_instruction",
      speaking: false,
      remainingSec: 0,
    });
    expect(editPill.label).toBe("Edit Mode");
    expect(editPill.shortLabel).toBe("Edit");
    expect(editPill.tone).toBe("active");

    const confirmSend = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "confirm_send",
      speaking: false,
      remainingSec: 9,
    });
    expect(confirmSend.label).toBe("Confirm Send (9s)");
    expect(confirmSend.shortLabel).toBe("Send (9s)");
    expect(confirmSend.tone).toBe("caution");

    const confirmStop = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "confirm_stop",
      speaking: false,
      remainingSec: 10,
    });
    expect(confirmStop.label).toBe("Confirm Stop (10s)");
    expect(confirmStop.shortLabel).toBe("Stop (10s)");
    expect(confirmStop.tone).toBe("danger");

    const speakingPill = getMicStatusPill({
      recorderStatus: "paused",
      flowState: "normal",
      speaking: true,
      remainingSec: 0,
    });
    expect(speakingPill.label).toBe("Speaking");
    expect(speakingPill.tone).toBe("active");

    const pausedPill = getMicStatusPill({
      recorderStatus: "paused",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
    });
    expect(pausedPill.label).toBe("Paused");
    expect(pausedPill.tone).toBe("muted");

    const plannerPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "select_planner_model",
      speaking: false,
      remainingSec: 8,
    });
    expect(plannerPill.label).toBe("Pick Planner (8s)");
    expect(plannerPill.shortLabel).toBe("Pick (8s)");
    expect(plannerPill.tone).toBe("caution");

    const micOffPill = getMicStatusPill({
      recorderStatus: "idle",
      flowState: "normal",
      speaking: false,
      remainingSec: 0,
    });
    expect(micOffPill.label).toBe("Mic Off");
    expect(micOffPill.tone).toBe("muted");
  });
});

describe("zero-quota Change Model & accent-tolerant number voice matching", () => {
  it("parses accent/phonetic numbers cleanly and rejects out-of-range choices", () => {
    expect(parseSpokenChoiceNumber("one", 5)).toBe(1);
    expect(parseSpokenChoiceNumber("won", 5)).toBe(1);
    expect(parseSpokenChoiceNumber("to", 5)).toBe(2);
    expect(parseSpokenChoiceNumber("Number tree please", 5)).toBe(3);
    expect(parseSpokenChoiceNumber("option for", 5)).toBe(4);
    expect(parseSpokenChoiceNumber("fibe", 5)).toBe(5);
    expect(parseSpokenChoiceNumber("siks", 7)).toBe(6);
    expect(parseSpokenChoiceNumber("seben", 7)).toBe(7);
    expect(parseSpokenChoiceNumber("ate", 9)).toBe(8);
    expect(parseSpokenChoiceNumber("nayn", 9)).toBe(9);
    expect(parseSpokenChoiceNumber("eight", 4)).toBeNull();
    expect(parseSpokenChoiceNumber("hello world", 9)).toBeNull();
  });

  it("handles Change model, Effort shortcuts, Whisper number biasing, and 10s timeouts", () => {
    let state = createVoiceState("agent");
    expect(getWhisperPrompt("normal")).toContain("Change model");
    expect(getWhisperPrompt("select_model")).toBe(
      "One, two, three, four, five, six, seven, eight, nine, cancel.",
    );

    const changeModel = processVoiceUtterance(state, "Change model", 1000);
    expect(changeModel.effects).toEqual([{ type: "request_change_model" }]);

    const effortShortcut = processVoiceUtterance(state, "Effort extra high", 1000);
    expect(effortShortcut.effects).toEqual([{ type: "request_effort_shortcut", effort: "xhigh" }]);

    const inSelect = { ...state, flowState: "select_model" as const, confirmExpiresAt: 11_000 };
    const badPick = processVoiceUtterance(inSelect, "banana", 2000, { maxChoiceCount: 5 });
    expect(badPick.nextState.flowState).toBe("select_model");
    expect(badPick.nextState.draft).toBe("");
    expect(badPick.notice).toBe('Heard: "banana"');

    const goodPick = processVoiceUtterance(inSelect, "Option tree", 2000, { maxChoiceCount: 5 });
    expect(goodPick.effects).toEqual([
      { type: "select_voice_choice", step: "select_model", choiceIndex: 2 },
    ]);

    const cancelled = processVoiceUtterance(inSelect, "Cancel", 2000, { maxChoiceCount: 5 });
    expect(cancelled.nextState.flowState).toBe("normal");
    expect(cancelled.spokenCue).toBe(VOICE_CUES.cancelled);

    // Timeout on select_model cancels back to normal; timeout on select_effort emits default effect.
    const modelTimeout = expireVoiceConfirmation(inSelect, 12_000);
    expect(modelTimeout?.nextState.flowState).toBe("normal");
    expect(modelTimeout?.spokenCue).toBe(VOICE_CUES.modelSelectTimeout);

    const effortState = { ...state, flowState: "select_effort" as const, confirmExpiresAt: 11_000 };
    const effortTimeout = expireVoiceConfirmation(effortState, 12_000);
    expect(effortTimeout?.nextState.flowState).toBe("normal");
    expect(effortTimeout?.effects).toEqual([{ type: "timeout_voice_choice", step: "select_effort" }]);
  });
});
