import {
  cleanSpokenTranscript,
  formatLiveVoiceUserMessage,
  isPureLiveControlIntent,
  parseLiveVoiceResponse,
  resolveDeterministicLiveVoice,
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
});
