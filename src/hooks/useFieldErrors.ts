import { useCallback, useEffect, useRef, useState } from 'react';
import type { FocusEvent } from 'react';

interface State<K extends string> {
  edited: ReadonlySet<K>;
  shown: ReadonlySet<K>;
  submitted: boolean;
  server: Partial<Record<K, string>>;
  formError: string | null;
}

const initialState = <K extends string>(): State<K> => ({
  edited: new Set(),
  shown: new Set(),
  submitted: false,
  server: {},
  formError: null,
});

/**
 * When to show field errors. `problems` is computed by the form from its current values on every
 * render, so a shown error follows the value and goes away as soon as it is valid. A problem shows
 * once the field was edited and left, after a Save attempt, or (keys in `immediate`) as typed.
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

  // An immediate warning stays "shown" after the value stops being hopeless.
  const newlyImmediate = immediate.filter((k) => state.edited.has(k) && !state.shown.has(k));
  if (newlyImmediate.length > 0) {
    setState((s) => ({ ...s, shown: new Set([...s.shown, ...newlyImmediate]) }));
  }

  useEffect(() => {
    if (focusRequest === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusRequest]);

  const error = (key: K): string | undefined => {
    const visible = state.submitted || state.shown.has(key);
    return state.server[key] ?? (visible ? (problems[key] ?? undefined) : undefined);
  };

  const onBlur = (key: K) => (e?: FocusEvent<Element>) => {
    // Leaving for Cancel / Save / Close: an error appearing now would move the button from under
    // the pointer and lose the click. Save shows every problem anyway.
    if (e?.relatedTarget?.closest('[data-form-actions], [data-modal-close]')) return;
    setState((s) => (s.edited.has(key) ? { ...s, shown: new Set([...s.shown, key]) } : s));
  };

  /** Call on every edit. `linked` fields also drop their backend error. */
  const changed = (key?: K, ...linked: K[]) => {
    setState((s) => {
      const server = { ...s.server };
      for (const k of key ? [key, ...linked] : linked) delete server[k];
      return { ...s, edited: key ? new Set([...s.edited, key]) : s.edited, server, formError: null };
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
    // Unreadable number text reaches the form as "", so no problem above can see it.
    const inputs = Array.from(formRef.current?.querySelectorAll('input') ?? []);
    const unreadable = inputs.filter((el) => el.validity?.badInput && !el.hasAttribute('data-reformats'));
    unreadable.forEach((el) => el.dispatchEvent(new Event('invalid', { cancelable: true })));
    const ok = unreadable.length === 0 && !Object.values(problems).some(Boolean);
    setState((s) => ({ ...s, submitted: true, server: {}, formError: null }));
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
