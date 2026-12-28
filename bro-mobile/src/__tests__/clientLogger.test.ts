import {
  CLIENT_LOG_MAX_CHARS,
  ClientLogReporter,
  MAX_BUFFERED_CLIENT_LOGS,
  formatClientError,
  installGlobalErrorReporter,
} from "../services/core/clientLogger";
import type { ClientLogMessage } from "../types/protocol";

describe("clientLogger", () => {
  it("buffers up to MAX_BUFFERED_CLIENT_LOGS while disconnected and flushes FIFO on attach", () => {
    const reporter = new ClientLogReporter();
    for (let i = 0; i < MAX_BUFFERED_CLIENT_LOGS + 5; i += 1) {
      reporter.report("warn", "stt", `msg-${i}`);
    }
    expect(reporter.getBufferedCount()).toBe(MAX_BUFFERED_CLIENT_LOGS);

    const sent: ClientLogMessage[] = [];
    reporter.attachSender((msg) => {
      sent.push(msg);
      return true;
    });

    expect(reporter.getBufferedCount()).toBe(0);
    expect(sent).toHaveLength(MAX_BUFFERED_CLIENT_LOGS);
    expect(sent[0]?.message).toBe("msg-5");
    expect(sent[sent.length - 1]?.message).toBe(`msg-${MAX_BUFFERED_CLIENT_LOGS + 4}`);
  });

  it("re-queues remaining items if sender returns false and truncates long messages", () => {
    const reporter = new ClientLogReporter();
    const longMsg = "x".repeat(CLIENT_LOG_MAX_CHARS + 100);
    reporter.report("error", "llm", longMsg);
    reporter.report("error", "ui", "second");

    let calls = 0;
    reporter.attachSender(() => {
      calls += 1;
      return calls === 1;
    });

    expect(reporter.getBufferedCount()).toBe(1);

    const flushed: ClientLogMessage[] = [];
    reporter.attachSender((msg) => {
      flushed.push(msg);
      return true;
    });
    expect(flushed).toHaveLength(1);
    expect(flushed[0]?.message).toBe("second");

    reporter.report("info", "model", longMsg);
    expect(flushed[1]?.message.length).toBe(CLIENT_LOG_MAX_CHARS);
  });

  it("formats errors with context and top stack frame", () => {
    const err = new TypeError("bad input");
    const formatted = formatClientError("probePairingHost", err);
    expect(formatted).toContain("probePairingHost: TypeError: bad input");
    expect(formatted.length).toBeLessThanOrEqual(CLIENT_LOG_MAX_CHARS);
  });

  it("chains onto global ErrorUtils handler without swallowing it", () => {
    const g = globalThis as unknown as {
      ErrorUtils?: {
        getGlobalHandler: () => (e: unknown, f?: boolean) => void;
        setGlobalHandler: (h: (e: unknown, f?: boolean) => void) => void;
      };
      onunhandledrejection?: ((event: unknown) => void) | null;
    };

    const prevHandler = jest.fn();
    let currentHandler: (e: unknown, f?: boolean) => void = prevHandler;
    g.ErrorUtils = {
      getGlobalHandler: () => currentHandler,
      setGlobalHandler: (h) => {
        currentHandler = h;
      },
    };
    const prevRejection = jest.fn();
    g.onunhandledrejection = prevRejection;

    const reporter = new ClientLogReporter();
    const received: ClientLogMessage[] = [];
    reporter.attachSender((m) => {
      received.push(m);
      return true;
    });

    const cleanup = installGlobalErrorReporter(reporter);
    currentHandler(new Error("boom"), true);
    g.onunhandledrejection?.({ reason: new Error("async boom") });

    expect(prevHandler).toHaveBeenCalledTimes(1);
    expect(prevRejection).toHaveBeenCalledTimes(1);
    expect(received.map((r) => r.message).join("\n")).toContain("Fatal JS error: Error: boom");
    expect(received.map((r) => r.message).join("\n")).toContain(
      "Unhandled promise rejection: Error: async boom",
    );

    cleanup();
    expect(currentHandler).toBe(prevHandler);
    expect(g.onunhandledrejection).toBe(prevRejection);
    delete g.ErrorUtils;
    delete g.onunhandledrejection;
  });
});
