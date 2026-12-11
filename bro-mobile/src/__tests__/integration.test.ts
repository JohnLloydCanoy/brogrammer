jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { pairWithHost, parsePairingQR } from "../services/api";
import { canRevertEditSummary } from "../services/reviewHelpers";
import { loadPairing, type PairingStoreAdapter } from "../services/storage";
import { validateCommand } from "../services/validation";
import { BrogrammerWsClient, type WsLike } from "../services/wsClient";
import type { WsServerMessage } from "../types/protocol";

class FakeSocket implements WsLike {
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  readonly sent: string[] = [];

  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  emitServer(msg: WsServerMessage) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }

  drop() {
    this.readyState = 3;
    this.onclose?.({});
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
}

describe("mobile end-to-end protocol integration", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("runs QR pair -> validate -> command -> reconnect confirm -> edit_summary -> revert -> end_session", async () => {
    jest.useFakeTimers();
    const rawQr = JSON.stringify({
      ip: "192.168.1.53",
      port: 8765,
      key: "c".repeat(64),
    });
    const qr = parsePairingQR(rawQr);

    const storeMap = new Map<string, string>();
    const store: PairingStoreAdapter = {
      getItemAsync: async (k) => storeMap.get(k) ?? null,
      setItemAsync: async (k, v) => {
        storeMap.set(k, v);
      },
      deleteItemAsync: async (k) => {
        storeMap.delete(k);
      },
    };

    const mockFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "ok", session_boot_id: "boot-e2e" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          project_name: "brogrammer",
          session_boot_id: "boot-e2e",
          sessions: [],
        }),
      } as Response;
    }) as typeof fetch;

    const host = await pairWithHost(qr, { fetchFn: mockFetch, storage: store });
    expect(await loadPairing(store)).toEqual(qr);

    const validated = validateCommand("don't delete tests, fix auth.py\x07", "agent");
    expect(validated).toEqual({ valid: true, cleaned: "don't delete tests, fix auth.py" });

    const sockets: FakeSocket[] = [];
    const received: WsServerMessage[] = [];
    const client = new BrogrammerWsClient(
      qr,
      host.session_boot_id,
      {
        onMessage: (m) => received.push(m),
        onStatusChange: jest.fn(),
      },
      {
        wsFactory: () => {
          const s = new FakeSocket();
          sockets.push(s);
          return s;
        },
        probeHealth: async () => ({ status: "ok", session_boot_id: "boot-e2e" }),
      },
    );

    client.connect();
    sockets[0].open();
    client.sendCommand({
      task_id: "t-e2e",
      mode: "agent",
      agent_mode: "safe",
      text: validated.cleaned,
    });
    sockets[0].emitServer({
      type: "ack",
      seq: 1,
      task_id: "t-e2e",
      session_boot_id: "boot-e2e",
    });

    // Drop mid-turn, reconnect, resume_stream, receive confirm_request + approve.
    sockets[0].drop();
    jest.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();

    sockets[1].open();
    expect(JSON.parse(sockets[1].sent[0])).toEqual({ type: "resume_stream", last_seq: 1 });

    sockets[1].emitServer({
      type: "confirm_request",
      seq: 2,
      task_id: "t-e2e",
      action_id: "act-9",
      reason: "Destructive command",
      expires_in_sec: 60,
    });
    client.sendConfirmResponse("act-9", true);
    expect(JSON.parse(sockets[1].sent[1])).toEqual({
      type: "confirm_response",
      action_id: "act-9",
      approved: true,
    });

    const summary: WsServerMessage = {
      type: "edit_summary",
      seq: 3,
      task_id: "t-e2e",
      conversation_id: "conv-e2e",
      files: [{ path: "auth.py", status: "modified" }],
      summary: "Fixed auth check",
    };
    sockets[1].emitServer(summary);
    expect(canRevertEditSummary(summary, undefined, false)).toBe(true);

    client.sendRevertChanges("t-e2e");
    const revertResult: WsServerMessage = {
      type: "revert_result",
      seq: 4,
      task_id: "t-e2e",
      reverted: true,
      message: "Reverted 1 file(s).",
    };
    sockets[1].emitServer(revertResult);
    expect(canRevertEditSummary(summary, revertResult, false)).toBe(false);

    const planDone: WsServerMessage = {
      type: "done",
      seq: 5,
      task_id: "t-e2e",
      exit_code: 0,
      plan_document: "# Plan\n\n1. Verify auth flow",
    };
    sockets[1].emitServer(planDone);

    client.sendEndSession();
    sockets[1].emitServer({ type: "session_ended", seq: 6 });
    expect(received.map((m) => m.type)).toEqual([
      "ack",
      "confirm_request",
      "edit_summary",
      "revert_result",
      "done",
      "session_ended",
    ]);
    expect(received[4]).toEqual(planDone);
  });
});
