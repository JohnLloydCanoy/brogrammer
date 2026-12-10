/// <reference types="node" />
jest.mock("expo-speech");
jest.mock("expo-keep-awake");

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as KeepAwake from "expo-keep-awake";
import * as Speech from "expo-speech";

const SCRIPT_URL = pathToFileURL(
  path.resolve(__dirname, "../../scripts/download-whisper-model.mjs"),
).href;

function runScriptSnippet(code: string, env: Record<string, string> = {}): string {
  return execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf-8",
    env: { ...process.env, ...env },
  });
}

describe("Phase 4a native mocks", () => {
  it("resolves Jest mocks for expo-speech and expo-keep-awake", async () => {
    Speech.speak("Ready");
    expect(Speech.speak).toHaveBeenCalledWith("Ready");
    expect(await Speech.isSpeakingAsync()).toBe(false);

    await KeepAwake.activateKeepAwakeAsync("bro-listen");
    expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledWith("bro-listen");
  });
});

describe("download-whisper-model script", () => {
  it("lists both Whisper tiny.en and Silero VAD GGML models", () => {
    const out = runScriptSnippet(
      `import { MODELS } from ${JSON.stringify(SCRIPT_URL)}; console.log(JSON.stringify(MODELS));`,
    );
    const models = JSON.parse(out) as Array<{ name: string; url: string; minBytes: number }>;
    expect(models.map((m) => m.name)).toEqual([
      "ggml-tiny.en-q5_1.bin",
      "ggml-silero-v6.2.0.bin",
    ]);
    expect(models[1].url).toContain("ggml-silero-v6.2.0.bin");
    expect(models[1].minBytes).toBe(500_000);
  });

  it("downloads missing or undersized models and skips valid ones idempotently", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bro-models-"));
    try {
      // Seed a truncated Silero file to ensure undersized files are replaced.
      fs.writeFileSync(path.join(tmpDir, "ggml-silero-v6.2.0.bin"), Buffer.alloc(100));

      const out = runScriptSnippet(
        `
        import { MODELS, downloadAllModels } from ${JSON.stringify(SCRIPT_URL)};
        let fetchCalls = 0;
        const sizes = Object.fromEntries(MODELS.map((m) => [m.url, m.minBytes + 16]));
        const fakeFetch = async (url) => {
          fetchCalls += 1;
          const bytes = new Uint8Array(sizes[url]).fill(7);
          return {
            ok: true,
            status: 200,
            body: new ReadableStream({
              start(controller) {
                controller.enqueue(bytes);
                controller.close();
              },
            }),
          };
        };
        const silentOut = { write: () => true };
        const first = await downloadAllModels(${JSON.stringify(tmpDir)}, {
          fetchFn: fakeFetch,
          stdout: silentOut,
        });
        const second = await downloadAllModels(${JSON.stringify(tmpDir)}, {
          fetchFn: fakeFetch,
          stdout: silentOut,
        });
        console.log(JSON.stringify({ fetchCalls, first, second }));
        `,
      );
      const result = JSON.parse(out) as {
        fetchCalls: number;
        first: Array<{ status: string }>;
        second: Array<{ status: string }>;
      };

      expect(result.fetchCalls).toBe(2);
      expect(result.first.map((r) => r.status)).toEqual(["downloaded", "downloaded"]);
      expect(result.second.map((r) => r.status)).toEqual(["skipped", "skipped"]);
      expect(fs.existsSync(path.join(tmpDir, "ggml-tiny.en-q5_1.bin"))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, "ggml-silero-v6.2.0.bin"))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, "ggml-silero-v6.2.0.bin.part"))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("throws on HTTP errors without leaving .bin or .part leftovers", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bro-models-err-"));
    try {
      const out = runScriptSnippet(
        `
        import { MODELS, ensureModelDownloaded } from ${JSON.stringify(SCRIPT_URL)};
        try {
          await ensureModelDownloaded(MODELS[1], ${JSON.stringify(tmpDir)}, {
            fetchFn: async () => ({ ok: false, status: 503, body: null }),
          });
          console.log("UNEXPECTED_OK");
        } catch (err) {
          console.log(err.message);
        }
        `,
      );
      expect(out.trim()).toContain("HTTP 503");
      expect(fs.readdirSync(tmpDir)).toEqual([]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
