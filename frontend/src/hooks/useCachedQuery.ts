import { useCallback, useEffect, useRef, useState } from "react";
import {
  DataDomain,
  fetchCachedQuery,
  getCachedQueryData,
  getQueryEpoch,
  isQueryFresh,
  subscribeQuery,
} from "../data/queryCache";

export interface UseCachedQueryOptions<T> {
  key: string;
  domains: DataDomain[];
  fetcher: () => Promise<T>;
  staleTimeMs?: number;
  enabled?: boolean;
  revalidateOnFocus?: boolean;
}

export interface UseCachedQueryResult<T> {
  data: T | undefined;
  isInitialLoading: boolean;
  isValidating: boolean;
  error: unknown;
  refetch: (options?: { force?: boolean }) => Promise<void>;
}

const FOCUS_BURST_GUARD_MS = 2_000;

export function useCachedQuery<T>({
  key,
  domains,
  fetcher,
  staleTimeMs = 45_000,
  enabled = true,
  revalidateOnFocus = true,
}: UseCachedQueryOptions<T>): UseCachedQueryResult<T> {
  const [state, setState] = useState<{
    key: string;
    epoch: number;
    data: T | undefined;
    isValidating: boolean;
    error: unknown;
  }>(() => ({
    key,
    epoch: getQueryEpoch(),
    data: enabled ? getCachedQueryData<T>(key) : undefined,
    isValidating: false,
    error: null,
  }));

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const domainsRef = useRef(domains);
  domainsRef.current = domains;

  const lastFocusCheckRef = useRef(0);
  const mountedRef = useRef(true);
  const activeKeyRef = useRef(key);
  activeKeyRef.current = key;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const currentEpoch = getQueryEpoch();
  const resolvedData =
    state.key === key && state.epoch === currentEpoch
      ? state.data
      : enabled
        ? getCachedQueryData<T>(key)
        : undefined;

  const runFetch = useCallback(
    async (force: boolean) => {
      if (!enabled) return;
      const targetKey = key;
      const targetEpoch = getQueryEpoch();

      setState((prev) => ({
        key: targetKey,
        epoch: targetEpoch,
        data:
          prev.key === targetKey && prev.epoch === targetEpoch
            ? prev.data
            : getCachedQueryData<T>(targetKey),
        isValidating: true,
        error: null,
      }));

      try {
        const result = await fetchCachedQuery<T>(
          targetKey,
          domainsRef.current,
          () => fetcherRef.current(),
          { staleTimeMs, force },
        );
        if (!mountedRef.current || activeKeyRef.current !== targetKey) return;
        setState({
          key: targetKey,
          epoch: getQueryEpoch(),
          data: result,
          isValidating: false,
          error: null,
        });
      } catch (err) {
        if (!mountedRef.current || activeKeyRef.current !== targetKey) return;
        setState((prev) => ({
          key: targetKey,
          epoch: getQueryEpoch(),
          data:
            prev.key === targetKey && prev.epoch === targetEpoch
              ? prev.data
              : getCachedQueryData<T>(targetKey),
          isValidating: false,
          error: err,
        }));
      }
    },
    [key, enabled, staleTimeMs],
  );

  useEffect(() => {
    if (!enabled) return;
    const cached = getCachedQueryData<T>(key);
    const epochNow = getQueryEpoch();
    setState((prev) => ({
      key,
      epoch: epochNow,
      data: cached,
      isValidating: prev.key === key && prev.epoch === epochNow ? prev.isValidating : false,
      error: null,
    }));

    if (!isQueryFresh(key, staleTimeMs)) {
      void runFetch(false);
    }
  }, [key, enabled, staleTimeMs, runFetch]);

  const domainsSignature = domains.join(",");

  useEffect(() => {
    if (!enabled) return;
    return subscribeQuery(
      key,
      domainsRef.current,
      () => {
        if (!mountedRef.current || activeKeyRef.current !== key) return;
        const cached = getCachedQueryData<T>(key);
        setState((prev) => ({
          key,
          epoch: getQueryEpoch(),
          data: cached,
          isValidating: prev.isValidating,
          error: prev.error,
        }));
      },
      () => {
        if (!mountedRef.current || activeKeyRef.current !== key) return;
        void runFetch(false);
      },
    );
  }, [key, enabled, domainsSignature, runFetch]);

  useEffect(() => {
    if (!enabled || !revalidateOnFocus) return;

    const handleFocusOrVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusCheckRef.current < FOCUS_BURST_GUARD_MS) return;
      lastFocusCheckRef.current = now;
      if (!isQueryFresh(key, staleTimeMs)) {
        void runFetch(false);
      }
    };

    window.addEventListener("focus", handleFocusOrVisibility);
    document.addEventListener("visibilitychange", handleFocusOrVisibility);
    return () => {
      window.removeEventListener("focus", handleFocusOrVisibility);
      document.removeEventListener("visibilitychange", handleFocusOrVisibility);
    };
  }, [key, enabled, revalidateOnFocus, staleTimeMs, runFetch]);

  const refetch = useCallback(
    async (options?: { force?: boolean }) => {
      await runFetch(options?.force ?? true);
    },
    [runFetch],
  );

  const isInitialLoading = enabled && resolvedData === undefined && state.error === null;

  return {
    data: resolvedData,
    isInitialLoading,
    isValidating: state.key === key ? state.isValidating : false,
    error: state.key === key ? state.error : null,
    refetch,
  };
}
