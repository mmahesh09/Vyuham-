"use client";

import { useCallback, useRef, useState } from "react";

const LIMIT = 100;

/**
 * Undo/redo for an editor value. `set(v, true)` records a step (a drop, a connect, a field edit);
 * `set(v, false)` changes the value without one (a drag in progress, which records once on release).
 */
export function useHistory<T>(initial: T) {
  const [present, setPresent] = useState<T>(initial);
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const settled = useRef<T>(initial); // the last recorded value: what an unrecorded change returns to on undo
  const [, bump] = useState(0);

  const set = useCallback((next: T, record = true) => {
    setPresent(next);
    if (!record) return;
    past.current = [...past.current, settled.current].slice(-LIMIT);
    future.current = [];
    settled.current = next;
    bump((n) => n + 1);
  }, []);

  const reset = useCallback((value: T) => {
    past.current = [];
    future.current = [];
    settled.current = value;
    setPresent(value);
    bump((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const prev = past.current.at(-1);
    if (prev === undefined) return;
    past.current = past.current.slice(0, -1);
    future.current = [settled.current, ...future.current];
    settled.current = prev;
    setPresent(prev);
    bump((n) => n + 1);
  }, []);

  const redo = useCallback(() => {
    const next = future.current[0];
    if (next === undefined) return;
    future.current = future.current.slice(1);
    past.current = [...past.current, settled.current];
    settled.current = next;
    setPresent(next);
    bump((n) => n + 1);
  }, []);

  return { value: present, set, reset, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0 };
}
