import {
  VOICE_ACTION_TYPES,
  VOICE_CONFIRMATION_DECISIONS,
  VOICE_MODAL_TARGETS,
} from "../constants/voiceAgentRules";
import {
  parseVoiceActionResponse,
  parseVoiceConfirmationResponse,
} from "../services/voice/voiceAgentParser";

describe("voiceAgentParser", () => {
  it("parses every valid single action variant", () => {
    const samples: Array<{ raw: string; expectedType: (typeof VOICE_ACTION_TYPES)[number] }> = [
      { raw: '{"actions":[{"type":"set_draft","text":"  /plan add tests  "}]}', expectedType: "set_draft" },
      { raw: '{"actions":[{"type":"polish_draft","text":"Run pytest on bro-cli"}]}', expectedType: "polish_draft" },
      { raw: '{"actions":[{"type":"clear_draft"}]}', expectedType: "clear_draft" },
      { raw: '{"actions":[{"type":"switch_mode","mode":"shell"}]}', expectedType: "switch_mode" },
      { raw: '{"actions":[{"type":"switch_agent_mode","agent_mode":"auto"}]}', expectedType: "switch_agent_mode" },
      { raw: '{"actions":[{"type":"open_modal","modal":"files"}]}', expectedType: "open_modal" },
      { raw: '{"actions":[{"type":"close_modal"}]}', expectedType: "close_modal" },
      { raw: '{"actions":[{"type":"new_chat"}]}', expectedType: "new_chat" },
      { raw: '{"actions":[{"type":"send_message"}]}', expectedType: "send_message" },
      { raw: '{"actions":[{"type":"cancel_task"}]}', expectedType: "cancel_task" },
      { raw: '{"actions":[{"type":"end_session"}]}', expectedType: "end_session" },
      { raw: '{"actions":[{"type":"stop_listening"}]}', expectedType: "stop_listening" },
      { raw: '{"actions":[{"type":"toggle_speaker"}]}', expectedType: "toggle_speaker" },
      { raw: '{"actions":[{"type":"stop_speaking"}]}', expectedType: "stop_speaking" },
      { raw: '{"actions":[{"type":"no_op"}]}', expectedType: "no_op" },
    ];

    expect(samples).toHaveLength(VOICE_ACTION_TYPES.length);
    for (const sample of samples) {
      const res = parseVoiceActionResponse(sample.raw);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.actions).toHaveLength(1);
        expect(res.actions[0].type).toBe(sample.expectedType);
      }
    }

    const setDraft = parseVoiceActionResponse(samples[0].raw);
    expect(setDraft).toEqual({
      ok: true,
      actions: [{ type: "set_draft", text: "/plan add tests" }],
    });
  });

  it("parses toggle_speaker with optional muted boolean and all modal targets", () => {
    expect(
      parseVoiceActionResponse('{"actions":[{"type":"toggle_speaker","muted":true}]}'),
    ).toEqual({ ok: true, actions: [{ type: "toggle_speaker", muted: true }] });

    expect(
      parseVoiceActionResponse('{"actions":[{"type":"toggle_speaker","muted":false}]}'),
    ).toEqual({ ok: true, actions: [{ type: "toggle_speaker", muted: false }] });

    for (const modal of VOICE_MODAL_TARGETS) {
      const res = parseVoiceActionResponse(
        JSON.stringify({ actions: [{ type: "open_modal", modal }] }),
      );
      expect(res).toEqual({ ok: true, actions: [{ type: "open_modal", modal }] });
    }
  });

  it("parses sequential multi-action chains and strips markdown code fences", () => {
    const fenced = [
      "```json",
      '{"actions":[{"type":"switch_mode","mode":"shell"},{"type":"set_draft","text":"git status"},{"type":"send_message"}]}',
      "```",
    ].join("\n");

    const res = parseVoiceActionResponse(fenced, { mode: "agent" });
    expect(res).toEqual({
      ok: true,
      actions: [
        { type: "switch_mode", mode: "shell" },
        { type: "set_draft", text: "git status" },
        { type: "send_message" },
      ],
    });
  });

  it("enforces mode-aware length caps, including after switch_mode in the same chain", () => {
    const overShell = "x".repeat(16001);
    const chained = JSON.stringify({
      actions: [
        { type: "switch_mode", mode: "shell" },
        { type: "set_draft", text: overShell },
      ],
    });
    const res = parseVoiceActionResponse(chained, { mode: "agent" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("16000-character shell limit");
    }
  });

  it("rejects malformed, out-of-bounds, unknown, and extra-key action payloads", () => {
    const invalidCases = [
      "",
      "   ",
      "not json",
      '[{"type":"no_op"}]',
      "{}",
      '{"actions":[],"extra":1}',
      '{"actions":[]}',
      JSON.stringify({ actions: Array.from({ length: 6 }, () => ({ type: "no_op" })) }),
      '{"actions":[{"type":"git_revert"}]}',
      '{"actions":[{"type":"no_op","extra":true}]}',
      '{"actions":[{"type":"set_draft","text":"   "}]}',
      '{"actions":[{"type":"polish_draft","text":""}]}',
      '{"actions":[{"type":"set_draft","text":"bad\\u0007text"}]}',
      '{"actions":[{"type":"switch_mode","mode":"invalid"}]}',
      '{"actions":[{"type":"switch_agent_mode","agent_mode":"yolo"}]}',
      '{"actions":[{"type":"open_modal","modal":"fileTree"}]}',
      '{"actions":[{"type":"toggle_speaker","muted":"yes"}]}',
      '{"actions":[{"type":"toggle_speaker","extra":1}]}',
    ];

    for (const raw of invalidCases) {
      const res = parseVoiceActionResponse(raw);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.raw).toBe(raw);
        expect(res.error.length).toBeGreaterThan(0);
      }
    }
  });

  it("parses valid confirmation decisions and rejects invalid ones", () => {
    for (const decision of VOICE_CONFIRMATION_DECISIONS) {
      expect(parseVoiceConfirmationResponse(`{"decision":"${decision}"}`)).toEqual({
        ok: true,
        decision,
      });
    }

    expect(
      parseVoiceConfirmationResponse('```json\n{"decision":"approve"}\n```'),
    ).toEqual({ ok: true, decision: "approve" });

    for (const bad of ["", "{", '{"decision":"maybe"}', '{"decision":"approve","x":1}', '["approve"]']) {
      const res = parseVoiceConfirmationResponse(bad);
      expect(res.ok).toBe(false);
    }
  });
});
