export type LocalModelId = "lfm2.5-1.2b" | "qwen2.5-1.5b" | "llama3.2-1b";
export type LocalModelTemplate = "lfm2" | "chatml" | "llama3";
export type LocalModelTag = "Default" | "Accuracy" | "Fastest";

export interface LocalModelSpec {
  id: LocalModelId;
  name: string;
  repo: string;
  filename: string;
  downloadUrl: string;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
  tag: LocalModelTag;
  template: LocalModelTemplate;
  stopTokens: readonly string[];
  recommended: boolean;
}

export const DEFAULT_LOCAL_MODEL_ID: LocalModelId = "lfm2.5-1.2b";

export const LOCAL_MODEL_CATALOG: readonly LocalModelSpec[] = [
  {
    id: "lfm2.5-1.2b",
    name: "LFM2.5 1.2B Instruct",
    repo: "LiquidAI/LFM2.5-1.2B-Instruct-GGUF",
    filename: "LFM2.5-1.2B-Instruct-Q4_K_M.gguf",
    downloadUrl:
      "https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/resolve/main/LFM2.5-1.2B-Instruct-Q4_K_M.gguf",
    sizeBytes: 730895168,
    sizeLabel: "731 MB",
    sha256: "b1b3de114215d9507409a662a501a631095a479a419584e8a2ded6304b19b4f5",
    tag: "Default",
    template: "lfm2",
    stopTokens: ["<|im_end|>", "<|endoftext|>"],
    recommended: true,
  },
  {
    id: "qwen2.5-1.5b",
    name: "Qwen2.5 1.5B Instruct",
    repo: "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
    filename: "qwen2.5-1.5b-instruct-q4_k_m.gguf",
    downloadUrl:
      "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
    sizeBytes: 1117320736,
    sizeLabel: "1.12 GB",
    sha256: "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
    tag: "Accuracy",
    template: "chatml",
    stopTokens: ["<|im_end|>", "<|endoftext|>"],
    recommended: false,
  },
  {
    id: "llama3.2-1b",
    name: "Llama 3.2 1B Instruct",
    repo: "bartowski/Llama-3.2-1B-Instruct-GGUF",
    filename: "Llama-3.2-1B-Instruct-Q4_K_M.gguf",
    downloadUrl:
      "https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf",
    sizeBytes: 807694464,
    sizeLabel: "808 MB",
    sha256: "6f85a640a97cf2bf5b8e764087b1e83da0fdb51d7c9fab7d0fece9385611df83",
    tag: "Fastest",
    template: "llama3",
    stopTokens: ["<|eot_id|>", "<|end_of_text|>"],
    recommended: false,
  },
];

const CATALOG_BY_ID: ReadonlyMap<LocalModelId, LocalModelSpec> = new Map(
  LOCAL_MODEL_CATALOG.map((model) => [model.id, model]),
);

const CATALOG_BY_FILENAME: ReadonlyMap<string, LocalModelSpec> = new Map(
  LOCAL_MODEL_CATALOG.map((model) => [model.filename, model]),
);

/** Look up a curated local model specification by its ID. */
export function getLocalModelById(id: LocalModelId): LocalModelSpec {
  const model = CATALOG_BY_ID.get(id);
  if (!model) {
    throw new Error(`Unknown local model ID: ${id}`);
  }
  return model;
}

/** Look up a curated local model specification by its GGUF filename. */
export function getLocalModelByFilename(filename: string): LocalModelSpec | null {
  return CATALOG_BY_FILENAME.get(filename) ?? null;
}

/** Format system and user turns using the model's exact instruct chat template. */
export function formatLocalModelPrompt(
  template: LocalModelTemplate,
  systemPrompt: string,
  userMessage: string,
): string {
  switch (template) {
    case "lfm2":
      return (
        `<|startoftext|><|im_start|>system\n${systemPrompt}<|im_end|>\n` +
        `<|im_start|>user\n${userMessage}<|im_end|>\n` +
        "<|im_start|>assistant\n"
      );
    case "chatml":
      return (
        `<|im_start|>system\n${systemPrompt}<|im_end|>\n` +
        `<|im_start|>user\n${userMessage}<|im_end|>\n` +
        "<|im_start|>assistant\n"
      );
    case "llama3":
      return (
        `<|begin_of_text|><|start_header_id|>system<|end_header_id|>\n\n${systemPrompt}<|eot_id|>` +
        `<|start_header_id|>user<|end_header_id|>\n\n${userMessage}<|eot_id|>` +
        "<|start_header_id|>assistant<|end_header_id|>\n\n"
      );
  }
}
