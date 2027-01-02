import { useCallback, useEffect, useRef, useState } from "react";

/** Loads data for a screen: the last good value stays on screen while it reloads. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const run = useRef(0);
  const reload = useCallback(async (visible = false) => {
    const mine = ++run.current;
    if (visible) setRefreshing(true);
    try {
      const value = await load();
      if (mine !== run.current) return;
      setData(value);
      setFailed(false);
    } catch {
      if (mine === run.current) setFailed(true);
    } finally {
      if (mine === run.current) setRefreshing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, failed: failed && data === undefined, refreshing, reload, setData };
}
