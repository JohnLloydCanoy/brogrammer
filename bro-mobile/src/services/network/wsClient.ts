import type {
  AgentMode,
  ClientLogMessage,
  CommandMode,
  EffortLevel,
  HealthResponse,
  OrchestratorConfig,
  PairingQR,
  TerminalSetModelMessage,
  WsClientMessage,
  WsServerMessage,
} from "../../types/protocol";
import {
  DEFAULT_HEALTH_PROBE_TIMEOUT_MS,
  PairingError,
  probeHostHealthWithFallback,
} from "./api";
import { ensureTlsPinsForHost } from "./tlsPinning";

export type WsConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "ended"
  | "disconnected";

export interface WsLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WsFactory = (url: string, headers: Record<string, string>) => WsLike;

interface ReactNativeWebSocketCtor {
  new (
    url: string,
    protocols?: string | string[] | null,
    options?: { headers?: Record<string, string> },
  ): WsLike;
}

const WS_OPEN = 1;
export const BASE_RECONNECT_MS = 500;
export const MAX_RECONNECT_MS = 30_000;
export const RECONNECT_JITTER_RATIO = 0.2;

export function computeReconnectDelay(
  attempt: number,
  randomFn: () => number = Math.random,
): number {
  const base = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** Math.max(0, attempt));
  if (attempt <= 0) {
    return base;
  }
  const jitterFactor = 1 + (randomFn() * 2 - 1) * RECONNECT_JITTER_RATIO;
  return Math.max(BASE_RECONNECT_MS, Math.round(base * jitterFactor));
}

export function isTerminalServerMessage(msg: WsServerMessage): boolean {
  return (
    msg.type === "terminal_list" ||
    msg.type === "terminal_output" ||
    msg.type === "terminal_provider_changed" ||
    msg.type === "terminal_exited" ||
    msg.type === "terminal_closed" ||
    msg.type === "terminal_chat_state" ||
    msg.type === "terminal_chat_patch" ||
    msg.type === "terminal_plan_document"
  );
}

export function buildWsUrl(
  qr: Pick<PairingQR, "ip" | "port" | "tls_fp">,
  options?: { resume?: boolean },
): string {
  const scheme = qr.tls_fp ? "wss" : "ws";
  return `${scheme}://${qr.ip}:${qr.port}/ws${options?.resume ? "?resume=1" : ""}`;
}

function defaultWsFactory(url: string, headers: Record<string, string>): WsLike {
  const Ctor = globalThis.WebSocket as unknown as ReactNativeWebSocketCtor;
  return new Ctor(url, undefined, { headers });
}

export interface WsClientCallbacks {
  onMessage: (msg: WsServerMessage) => void;
  onStatusChange: (status: WsConnectionStatus) => void;
  onDaemonRestarted?: (newBootId: string) => void;
  onHostIpChanged?: (nextQr: PairingQR) => void;
  onProtocolError?: (error: Error) => void;
  onUnauthorized?: (error: PairingError) => void;
}

export interface WsClientDeps {
  wsFactory?: WsFactory;
  probeHealth?: (qr: PairingQR) => Promise<HealthResponse>;
  probeHealthWithFallback?: (qr: PairingQR) => Promise<{ qr: PairingQR; health: HealthResponse }>;
  randomFn?: () => number;
}

export class BrogrammerWsClient {
  private qr: PairingQR;
  private readonly callbacks: WsClientCallbacks;
  private readonly wsFactory: WsFactory;
  private readonly customProbeHealth: ((qr: PairingQR) => Promise<HealthResponse>) | null;
  private readonly probeHealthWithFallback: (
    qr: PairingQR,
  ) => Promise<{ qr: PairingQR; health: HealthResponse }>;
  private readonly randomFn: () => number;

  private socket: WsLike | null = null;
  private sessionBootId: string;
  private lastSeq = 0;
  private manualClose = false;
  private paused = false;
  private reconnectingInFlight = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    qr: PairingQR,
    initialBootId: string,
    callbacks: WsClientCallbacks,
    deps: WsClientDeps = {},
  ) {
    this.qr = qr;
    this.sessionBootId = initialBootId;
    this.callbacks = callbacks;
    this.wsFactory = deps.wsFactory ?? defaultWsFactory;
    this.customProbeHealth = deps.probeHealth ?? null;
    this.probeHealthWithFallback =
      deps.probeHealthWithFallback ??
      ((host) =>
        probeHostHealthWithFallback(host, {
          timeoutMs: DEFAULT_HEALTH_PROBE_TIMEOUT_MS,
          attempts: 1,
        }));
    this.randomFn = deps.randomFn ?? Math.random;
  }

  get currentSeq(): number {
    return this.lastSeq;
  }

  get currentBootId(): string {
    return this.sessionBootId;
  }

  connect(): void {
    this.manualClose = false;
    this.paused = false;
    this.clearReconnectTimer();
    this.callbacks.onStatusChange("connecting");
    this.openSocket(false);
  }

  disconnect(): void {
    this.manualClose = true;
    this.paused = false;
    this.clearReconnectTimer();
    if (this.socket) {
      const active = this.socket;
      this.socket = null;
      active.close(1000, "client disconnect");
    }
    this.callbacks.onStatusChange("disconnected");
  }

  pauseReconnect(): void {
    this.paused = true;
    this.clearReconnectTimer();
  }

  resumeReconnect(): void {
    this.paused = false;
    if (this.manualClose) {
      return;
    }
    if (this.socket && this.socket.readyState === WS_OPEN) {
      return;
    }
    this.reconnectNow();
  }

  reconnectNow(): void {
    if (this.manualClose || this.paused || this.reconnectingInFlight) {
      return;
    }
    if (this.socket && this.socket.readyState === WS_OPEN) {
      return;
    }
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.callbacks.onStatusChange("reconnecting");
    void this.attemptReconnect();
  }

  send(message: WsClientMessage): boolean {
    if (!this.socket || this.socket.readyState !== WS_OPEN) {
      return false;
    }
    this.socket.send(JSON.stringify(message));
    return true;
  }

  sendCommand(params: {
    task_id: string;
    mode: CommandMode;
    agent_mode: AgentMode;
    text: string;
    attachment_ids?: string[];
    conversation_id?: string;
    model?: string;
    effort?: EffortLevel;
    orchestrator?: OrchestratorConfig;
  }): boolean {
    const payload: WsClientMessage = {
      type: "command",
      task_id: params.task_id,
      mode: params.mode,
      agent_mode: params.agent_mode,
      text: params.text,
      ...(params.attachment_ids && params.attachment_ids.length > 0
        ? { attachment_ids: params.attachment_ids }
        : {}),
      ...(params.conversation_id ? { conversation_id: params.conversation_id } : {}),
      ...(params.model ? { model: params.model } : {}),
      ...(params.effort ? { effort: params.effort } : {}),
      ...(params.orchestrator ? { orchestrator: params.orchestrator } : {}),
    };
    return this.send(payload);
  }

  sendCancel(taskId: string): boolean {
    return this.send({ type: "cancel", task_id: taskId });
  }

  sendConfirmResponse(actionId: string, approved: boolean): boolean {
    return this.send({ type: "confirm_response", action_id: actionId, approved });
  }

  sendRevertChanges(taskId: string): boolean {
    return this.send({ type: "revert_changes", task_id: taskId });
  }

  sendEndSession(): boolean {
    return this.send({ type: "end_session" });
  }

  sendCreateTerminal(params?: { title?: string; cols?: number; rows?: number }): boolean {
    return this.send({
      type: "create_terminal",
      ...(params?.title ? { title: params.title } : {}),
      ...(params?.cols !== undefined ? { cols: params.cols } : {}),
      ...(params?.rows !== undefined ? { rows: params.rows } : {}),
    });
  }

  sendRestartTerminal(tabId: string, cols?: number, rows?: number): boolean {
    return this.send({
      type: "restart_terminal",
      tab_id: tabId,
      ...(cols !== undefined ? { cols } : {}),
      ...(rows !== undefined ? { rows } : {}),
    });
  }

  sendCloseTerminal(tabId: string): boolean {
    return this.send({ type: "close_terminal", tab_id: tabId });
  }

  sendTerminalInput(tabId: string, data: string): boolean {
    return this.send({ type: "terminal_input", tab_id: tabId, data });
  }

  sendTerminalResize(tabId: string, cols: number, rows: number): boolean {
    return this.send({ type: "terminal_resize", tab_id: tabId, cols, rows });
  }

  sendTerminalChatSubmit(
    tabId: string,
    text: string,
    sensitive?: boolean,
    attachmentIds?: string[],
  ): boolean {
    return this.send({
      type: "terminal_chat_submit",
      tab_id: tabId,
      text,
      ...(attachmentIds && attachmentIds.length > 0
        ? { attachment_ids: attachmentIds }
        : {}),
      ...(sensitive ? { sensitive: true } : {}),
    });
  }

  sendTerminalSetModel(
    tabId: string,
    fields: Omit<TerminalSetModelMessage, "type" | "tab_id">,
  ): boolean {
    const payload: TerminalSetModelMessage = {
      type: "terminal_set_model",
      tab_id: tabId,
      ...(fields.model !== undefined ? { model: fields.model } : {}),
      ...(fields.display_name !== undefined ? { display_name: fields.display_name } : {}),
      ...(fields.effort !== undefined ? { effort: fields.effort } : {}),
      ...(fields.orchestrator !== undefined ? { orchestrator: fields.orchestrator } : {}),
    };
    return this.send(payload);
  }

  sendClientLog(msg: ClientLogMessage): boolean {
    try {
      return this.send(msg);
    } catch {
      return false;
    }
  }

  private openSocket(sendResume: boolean): void {
    ensureTlsPinsForHost(this.qr);
    const shouldResume = sendResume && this.lastSeq > 0;
    const url = buildWsUrl(this.qr, { resume: shouldResume });
    const ws = this.wsFactory(url, { Authorization: `Bearer ${this.qr.key}` });
    this.socket = ws;

    ws.onopen = () => {
      if (this.socket !== ws) {
        return;
      }
      this.reconnectAttempt = 0;
      this.callbacks.onStatusChange("connected");
      if (shouldResume) {
        this.send({ type: "resume_stream", last_seq: this.lastSeq });
      }
    };

    ws.onmessage = (event) => {
      if (this.socket !== ws || typeof event.data !== "string") {
        return;
      }
      let msg: WsServerMessage;
      try {
        msg = JSON.parse(event.data) as WsServerMessage;
      } catch (err) {
        this.callbacks.onProtocolError?.(
          err instanceof Error ? err : new Error("Invalid WebSocket JSON frame."),
        );
        return;
      }
      if (typeof msg.seq === "number") {
        if (msg.seq <= this.lastSeq) {
          return;
        }
        this.lastSeq = msg.seq;
      }
      if (msg.type === "ack") {
        this.sessionBootId = msg.session_boot_id;
      }
      if (msg.type === "session_ended") {
        this.manualClose = true;
        this.clearReconnectTimer();
        this.callbacks.onMessage(msg);
        this.callbacks.onStatusChange("ended");
        return;
      }
      this.callbacks.onMessage(msg);
    };

    ws.onerror = () => {
      // Close event handles reconnect scheduling.
    };

    ws.onclose = () => {
      if (this.socket === ws) {
        this.socket = null;
      }
      if (this.manualClose) {
        return;
      }
      this.callbacks.onStatusChange("reconnecting");
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.manualClose || this.paused) {
      this.clearReconnectTimer();
      return;
    }
    this.clearReconnectTimer();
    const delay = computeReconnectDelay(this.reconnectAttempt, this.randomFn);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      void this.attemptReconnect();
    }, delay);
  }

  private async attemptReconnect(): Promise<void> {
    if (this.manualClose || this.paused || this.reconnectingInFlight) {
      return;
    }
    this.reconnectingInFlight = true;
    try {
      let health: HealthResponse;
      if (this.customProbeHealth) {
        health = await this.customProbeHealth(this.qr);
      } else {
        const resolved = await this.probeHealthWithFallback(this.qr);
        health = resolved.health;
        if (resolved.qr.ip !== this.qr.ip) {
          this.qr = resolved.qr;
          this.callbacks.onHostIpChanged?.(resolved.qr);
        }
      }
      if (this.manualClose || this.paused) {
        return;
      }
      if (health.session_boot_id === this.sessionBootId) {
        this.openSocket(true);
      } else {
        this.sessionBootId = health.session_boot_id;
        this.lastSeq = 0;
        this.callbacks.onDaemonRestarted?.(health.session_boot_id);
        this.openSocket(false);
      }
    } catch (err) {
      if (err instanceof PairingError && err.code === "unauthorized") {
        this.manualClose = true;
        this.clearReconnectTimer();
        this.callbacks.onStatusChange("disconnected");
        this.callbacks.onUnauthorized?.(err);
        return;
      }
      if (!this.manualClose && !this.paused) {
        this.scheduleReconnect();
      }
    } finally {
      this.reconnectingInFlight = false;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
