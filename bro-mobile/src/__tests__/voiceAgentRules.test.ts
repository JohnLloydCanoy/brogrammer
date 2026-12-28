import {
  CONFIRMATION_REQUIRED_ACTIONS,
  MAX_SNAPSHOT_CONTEXT_FILES,
  MAX_SNAPSHOT_DRAFT_CHARS,
  MAX_VOICE_ACTIONS_PER_TURN,
  VOICE_ACTION_ARRAY_GBNF,
  VOICE_ACTION_TYPES,
  VOICE_AGENT_ACTION_CATALOG,
  VOICE_AGENT_SYSTEM_PROMPT,
  VOICE_CONFIRMATION_DECISIONS,
  VOICE_CONFIRMATION_GBNF,
  VOICE_CONFIRMATION_SYSTEM_PROMPT,
  VOICE_MODAL_TARGETS,
  buildVoiceLiveStateSnapshot,
  formatVoiceAgentUserMessage,
  formatVoiceConfirmationUserMessage,
  isConfirmationRequiredAction,
  selectTopContextFiles,
} from "../constants/voiceAgentRules";

function extractGbnfRules(grammar: string): Map<string, string> {
  const rules = new Map<string, string>();
  for (const rawLine of grammar.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const sepIdx = line.indexOf("::=");
    expect(sepIdx).toBeGreaterThan(0);
    const lhs = line.slice(0, sepIdx).trim();
    const rhs = line.slice(sepIdx + 3).trim();
    rules.set(lhs, rhs);
  }
  return rules;
}

function stripQuotedAndCharClasses(rhs: string): string {
  let out = "";
  let inQuote = false;
  let inClass = false;
  for (let i = 0; i < rhs.length; i += 1) {
    const ch = rhs[i];
    if (ch === "\\" && (inQuote || inClass)) {
      i += 1;
      continue;
    }
    if (!inClass && ch === '"') {
      inQuote = !inQuote;
      out += " ";
      continue;
    }
    if (!inQuote && ch === "[") {
      inClass = true;
      out += " ";
      continue;
    }
    if (!inQuote && ch === "]" && inClass) {
      inClass = false;
      out += " ";
      continue;
    }
    if (!inQuote && !inClass) {
      out += ch;
    }
  }
  return out;
}

function assertValidGbnfStructure(grammar: string): Map<string, string> {
  expect(/[\x00-\x08\x0b-\x1f]/.test(grammar)).toBe(false);
  expect(/\{\s*\d+\s*,/.test(grammar)).toBe(false);

  const rules = extractGbnfRules(grammar);
  expect(rules.has("root")).toBe(true);

  for (const [, rhs] of rules) {
    const bare = stripQuotedAndCharClasses(rhs);
    const refs = bare.match(/[a-z][a-z0-9-]*/g) ?? [];
    for (const ref of refs) {
      expect(rules.has(ref)).toBe(true);
    }
  }
  return rules;
}

describe("voiceAgentRules", () => {
  it("registers all 15 voice-safe actions and marks only send_message and end_session for confirmation", () => {
    expect(VOICE_ACTION_TYPES).toHaveLength(15);
    expect(Object.keys(VOICE_AGENT_ACTION_CATALOG)).toEqual([...VOICE_ACTION_TYPES]);
    expect(CONFIRMATION_REQUIRED_ACTIONS).toEqual(["send_message", "end_session"]);

    for (const actionType of VOICE_ACTION_TYPES) {
      const meta = VOICE_AGENT_ACTION_CATALOG[actionType];
      expect(meta.description.length).toBeGreaterThan(0);
      expect(isConfirmationRequiredAction(actionType)).toBe(
        actionType === "send_message" || actionType === "end_session",
      );
    }
  });

  it("keeps static system prompts free of dynamic state placeholders and aligned with rules", () => {
    expect(VOICE_AGENT_SYSTEM_PROMPT).toContain("no_op");
    expect(VOICE_AGENT_SYSTEM_PROMPT).toContain("/plan ");
    expect(VOICE_AGENT_SYSTEM_PROMPT).toContain("set_draft");
    expect(VOICE_AGENT_SYSTEM_PROMPT).toContain("polish_draft");
    expect(VOICE_AGENT_SYSTEM_PROMPT).toContain("toggle_speaker");
    expect(VOICE_AGENT_SYSTEM_PROMPT).not.toContain("${");

    for (const decision of VOICE_CONFIRMATION_DECISIONS) {
      expect(VOICE_CONFIRMATION_SYSTEM_PROMPT).toContain(decision);
    }
  });

  it("defines valid, portable GBNF grammars covering every action, modal, and decision", () => {
    assertValidGbnfStructure(VOICE_ACTION_ARRAY_GBNF);
    assertValidGbnfStructure(VOICE_CONFIRMATION_GBNF);

    for (const actionType of VOICE_ACTION_TYPES) {
      expect(VOICE_ACTION_ARRAY_GBNF).toContain(`\\"${actionType}\\"`);
    }
    for (const modal of VOICE_MODAL_TARGETS) {
      expect(VOICE_ACTION_ARRAY_GBNF).toContain(`\\"${modal}\\"`);
    }
    for (const decision of VOICE_CONFIRMATION_DECISIONS) {
      expect(VOICE_CONFIRMATION_GBNF).toContain(`"${decision}"`);
    }
    expect(MAX_VOICE_ACTIONS_PER_TURN).toBe(5);
  });

  it("ranks context files from transcript and draft without padding unmatched paths", () => {
    const files = [
      "bro-mobile/src/screens/Home.tsx",
      "bro-mobile/src/services/settings.ts",
      "bro-mobile/src/screens/SettingsScreen.tsx",
      "bro-mobile/src/services/api.ts",
    ];

    expect(
      selectTopContextFiles("open settings screen", "", files, MAX_SNAPSHOT_CONTEXT_FILES),
    ).toEqual([
      "bro-mobile/src/screens/SettingsScreen.tsx",
      "bro-mobile/src/services/settings.ts",
      "bro-mobile/src/screens/Home.tsx",
    ]);

    expect(
      selectTopContextFiles("please update it", "inspect api endpoints", files),
    ).toEqual(["bro-mobile/src/services/api.ts"]);

    expect(
      selectTopContextFiles("hello how are you", "", files),
    ).toEqual([]);
  });

  it("builds a compact live-state snapshot and truncates oversized drafts", () => {
    const longDraft = "a".repeat(MAX_SNAPSHOT_DRAFT_CHARS + 250);
    const snapshot = buildVoiceLiveStateSnapshot({
      mode: "agent",
      agentMode: "safe",
      draft: longDraft,
      activeModal: "none",
      speakerMuted: false,
      taskRunning: false,
      awaitingConfirm: "none",
      contextFiles: Array.from(
        { length: 50 },
        (_, i) => `src/file_${String(i).padStart(2, "0")}.ts`,
      ),
      transcript: "check file_02 and file_09",
    });

    expect(snapshot.draft).toHaveLength(MAX_SNAPSHOT_DRAFT_CHARS);
    expect(snapshot.draftTruncated).toBe(true);
    expect(snapshot.contextFiles).toEqual(["src/file_02.ts", "src/file_09.ts"]);

    const msg = formatVoiceAgentUserMessage(snapshot, "  check file_02 and file_09  ");
    const parsed = JSON.parse(msg) as { state: typeof snapshot; transcript: string };
    expect(parsed.transcript).toBe("check file_02 and file_09");
    expect(parsed.state.draftTruncated).toBe(true);
    expect(msg.length).toBeLessThan(1500);
  });

  it("formats confirmation user messages with bounded draft and trimmed transcript", () => {
    const msg = formatVoiceConfirmationUserMessage(
      "send_message",
      "x".repeat(MAX_SNAPSHOT_DRAFT_CHARS + 50),
      "  okay send it  ",
    );
    const parsed = JSON.parse(msg) as {
      awaitingConfirm: string;
      draft: string;
      transcript: string;
    };
    expect(parsed.awaitingConfirm).toBe("send_message");
    expect(parsed.draft).toHaveLength(MAX_SNAPSHOT_DRAFT_CHARS);
    expect(parsed.transcript).toBe("okay send it");
  });
});
