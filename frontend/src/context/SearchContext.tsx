import React, {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useRef,
} from "react";
import {
  searchLocal,
  searchExternal,
  SearchItem,
  SearchSectionKey,
} from "../api/client";

const DEFAULT_SECTION_ORDER: SearchSectionKey[] = [
  "artists",
  "albums",
  "tracks",
];

interface SearchContextType {
  query: string;
  setQuery: (q: string) => void;
  localResults: SearchItem[];
  externalResults: SearchItem[];
  localSectionOrder: SearchSectionKey[];
  externalSectionOrder: SearchSectionKey[];
  loading: boolean;
  loadingExternal: boolean;
  error: string;
  triggerSearch: (q?: string) => Promise<void>;
}

export const SearchContext = createContext<SearchContextType>(
  {} as SearchContextType,
);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [localResults, setLocalResults] = useState<SearchItem[]>([]);
  const [externalResults, setExternalResults] = useState<SearchItem[]>([]);
  const [localSectionOrder, setLocalSectionOrder] = useState<SearchSectionKey[]>(
    DEFAULT_SECTION_ORDER,
  );
  const [externalSectionOrder, setExternalSectionOrder] = useState<
    SearchSectionKey[]
  >(DEFAULT_SECTION_ORDER);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [loadingExternal, setLoadingExternal] = useState(false);
  const [error, setError] = useState("");

  const searchSeq = useRef(0);
  const localAbortRef = useRef<AbortController | null>(null);
  const externalAbortRef = useRef<AbortController | null>(null);

  const runLocal = async (trimmed: string, currentSeq: number) => {
    localAbortRef.current?.abort();
    const controller = new AbortController();
    localAbortRef.current = controller;
    setLoadingLocal(true);
    try {
      const res = await searchLocal(trimmed, controller.signal);
      if (currentSeq === searchSeq.current) {
        setLocalResults(res.local || []);
        setLocalSectionOrder(res.localSectionOrder || DEFAULT_SECTION_ORDER);
        setError("");
      }
    } catch (e: any) {
      if (e?.name === "CanceledError" || e?.name === "AbortError") return;
      if (currentSeq === searchSeq.current) {
        setError(e?.message || "Erro na busca");
        setLocalResults([]);
      }
    } finally {
      if (currentSeq === searchSeq.current) {
        setLoadingLocal(false);
      }
    }
  };

  const runExternal = async (trimmed: string, currentSeq: number) => {
    externalAbortRef.current?.abort();
    const controller = new AbortController();
    externalAbortRef.current = controller;
    setLoadingExternal(true);
    try {
      const res = await searchExternal(trimmed, controller.signal);
      if (currentSeq === searchSeq.current) {
        setExternalResults(res.external || []);
        setExternalSectionOrder(
          res.externalSectionOrder || DEFAULT_SECTION_ORDER,
        );
      }
    } catch (e: any) {
      if (e?.name === "CanceledError" || e?.name === "AbortError") return;
      // Falha externa não bloqueia nem apaga os resultados locais
    } finally {
      if (currentSeq === searchSeq.current) {
        setLoadingExternal(false);
      }
    }
  };

  const triggerSearch = async (term?: string) => {
    const trimmed = (term ?? query).trim();
    if (!trimmed) {
      localAbortRef.current?.abort();
      externalAbortRef.current?.abort();
      setLocalResults([]);
      setExternalResults([]);
      setLocalSectionOrder(DEFAULT_SECTION_ORDER);
      setExternalSectionOrder(DEFAULT_SECTION_ORDER);
      setLoadingLocal(false);
      setLoadingExternal(false);
      setError("");
      return;
    }

    const currentSeq = ++searchSeq.current;
    await Promise.all([
      runLocal(trimmed, currentSeq),
      runExternal(trimmed, currentSeq),
    ]);
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      localAbortRef.current?.abort();
      externalAbortRef.current?.abort();
      setLocalResults([]);
      setExternalResults([]);
      setLocalSectionOrder(DEFAULT_SECTION_ORDER);
      setExternalSectionOrder(DEFAULT_SECTION_ORDER);
      setLoadingLocal(false);
      setLoadingExternal(false);
      setError("");
      return;
    }

    const currentSeq = ++searchSeq.current;
    setLoadingLocal(true);
    setLoadingExternal(true);
    setError("");
    setExternalResults([]);

    const localTimer = window.setTimeout(() => {
      void runLocal(trimmed, currentSeq);
    }, 180);

    const externalTimer = window.setTimeout(() => {
      void runExternal(trimmed, currentSeq);
    }, 450);

    return () => {
      window.clearTimeout(localTimer);
      window.clearTimeout(externalTimer);
      localAbortRef.current?.abort();
      externalAbortRef.current?.abort();
    };
  }, [query]);

  return (
    <SearchContext.Provider
      value={{
        query,
        setQuery,
        localResults,
        externalResults,
        localSectionOrder,
        externalSectionOrder,
        loading: loadingLocal && localResults.length === 0,
        loadingExternal,
        error,
        triggerSearch,
      }}
    >
      {children}
    </SearchContext.Provider>
  );
}
