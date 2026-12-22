import { useEffect, useState } from "react";
import { useApp } from "./app.tsx";

/** Runs `fn` whenever the library changes (or deps change); returns the latest result. */
export function useLibraryQuery<T>(fn: () => Promise<T>, deps: unknown[], initial: T): T {
  const { version } = useApp();
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    let alive = true;
    fn()
      .then((v) => alive && setValue(v))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [version, ...deps]);
  return value;
}
