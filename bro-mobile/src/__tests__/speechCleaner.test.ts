import {
  LIVE_SILENCE_AUTO_SEND_MS,
  buildLiveDraftPreview,
  cleanSpokenTranscript,
  computeLiveVoiceMaxTokens,
  formatLiveVoiceUserMessage,
  isPureLiveControlIntent,
  parseLiveVoiceResponse,
  resolveDeterministicLiveVoice,
  shouldArmLiveSilenceTimer,
} from "../services/voice/speechCleaner";

describe("speechCleaner", () => {
  it("strips fillers, word stutters, and hyphenated syllable stutters", () => {
    expect(cleanSpokenTranscript("um uh fix the the the bug, you know")).toBe(
      "fix the bug",
    );
    expect(cleanSpokenTranscript("c-c-create a new branch")).toBe(
      "create a new branch",
    );
    expect(cleanSpokenTranscript("erm r run tests")).toBe("run tests");
    expect(cleanSpokenTranscript("um uhhmm you know")).toBe("");
  });

  it("normalizes Brogrammer and tech STT mishearings without breaking normal words", () => {
    expect(
      cleanSpokenTranscript("ask anti-gravity and code x to run pie test"),
    ).toBe("ask agy and codex to run pytest");
    expect(cleanSpokenTranscript("check EGY in bro cell I")).toBe(
      "check agy in bro-cli",
    );
    expect(cleanSpokenTranscript("update jay son config for clawed")).toBe(
      "update JSON config for claude",
    );
    expect(cleanSpokenTranscript("run get status and control c")).toBe(
      "run git status and Ctrl+C",
    );
    expect(cleanSpokenTranscript("slash grill me")).toBe("/grill-me");
    expect(cleanSpokenTranscript("slash model")).toBe("/model");
    expect(cleanSpokenTranscript("open jason note")).toBe("open jason note");
  });

  it("matches spoken filenames against contextFiles", () => {
    const files = [
      "bro-mobile/src/screens/ChatScreen.tsx",
      "bro-mobile/src/services/voice/speechCleaner.ts",
    ];
    expect(cleanSpokenTranscript("open chat screen dot tsx", files)).toBe(
      "open ChatScreen.tsx",
    );
    expect(cleanSpokenTranscript("edit speech cleaner dot ts", files)).toBe(
      "edit speechCleaner.ts",
    );
  });

  it("formats compact user messages and validates strict { intent, output } JSON", () => {
    const msg = formatLiveVoiceUserMessage({
      input: "fix ChatScreen",
      draft: "",
      provider: "agy",
      contextFiles: [
        "bro-mobile/src/screens/ChatScreen.tsx",
        "bro-mobile/src/theme/colors.ts",
      ],
    });
    expect(JSON.parse(msg)).toEqual({
      provider: "agy",
      draft: "",
      input: "fix ChatScreen",
      files: ["bro-mobile/src/screens/ChatScreen.tsx"],
    });

    expect(parseLiveVoiceResponse('{"intent":"send","output":"run pytest"}')).toEqual({
      ok: true,
      result: { intent: "send", output: "run pytest" },
    });
    expect(
      parseLiveVoiceResponse('```json\n{"intent":"draft","output":"  hi  "}\n```'),
    ).toEqual({
      ok: true,
      result: { intent: "draft", output: "hi" },
    });
    expect(
      parseLiveVoiceResponse('{"intent":"bogus","output":"hi"}').ok,
    ).toBe(false);
    expect(parseLiveVoiceResponse("not json").ok).toBe(false);
  });

  it("routes deterministic live intents and pure control fast-paths", () => {
    expect(resolveDeterministicLiveVoice("", "abc")).toEqual({
      intent: "no_op",
      output: "",
    });
    expect(resolveDeterministicLiveVoice("stop live", "abc")).toEqual({
      intent: "stop_live",
      output: "",
    });
    expect(resolveDeterministicLiveVoice("cancel", "abc")).toEqual({
      intent: "cancel",
      output: "",
    });
    expect(resolveDeterministicLiveVoice("scratch that", "abc")).toEqual({
      intent: "clear",
      output: "",
    });
    expect(resolveDeterministicLiveVoice("send", "")).toEqual({
      intent: "no_op",
      output: "",
    });
    expect(resolveDeterministicLiveVoice("send it", "run tests")).toEqual({
      intent: "send",
      output: "run tests",
    });
    expect(resolveDeterministicLiveVoice("fix the bug send", "")).toEqual({
      intent: "send",
      output: "fix the bug",
    });
    expect(resolveDeterministicLiveVoice("run typecheck", "also")).toEqual({
      intent: "draft",
      output: "also run typecheck",
    });

    expect(isPureLiveControlIntent("send", "send it")).toBe(true);
    expect(isPureLiveControlIntent("send", "fix the bug send")).toBe(false);
    expect(isPureLiveControlIntent("cancel", "cancel")).toBe(true);
  });

  it("strips expanded unambiguous vocal fillers without touching normal words", () => {
    expect(cleanSpokenTranscript("uh-huh mm-hmm mm ah run tests")).toBe("run tests");
    expect(cleanSpokenTranscript("I am testing a feature like my login flow")).toBe(
      "I am testing a feature like my login flow",
    );
    expect(cleanSpokenTranscript("mm-hmm uh-huh ah")).toBe("");
  });

  it("composes live draft previews with cleaned interim words and filenames", () => {
    const files = ["bro-mobile/src/screens/ChatScreen.tsx"];
    expect(buildLiveDraftPreview("", "", files)).toEqual({
      committed: "",
      interim: "",
      full: "",
    });
    expect(buildLiveDraftPreview("fix", "", files)).toEqual({
      committed: "fix",
      interim: "",
      full: "fix",
    });
    expect(buildLiveDraftPreview("", "um open chat screen dot tsx", files)).toEqual({
      committed: "",
      interim: "open ChatScreen.tsx",
      full: "open ChatScreen.tsx",
    });
    expect(
      buildLiveDraftPreview("fix the bug in", "uh chat screen dot tsx", files),
    ).toEqual({
      committed: "fix the bug in",
      interim: "ChatScreen.tsx",
      full: "fix the bug in ChatScreen.tsx",
    });
  });

  it("gates the 2s silence auto-send timer and prevents failed-draft retry loops", () => {
    expect(LIVE_SILENCE_AUTO_SEND_MS).toBe(2000);
    const base = {
      liveSessionActive: true,
      draft: "run pytest",
      isSpeechActive: false,
      interimTranscript: "",
      isRestructuring: false,
      speaking: false,
      flowState: "normal",
      failedAutoSendDraft: null as string | null,
    };
    expect(shouldArmLiveSilenceTimer(base)).toBe(true);
    expect(shouldArmLiveSilenceTimer({ ...base, liveSessionActive: false })).toBe(false);
    expect(shouldArmLiveSilenceTimer({ ...base, draft: "   " })).toBe(false);
    expect(shouldArmLiveSilenceTimer({ ...base, isSpeechActive: true })).toBe(false);
    expect(shouldArmLiveSilenceTimer({ ...base, interimTranscript: "now" })).toBe(false);
    expect(shouldArmLiveSilenceTimer({ ...base, isRestructuring: true })).toBe(false);
    expect(shouldArmLiveSilenceTimer({ ...base, speaking: true })).toBe(false);
    expect(shouldArmLiveSilenceTimer({ ...base, flowState: "confirm_send" })).toBe(false);
    expect(
      shouldArmLiveSilenceTimer({ ...base, failedAutoSendDraft: "run pytest" }),
    ).toBe(false);
    expect(
      shouldArmLiveSilenceTimer({ ...base, failedAutoSendDraft: "old failed draft" }),
    ).toBe(true);
  });

  it("bounds dynamic live-voice max tokens between 64 and 160", () => {
    expect(computeLiveVoiceMaxTokens("hi")).toBe(64);
    expect(computeLiveVoiceMaxTokens("a".repeat(100))).toBe(82);
    expect(computeLiveVoiceMaxTokens("a".repeat(500))).toBe(160);
  });
});
