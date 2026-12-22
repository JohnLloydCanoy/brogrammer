import {
  formatActionLogSummary,
  sanitizeLlmVoiceActions,
  tryFastRouteConfirmation,
  tryFastRouteVoiceActions,
} from "../services/voice/voiceFastRouter";

describe("voiceFastRouter", () => {
  describe("tryFastRouteConfirmation", () => {
    it("resolves natural approve, cancel, and edit replies immediately", () => {
      expect(tryFastRouteConfirmation("Yes!")).toBe("approve");
      expect(tryFastRouteConfirmation("okay send.")).toBe("approve");
      expect(tryFastRouteConfirmation("Go ahead")).toBe("approve");

      expect(tryFastRouteConfirmation("Cancel")).toBe("cancel");
      expect(tryFastRouteConfirmation("No.")).toBe("cancel");
      expect(tryFastRouteConfirmation("don't send")).toBe("cancel");

      expect(tryFastRouteConfirmation("Edit")).toBe("edit");
      expect(tryFastRouteConfirmation("wait change it")).toBe("edit");
      expect(tryFastRouteConfirmation("actually make it shorter")).toBe("edit");
    });

    it("never returns approve when negation words are present and falls back on ambiguity", () => {
      expect(tryFastRouteConfirmation("no, yes send")).toBeNull();
      expect(tryFastRouteConfirmation("don't send it")).toBeNull();
      expect(tryFastRouteConfirmation("what does this do")).toBeNull();
      expect(tryFastRouteConfirmation("   ")).toBeNull();
    });
  });

  describe("tryFastRouteVoiceActions", () => {
    it("resolves exact control commands across modes", () => {
      expect(
        tryFastRouteVoiceActions({
          transcript: "Send it.",
          mode: "agent",
          draft: "hello",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "send_message" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "clear the draft",
          mode: "shell",
          draft: "ls",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "clear_draft" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "Switch to shell mode!",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "switch_mode", mode: "shell" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "full auto",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "switch_agent_mode", agent_mode: "auto" }]);

      // switch_agent_mode is gated to Agent Mode
      expect(
        tryFastRouteVoiceActions({
          transcript: "full auto",
          mode: "shell",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toBeNull();

      expect(
        tryFastRouteVoiceActions({
          transcript: "open settings",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "open_modal", modal: "settings" }]);

      // close_modal is gated to an open modal
      expect(
        tryFastRouteVoiceActions({
          transcript: "close",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toBeNull();

      expect(
        tryFastRouteVoiceActions({
          transcript: "close",
          mode: "agent",
          draft: "",
          activeModal: "settings",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "close_modal" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "new chat",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "new_chat" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "cancel the task",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: true,
        })?.actions,
      ).toEqual([{ type: "cancel_task" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "end session",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "end_session" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "stop listening",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "stop_listening" }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "mute speaker",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "toggle_speaker", muted: true }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "unmute speaker",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "toggle_speaker", muted: false }]);

      expect(
        tryFastRouteVoiceActions({
          transcript: "stop speaking",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "stop_speaking" }]);
    });

    it("fast-paths clean Agent prompts directly into draft without hallucinating /plan", () => {
      expect(
        tryFastRouteVoiceActions({
          transcript: "Tell me about everything that is happening on this project.",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [
          {
            type: "set_draft",
            text: "Tell me about everything that is happening on this project.",
          },
        ],
        reason: "agent:prompt",
      });

      expect(
        tryFastRouteVoiceActions({
          transcript: "Kindly make me a short explanation about the project.",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [
          {
            type: "set_draft",
            text: "Kindly make me a short explanation about the project.",
          },
        ],
        reason: "agent:prompt",
      });

      // Must not confuse "send" inside a real question for send_message
      expect(
        tryFastRouteVoiceActions({
          transcript: "Explain how to send a message",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        })?.actions,
      ).toEqual([{ type: "set_draft", text: "Explain how to send a message" }]);
    });

    it("handles trailing 'and send' and explicit plan phrasing", () => {
      expect(
        tryFastRouteVoiceActions({
          transcript: "Explain this repo and send",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [
          { type: "set_draft", text: "Explain this repo" },
          { type: "send_message" },
        ],
        reason: "agent:prompt_and_send",
      });

      expect(
        tryFastRouteVoiceActions({
          transcript: "Make a plan to add dark mode",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [{ type: "set_draft", text: "/plan add dark mode" }],
        reason: "agent:plan",
      });
    });

    it("replaces or appends to an existing draft in Agent Mode and supports spoken slash commands", () => {
      expect(
        tryFastRouteVoiceActions({
          transcript: "Kindly revise the plan to include the file tree structure.",
          mode: "agent",
          draft: "add dark mode",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [
          {
            type: "set_draft",
            text: "Kindly revise the plan to include the file tree structure.",
          },
        ],
        reason: "agent:prompt",
      });

      expect(
        tryFastRouteVoiceActions({
          transcript: "Also include unit tests",
          mode: "agent",
          draft: "Explain the auth module.",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [
          {
            type: "set_draft",
            text: "Explain the auth module. include unit tests",
          },
        ],
        reason: "agent:append",
      });

      expect(
        tryFastRouteVoiceActions({
          transcript: "slash gardener plan add auth",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [{ type: "set_draft", text: "/gardener-plan add auth" }],
        reason: "agent:slash",
      });

      expect(
        tryFastRouteVoiceActions({
          transcript: "slash grill me about database schema and send",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [
          { type: "set_draft", text: "/grill-me about database schema" },
          { type: "send_message" },
        ],
        reason: "agent:slash_and_send",
      });

      expect(
        tryFastRouteVoiceActions({
          transcript: "Slash compact.",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [{ type: "set_draft", text: "/compact" }],
        reason: "agent:slash",
      });

      expect(
        tryFastRouteVoiceActions({
          transcript: "slash plan fix login",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toEqual({
        actions: [{ type: "set_draft", text: "/plan fix login" }],
        reason: "agent:slash",
      });
    });

    it("falls back to local LLM for Shell Mode, explicit polish, chains, and 1-word noise", () => {
      expect(
        tryFastRouteVoiceActions({
          transcript: "check git status",
          mode: "shell",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toBeNull();

      expect(
        tryFastRouteVoiceActions({
          transcript: "polish my draft",
          mode: "agent",
          draft: "Explain the architecture in detail.",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toBeNull();

      expect(
        tryFastRouteVoiceActions({
          transcript: "polish",
          mode: "agent",
          draft: "Explain the architecture in detail.",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toBeNull();

      expect(
        tryFastRouteVoiceActions({
          transcript: "switch to shell mode, run git status, and send",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toBeNull();

      expect(
        tryFastRouteVoiceActions({
          transcript: "hello",
          mode: "agent",
          draft: "",
          activeModal: "none",
          taskRunning: false,
        }),
      ).toBeNull();
    });
  });

  describe("sanitizeLlmVoiceActions", () => {
    it("replaces bare or hallucinated /plan when transcript never asked for a plan", () => {
      expect(
        sanitizeLlmVoiceActions(
          [{ type: "set_draft", text: "/plan" }],
          "Kindly make me a short explanation about the project.",
        ),
      ).toEqual([
        {
          type: "set_draft",
          text: "Kindly make me a short explanation about the project.",
        },
      ]);

      expect(
        sanitizeLlmVoiceActions(
          [{ type: "set_draft", text: "/plan explain auth" }],
          "explain auth",
        ),
      ).toEqual([{ type: "set_draft", text: "explain auth" }]);
    });

    it("preserves /plan when user explicitly mentioned plan", () => {
      expect(
        sanitizeLlmVoiceActions(
          [{ type: "set_draft", text: "/plan add dark mode" }],
          "make a plan to add dark mode",
        ),
      ).toEqual([{ type: "set_draft", text: "/plan add dark mode" }]);
    });
  });

  describe("formatActionLogSummary", () => {
    it("formats actions with truncated text previews", () => {
      expect(
        formatActionLogSummary([
          { type: "set_draft", text: "x".repeat(80) },
          { type: "send_message" },
        ]),
      ).toBe(`set_draft("${"x".repeat(57)}..."), send_message`);
    });
  });
});
