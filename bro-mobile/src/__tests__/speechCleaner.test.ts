import {
  HOLD_RING_MIN_PROGRESS,
  HOLD_RING_TARGET_CHARS,
  LIVE_BARGE_IN_MIN_CONFIDENCE,
  LIVE_HIGH_CONFIDENCE_THRESHOLD,
  LIVE_POLISH_HARD_TIMEOUT_MS,
  LIVE_SILENCE_AUTO_SEND_MS,
  LIVE_SPECULATIVE_POLISH_DELAY_MS,
  MAX_LIVE_POLISH_INPUT_CHARS,
  POLISH_BATCH_MAX_CHARS,
  POLISH_BATCH_MIN_CHARS,
  TERMINAL_READBACK_SETTLE_MS,
  TTS_ECHO_TAIL_MS,
  buildLiveDraftPreview,
  cleanSpokenTranscript,
  computeCircularProgressAngles,
  computeHoldTextProgress,
  computeLiveVoiceMaxTokens,
  computeRemainingPolishTimeoutMs,
  formatLivePolishUserMessage,
  formatLiveVoiceUserMessage,
  isLikelyTtsEcho,
  isPureLiveControlIntent,
  mergePolishedDraft,
  needsLiveLlmPolish,
  parseLivePolishResponse,
  parseLiveVoiceResponse,
  resolveDeterministicLiveVoice,
  resolveStreamingPolishPreview,
  selectNextPolishBatch,
  shouldArmLiveSilenceTimer,
  shouldBargeInOnInterim,
  shouldInterruptTtsOnVoice,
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
      files: ["ChatScreen.tsx"],
    });

    const dupMsg = JSON.parse(
      formatLiveVoiceUserMessage({
        input: "update index file",
        draft: "",
        provider: "agy",
        contextFiles: [
          "a/index.ts",
          "b/index.ts",
          "c/index1.ts",
          "d/index2.ts",
          "e/index3.ts",
          "f/index4.ts",
          "g/index5.ts",
        ],
      }),
    );
    expect(dupMsg.files).toEqual([
      "index.ts",
      "index1.ts",
      "index2.ts",
      "index3.ts",
      "index4.ts",
    ]);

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
    expect(
      resolveDeterministicLiveVoice("send it", "run tests", { allowVoiceSend: false }),
    ).toEqual({
      intent: "draft",
      output: "run tests send it",
    });
    expect(
      resolveDeterministicLiveVoice("fix bug send", "", { allowVoiceSend: false }),
    ).toEqual({
      intent: "draft",
      output: "fix bug send",
    });
    expect(
      resolveDeterministicLiveVoice("cancel", "run tests", { allowVoiceSend: false }),
    ).toEqual({
      intent: "cancel",
      output: "",
    });
    expect(
      resolveDeterministicLiveVoice("clear draft", "run tests", { allowVoiceSend: false }),
    ).toEqual({
      intent: "clear",
      output: "",
    });
    expect(
      resolveDeterministicLiveVoice("stop live", "run tests", { allowVoiceSend: false }),
    ).toEqual({
      intent: "stop_live",
      output: "",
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

  it("gates the 1.2s silence auto-send timer and prevents failed-draft retry loops", () => {
    expect(LIVE_SILENCE_AUTO_SEND_MS).toBe(1200);
    expect(TERMINAL_READBACK_SETTLE_MS).toBe(350);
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
    expect(
      shouldArmLiveSilenceTimer({ ...base, autoSendEnabled: false }),
    ).toBe(false);
    expect(
      shouldArmLiveSilenceTimer({ ...base, isHoldRecording: true }),
    ).toBe(false);
    expect(
      shouldArmLiveSilenceTimer({ ...base, isPaused: true }),
    ).toBe(false);
  });

  it("slices rolling polish batches on sentence/word boundaries and merges tails cleanly", () => {
    expect(POLISH_BATCH_MIN_CHARS).toBe(13);
    expect(POLISH_BATCH_MAX_CHARS).toBe(350);

    expect(selectNextPolishBatch("too short", 0, { flush: false })).toBeNull();
    expect(selectNextPolishBatch("too short", 0, { flush: true })).toEqual({
      text: "too short",
      nextConsumedLen: 9,
    });
    expect(selectNextPolishBatch("open ChatScreen", 0)).toEqual({
      text: "open ChatScreen",
      nextConsumedLen: 15,
    });

    const sentenceA = `${"alpha ".repeat(35).trim()}.`;
    const sentenceB = "beta gamma delta epsilon zeta";
    const full = `${sentenceA} ${sentenceB} ${"omega ".repeat(40).trim()}`;
    const first = selectNextPolishBatch(full, 0, { maxChars: 350 });
    expect(first).not.toBeNull();
    expect(first!.text).toBe(sentenceA);
    const second = selectNextPolishBatch(full, first!.nextConsumedLen, {
      maxChars: 350,
      flush: true,
    });
    expect(second).not.toBeNull();
    expect(second!.text.startsWith("beta gamma")).toBe(true);
    expect(full[second!.nextConsumedLen - 1]).not.toBe(" ");

    const merged = mergePolishedDraft("Open ChatScreen.tsx.", full, first!.nextConsumedLen);
    expect(merged.startsWith("Open ChatScreen.tsx. beta gamma")).toBe(true);
  });

  it("computes hold-to-talk ring progress and clockwise half-circle angles", () => {
    expect(HOLD_RING_MIN_PROGRESS).toBe(0.06);
    expect(HOLD_RING_TARGET_CHARS).toBe(1000);

    expect(computeHoldTextProgress("")).toBe(HOLD_RING_MIN_PROGRESS);
    expect(computeHoldTextProgress("hi")).toBe(HOLD_RING_MIN_PROGRESS);
    expect(computeHoldTextProgress("a".repeat(500))).toBe(0.5);
    expect(computeHoldTextProgress("a".repeat(1000))).toBe(1);
    expect(computeHoldTextProgress("a".repeat(1800))).toBe(1);

    expect(computeCircularProgressAngles(0)).toEqual({ rightDeg: -180, leftDeg: -180 });
    expect(computeCircularProgressAngles(0.25)).toEqual({ rightDeg: -90, leftDeg: -180 });
    expect(computeCircularProgressAngles(0.5)).toEqual({ rightDeg: 0, leftDeg: -180 });
    expect(computeCircularProgressAngles(0.75)).toEqual({ rightDeg: 0, leftDeg: -90 });
    expect(computeCircularProgressAngles(1)).toEqual({ rightDeg: 0, leftDeg: 0 });
    expect(computeCircularProgressAngles(-0.5)).toEqual({ rightDeg: -180, leftDeg: -180 });
    expect(computeCircularProgressAngles(2)).toEqual({ rightDeg: 0, leftDeg: 0 });
  });

  it("bounds dynamic live-voice max tokens between 24 and 112", () => {
    expect(computeLiveVoiceMaxTokens("hi")).toBe(24);
    expect(computeLiveVoiceMaxTokens("a".repeat(120))).toBe(52);
    expect(computeLiveVoiceMaxTokens("a".repeat(500))).toBe(112);
  });

  it("computes remaining polish timeout budget without double-counting elapsed speculative work", () => {
    expect(computeRemainingPolishTimeoutMs(null, 1000, 1200)).toBe(1200);
    expect(computeRemainingPolishTimeoutMs(1000, 1950, 1200)).toBe(250);
    expect(computeRemainingPolishTimeoutMs(1000, 2200, 1200)).toBe(0);
    expect(computeRemainingPolishTimeoutMs(1000, 2600, 1200)).toBe(0);
    expect(computeRemainingPolishTimeoutMs(1500, 1000, 1200)).toBe(1200);
    expect(computeRemainingPolishTimeoutMs(1000, 1100, 0)).toBe(0);
  });

  it("formats and parses plain-text phonetic polish responses with length guard", () => {
    expect(LIVE_SPECULATIVE_POLISH_DELAY_MS).toBe(250);
    expect(LIVE_POLISH_HARD_TIMEOUT_MS).toBe(1200);

    expect(
      formatLivePolishUserMessage({
        input: "fix ChatScreen",
        draft: "",
        provider: "agy",
        contextFiles: ["bro-mobile/src/screens/ChatScreen.tsx"],
      }),
    ).toBe('Provider: agy\nFiles: ChatScreen.tsx\nText: "fix ChatScreen"');
    expect(
      formatLivePolishUserMessage({
        input: "git status",
        draft: "",
        provider: "shell",
      }),
    ).toBe('Provider: shell\nText: "git status"');

    expect(
      parseLivePolishResponse(
        'Corrected: "In short explanation, easy to understand, what is the project all about?"',
        "Insured explanation and easy to understand. Is the projects old about?",
      ),
    ).toEqual({
      ok: true,
      result: {
        intent: "send",
        output: "In short explanation, easy to understand, what is the project all about?",
      },
    });
    expect(parseLivePolishResponse("NOOP", "background chatter")).toEqual({
      ok: true,
      result: { intent: "no_op", output: "" },
    });
    expect(parseLivePolishResponse("   ", "fix bug").ok).toBe(false);
    expect(
      parseLivePolishResponse("This is a very long hallucinated answer. ".repeat(8), "what is this?").ok,
    ).toBe(false);
  });

  it("cleans streaming polish previews while suppressing partial NOOPs and hallucinations", () => {
    expect(resolveStreamingPolishPreview("", "fix bug")).toBeNull();
    expect(resolveStreamingPolishPreview("F", "fix bug")).toBeNull();
    expect(resolveStreamingPolishPreview("NO", "fix bug")).toBeNull();
    expect(resolveStreamingPolishPreview("NOO", "fix bug")).toBeNull();
    expect(resolveStreamingPolishPreview("NOOP", "fix bug")).toBeNull();
    expect(resolveStreamingPolishPreview("no_op", "fix bug")).toBeNull();
    expect(resolveStreamingPolishPreview("NO-OP!", "fix bug")).toBeNull();
    expect(
      resolveStreamingPolishPreview(
        "This is a very long hallucinated answer. ".repeat(8),
        "what is this?",
      ),
    ).toBeNull();

    expect(
      resolveStreamingPolishPreview('```\nCorrected: "Fix ChatScreen.tsx', "fix chat screen"),
    ).toBe("Fix ChatScreen.tsx");
    expect(
      resolveStreamingPolishPreview('Corrected: "No, fix the login bug"', "no fix login bug"),
    ).toBe("No, fix the login bug");
    expect(resolveStreamingPolishPreview("not working yet", "not working yet")).toBe(
      "not working yet",
    );
  });

  it("skips llama.rn polish for clean high-confidence speech and polishes low-confidence or messy input", () => {
    expect(LIVE_HIGH_CONFIDENCE_THRESHOLD).toBe(0.78);
    expect(MAX_LIVE_POLISH_INPUT_CHARS).toBe(450);
    expect(TTS_ECHO_TAIL_MS).toBe(2500);

    // Long prompts bypass small-model polish so they are never truncated.
    expect(
      needsLiveLlmPolish({
        text: "please fix this ".repeat(40).trim(),
        minConfidence: 0.5,
        provider: "agy",
      }),
    ).toBe(false);

    // Clean high-confidence fast-path cases (0ms)
    expect(
      needsLiveLlmPolish({
        text: "fix the bug",
        minConfidence: 0.92,
        provider: "agy",
      }),
    ).toBe(false);
    expect(
      needsLiveLlmPolish({
        text: "fix the overlap bug in ChatScreen.tsx",
        minConfidence: 0.92,
        provider: "agy",
      }),
    ).toBe(false);
    expect(
      needsLiveLlmPolish({
        text: "show me all running processes",
        minConfidence: 0.95,
        provider: "shell",
      }),
    ).toBe(false);
    expect(
      needsLiveLlmPolish({
        text: "What does this project do?",
        minConfidence: 0.95,
        provider: "agy",
      }),
    ).toBe(false);
    expect(
      needsLiveLlmPolish({
        text: "git status and diff the last commit",
        minConfidence: -1,
        provider: "shell",
      }),
    ).toBe(false);
    expect(
      needsLiveLlmPolish({ text: "yes", minConfidence: 0.9, provider: "agy" }),
    ).toBe(false);
    expect(
      needsLiveLlmPolish({
        text: "/plan live voice polish",
        minConfidence: 0.85,
        provider: "agy",
      }),
    ).toBe(false);

    // LLM polish triggers (low confidence, non-allowlisted single word, messy signals)
    expect(
      needsLiveLlmPolish({
        text: "fix the bug",
        minConfidence: 0.65,
        provider: "agy",
      }),
    ).toBe(true);
    expect(
      needsLiveLlmPolish({ text: "hello", minConfidence: 0.95, provider: "agy" }),
    ).toBe(true);
    expect(
      needsLiveLlmPolish({
        text: "update the header like actually make it smaller",
        minConfidence: 0.95,
        provider: "agy",
      }),
    ).toBe(true);
    expect(
      needsLiveLlmPolish({
        text: "check foo dot tsx",
        minConfidence: 0.95,
        provider: "agy",
      }),
    ).toBe(true);
    expect(
      needsLiveLlmPolish({
        text: "fix the fix the bug",
        minConfidence: 0.95,
        provider: "agy",
      }),
    ).toBe(true);
  });

  it("filters stem-aware TTS self-echo and detects smart interrupt-only voice barge-in", () => {
    expect(LIVE_BARGE_IN_MIN_CONFIDENCE).toBe(0.72);
    const spoken = "Updated tests cleanly and the server is ready.";
    expect(isLikelyTtsEcho("tests cleanly", spoken)).toBe(true);
    expect(isLikelyTtsEcho("updating tests cleanly", spoken)).toBe(true);
    expect(isLikelyTtsEcho("tests cleanly alpha beta", spoken)).toBe(true);
    expect(isLikelyTtsEcho("fix the login screen now", spoken)).toBe(false);
    expect(isLikelyTtsEcho("", spoken)).toBe(false);

    expect(shouldBargeInOnInterim("updating tests cleanly", spoken)).toBe(false);
    expect(shouldBargeInOnInterim("stop", spoken)).toBe(true);
    expect(shouldBargeInOnInterim("wait hold on", spoken)).toBe(true);
    expect(shouldBargeInOnInterim("check ChatScreen now", spoken)).toBe(true);
    expect(shouldBargeInOnInterim("okay", spoken)).toBe(false);

    expect(
      shouldInterruptTtsOnVoice({
        text: "check ChatScreen now",
        spokenText: spoken,
        confidence: 0.9,
      }),
    ).toBe(true);
    expect(
      shouldInterruptTtsOnVoice({
        text: "check ChatScreen now",
        spokenText: spoken,
        confidence: 0.5,
      }),
    ).toBe(false);
    expect(
      shouldInterruptTtsOnVoice({
        text: "updating alpha beta",
        spokenText: spoken,
        confidence: 0.95,
      }),
    ).toBe(true);
    expect(
      shouldInterruptTtsOnVoice({
        text: "updating testing alpha",
        spokenText: spoken,
        confidence: 0.95,
      }),
    ).toBe(false);
    expect(
      shouldInterruptTtsOnVoice({
        text: "stop",
        spokenText: spoken,
        confidence: 0.4,
      }),
    ).toBe(true);
  });
});
