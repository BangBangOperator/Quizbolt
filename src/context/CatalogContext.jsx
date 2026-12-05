import { createContext, useContext, useMemo } from "react";
import { getCategories } from "@/api";
import { useAsync } from "@/hooks/useAsync";

const CatalogContext = createContext(null);

// The category list is loaded once for the whole app. { categories, loading, error, reload }
export function useCatalog() {
  const ctx = useContext(CatalogContext);
  if (!ctx) throw new Error("useCatalog must be used inside <CatalogProvider>");
  return ctx;
}

export function CatalogProvider({ children }) {
  const { data, error, loading, reload } = useAsync(getCategories, []);
  const value = useMemo(
    () => ({ categories: data ?? [], loaded: data !== null, loading: loading && data === null, error: data === null ? error : null, reload }),
    [data, error, loading, reload],
  );
  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}
