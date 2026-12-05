import { useEffect, useState } from "react";

// useState that is saved to localStorage. Storage can throw (private mode, quota), so every access is guarded.
// `read(raw)` turns the stored string into a value (return `undefined` to fall back to `initial`);
// `write(value)` turns the value into a string. Defaults store JSON.
export function usePersistentState(key, initial, { read = JSON.parse, write = JSON.stringify } = {}) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const parsed = read(raw);
        if (parsed !== undefined) return parsed;
      }
    } catch {
      /* unreadable or corrupt: use the default */
    }
    return typeof initial === "function" ? initial() : initial;
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, write(value));
    } catch {
      /* storage full or blocked: the app keeps working, it just won't remember */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value]);

  return [value, setValue];
}
