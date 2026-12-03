import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";

const MODEL_NAME = "ggml-tiny.en-q5_1.bin";
const MODEL_URL =
  "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en-q5_1.bin";
const TARGET_DIR = path.resolve(process.cwd(), "assets", "models");
const TARGET_PATH = path.join(TARGET_DIR, MODEL_NAME);

async function main() {
  fs.mkdirSync(TARGET_DIR, { recursive: true });
  if (fs.existsSync(TARGET_PATH) && fs.statSync(TARGET_PATH).size > 1_000_000) {
    process.stdout.write(`Whisper model already present: ${TARGET_PATH}\n`);
    return;
  }

  process.stdout.write(`Downloading ${MODEL_NAME}...\n`);
  const response = await fetch(MODEL_URL, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed with HTTP ${response.status}`);
  }

  const tmpPath = `${TARGET_PATH}.part`;
  const writer = fs.createWriteStream(tmpPath);
  await finished(Readable.fromWeb(response.body).pipe(writer));
  fs.renameSync(tmpPath, TARGET_PATH);
  const mb = (fs.statSync(TARGET_PATH).size / (1024 * 1024)).toFixed(1);
  process.stdout.write(`Saved ${MODEL_NAME} (${mb} MB) to ${TARGET_PATH}\n`);
}

main().catch((err) => {
  process.stderr.write(`Failed to download ${MODEL_NAME}: ${err.message}\n`);
  process.exit(1);
});
