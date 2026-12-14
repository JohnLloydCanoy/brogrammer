jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as Speech from "expo-speech";
import type { SpeechOptions } from "expo-speech";
import {
  AGENT_POLISH_SYSTEM_PROMPT,
  DEFAULT_FALLBACK_SUMMARY,
  EDIT_REVISION_SYSTEM_PROMPT,
  GEMINI_RATE_LIMIT_COOLDOWN_MS,
  MAX_POLISH_CONTEXT_FILES,
  REPLY_SUMMARY_SYSTEM_PROMPT,
  SHELL_POLISH_SYSTEM_PROMPT,
  buildDirectReadAloudText,
  buildFallbackSpokenSummary,
  buildReplyInputForGemini,
  polishDraftForSend,
  resetGeminiFailoverState,
  reviseDraftWithGemini,
  selectRelevantContextFiles,
  speakCompletedEntry,
  stripForSpeech,
  summarizeCliReplyForSpeech,
  type ReplySummaryInput,
} from "../services/gemini";
import {
  DEFAULT_GEMINI_FALLBACK_MODEL_ID,
  DEFAULT_GEMINI_MODEL_ID,
} from "../services/settings";
import {
  ECHO_INTERRUPT_BUFFER_MS,
  ECHO_RESUME_BUFFER_MS,
  EchoGuardedSpeaker,
} from "../services/speechCue";

function makeEntry(overrides: Partial<ReplySummaryInput> = {}): ReplySummaryInput {
  return {
    mode: "agent",
    commandText: "fix the failing auth test",
    segments: [{ stream: "agent", data: "Updated auth validation and ran pytest. All 12 tests pass." }],
    ...overrides,
  };
}

describe("gemini draft revision (Flow B)", () => {
  beforeEach(() => {
    resetGeminiFailoverState();
  });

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

    resetGeminiFailoverState();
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

    resetGeminiFailoverState();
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
  beforeEach(() => {
    resetGeminiFailoverState();
  });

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

    resetGeminiFailoverState();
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

  it("strips [tool] lines, keeps head+tail for Gemini input, reads first sentences in fallback, and builds direct Read Aloud text", () => {
    const richEntry = makeEntry({
      segments: [
        {
          stream: "agent",
          data: [
            "[tool] read_file",
            "Updated the login handler to validate tokens.",
            "[tool] edit_file",
            "Added two unit tests for expiry.",
            "Let me know if you want changes.",
          ].join("\n"),
        },
      ],
    });

    const geminiInput = buildReplyInputForGemini(richEntry);
    expect(geminiInput).not.toContain("[tool]");
    expect(geminiInput).toContain("Updated the login handler to validate tokens.");

    expect(buildFallbackSpokenSummary(richEntry)).toBe(
      "Updated the login handler to validate tokens. Added two unit tests for expiry.",
    );

    expect(buildDirectReadAloudText(richEntry)).toBe(
      "Updated the login handler to validate tokens. Added two unit tests for expiry. Let me know if you want changes.",
    );

    const longStart = "OPENING_CONTEXT ".repeat(30);
    const longMiddle = "MIDDLE_FILLER ".repeat(300);
    const longEnd = "FINAL_CONCLUSION.";
    const longInput = buildReplyInputForGemini(
      makeEntry({
        segments: [{ stream: "agent", data: `${longStart}${longMiddle}${longEnd}` }],
      }),
    );
    expect(longInput).toContain("OPENING_CONTEXT");
    expect(longInput).toContain("FINAL_CONCLUSION.");

    const codeOnly = makeEntry({
      segments: [{ stream: "agent", data: "[tool] read_file\n```ts\nconst a = 1;\n```" }],
    });
    expect(buildDirectReadAloudText(codeOnly)).toBe(DEFAULT_FALLBACK_SUMMARY);
  });
});

describe("spoken readback integration with EchoGuardedSpeaker", () => {
  beforeEach(() => {
    resetGeminiFailoverState();
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("mutes mic before speaking reply summary and unmutes after onDone + buffer", async () => {
    let micMuted = false;
    const muteCalls: boolean[] = [];
    const spokenOptions: SpeechOptions[] = [];
    const speakFn = jest.fn((_text: string, opts?: SpeechOptions) => {
      if (opts) spokenOptions.push(opts);
    });
    const stopFn = jest.fn(async () => {});

    const speaker = new EchoGuardedSpeaker({
      speech: { speak: speakFn, stop: stopFn },
      setMicMutedForTts: (muted) => {
        micMuted = muted;
        muteCalls.push(muted);
      },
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
    expect(micMuted).toBe(true);
    expect(muteCalls).toEqual([true]);
    expect(speakFn).toHaveBeenCalledWith(
      "All twelve tests passed cleanly.",
      expect.any(Object),
    );

    spokenOptions[0]?.onDone?.();
    jest.advanceTimersByTime(ECHO_RESUME_BUFFER_MS - 50);
    expect(micMuted).toBe(true);

    jest.advanceTimersByTime(50);
    expect(micMuted).toBe(false);
    expect(muteCalls).toEqual([true, false]);
    await speaker.dispose();
  });

  it("respects spokenReadback=false and speaker mute toggle", async () => {
    const speakSpy = jest.spyOn(Speech, "speak");
    const fetchMock = jest.fn() as unknown as typeof fetch;
    const speaker = new EchoGuardedSpeaker({
      setMicMutedForTts: () => {},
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

  it("supports tap-to-stop interrupt during readback without losing mic unmute", async () => {
    let micMuted = false;
    const muteCalls: boolean[] = [];
    const stopFn = jest.fn(async () => {});
    const speaker = new EchoGuardedSpeaker({
      speech: {
        speak: () => {},
        stop: stopFn,
      },
      setMicMutedForTts: (muted) => {
        micMuted = muted;
        muteCalls.push(muted);
      },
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
    expect(micMuted).toBe(true);
    expect(muteCalls).toEqual([true]);

    await speaker.interrupt();
    expect(speaker.isSpeaking).toBe(false);
    expect(stopFn).toHaveBeenCalledTimes(2);
    expect(micMuted).toBe(true);

    jest.advanceTimersByTime(ECHO_INTERRUPT_BUFFER_MS);
    expect(micMuted).toBe(false);
    expect(muteCalls).toEqual([true, false]);
    await speaker.dispose();
  });
});

describe("polishDraftForSend (Auto-Revise)", () => {
  beforeEach(() => {
    resetGeminiFailoverState();
  });

  it("prioritizes matching context files and caps at 100 entries", () => {
    const allFiles = Array.from({ length: 130 }, (_, i) => `src/file${i}.ts`);
    allFiles[120] = "src/services/voiceSignals.ts";
    allFiles[125] = "src/services/gemini.ts";

    const selected = selectRelevantContextFiles("check voice signals and gemini", allFiles);
    expect(selected).toHaveLength(MAX_POLISH_CONTEXT_FILES);
    expect(selected[0]).toBe("src/services/voiceSignals.ts");
    expect(selected[1]).toBe("src/services/gemini.ts");
  });

  it("polishes Agent Mode dictation with context files, preserves /plan prefix, and clamps at 4000 chars", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const mockFetch: typeof fetch = (async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: '"Inspect voiceSignals.ts for confirmation timing bugs."' }],
              },
            },
          ],
        }),
      } as Response;
    }) as typeof fetch;

    const res = await polishDraftForSend(
      {
        rawDraft: "/plan uhh check voice signals dot tee ess for timer bug",
        mode: "agent",
        projectName: "brogrammer",
        contextFiles: ["README.md", "bro-mobile/src/services/voiceSignals.ts"],
        settings: { geminiApiKey: "AIza-key", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      { fetchFn: mockFetch },
    );

    expect(res).toEqual({
      ok: true,
      status: "polished",
      draft: "/plan Inspect voiceSignals.ts for confirmation timing bugs.",
    });
    const sysText = (
      capturedBody as unknown as { systemInstruction: { parts: Array<{ text: string }> } }
    ).systemInstruction.parts[0].text;
    expect(sysText).toBe(AGENT_POLISH_SYSTEM_PROMPT);
    const userJson = JSON.parse(
      (
        capturedBody as unknown as { contents: Array<{ parts: Array<{ text: string }> }> }
      ).contents[0].parts[0].text,
    );
    expect(userJson.project_name).toBe("brogrammer");
    expect(userJson.project_files[0]).toBe("bro-mobile/src/services/voiceSignals.ts");
  });

  it("normalizes Shell Mode commands, rejects NO_COMMAND chatter, preserves raw on empty error, and caps at 500 chars", async () => {
    let replyText = "```\ngit log\n--oneline\n```";
    const mockFetch: typeof fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as {
        systemInstruction: { parts: Array<{ text: string }> };
      };
      expect(body.systemInstruction.parts[0].text).toBe(SHELL_POLISH_SYSTEM_PROMPT);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: replyText }] } }],
        }),
      } as Response;
    }) as typeof fetch;

    const cleanShell = await polishDraftForSend(
      {
        rawDraft: "uhh git log dash dash oneline",
        mode: "shell",
        projectName: "brogrammer",
        settings: { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      { fetchFn: mockFetch },
    );
    expect(cleanShell).toEqual({
      ok: true,
      status: "polished",
      draft: "git log --oneline",
    });

    replyText = "NO_COMMAND";
    const noCmd = await polishDraftForSend(
      {
        rawDraft: "hey pass me the water",
        mode: "shell",
        projectName: "brogrammer",
        settings: { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      { fetchFn: mockFetch },
    );
    expect(noCmd).toEqual({
      ok: true,
      status: "no_command",
      draft: "",
      notice: "Ignored non-command speech.",
    });

    replyText = "x".repeat(700);
    const cappedShell = await polishDraftForSend(
      {
        rawDraft: "echo x",
        mode: "shell",
        projectName: "brogrammer",
        settings: { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      { fetchFn: mockFetch },
    );
    expect(cappedShell.ok).toBe(true);
    if (cappedShell.ok) {
      expect(cappedShell.draft).toHaveLength(500);
    }

    // True empty API response keeps original draft instead of clearing.
    replyText = "   ";
    const emptyErr = await polishDraftForSend(
      {
        rawDraft: "git status",
        mode: "shell",
        projectName: "brogrammer",
        settings: { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      { fetchFn: mockFetch },
    );
    expect(emptyErr).toMatchObject({
      ok: false,
      draft: "git status",
      reason: "error",
    });
  });

  it("handles AbortSignal cancellation and unconfigured/429/offline fallbacks cleanly", async () => {
    const controller = new AbortController();
    const abortedFetch: typeof fetch = ((_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      })) as typeof fetch;

    const pending = polishDraftForSend(
      {
        rawDraft: "keep raw draft",
        mode: "agent",
        projectName: "brogrammer",
        settings: { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      { fetchFn: abortedFetch, signal: controller.signal },
    );
    controller.abort();
    expect(await pending).toEqual({
      ok: false,
      draft: "keep raw draft",
      reason: "aborted",
      notice: "",
    });

    const unconfigured = await polishDraftForSend({
      rawDraft: "raw draft",
      mode: "agent",
      projectName: "brogrammer",
      settings: { geminiApiKey: "", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
    });
    expect(unconfigured).toMatchObject({ ok: false, draft: "raw draft", reason: "unconfigured" });

    const rateLimited = await polishDraftForSend(
      {
        rawDraft: "raw draft",
        mode: "agent",
        projectName: "brogrammer",
        settings: { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      { fetchFn: (async () => ({ ok: false, status: 429 }) as Response) as typeof fetch },
    );
    expect(rateLimited).toMatchObject({ ok: false, draft: "raw draft", reason: "rate_limited" });

    resetGeminiFailoverState();
    const offline = await polishDraftForSend(
      {
        rawDraft: "raw draft",
        mode: "agent",
        projectName: "brogrammer",
        settings: { geminiApiKey: "k", geminiModelId: DEFAULT_GEMINI_MODEL_ID },
      },
      {
        fetchFn: (async () => {
          throw new Error("Network down");
        }) as typeof fetch,
      },
    );
    expect(offline).toMatchObject({ ok: false, draft: "raw draft", reason: "offline" });
  });
});

describe("gemini fault-tolerant failover chain and 60s cooldown", () => {
  beforeEach(() => {
    resetGeminiFailoverState();
  });

  it("fails over 429/503 to fallback model and backup key, respecting 60s cooldown", async () => {
    let clock = 10_000;
    const calls: Array<{ url: string; key: string }> = [];
    const notices: string[] = [];

    const mockFetch: typeof fetch = (async (input, init) => {
      const url = String(input);
      const key = ((init?.headers ?? {}) as Record<string, string>)["x-goog-api-key"] ?? "";
      calls.push({ url, key });
      if (key === "AIza-primary-secret" && url.includes(DEFAULT_GEMINI_MODEL_ID)) {
        return { ok: false, status: 429 } as Response;
      }
      if (key === "AIza-primary-secret" && url.includes(DEFAULT_GEMINI_FALLBACK_MODEL_ID)) {
        return { ok: false, status: 503 } as Response;
      }
      if (key === "AIza-backup-secret" && url.includes(DEFAULT_GEMINI_MODEL_ID)) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: "Check failing auth tests." }] } }],
          }),
        } as Response;
      }
      return { ok: false, status: 500 } as Response;
    }) as typeof fetch;

    const settings = {
      geminiApiKey: "AIza-primary-secret",
      geminiBackupApiKey: "AIza-backup-secret",
      geminiModelId: DEFAULT_GEMINI_MODEL_ID,
      geminiFallbackModelId: DEFAULT_GEMINI_FALLBACK_MODEL_ID,
    };

    const first = await polishDraftForSend(
      {
        rawDraft: "uh check failing auth tests",
        mode: "agent",
        projectName: "brogrammer",
        settings,
      },
      {
        fetchFn: mockFetch,
        nowMs: () => clock,
        onFailover: (msg) => notices.push(msg),
      },
    );
    expect(first).toEqual({
      ok: true,
      status: "polished",
      draft: "Check failing auth tests.",
    });
    expect(calls.map((c) => c.key)).toEqual([
      "AIza-primary-secret",
      "AIza-primary-secret",
      "AIza-backup-secret",
    ]);
    expect(calls[1].url).toContain(DEFAULT_GEMINI_FALLBACK_MODEL_ID);
    expect(notices[0]).toBe("Switched Gemini helper to Backup API key.");
    expect(notices[0]).not.toContain("AIza-backup-secret");

    // During the 60s cooldown, primary endpoints are skipped without network requests.
    calls.length = 0;
    clock += GEMINI_RATE_LIMIT_COOLDOWN_MS - 5_000;
    const second = await polishDraftForSend(
      {
        rawDraft: "run pytest",
        mode: "agent",
        projectName: "brogrammer",
        settings,
      },
      { fetchFn: mockFetch, nowMs: () => clock },
    );
    expect(second.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].key).toBe("AIza-backup-secret");

    // Once 60s passes, primary endpoint is retried cleanly.
    calls.length = 0;
    clock += 10_000;
    await polishDraftForSend(
      {
        rawDraft: "run pytest",
        mode: "agent",
        projectName: "brogrammer",
        settings,
      },
      { fetchFn: mockFetch, nowMs: () => clock },
    );
    expect(calls[0].key).toBe("AIza-primary-secret");
  });

  it("skips rejected primary key (401/403) across fallback model until settings reset", async () => {
    const calls: Array<{ url: string; key: string }> = [];
    const mockFetch: typeof fetch = (async (input, init) => {
      const url = String(input);
      const key = ((init?.headers ?? {}) as Record<string, string>)["x-goog-api-key"] ?? "";
      calls.push({ url, key });
      if (key === "AIza-bad-primary") {
        return { ok: false, status: 403 } as Response;
      }
      if (url.includes(DEFAULT_GEMINI_MODEL_ID)) {
        return { ok: false, status: 429 } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: "Updated config." }] } }],
        }),
      } as Response;
    }) as typeof fetch;

    const settings = {
      geminiApiKey: "AIza-bad-primary",
      geminiBackupApiKey: "AIza-good-backup",
      geminiModelId: DEFAULT_GEMINI_MODEL_ID,
      geminiFallbackModelId: DEFAULT_GEMINI_FALLBACK_MODEL_ID,
    };

    const res1 = await reviseDraftWithGemini(
      {
        currentDraft: "update config",
        editInstruction: "polish",
        mode: "agent",
        settings,
      },
      { fetchFn: mockFetch, nowMs: () => 1_000 },
    );
    expect(res1).toEqual({ ok: true, draft: "Updated config." });
    // Primary key hit 403 once, so its fallback model was skipped directly to backup key!
    expect(calls.map((c) => c.key)).toEqual([
      "AIza-bad-primary",
      "AIza-good-backup",
      "AIza-good-backup",
    ]);

    calls.length = 0;
    await reviseDraftWithGemini(
      {
        currentDraft: "update config",
        editInstruction: "polish",
        mode: "agent",
        settings,
      },
      { fetchFn: mockFetch, nowMs: () => 2_000 },
    );
    expect(calls.map((c) => c.key)).toEqual(["AIza-good-backup"]);

    // Saving settings resets unauthorized status so primary key can be retried.
    calls.length = 0;
    resetGeminiFailoverState();
    await reviseDraftWithGemini(
      {
        currentDraft: "update config",
        editInstruction: "polish",
        mode: "agent",
        settings,
      },
      { fetchFn: mockFetch, nowMs: () => 100_000 },
    );
    expect(calls[0].key).toBe("AIza-bad-primary");
  });

  it("falls back locally without crashing when all endpoints fail during reply summary", async () => {
    const entry = makeEntry({
      segments: [{ stream: "stdout", data: "All 93 tests passed." }],
    });
    const result = await summarizeCliReplyForSpeech(
      entry,
      {
        geminiApiKey: "AIza-primary",
        geminiBackupApiKey: "AIza-backup",
        geminiModelId: DEFAULT_GEMINI_MODEL_ID,
        geminiFallbackModelId: DEFAULT_GEMINI_FALLBACK_MODEL_ID,
      },
      { fetchFn: (async () => ({ ok: false, status: 503 }) as Response) as typeof fetch },
    );
    expect(result.source).toBe("fallback");
    expect(result.reason).toBe("rate_limited");
    expect(result.text).toBe("All 93 tests passed.");
  });

  it("preserves arbitrary leading slash commands and skills during Auto-Revise", async () => {
    const mockFetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "Refactor the auth module carefully." }],
              },
            },
          ],
        }),
      }) as Response) as typeof fetch;

    const gardenerRes = await polishDraftForSend(
      {
        rawDraft: "/gardener-plan um refactor the auth module carefully",
        mode: "agent",
        projectName: "brogrammer",
        settings: {
          geminiApiKey: "AIza-test",
          geminiModelId: DEFAULT_GEMINI_MODEL_ID,
        },
      },
      { fetchFn: mockFetch },
    );
    expect(gardenerRes).toEqual({
      ok: true,
      status: "polished",
      draft: "/gardener-plan Refactor the auth module carefully.",
    });

    const customSkillRes = await polishDraftForSend(
      {
        rawDraft: "/quick-check um refactor auth module",
        mode: "agent",
        projectName: "brogrammer",
        settings: {
          geminiApiKey: "AIza-test",
          geminiModelId: DEFAULT_GEMINI_MODEL_ID,
        },
      },
      { fetchFn: mockFetch },
    );
    expect(customSkillRes).toEqual({
      ok: true,
      status: "polished",
      draft: "/quick-check Refactor the auth module carefully.",
    });
  });
});
