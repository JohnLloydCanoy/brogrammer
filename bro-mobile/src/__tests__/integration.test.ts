jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { exchangePairingPin, pairWithHost, parsePairingQR } from "../services/network/api";
import { computeBeaconAuthTag, parseDiscoveryBeacon, verifyBeaconHmac } from "../services/network/discovery";
import { applyVerifiedBeaconIpUpdate, upsertSavedProjectRecord } from "../services/session/projects";
import {
  applyTerminalExited,
  applyTerminalList,
  applyTerminalProviderChanged,
  appendTerminalOutput,
  createInitialTerminalTabsState,
  resolveTerminalMenuTap,
} from "../services/session/terminalTabs";
import { canRevertEditSummary } from "../services/ui/reviewHelpers";
import { loadPairing, type PairingStoreAdapter } from "../services/core/storage";
import { validateCommand, validateTerminalInput } from "../services/ui/validation";
import { BrogrammerWsClient, type WsLike } from "../services/network/wsClient";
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

  it("runs HMAC beacon -> PIN exchange -> project registry -> multi-tab PTY -> menu tap", async () => {
    const key = "d".repeat(64);
    const ts = 1766400000;
    const baseBeacon = {
      v: 1 as const,
      app: "brogrammer" as const,
      host_id: "host-e2e",
      host_name: "LAPTOP",
      project_id: "proj-e2e",
      project_name: "brogrammer",
      ip: "192.168.1.53",
      port: 8765,
      session_boot_id: "boot-term-1",
      ts,
    };
    const authTag = computeBeaconAuthTag(baseBeacon, key);
    const parsedBeacon = parseDiscoveryBeacon(
      JSON.stringify({ ...baseBeacon, auth_tag: authTag }),
    );
    expect(parsedBeacon).not.toBeNull();
    expect(verifyBeaconHmac(parsedBeacon!, key, ts + 5, 30)).toBe(true);
    expect(verifyBeaconHmac(parsedBeacon!, "e".repeat(64), ts + 5, 30)).toBe(false);

    const exchanged = await exchangePairingPin(parsedBeacon!, "482917", {
      deviceName: "Pixel 9",
      fetchFn: (async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({
            key,
            host_id: "host-e2e",
            project_id: "proj-e2e",
            project_name: "brogrammer",
            session_boot_id: "boot-term-1",
            sessions: [],
          }),
        }) as Response) as typeof fetch,
    });

    const projects = upsertSavedProjectRecord([], {
      projectId: exchanged.host.project_id!,
      hostId: exchanged.host.host_id!,
      projectName: exchanged.host.project_name,
      qr: exchanged.qr,
      updatedAt: "2026-12-22T09:00:00Z",
    });
    const moved = applyVerifiedBeaconIpUpdate(
      projects,
      { ...parsedBeacon!, ip: "192.168.1.88" },
      { ...exchanged.qr, ip: "192.168.1.88" },
    );
    expect(moved.updated?.qr.ip).toBe("192.168.1.88");

    expect(validateTerminalInput("don't break tests | explain").valid).toBe(true);

    let tabsState = createInitialTerminalTabsState();
    tabsState = applyTerminalList(tabsState, [
      {
        tab_id: "tab-1",
        title: "Shell 1",
        shell: "powershell.exe",
        provider: "shell",
        status: "running",
        exit_code: null,
        cols: 80,
        rows: 24,
        created_at: "2026-12-22T09:00:00Z",
      },
    ]);
    const nextTabs = applyTerminalProviderChanged(tabsState.tabs, "tab-1", "claude");
    expect(nextTabs[0].provider).toBe("claude");
    const nextBuffers = appendTerminalOutput(
      tabsState.buffers,
      "tab-1",
      "Select model:\n❯ 1. Sonnet\n  2. Opus\n",
    );
    expect(resolveTerminalMenuTap(nextBuffers["tab-1"].split("\n"), 2)).toEqual([
      "\x1b[B",
      "\r",
    ]);
    const exitedTabs = applyTerminalExited(nextTabs, "tab-1", 1);
    expect(exitedTabs[0].status).toBe("exited");
    expect(exitedTabs[0].exit_code).toBe(1);
  });
});
