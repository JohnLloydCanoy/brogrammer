import {
  DEFAULT_LOCAL_MODEL_ID,
  LOCAL_MODEL_CATALOG,
  formatLocalModelPrompt,
  getLocalModelByFilename,
  getLocalModelById,
} from "../constants/localModels";

describe("localModels catalog", () => {
  it("defines the curated 3-model Q4_K_M catalog with LFM2.5 as recommended default", () => {
    expect(LOCAL_MODEL_CATALOG).toHaveLength(3);
    expect(DEFAULT_LOCAL_MODEL_ID).toBe("lfm2.5-1.2b");

    const recommended = LOCAL_MODEL_CATALOG.filter((m) => m.recommended);
    expect(recommended).toHaveLength(1);
    expect(recommended[0].id).toBe(DEFAULT_LOCAL_MODEL_ID);

    for (const model of LOCAL_MODEL_CATALOG) {
      expect(model.downloadUrl).toMatch(/^https:\/\/huggingface\.co\/.+\/resolve\/main\/.+\.gguf$/);
      expect(Number.isInteger(model.sizeBytes) && model.sizeBytes > 0).toBe(true);
      expect(model.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(model.stopTokens.length).toBeGreaterThan(0);
      expect(getLocalModelById(model.id)).toBe(model);
      expect(getLocalModelByFilename(model.filename)).toBe(model);
    }

    expect(getLocalModelByFilename("unknown.gguf")).toBeNull();
  });

  it("formats prompts using each model family's exact chat template", () => {
    expect(formatLocalModelPrompt("lfm2", "SYS", "USR")).toBe(
      "<|startoftext|><|im_start|>system\nSYS<|im_end|>\n<|im_start|>user\nUSR<|im_end|>\n<|im_start|>assistant\n",
    );
    expect(formatLocalModelPrompt("chatml", "SYS", "USR")).toBe(
      "<|im_start|>system\nSYS<|im_end|>\n<|im_start|>user\nUSR<|im_end|>\n<|im_start|>assistant\n",
    );
    expect(formatLocalModelPrompt("llama3", "SYS", "USR")).toBe(
      "<|begin_of_text|><|start_header_id|>system<|end_header_id|>\n\nSYS<|eot_id|><|start_header_id|>user<|end_header_id|>\n\nUSR<|eot_id|><|start_header_id|>assistant<|end_header_id|>\n\n",
    );
  });
});
