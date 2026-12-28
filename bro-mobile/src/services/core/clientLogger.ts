import type {
  ClientLogLevel,
  ClientLogMessage,
  ClientLogSource,
} from "../../types/protocol";

export const MAX_BUFFERED_CLIENT_LOGS = 20;
export const CLIENT_LOG_MAX_CHARS = 500;

export type ClientLogSender = (msg: ClientLogMessage) => boolean;

/** Format any thrown error with context and top stack frame, capped to 500 chars. */
export function formatClientError(context: string, err: unknown): string {
  const prefix = context.trim() || "Error";
  if (err instanceof Error) {
    const firstFrame = err.stack?.split("\n")[1]?.trim() ?? "";
    const detail = `${prefix}: ${err.name}: ${err.message}`;
    return (firstFrame ? `${detail} (${firstFrame})` : detail).slice(
      0,
      CLIENT_LOG_MAX_CHARS,
    );
  }
  return `${prefix}: ${String(err)}`.slice(0, CLIENT_LOG_MAX_CHARS);
}

/**
 * Buffered client-to-host log reporter that holds up to 20 entries while
 * disconnected and flushes them in FIFO order once WS connects.
 */
export class ClientLogReporter {
  private buffer: ClientLogMessage[] = [];
  private sender: ClientLogSender | null = null;
  private flushing = false;

  attachSender(sender: ClientLogSender): void {
    this.sender = sender;
    this.flush();
  }

  detachSender(sender?: ClientLogSender): void {
    if (!sender || this.sender === sender) {
      this.sender = null;
    }
  }

  getBufferedCount(): number {
    return this.buffer.length;
  }

  clearBuffer(): void {
    this.buffer = [];
  }

  report(
    level: ClientLogLevel,
    source: ClientLogSource,
    rawMessage: string,
  ): void {
    const message = rawMessage.trim().slice(0, CLIENT_LOG_MAX_CHARS);
    if (!message) {
      return;
    }
    const payload: ClientLogMessage = {
      type: "client_log",
      level,
      source,
      message,
      timestamp: new Date().toISOString(),
    };

    if (this.trySend(payload)) {
      return;
    }
    this.enqueue(payload);
  }

  private trySend(payload: ClientLogMessage): boolean {
    if (!this.sender) {
      return false;
    }
    try {
      return this.sender(payload);
    } catch {
      return false;
    }
  }

  private enqueue(payload: ClientLogMessage): void {
    if (this.buffer.length >= MAX_BUFFERED_CLIENT_LOGS) {
      this.buffer.shift();
    }
    this.buffer.push(payload);
  }

  private flush(): void {
    if (this.flushing || !this.sender || this.buffer.length === 0) {
      return;
    }
    this.flushing = true;
    try {
      while (this.buffer.length > 0) {
        const next = this.buffer[0];
        if (!this.trySend(next)) {
          break;
        }
        this.buffer.shift();
      }
    } finally {
      this.flushing = false;
    }
  }
}

export const defaultClientLogReporter = new ClientLogReporter();

export function attachClientLogSender(sender: ClientLogSender): void {
  defaultClientLogReporter.attachSender(sender);
}

export function detachClientLogSender(sender?: ClientLogSender): void {
  defaultClientLogReporter.detachSender(sender);
}

export function reportClientLog(
  level: ClientLogLevel,
  source: ClientLogSource,
  message: string,
): void {
  defaultClientLogReporter.report(level, source, message);
}

export function reportClientError(
  source: ClientLogSource,
  context: string,
  err: unknown,
  level: "warn" | "error" = "error",
): void {
  defaultClientLogReporter.report(
    level,
    source,
    formatClientError(context, err),
  );
}

interface GlobalErrorUtils {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
}

interface GlobalWithErrorHooks {
  ErrorUtils?: GlobalErrorUtils;
  onunhandledrejection?: ((event: unknown) => void) | null;
}

/**
 * Chain onto React Native's global JS error and unhandled rejection handlers
 * without swallowing the existing handlers.
 */
export function installGlobalErrorReporter(
  reporter: ClientLogReporter = defaultClientLogReporter,
): () => void {
  const g = globalThis as unknown as GlobalWithErrorHooks;
  const errorUtils = g.ErrorUtils;
  const prevGlobalHandler = errorUtils?.getGlobalHandler?.();

  if (errorUtils?.setGlobalHandler) {
    errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
      reporter.report(
        "error",
        "ui",
        formatClientError(
          isFatal ? "Fatal JS error" : "Unhandled JS error",
          error,
        ),
      );
      prevGlobalHandler?.(error, isFatal);
    });
  }

  const prevRejectionHandler = g.onunhandledrejection;
  g.onunhandledrejection = (event: unknown) => {
    const reason =
      typeof event === "object" && event !== null && "reason" in event
        ? (event as { reason: unknown }).reason
        : event;
    reporter.report(
      "error",
      "ui",
      formatClientError("Unhandled promise rejection", reason),
    );
    prevRejectionHandler?.(event);
  };

  return () => {
    if (errorUtils?.setGlobalHandler && prevGlobalHandler) {
      errorUtils.setGlobalHandler(prevGlobalHandler);
    }
    g.onunhandledrejection = prevRejectionHandler ?? null;
  };
}
