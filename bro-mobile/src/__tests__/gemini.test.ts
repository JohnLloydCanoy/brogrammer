jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as Speech from "expo-speech";
import type { SpeechOptions } from "expo-speech";
import {
  DEFAULT_FALLBACK_SUMMARY,
  EDIT_REVISION_SYSTEM_PROMPT,
  REPLY_SUMMARY_SYSTEM_PROMPT,
  buildFallbackSpokenSummary,
  reviseDraftWithGemini,
  speakCompletedEntry,
  stripForSpeech,
  summarizeCliReplyForSpeech,
  type ReplySummaryInput,
} from "../services/gemini";
import { DEFAULT_GEMINI_MODEL_ID } from "../services/settings";
import { ECHO_RESUME_BUFFER_MS, EchoGuardedSpeaker } from "../services/speechCue";

function makeEntry(overrides: Partial<ReplySummaryInput> = {}): ReplySummaryInput {
  return {
    mode: "agent",
    commandText: "fix the failing auth test",
    segments: [{ stream: "agent", data: "Updated auth validation and ran pytest. All 12 tests pass." }],
    ...overrides,
  };
}

describe("gemini draft revision (Flow B)", () => {
  it("sends x-goog-api-key header, preserves no auto-send, and strips outer fences", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const mockFetch: typeof fetch = (async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "```\npytest bro-cli/tests/test_ws.py -q\n```" }],
              },
            },
          ],
        }),
      } as Response;
    }) as typeof fetch;

    const res = await reviseDraftWithGemini(
      {
        currentDraft: "pytest bro-cli/tests",
        editInstruction: "run only test_ws.py quietly",
        mode: "shell",
        settings: {
          geminiApiKey: "AIza-secret-test-key",
          geminiModelId: DEFAULT_GEMINI_MODEL_ID,
        },
      },
      { fetchFn: mockFetch },
    );

    expect(res).toEqual({
      ok: true,
      draft: "pytest bro-cli/tests/test_ws.py -q",
    });
    expect(capturedUrl).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL_ID}:generateContent`,
    );
    expect(capturedUrl).not.toContain("AIza-secret-test-key");
    expect(capturedInit?.headers).toEqual({
      "Content-Type": "application/json",
      "x-goog-api-key": "AIza-secret-test-key",
    });

    const parsedBody = JSON.parse(String(capturedInit?.body));
    expect(parsedBody.systemInstruction.parts[0].text).toBe(EDIT_REVISION_SYSTEM_PROMPT);
    expect(JSON.parse(parsedBody.contents[0].parts[0].text)).toEqual({
      mode: "shell",
      current_draft: "pytest bro-cli/tests",
      edit_instruction: "run only test_ws.py quietly",
    });
  });

  it("clamps rewritten drafts to 500 chars in shell mode and allows up to 4000 chars in agent mode", async () => {
    const longDraft = "x".repeat(1200);
    const mockFetch: typeof fetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: longDraft }] } }],
        }),
      }) as Response) as typeof fetch;

    const shellRes = await reviseDraftWithGemini(
      {
        currentDraft: "ls",
        editInstruction: "expand",
        mode: "shell",
        settings: { geminiApiKey: "k", geminiModelId: "gemini-3.5-flash-lite" },
      },
      { fetchFn: mockFetch },
    );
    expect(shellRes.ok).toBe(true);
    expect(shellRes.draft).toHaveLength(500);

    const agentRes = await reviseDraftWithGemini(
      {
        currentDraft: "refactor auth",
        editInstruction: "expand",
        mode: "agent",
        settings: { geminiApiKey: "k", geminiModelId: "gemini-3.5-flash-lite" },
      },
      { fetchFn: mockFetch },
    );
    expect(agentRes.ok).toBe(true);
    expect(agentRes.draft).toHaveLength(1200);
  });

  it("preserves original draft on unconfigured key, HTTP 429, HTTP 403, and offline failure", async () => {
    const original = "git status --short";

    const unconfigured = await reviseDraftWithGemini({
      currentDraft: original,
      editInstruction: "add untracked",
      mode: "shell",
      settings: { geminiApiKey: "  ", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
    });
    expect(unconfigured).toMatchObject({
      ok: false,
      draft: original,
      reason: "unconfigured",
    });

    const rateLimited = await reviseDraftWithGemini(
      {
        currentDraft: original,
        editInstruction: "add untracked",
        mode: "shell",
        settings: { geminiApiKey: "secret-abc", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      {
        fetchFn: (async () => ({ ok: false, status: 429 }) as Response) as typeof fetch,
      },
    );
    expect(rateLimited.ok).toBe(false);
    expect(rateLimited.draft).toBe(original);
    if (!rateLimited.ok) {
      expect(rateLimited.reason).toBe("rate_limited");
      expect(rateLimited.notice).not.toContain("secret-abc");
    }

    const unauthorized = await reviseDraftWithGemini(
      {
        currentDraft: original,
        editInstruction: "add untracked",
        mode: "shell",
        settings: { geminiApiKey: "secret-abc", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      {
        fetchFn: (async () => ({ ok: false, status: 403 }) as Response) as typeof fetch,
      },
    );
    expect(unauthorized).toMatchObject({
      ok: false,
      draft: original,
      reason: "unauthorized",
    });

    const offline = await reviseDraftWithGemini(
      {
        currentDraft: original,
        editInstruction: "add untracked",
        mode: "shell",
        settings: { geminiApiKey: "secret-abc", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      {
        fetchFn: (async () => {
          throw new Error("Network request failed");
        }) as typeof fetch,
      },
    );
    expect(offline).toMatchObject({
      ok: false,
      draft: original,
      reason: "offline",
    });
  });
});

describe("gemini CLI reply summarization and fallbacks", () => {
  it("uses the v0.2.0 summarization pre-prompt and custom configured model ID", async () => {
    let capturedUrl = "";
    let capturedPrompt = "";

    const res = await summarizeCliReplyForSpeech(
      makeEntry(),
      {
        geminiApiKey: "secret-key",
        geminiModelId: "gemini-2.5-flash-lite",
      },
      {
        fetchFn: (async (url, init) => {
          capturedUrl = String(url);
          const body = JSON.parse(String(init?.body));
          capturedPrompt = body.systemInstruction.parts[0].text;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [
                {
                  content: {
                    parts: [{ text: "Updated authentication validation and all twelve tests passed." }],
                  },
                },
              ],
            }),
          } as Response;
        }) as typeof fetch,
      },
    );

    expect(capturedUrl).toContain("/models/gemini-2.5-flash-lite:generateContent");
    expect(capturedPrompt).toBe(REPLY_SUMMARY_SYSTEM_PROMPT);
    expect(res).toEqual({
      text: "Updated authentication validation and all twelve tests passed.",
      source: "gemini",
    });
  });

  it("strips code blocks, markdown, and raw file paths for fallback summaries", () => {
    const cleaned = stripForSpeech(
      "### **Fixed** `src/services/auth.ts` in C:\\Users\\Dev\\app.ts\n```ts\nconst x = 1;\n```\nAll checks passed!",
    );
    expect(cleaned).not.toContain("```");
    expect(cleaned).not.toContain("C:\\Users");
    expect(cleaned).not.toContain("src/services/auth.ts");
    expect(cleaned).toContain("All checks passed!");

    const fallbackFromCodeOnly = buildFallbackSpokenSummary(
      makeEntry({
        segments: [{ stream: "stdout", data: "```bash\nnpm test\n```" }],
      }),
    );
    expect(fallbackFromCodeOnly).toBe(DEFAULT_FALLBACK_SUMMARY);

    const fallbackFromError = buildFallbackSpokenSummary(
      makeEntry({
        segments: [],
        error: "Permission denied at /etc/shadow",
      }),
    );
    expect(fallbackFromError).toMatch(/^Task error: Permission denied at\.?$/);
  });

  it("falls back gracefully when unconfigured, rate-limited (429), or offline", async () => {
    const entry = makeEntry({
      segments: [
        { stream: "stdout", data: "```sh\npytest -q\n```\n3 passed in 0.42s" },
      ],
    });

    const unconfigured = await summarizeCliReplyForSpeech(entry, {
      geminiApiKey: "",
      geminiModelId: DEFAULT_GEMINI_MODEL_ID,
    });
    expect(unconfigured).toEqual({
      text: "3 passed in 0.42s.",
      source: "fallback",
      reason: "unconfigured",
    });

    const rateLimited = await summarizeCliReplyForSpeech(
      entry,
      { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      { fetchFn: (async () => ({ ok: false, status: 429 }) as Response) as typeof fetch },
    );
    expect(rateLimited.source).toBe("fallback");
    expect(rateLimited.reason).toBe("rate_limited");
    expect(rateLimited.text).toBe("3 passed in 0.42s.");

    const offline = await summarizeCliReplyForSpeech(
      entry,
      { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      {
        fetchFn: (async () => {
          throw new Error("Offline");
        }) as typeof fetch,
      },
    );
    expect(offline.source).toBe("fallback");
    expect(offline.reason).toBe("offline");
    expect(offline.text).toBe("3 passed in 0.42s.");
  });
});

describe("spoken readback integration with EchoGuardedSpeaker", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("pauses mic before speaking reply summary and resumes after onDone + buffer", async () => {
    let listening = true;
    const pauseMic = jest.fn(async () => {
      listening = false;
    });
    const resumeMic = jest.fn(async () => {
      listening = true;
    });
    const spokenOptions: SpeechOptions[] = [];
    const speakFn = jest.fn((_text: string, opts?: SpeechOptions) => {
      if (opts) spokenOptions.push(opts);
    });
    const stopFn = jest.fn(async () => {});

    const speaker = new EchoGuardedSpeaker({
      speech: { speak: speakFn, stop: stopFn },
      isListening: () => listening,
      pauseMic,
      resumeMic,
    });

    const result = await speakCompletedEntry(
      {
        entry: makeEntry(),
        settings: {
          geminiApiKey: "key-123",
          geminiModelId: DEFAULT_GEMINI_MODEL_ID,
          spokenReadback: true,
        },
        speaker,
      },
      {
        fetchFn: (async () =>
          ({
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [
                { content: { parts: [{ text: "All twelve tests passed cleanly." }] } },
              ],
            }),
          }) as Response) as typeof fetch,
      },
    );

    expect(result?.text).toBe("All twelve tests passed cleanly.");
    expect(pauseMic).toHaveBeenCalledTimes(1);
    expect(speakFn).toHaveBeenCalledWith(
      "All twelve tests passed cleanly.",
      expect.any(Object),
    );
    expect(resumeMic).not.toHaveBeenCalled();

    spokenOptions[0]?.onDone?.();
    jest.advanceTimersByTime(ECHO_RESUME_BUFFER_MS - 50);
    expect(resumeMic).not.toHaveBeenCalled();

    jest.advanceTimersByTime(50);
    await Promise.resolve();
    expect(resumeMic).toHaveBeenCalledTimes(1);
    await speaker.dispose();
  });

  it("respects spokenReadback=false and speaker mute toggle", async () => {
    const speakSpy = jest.spyOn(Speech, "speak");
    const fetchMock = jest.fn() as unknown as typeof fetch;
    const speaker = new EchoGuardedSpeaker({
      isListening: () => true,
      pauseMic: async () => {},
      resumeMic: async () => {},
    });

    const disabled = await speakCompletedEntry(
      {
        entry: makeEntry(),
        settings: {
          geminiApiKey: "key-123",
          geminiModelId: DEFAULT_GEMINI_MODEL_ID,
          spokenReadback: false,
        },
        speaker,
      },
      { fetchFn: fetchMock },
    );
    expect(disabled).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(speakSpy).not.toHaveBeenCalled();

    await speaker.setMuted(true);
    const mutedRes = await speakCompletedEntry(
      {
        entry: makeEntry(),
        settings: {
          geminiApiKey: "key-123",
          geminiModelId: DEFAULT_GEMINI_MODEL_ID,
          spokenReadback: true,
        },
        speaker,
      },
      { fetchFn: fetchMock },
    );
    expect(mutedRes).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(speakSpy).not.toHaveBeenCalled();
    await speaker.dispose();
  });

  it("supports tap-to-stop interrupt during readback without losing mic resume", async () => {
    let listening = true;
    const pauseMic = jest.fn(async () => {
      listening = false;
    });
    const resumeMic = jest.fn(async () => {
      listening = true;
    });
    const stopFn = jest.fn(async () => {});
    const speaker = new EchoGuardedSpeaker({
      speech: {
        speak: () => {},
        stop: stopFn,
      },
      isListening: () => listening,
      pauseMic,
      resumeMic,
    });

    await speakCompletedEntry({
      entry: makeEntry(),
      settings: {
        geminiApiKey: "",
        geminiModelId: DEFAULT_GEMINI_MODEL_ID,
        spokenReadback: true,
      },
      speaker,
    });

    expect(speaker.isSpeaking).toBe(true);
    expect(pauseMic).toHaveBeenCalledTimes(1);

    await speaker.interrupt();
    expect(speaker.isSpeaking).toBe(false);
    expect(stopFn).toHaveBeenCalledTimes(2);
    expect(resumeMic).toHaveBeenCalledTimes(1);
    await speaker.dispose();
  });
});
