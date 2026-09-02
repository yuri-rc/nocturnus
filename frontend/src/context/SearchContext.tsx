import React, {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useRef,
} from "react";
import { getSearch, SearchItem } from "../api/client";

interface SearchContextType {
  query: string;
  setQuery: (q: string) => void;
  externalEnabled: boolean;
  setExternalEnabled: (enabled: boolean | ((prev: boolean) => boolean)) => void;
  localResults: SearchItem[];
  externalResults: SearchItem[];
  loading: boolean;
  error: string;
  triggerSearch: (q?: string) => Promise<void>;
}

export const SearchContext = createContext<SearchContextType>(
  {} as SearchContextType,
);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [externalEnabled, setExternalEnabled] = useState(false);
  const [localResults, setLocalResults] = useState<SearchItem[]>([]);
  const [externalResults, setExternalResults] = useState<SearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const searchSeq = useRef(0);

  const triggerSearch = async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) {
      setLocalResults([]);
      setExternalResults([]);
      setLoading(false);
      setError("");
      return;
    }

    const currentSeq = ++searchSeq.current;
    setLoading(true);
    setError("");

    try {
      const res = await getSearch(trimmed);
      if (currentSeq === searchSeq.current) {
        setLocalResults(res.local || []);
        setExternalResults(res.external || []);
      }
    } catch (e: any) {
      if (currentSeq === searchSeq.current) {
        setError(e?.message || "Erro na busca");
        setLocalResults([]);
        setExternalResults([]);
      }
    } finally {
      if (currentSeq === searchSeq.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setLocalResults([]);
      setExternalResults([]);
      setLoading(false);
      setError("");
      return;
    }

    setLoading(true);
    setLocalResults([]);
    setExternalResults([]);

    const timer = setTimeout(() => {
      triggerSearch(query);
    }, 400);

    return () => clearTimeout(timer);
  }, [query]);

  return (
    <SearchContext.Provider
      value={{
        query,
        setQuery,
        externalEnabled,
        setExternalEnabled,
        localResults,
        externalResults,
        loading,
        error,
        triggerSearch: (q) => triggerSearch(q !== undefined ? q : query),
      }}
    >
      {children}
    </SearchContext.Provider>
  );
}
