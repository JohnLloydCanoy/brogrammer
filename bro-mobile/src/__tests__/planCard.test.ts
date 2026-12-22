import {
  applyDoneToFeedEntries,
  buildPlanPreview,
  closePlanReader,
  createPlanReaderState,
  extractAgentToolActivity,
  isLikelyFilePath,
  openPlanReader,
  parseInlineSpans,
  parsePlanMarkdown,
  stripInlineMarkdown,
} from "../services/session/planMarkdown";
import type { DoneMessage } from "../types/protocol";

const SAMPLE_PLAN = [
  "# Auth Hardening Plan",
  "",
  "Update `bro-cli/src/bro_cli/auth.py` and `bro-mobile/src/services/api.ts` for **strict** validation.",
  "",
  "> [!NOTE] Keep `ws-server.schema.json` backward-compatible.",
  "",
  "## Steps",
  "1. Check `validateCommand` in `validation.ts`",
  "2. Run `pytest` and `npm test`",
  "",
  "- [x] Verify **Bearer** check",
  "- [ ] Add *unit* tests and [docs](https://example.com)",
  "",
  "---",
  "",
  "```ts",
  "const ok = true;",
  "```",
].join("\n");

describe("DoneMessage plan_document ingestion", () => {
  it("attaches non-empty plan_document to matching FeedEntry only", () => {
    const entries = [
      { taskId: "t-1", running: true },
      { taskId: "t-2", running: true },
    ];
    const doneWithPlan: DoneMessage = {
      type: "done",
      seq: 5,
      task_id: "t-1",
      exit_code: 0,
      plan_document: SAMPLE_PLAN,
    };

    const updated = applyDoneToFeedEntries(entries, doneWithPlan);
    expect(updated[0]).toEqual({
      taskId: "t-1",
      running: false,
      exitCode: 0,
      planDocument: SAMPLE_PLAN,
    });
    expect(updated[1]).toEqual({ taskId: "t-2", running: true });

    const blankDone: DoneMessage = {
      type: "done",
      seq: 6,
      task_id: "t-2",
      exit_code: 0,
      plan_document: "   ",
    };
    const afterBlank = applyDoneToFeedEntries(updated, blankDone);
    expect(afterBlank[1]).toEqual({ taskId: "t-2", running: false, exitCode: 0 });
    expect("planDocument" in afterBlank[1]).toBe(false);
  });
});

describe("planMarkdown parser and inline spans", () => {
  it("detects file paths and parses inline formatting cleanly", () => {
    expect(isLikelyFilePath("bro-mobile/src/App.tsx")).toBe(true);
    expect(isLikelyFilePath("validation.ts")).toBe(true);
    expect(isLikelyFilePath("pytest")).toBe(false);
    expect(isLikelyFilePath("two words.ts")).toBe(false);

    const spans = parseInlineSpans(
      "Edit `bro-cli/ws.py` for **bold**, *italic*, `npm test`, and [guide](https://example.com).",
    );
    expect(spans).toEqual([
      { type: "text", text: "Edit " },
      { type: "code", text: "bro-cli/ws.py", isFilePath: true },
      { type: "text", text: " for " },
      { type: "bold", text: "bold" },
      { type: "text", text: ", " },
      { type: "italic", text: "italic" },
      { type: "text", text: ", " },
      { type: "code", text: "npm test", isFilePath: false },
      { type: "text", text: ", and " },
      { type: "link", label: "guide", url: "https://example.com" },
      { type: "text", text: "." },
    ]);

    const plain = stripInlineMarkdown("Use **strict** `api.ts` and [spec](https://example.com)");
    expect(plain).toBe("Use strict api.ts and spec");
    expect(plain).not.toContain("**");
    expect(plain).not.toContain("`");
    expect(plain).not.toContain("](");
  });

  it("parses headings, callouts, lists, dividers, and fenced code blocks", () => {
    const blocks = parsePlanMarkdown(SAMPLE_PLAN);
    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "callout",
      "heading",
      "numbered_list",
      "bullet_list",
      "divider",
      "code_block",
    ]);

    expect(blocks[0]).toMatchObject({ type: "heading", level: 1, plainText: "Auth Hardening Plan" });
    expect(blocks[2]).toMatchObject({ type: "callout", variant: "note" });
    expect(blocks[4]).toMatchObject({
      type: "numbered_list",
      items: [{ number: 1 }, { number: 2 }],
    });
    expect(blocks[5]).toMatchObject({
      type: "bullet_list",
      items: [{ checked: true }, { checked: false }],
    });
    expect(blocks[7]).toEqual({
      type: "code_block",
      language: "ts",
      code: "const ok = true;",
    });
  });

  it("parses warning and important callouts and plain blockquotes", () => {
    const blocks = parsePlanMarkdown(
      "> [!WARNING] Watch out\n\n> [!IMPORTANT] Read this\n\n> Regular quote",
    );
    expect(blocks).toMatchObject([
      { type: "callout", variant: "warning" },
      { type: "callout", variant: "important" },
      { type: "callout", variant: "quote" },
    ]);
  });

  it("parses h5/h6 headings, Markdown tables, and strips bare file:/// URIs", () => {
    const md = [
      "##### Sub-detail",
      "###### Tiny note",
      "",
      "Intro paragraph before table.",
      "| File | Status |",
      "| --- | --- |",
      "| `App.tsx` | **Ready** |",
      "| [notes.md](file:///C:/repo/notes.md) | Done |",
      "",
      "See file:///C:/Users/Dev/My%20App/App.tsx#L12-L20 for details.",
    ].join("\n");

    const blocks = parsePlanMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "heading",
      "paragraph",
      "table",
      "paragraph",
    ]);
    expect(blocks[0]).toMatchObject({ type: "heading", level: 5, plainText: "Sub-detail" });
    expect(blocks[1]).toMatchObject({ type: "heading", level: 6, plainText: "Tiny note" });

    const table = blocks[3];
    expect(table.type).toBe("table");
    if (table.type === "table") {
      expect(table.headers).toHaveLength(2);
      expect(table.rows).toHaveLength(2);
      expect(table.rows[0][0]).toEqual([{ type: "code", text: "App.tsx", isFilePath: true }]);
      expect(table.rows[1][0]).toEqual([
        { type: "link", label: "notes.md", url: "file:///C:/repo/notes.md" },
      ]);
    }

    const stripped = stripInlineMarkdown(
      "Check file:///C:/Users/Dev/My%20App/App.tsx#L12-L20 and [**guide**](file:///docs/guide.md).",
    );
    expect(stripped).toBe("Check App.tsx and guide.");
    expect(stripped).not.toContain("file:///");
  });

  it("extracts [tool] lines cleanly while keeping [tool error] warnings and capping summary words", () => {
    const raw = [
      "[tool] read_file",
      "Checking project.[tool] grep_search",
      "[tool] edit_file",
      "[tool error] run_command: exit 1",
      "Updated the handler cleanly.",
    ].join("\n");

    const extracted = extractAgentToolActivity(raw);
    expect(extracted.tools).toEqual(["read_file", "grep_search", "edit_file"]);
    expect(extracted.cleanMarkdown).toBe(
      "Checking project.\n[tool error] run_command: exit 1\nUpdated the handler cleanly.",
    );
    expect(extracted.cleanMarkdown).not.toContain("[tool] ");
    expect(extracted.summaryLine).toBe(
      "Using tools for reading files, searching files, and editing files (3 calls).",
    );
    expect(extracted.summaryLine!.split(/\s+/).length).toBeLessThanOrEqual(20);

    const manyTools = extractAgentToolActivity(
      [
        "[tool] read_file",
        "[tool] edit_file",
        "[tool] run_command",
        "[tool] grep_search",
        "[tool] search_web",
        "[tool] custom_alpha_beta_gamma",
        "Done.",
      ].join("\n"),
    );
    expect(manyTools.summaryLine).not.toBeNull();
    expect(manyTools.summaryLine!.split(/\s+/).length).toBeLessThanOrEqual(20);

    expect(extractAgentToolActivity("Plain reply only.")).toEqual({
      cleanMarkdown: "Plain reply only.",
      tools: [],
      summaryLine: null,
    });
  });
});

describe("PlanCard preview and full-screen reader state", () => {
  it("builds compact card preview with clean summary, counts, and unique file chips", () => {
    const preview = buildPlanPreview(SAMPLE_PLAN);
    expect(preview.title).toBe("Auth Hardening Plan");
    expect(preview.summary).toBe(
      "Update bro-cli/src/bro_cli/auth.py and bro-mobile/src/services/api.ts for strict validation.",
    );
    expect(preview.summary).not.toContain("**");
    expect(preview.summary).not.toContain("`");
    expect(preview.stepCount).toBe(4);
    expect(preview.sectionCount).toBe(1);
    expect(preview.fileChips).toEqual([
      "bro-cli/src/bro_cli/auth.py",
      "bro-mobile/src/services/api.ts",
      "ws-server.schema.json",
      "validation.ts",
    ]);

    const untitled = buildPlanPreview("Simple step\n\n- Do thing");
    expect(untitled.title).toBe("Implementation Plan");
    expect(untitled.summary).toBe("Simple step");
  });

  it("opens and closes full-screen reader state cleanly", () => {
    const closed = createPlanReaderState();
    expect(closed).toEqual({ open: false, title: "", blocks: [] });

    const opened = openPlanReader(SAMPLE_PLAN);
    expect(opened.open).toBe(true);
    expect(opened.title).toBe("Auth Hardening Plan");
    expect(opened.blocks.length).toBeGreaterThan(0);

    expect(closePlanReader()).toEqual({ open: false, title: "", blocks: [] });
  });
});
