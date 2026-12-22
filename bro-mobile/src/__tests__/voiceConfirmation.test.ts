import {
  CONFIRM_TIMEOUT_MS,
  VOICE_CUES,
  applyConfirmationDecision,
  armVoiceConfirmation,
  confirmSendManually,
  createVoiceState,
  expireVoiceConfirmation,
  formatPairingGreeting,
  getMicStatusPill,
} from "../services/voice/voiceSignals";

describe("voiceConfirmation & UI glue", () => {
  it("arms and expires confirmations after 12 seconds", () => {
    expect(CONFIRM_TIMEOUT_MS).toBe(12_000);
    const pending = {
      ...createVoiceState("agent"),
      flowState: "confirm_send" as const,
      draft: "run tests",
    };

    const armed = armVoiceConfirmation(pending, 1000);
    expect(armed.confirmExpiresAt).toBe(13_000);
    expect(expireVoiceConfirmation(armed, 12_999)).toBeNull();

    const expired = expireVoiceConfirmation(armed, 13_000);
    expect(expired?.nextState.flowState).toBe("normal");
    expect(expired?.nextState.confirmExpiresAt).toBeNull();
    expect(expired?.spokenCue).toBe(VOICE_CUES.confirmTimeout);
  });

  it("handles approve, cancel, edit, and no_op confirmation decisions", () => {
    const pendingSend = {
      flowState: "confirm_send" as const,
      draft: "git status",
      mode: "shell" as const,
      confirmExpiresAt: 15_000,
    };

    // no_op stays in confirmation silently
    const noop = applyConfirmationDecision(pendingSend, "no_op", false);
    expect(noop.nextState).toEqual(pendingSend);
    expect(noop.effects).toEqual([]);

    // edit drops back to normal listening preserving draft
    const edit = applyConfirmationDecision(pendingSend, "edit", false);
    expect(edit.nextState.flowState).toBe("normal");
    expect(edit.nextState.draft).toBe("git status");
    expect(edit.effects).toEqual([]);
    expect(edit.spokenCue).toBe(VOICE_CUES.editReady);

    // cancel drops back to normal
    const cancel = applyConfirmationDecision(pendingSend, "cancel", false);
    expect(cancel.nextState.flowState).toBe("normal");
    expect(cancel.effects).toEqual([]);
    expect(cancel.spokenCue).toBe(VOICE_CUES.cancelled);

    // approve dispatches command
    const approve = applyConfirmationDecision(pendingSend, "approve", false);
    expect(approve.nextState.flowState).toBe("normal");
    expect(approve.nextState.draft).toBe("");
    expect(approve.effects).toEqual([
      { type: "dispatch_command", text: "git status", mode: "shell" },
    ]);

    // confirm_end_session approve emits end_session_now
    const endRes = applyConfirmationDecision(
      {
        flowState: "confirm_end_session",
        draft: "",
        mode: "agent",
        confirmExpiresAt: 15_000,
      },
      "approve",
      false,
    );
    expect(endRes.effects).toEqual([{ type: "end_session_now" }]);
  });

  it("supports manual tap-to-confirm send and mic status pills", () => {
    const pending = {
      flowState: "confirm_send" as const,
      draft: "fix bug",
      mode: "agent" as const,
      confirmExpiresAt: 15_000,
    };
    const manual = confirmSendManually(pending, false);
    expect(manual.effects).toEqual([
      { type: "dispatch_command", text: "fix bug", mode: "agent" },
    ]);

    expect(formatPairingGreeting("Alex")).toBe("Paired and listening, Alex.");
    expect(formatPairingGreeting("")).toBe("Paired and listening.");
    expect(createVoiceState("shell")).toMatchObject({
      flowState: "normal",
      mode: "shell",
      draft: "",
    });

    const endPill = getMicStatusPill({
      recorderStatus: "listening",
      flowState: "confirm_end_session",
      speaking: false,
      remainingSec: 7,
    });
    expect(endPill.label).toBe("Confirm End (7s)");
    expect(endPill.tone).toBe("danger");

    expect(
      getMicStatusPill({
        recorderStatus: "transcribing",
        flowState: "normal",
        speaking: false,
        remainingSec: 0,
      }),
    ).toMatchObject({ label: "Thinking...", shortLabel: "Thinking", tone: "active" });

    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "normal",
        speaking: false,
        remainingSec: 0,
        isSpeechActive: true,
      }),
    ).toMatchObject({ label: "Hearing...", shortLabel: "Hearing", tone: "active" });

    expect(
      getMicStatusPill({
        recorderStatus: "listening",
        flowState: "normal",
        speaking: false,
        remainingSec: 0,
        isSpeechActive: true,
        interimTranscript: "explain this repo",
      }),
    ).toMatchObject({
      label: 'Hearing: "explain this repo"',
      shortLabel: "Hearing",
      tone: "active",
    });
  });
});
