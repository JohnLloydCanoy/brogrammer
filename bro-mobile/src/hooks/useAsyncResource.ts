import { useCallback, useRef, useState } from "react";

export interface UseAsyncResourceOptions<T, TArgs extends unknown[]> {
  initialValue: T;
  fetcher: (...args: TArgs) => Promise<T>;
  fallbackError: string;
  returnOnError?: "previous" | "initial";
}

export interface UseAsyncResourceResult<T, TArgs extends unknown[]> {
  data: T;
  setData: React.Dispatch<React.SetStateAction<T>>;
  dataRef: React.MutableRefObject<T>;
  loading: boolean;
  error: string | null;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  refresh: (...args: TArgs) => Promise<T>;
}

/** Manage loading, error, ref-synced data, and refresh calls for an async host resource. */
export function useAsyncResource<T, TArgs extends unknown[] = []>({
  initialValue,
  fetcher,
  fallbackError,
  returnOnError = "previous",
}: UseAsyncResourceOptions<T, TArgs>): UseAsyncResourceResult<T, TArgs> {
  const [data, setData] = useState<T>(initialValue);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dataRef = useRef<T>(data);
  dataRef.current = data;
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const refresh = useCallback(
    async (...args: TArgs): Promise<T> => {
      setLoading(true);
      setError(null);
      try {
        const next = await fetcherRef.current(...args);
        setData(next);
        return next;
      } catch (err) {
        setError(err instanceof Error ? err.message : fallbackError);
        return returnOnError === "initial" ? initialValue : dataRef.current;
      } finally {
        setLoading(false);
      }
    },
    [fallbackError, initialValue, returnOnError],
  );

  return { data, setData, dataRef, loading, error, setError, refresh };
}
