import { useEffect, useState } from 'react';

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Simple list state: page, search, filters. */
export function useListState(initial: Record<string, string> = {}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filters, setFiltersState] = useState<Record<string, string>>(initial);
  const debounced = useDebounced(search);
  useEffect(() => setPage(1), [debounced]);
  const setFilter = (k: string, v: string) => {
    setFiltersState((f) => ({ ...f, [k]: v }));
    setPage(1);
  };
  return { page, setPage, search, setSearch, debouncedSearch: debounced, filters, setFilter };
}
