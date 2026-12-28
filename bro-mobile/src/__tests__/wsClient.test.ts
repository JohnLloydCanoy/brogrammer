jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { PairingError } from "../services/network/api";
import {
  BASE_RECONNECT_MS,
  BrogrammerWsClient,
  MAX_RECONNECT_MS,
  computeReconnectDelay,
  isTerminalServerMessage,
  type WsConnectionStatus,
  type WsLike,
} from "../services/network/wsClient";
import type { HealthResponse, PairingQR, WsServerMessage } from "../types/protocol";

const QR: PairingQR = {
  ip: "192.168.1.53",
  port: 8765,
  key: "b".repeat(64),
};

class FakeWebSocket implements WsLike {
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  readonly sent: string[] = [];
  closedWith: number | null = null;

  constructor(
    readonly url: string,
    readonly headers: Record<string, string>,
  ) {}

  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(payload: WsServerMessage) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  drop() {
    this.readyState = 3;
    this.onclose?.({});
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number) {
    this.closedWith = code ?? 1000;
    this.readyState = 3;
    this.onclose?.({});
  }
}

describe("BrogrammerWsClient", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("authenticates via Bearer header only, deduplicates seq, and sends cancel", () => {
    const sockets: FakeWebSocket[] = [];
    const received: WsServerMessage[] = [];
    const statuses: WsConnectionStatus[] = [];

    const client = new BrogrammerWsClient(
      QR,
      "boot-1",
      {
        onMessage: (m) => received.push(m),
        onStatusChange: (s) => statuses.push(s),
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
      },
    );

    client.connect();
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe("ws://192.168.1.53:8765/ws");
    expect(sockets[0].url).not.toContain("key=");
    expect(sockets[0].headers).toEqual({ Authorization: `Bearer ${QR.key}` });

    sockets[0].open();
    expect(statuses).toEqual(["connecting", "connected"]);

    expect(
      client.sendCommand({
        task_id: "t-1",
        mode: "shell",
        agent_mode: "safe",
        text: "git status",
      }),
    ).toBe(true);
    expect(
      client.sendCommand({
        task_id: "t-2",
        mode: "agent",
        agent_mode: "auto",
        text: "plan auth",
        model: "gemini-pro-orchestrator",
        orchestrator: {
          planner: "Gemini 4 Neon (High)",
          executor: "Gemini 4 Hydrogen (Medium)",
        },
      }),
    ).toBe(true);
    expect(JSON.parse(sockets[0].sent[1])).toEqual({
      type: "command",
      task_id: "t-2",
      mode: "agent",
      agent_mode: "auto",
      text: "plan auth",
      model: "gemini-pro-orchestrator",
      orchestrator: {
        planner: "Gemini 4 Neon (High)",
        executor: "Gemini 4 Hydrogen (Medium)",
      },
    });
    expect(client.sendCancel("t-1")).toBe(true);
    expect(JSON.parse(sockets[0].sent[2])).toEqual({ type: "cancel", task_id: "t-1" });

    // Deliver seq 1, duplicate seq 1, then seq 2.
    sockets[0].receive({ type: "ack", seq: 1, task_id: "t-1", session_boot_id: "boot-1" });
    sockets[0].receive({ type: "ack", seq: 1, task_id: "t-1", session_boot_id: "boot-1" });
    sockets[0].receive({ type: "done", seq: 2, task_id: "t-1", exit_code: 0 });

    expect(received.map((m) => m.seq)).toEqual([1, 2]);
    expect(client.currentSeq).toBe(2);
    client.disconnect();
  });

  it("sends resume_stream on reconnect when session_boot_id matches", async () => {
    jest.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    const client = new BrogrammerWsClient(
      QR,
      "boot-same",
      {
        onMessage: jest.fn(),
        onStatusChange: jest.fn(),
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
        probeHealth: async () => ({ status: "ok", session_boot_id: "boot-same" }),
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].receive({ type: "ack", seq: 5, task_id: "t-1", session_boot_id: "boot-same" });

    // Simulate Wi-Fi drop -> reconnect probes /health -> same boot ID -> sends resume_stream.
    sockets[0].drop();
    jest.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();

    expect(sockets).toHaveLength(2);
    expect(sockets[0].url).toBe("ws://192.168.1.53:8765/ws");
    expect(sockets[1].url).toBe("ws://192.168.1.53:8765/ws?resume=1");
    sockets[1].open();
    expect(sockets[1].sent.map((raw) => JSON.parse(raw))).toEqual([
      { type: "resume_stream", last_seq: 5 },
    ]);
    client.disconnect();
  });

  it("resets seq and fires onDaemonRestarted when session_boot_id changes", async () => {
    jest.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    const onDaemonRestarted = jest.fn();

    const client = new BrogrammerWsClient(
      QR,
      "boot-old",
      {
        onMessage: jest.fn(),
        onStatusChange: jest.fn(),
        onDaemonRestarted,
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
        probeHealth: async () => ({ status: "ok", session_boot_id: "boot-new" }),
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].receive({ type: "ack", seq: 10, task_id: "t-1", session_boot_id: "boot-old" });
    sockets[0].drop();

    jest.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();

    expect(onDaemonRestarted).toHaveBeenCalledWith("boot-new");
    expect(client.currentSeq).toBe(0);
    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toBe("ws://192.168.1.53:8765/ws");
    sockets[1].open();
    expect(sockets[1].sent).toEqual([]);
    client.disconnect();
  });

  it("stops reconnecting cleanly upon receiving session_ended", () => {
    jest.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    const statuses: WsConnectionStatus[] = [];

    const client = new BrogrammerWsClient(
      QR,
      "boot-1",
      {
        onMessage: jest.fn(),
        onStatusChange: (s) => statuses.push(s),
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].receive({ type: "session_ended", seq: 1 });
    sockets[0].drop();

    jest.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(1);
    expect(statuses[statuses.length - 1]).toBe("ended");
  });

  it("stops infinite reconnect loop on 401 unauthorized and fires onUnauthorized", async () => {
    jest.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    const statuses: WsConnectionStatus[] = [];
    const onUnauthorized = jest.fn();

    const client = new BrogrammerWsClient(
      QR,
      "boot-1",
      {
        onMessage: jest.fn(),
        onStatusChange: (s) => statuses.push(s),
        onUnauthorized,
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
        probeHealth: async () => {
          throw new PairingError("unauthorized", "API key rejected by host.");
        },
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].drop();

    jest.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(statuses[statuses.length - 1]).toBe("disconnected");

    jest.advanceTimersByTime(10_000);
    expect(sockets).toHaveLength(1);
  });

  it("reconnectNow() cancels backoff and probes immediately", async () => {
    jest.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    const client = new BrogrammerWsClient(
      QR,
      "boot-1",
      {
        onMessage: jest.fn(),
        onStatusChange: jest.fn(),
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
        probeHealth: async () => ({ status: "ok", session_boot_id: "boot-1" }),
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].drop();

    client.reconnectNow();
    await Promise.resolve();
    await Promise.resolve();

    expect(sockets).toHaveLength(2);
    client.disconnect();
  });

  it("sends terminal PTY client messages and recognizes terminal server frames", () => {
    const sockets: FakeWebSocket[] = [];
    const received: WsServerMessage[] = [];

    const client = new BrogrammerWsClient(
      QR,
      "boot-term",
      {
        onMessage: (m) => received.push(m),
        onStatusChange: jest.fn(),
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
      },
    );

    client.connect();
    sockets[0].open();

    expect(client.sendCreateTerminal({ title: "main", cols: 100, rows: 30 })).toBe(true);
    expect(client.sendRestartTerminal("tab-1", 90, 28)).toBe(true);
    expect(client.sendTerminalInput("tab-1", "claude\r")).toBe(true);
    expect(client.sendTerminalResize("tab-1", 120, 40)).toBe(true);
    expect(client.sendTerminalChatSubmit("tab-1", "how are you")).toBe(true);
    expect(client.sendTerminalChatSubmit("tab-1", "secret", true)).toBe(true);
    expect(client.sendCloseTerminal("tab-1")).toBe(true);

    expect(sockets[0].sent.map((raw) => JSON.parse(raw))).toEqual([
      { type: "create_terminal", title: "main", cols: 100, rows: 30 },
      { type: "restart_terminal", tab_id: "tab-1", cols: 90, rows: 28 },
      { type: "terminal_input", tab_id: "tab-1", data: "claude\r" },
      { type: "terminal_resize", tab_id: "tab-1", cols: 120, rows: 40 },
      { type: "terminal_chat_submit", tab_id: "tab-1", text: "how are you" },
      { type: "terminal_chat_submit", tab_id: "tab-1", text: "secret", sensitive: true },
      { type: "close_terminal", tab_id: "tab-1" },
    ]);

    const frames: WsServerMessage[] = [
      { type: "terminal_list", seq: 1, terminals: [] },
      { type: "terminal_output", seq: 2, tab_id: "tab-1", data: "ok" },
      { type: "terminal_provider_changed", seq: 3, tab_id: "tab-1", provider: "claude" },
      { type: "terminal_exited", seq: 4, tab_id: "tab-1", exit_code: 0 },
      {
        type: "terminal_chat_state",
        seq: 5,
        tab_id: "tab-1",
        meta: {
          provider: "agy",
          is_alternate_buffer: false,
        },
        turns: [],
      },
      {
        type: "terminal_chat_patch",
        seq: 6,
        tab_id: "tab-1",
        active_interaction: null,
      },
      {
        type: "terminal_plan_document",
        seq: 7,
        tab_id: "tab-1",
        turn_id: "turn-1",
        markdown: "# Plan\n",
        source: "artifact",
      },
      { type: "terminal_closed", seq: 7, tab_id: "tab-1" },
    ];
    for (const frame of frames) {
      expect(isTerminalServerMessage(frame)).toBe(true);
      sockets[0].receive(frame);
    }
    expect(isTerminalServerMessage({ type: "session_ended", seq: 8 })).toBe(false);
    expect(received).toHaveLength(7);
    client.disconnect();
  });

  it("caps reconnect backoff at 30s with deterministic attempt 0 and +/-20% jitter", () => {
    expect(computeReconnectDelay(0, () => 0)).toBe(BASE_RECONNECT_MS);
    expect(computeReconnectDelay(0, () => 1)).toBe(BASE_RECONNECT_MS);
    expect(computeReconnectDelay(1, () => 0.5)).toBe(1000);
    expect(computeReconnectDelay(1, () => 0)).toBe(800);
    expect(computeReconnectDelay(1, () => 1)).toBe(1200);
    expect(computeReconnectDelay(10, () => 0.5)).toBe(MAX_RECONNECT_MS);
    expect(computeReconnectDelay(10, () => 1)).toBe(Math.round(MAX_RECONNECT_MS * 1.2));
  });

  it("pauses reconnect timers in background and resumes immediately on active", async () => {
    jest.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    const probeHealth = jest.fn<Promise<HealthResponse>, [PairingQR]>(async () => ({
      status: "ok",
      session_boot_id: "boot-1",
    }));

    const client = new BrogrammerWsClient(
      QR,
      "boot-1",
      { onMessage: jest.fn(), onStatusChange: jest.fn() },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
        probeHealth,
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].drop();
    client.pauseReconnect();

    jest.advanceTimersByTime(60_000);
    await Promise.resolve();
    expect(probeHealth).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(1);

    client.resumeReconnect();
    await Promise.resolve();
    await Promise.resolve();
    expect(probeHealth).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(2);
    client.disconnect();
  });

  it("deduplicates concurrent reconnectNow() calls while a probe is in flight", async () => {
    const sockets: FakeWebSocket[] = [];
    let resolveProbe: ((v: HealthResponse) => void) | null = null;
    const probeHealth = jest.fn<Promise<HealthResponse>, [PairingQR]>(
      () =>
        new Promise<HealthResponse>((resolve) => {
          resolveProbe = resolve;
        }),
    );

    const client = new BrogrammerWsClient(
      QR,
      "boot-1",
      { onMessage: jest.fn(), onStatusChange: jest.fn() },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
        probeHealth,
      },
    );

    client.connect();
    sockets[0].open();
    sockets[0].drop();

    client.reconnectNow();
    client.reconnectNow();
    expect(probeHealth).toHaveBeenCalledTimes(1);

    resolveProbe!({ status: "ok", session_boot_id: "boot-1" });
    await Promise.resolve();
    await Promise.resolve();
    expect(sockets).toHaveLength(2);
    client.disconnect();
  });

  it("fails over to a fallback IP during reconnect and notifies onHostIpChanged", async () => {
    jest.useFakeTimers();
    const sockets: FakeWebSocket[] = [];
    const onHostIpChanged = jest.fn();
    const multiQr: PairingQR = { ...QR, ips: ["10.0.0.9"] };
    const rotatedQr: PairingQR = { ...QR, ip: "10.0.0.9", ips: [QR.ip] };

    const client = new BrogrammerWsClient(
      multiQr,
      "boot-1",
      {
        onMessage: jest.fn(),
        onStatusChange: jest.fn(),
        onHostIpChanged,
      },
      {
        wsFactory: (url, headers) => {
          const s = new FakeWebSocket(url, headers);
          sockets.push(s);
          return s;
        },
        probeHealthWithFallback: async () => ({
          qr: rotatedQr,
          health: { status: "ok", session_boot_id: "boot-1" },
        }),
      },
    );

    client.connect();
    expect(sockets[0].url).toBe("ws://192.168.1.53:8765/ws");
    sockets[0].open();
    sockets[0].drop();

    jest.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();

    expect(onHostIpChanged).toHaveBeenCalledWith(rotatedQr);
    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toBe("ws://10.0.0.9:8765/ws");
    client.disconnect();
  });
});
