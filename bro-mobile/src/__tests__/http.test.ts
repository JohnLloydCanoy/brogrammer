import { fetchJsonWithTimeout } from "../services/network/http";

describe("services/http", () => {
  it("returns parsed JSON on 200 OK", async () => {
    const fetchFn = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({ status: "ok" }),
      }) as Response) as typeof fetch;

    const res = await fetchJsonWithTimeout<{ status: string }>("http://127.0.0.1:8765/health", {
      timeoutMs: 1000,
      fetchFn,
    });
    expect(res).toEqual({ ok: true, status: 200, data: { status: "ok" } });
  });

  it("skips JSON parsing when parseJson is false", async () => {
    const jsonSpy = jest.fn();
    const fetchFn = (async () =>
      ({
        ok: true,
        status: 200,
        json: jsonSpy,
      }) as unknown as Response) as typeof fetch;

    const res = await fetchJsonWithTimeout<undefined>("https://example.com/ping", {
      timeoutMs: 1000,
      fetchFn,
      parseJson: false,
    });
    expect(res).toEqual({ ok: true, status: 200, data: undefined });
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it("returns http kind with parsed JSON detail or null on non-JSON error body", async () => {
    const jsonErrorFetch = (async () =>
      ({
        ok: false,
        status: 400,
        json: async () => ({ detail: "Bad request" }),
      }) as Response) as typeof fetch;
    expect(
      await fetchJsonWithTimeout("http://localhost/test", {
        timeoutMs: 1000,
        fetchFn: jsonErrorFetch,
      }),
    ).toEqual({ ok: false, kind: "http", status: 400, bodyJson: { detail: "Bad request" } });

    const rawErrorFetch = (async () =>
      ({
        ok: false,
        status: 503,
      }) as Response) as typeof fetch;
    expect(
      await fetchJsonWithTimeout("http://localhost/test", {
        timeoutMs: 1000,
        fetchFn: rawErrorFetch,
      }),
    ).toEqual({ ok: false, kind: "http", status: 503, bodyJson: null });
  });

  it("distinguishes external abort from timeout abort", async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const resPre = await fetchJsonWithTimeout("http://localhost/test", {
      timeoutMs: 1000,
      signal: preAborted.signal,
    });
    expect(resPre).toEqual({ ok: false, kind: "aborted", error: null });

    const externalController = new AbortController();
    const abortingFetch = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      })) as typeof fetch;

    const externalPromise = fetchJsonWithTimeout("http://localhost/test", {
      timeoutMs: 5000,
      signal: externalController.signal,
      fetchFn: abortingFetch,
    });
    externalController.abort();
    const resExternal = await externalPromise;
    expect(resExternal.ok).toBe(false);
    if (!resExternal.ok) {
      expect(resExternal.kind).toBe("aborted");
    }

    const resTimeout = await fetchJsonWithTimeout("http://localhost/test", {
      timeoutMs: 10,
      fetchFn: abortingFetch,
    });
    expect(resTimeout.ok).toBe(false);
    if (!resTimeout.ok) {
      expect(resTimeout.kind).toBe("timeout");
    }
  });

  it("returns network kind on non-abort rejection", async () => {
    const fetchFn = (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch;

    const res = await fetchJsonWithTimeout("http://localhost/test", {
      timeoutMs: 1000,
      fetchFn,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe("network");
    }
  });
});
