import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { pathToFileURL } from "node:url";

export const MODELS = [
  {
    name: "ggml-tiny.en-q5_1.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en-q5_1.bin",
    minBytes: 1_000_000,
  },
  {
    name: "ggml-silero-v6.2.0.bin",
    url: "https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin",
    minBytes: 500_000,
  },
];

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export async function ensureModelDownloaded(model, targetDir, options = {}) {
  const fetchFn = options.fetchFn ?? fetch;
  const stdout = options.stdout ?? process.stdout;
  const targetPath = path.join(targetDir, model.name);

  fs.mkdirSync(targetDir, { recursive: true });
  if (fs.existsSync(targetPath)) {
    const existingSize = fs.statSync(targetPath).size;
    if (existingSize >= model.minBytes) {
      stdout.write(`Model already present: ${targetPath}\n`);
      return { status: "skipped", path: targetPath, size: existingSize };
    }
  }

  stdout.write(`Downloading ${model.name}...\n`);
  const response = await fetchFn(model.url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`Download of ${model.name} failed with HTTP ${response.status}`);
  }

  const tmpPath = `${targetPath}.part`;
  try {
    const writer = fs.createWriteStream(tmpPath);
    await finished(Readable.fromWeb(response.body).pipe(writer));
    const size = fs.statSync(tmpPath).size;
    if (size < model.minBytes) {
      throw new Error(
        `Downloaded ${model.name} is unexpectedly small (${size} bytes < ${model.minBytes})`,
      );
    }
    fs.renameSync(tmpPath, targetPath);
    stdout.write(`Saved ${model.name} (${formatBytes(size)}) to ${targetPath}\n`);
    return { status: "downloaded", path: targetPath, size };
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    throw err;
  }
}

export async function downloadAllModels(
  targetDir = path.resolve(process.cwd(), "assets", "models"),
  options = {},
) {
  const results = [];
  for (const model of MODELS) {
    results.push(await ensureModelDownloaded(model, targetDir, options));
  }
  return results;
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  downloadAllModels().catch((err) => {
    process.stderr.write(`Failed to download models: ${err.message}\n`);
    process.exit(1);
  });
}
