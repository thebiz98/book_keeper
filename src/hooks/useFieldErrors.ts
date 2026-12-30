import { useCallback, useEffect, useRef, useState } from 'react';
import type { FocusEvent } from 'react';

interface State<K extends string> {
  edited: ReadonlySet<K>;
  shown: ReadonlySet<K>;
  server: Partial<Record<K, string>>;
  formError: string | null;
}

const initialState = <K extends string>(): State<K> => ({
  edited: new Set(),
  shown: new Set(),
  server: {},
  formError: null,
});

/**
 * When to show field errors. `problems` is computed by the form from its current values on every
 * render. A problem shows once the field was edited and left, or after a Save attempt; typing in the
 * field hides it until then. Keys in `immediate` (typing more cannot fix them) show as typed.
 *
 * Attach `formRef` to the element around the fields: a refused `submit` focuses the first
 * `aria-invalid` one inside it. DOM order is form order, so no per-field refs are needed, and it
 * works the same inside a Modal or Drawer.
 */
export function useFieldErrors<K extends string>(
  problems: Partial<Record<K, string | null>>,
  { immediate = [] }: { immediate?: readonly K[] } = {}
) {
  const [state, setState] = useState<State<K>>(initialState<K>);
  const [focusRequest, setFocusRequest] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusRequest === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusRequest]);

  const error = (key: K): string | undefined => {
    const visible = state.shown.has(key) || (state.edited.has(key) && immediate.includes(key));
    return state.server[key] ?? (visible ? (problems[key] ?? undefined) : undefined);
  };

  const onBlur = (key: K) => (e?: FocusEvent<Element>) => {
    // Leaving for Cancel / Save / Close: an error appearing now would move the button from under
    // the pointer and lose the click. Save shows every problem anyway.
    if (e?.relatedTarget?.closest('[data-form-actions], [data-modal-close]')) return;
    setState((s) => (s.edited.has(key) ? { ...s, shown: new Set([...s.shown, key]) } : s));
  };

  /** Call on every edit: hides the field's problem. `linked` fields also drop their backend error. */
  const changed = (key?: K, ...linked: K[]) => {
    setState((s) => {
      const server = { ...s.server };
      for (const k of key ? [key, ...linked] : linked) delete server[k];
      if (!key) return { ...s, server, formError: null };
      const shown = new Set(s.shown);
      shown.delete(key);
      return { edited: new Set([...s.edited, key]), shown, server, formError: null };
    });
  };

  const setServerError = useCallback((key: K, message: string) => {
    setState((s) => ({ ...s, server: { ...s.server, [key]: message } }));
  }, []);

  const setFormError = useCallback((message: string | null) => {
    setState((s) => ({ ...s, formError: message }));
  }, []);

  /** True when there is nothing to fix; otherwise shows every problem and focuses the first. */
  const submit = (): boolean => {
    const invalid = (Object.keys(problems) as K[]).filter((k) => problems[k]);
    const ok = invalid.length === 0;
    setState((s) => ({ ...s, shown: new Set([...s.shown, ...invalid]), server: {}, formError: null }));
    if (!ok) setFocusRequest((n) => n + 1);
    return ok;
  };

  /** For when a form opens or switches record. */
  const reset = useCallback(() => {
    setState(initialState<K>());
    setFocusRequest(0);
  }, []);

  return { error, onBlur, changed, setServerError, formError: state.formError, setFormError, submit, reset, formRef };
}
