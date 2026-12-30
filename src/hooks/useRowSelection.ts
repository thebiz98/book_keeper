/**
 * Row selection for "select, then act" lists. Rows are kept by id (id -> row), so a selection
 * survives paging, search and filter changes even when a row is no longer on screen.
 */
import { useCallback, useMemo, useRef, useState } from 'react';

export interface RowSelection<T> {
  /** Select mode is on. */
  active: boolean;
  start: () => void;
  /** Leaves select mode and drops the selection. */
  stop: () => void;
  toggle: (row: T) => void;
  add: (rows: T[]) => void;
  remove: (ids: number[]) => void;
  clear: () => void;
  /** Swaps in newer data for rows that are already selected (after a refetch). */
  update: (rows: T[]) => void;
  isSelected: (id: number) => boolean;
  count: number;
  /** In the order they were selected. */
  rows: T[];
}

export function useRowSelection<T>(
  getId: (row: T) => number,
  options: { initialActive?: boolean } = {},
): RowSelection<T> {
  const [active, setActive] = useState(options.initialActive ?? false);
  const [selected, setSelected] = useState<Map<number, T>>(() => new Map());
  const getIdRef = useRef(getId);
  getIdRef.current = getId;

  const start = useCallback(() => setActive(true), []);
  const clear = useCallback(() => setSelected(new Map()), []);
  const stop = useCallback(() => {
    setActive(false);
    setSelected(new Map());
  }, []);
  const toggle = useCallback((row: T) => {
    const id = getIdRef.current(row);
    setSelected((prev) => {
      const next = new Map(prev);
      if (!next.delete(id)) next.set(id, row);
      return next;
    });
  }, []);
  const add = useCallback((rows: T[]) => {
    setSelected((prev) => {
      const next = new Map(prev);
      for (const row of rows) next.set(getIdRef.current(row), row);
      return next;
    });
  }, []);
  const remove = useCallback((ids: number[]) => {
    setSelected((prev) => {
      const next = new Map(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);
  const update = useCallback((rows: T[]) => {
    setSelected((prev) => {
      let next: Map<number, T> | null = null;
      for (const row of rows) {
        const id = getIdRef.current(row);
        if (prev.has(id) && prev.get(id) !== row) (next ??= new Map(prev)).set(id, row);
      }
      return next ?? prev;
    });
  }, []);
  const isSelected = useCallback((id: number) => selected.has(id), [selected]);
  const rows = useMemo(() => Array.from(selected.values()), [selected]);

  return { active, start, stop, toggle, add, remove, clear, update, isSelected, count: selected.size, rows };
}
