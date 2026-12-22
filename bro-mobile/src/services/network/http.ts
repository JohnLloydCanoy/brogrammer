export type FetchJsonResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; kind: "http"; status: number; bodyJson: unknown }
  | { ok: false; kind: "timeout" | "aborted" | "network"; error: unknown };

export interface FetchJsonOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  /** Set false for endpoints where only HTTP status matters (e.g. key ping). */
  parseJson?: boolean;
}

/**
 * Execute a fetch request with an AbortController timeout and optional external AbortSignal.
 * Returns a discriminated result so callers map HTTP/network/abort errors to their own domain types.
 */
export async function fetchJsonWithTimeout<T>(
  url: string,
  options: FetchJsonOptions,
): Promise<FetchJsonResult<T>> {
  if (options.signal?.aborted) {
    return { ok: false, kind: "aborted", error: null };
  }

  const fetchFn = options.fetchFn ?? fetch;
  const controller = new AbortController();
  let abortedExternally = false;
  const onExternalAbort = () => {
    abortedExternally = true;
    controller.abort();
  };
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const response = await fetchFn(url, {
      method: options.method ?? "GET",
      headers: options.headers,
      ...(options.body !== undefined ? { body: options.body } : {}),
      signal: controller.signal,
    });

    if (!response.ok) {
      let bodyJson: unknown = null;
      if (options.parseJson !== false && typeof response.json === "function") {
        try {
          bodyJson = await response.json();
        } catch {
          // Non-JSON error response body; callers fall back to HTTP status.
          bodyJson = null;
        }
      }
      return { ok: false, kind: "http", status: response.status, bodyJson };
    }

    if (options.parseJson === false) {
      return { ok: true, status: response.status, data: undefined as T };
    }

    const data = (await response.json()) as T;
    return { ok: true, status: response.status, data };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      if (abortedExternally || options.signal?.aborted) {
        return { ok: false, kind: "aborted", error: err };
      }
      return { ok: false, kind: "timeout", error: err };
    }
    return { ok: false, kind: "network", error: err };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}
