import React, { useState } from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '../testUtils';
import { useFieldErrors } from '@/hooks/useFieldErrors';
import { TextInput } from '@/components/ui/TextInput';
import { click, setInput } from '../pages/helpers';
import { focus, blurTo } from './fieldEvents';

type Key = 'a' | 'b';
let ok: boolean | null = null;

const Form: React.FC = () => {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const fields = useFieldErrors<Key>(
    { a: a.length >= 3 ? null : 'A is short', b: b ? null : 'B is required' },
    { immediate: a.includes('!') ? ['a'] : [] }
  );
  const input = (key: Key, value: string, set: (v: string) => void) => (
    <TextInput
      id={key}
      value={value}
      onChange={(e) => {
        fields.changed(key);
        set(e.target.value);
      }}
      onBlur={fields.onBlur(key)}
      error={fields.error(key)}
    />
  );
  return (
    <div ref={fields.formRef}>
      {input('a', a, setA)}
      {input('b', b, setB)}
      {fields.formError && <p id="form-error">{fields.formError}</p>}
      <div data-form-actions>
        <button id="cancel">Cancel</button>
        <button id="save" onClick={() => (ok = fields.submit())}>Save</button>
      </div>
      <button id="server" onClick={() => fields.setServerError('a', 'Taken')}>server</button>
      <button id="form" onClick={() => fields.setFormError('Failed')}>form</button>
      <button id="reset" onClick={fields.reset}>reset</button>
    </div>
  );
};

const el = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
const errorOf = (id: string) => document.getElementById(`${id}-error`)?.textContent ?? null;

describe('useFieldErrors', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    ok = null;
    render(<Form />);
  });

  it('does not show an unedited field on blur', () => {
    focus(el('a'));
    blurTo(el('b'));
    expect(errorOf('a')).toBeNull();
  });

  it('shows after edit and blur, hides while typing, and shows again on leaving', () => {
    focus(el('a'));
    setInput(el('a'), 'x');
    expect(errorOf('a')).toBeNull();
    blurTo(el('b'));
    expect(errorOf('a')).toBe('A is short');
    setInput(el('a'), 'xyz');
    expect(errorOf('a')).toBeNull();
    expect(el('a').getAttribute('aria-invalid')).toBeNull();
    blurTo(el('b'));
    expect(errorOf('a')).toBeNull();
    focus(el('a'));
    setInput(el('a'), 'xy');
    expect(errorOf('a')).toBeNull();
    blurTo(el('b'));
    expect(errorOf('a')).toBe('A is short');
    setInput(el('a'), 'x');
    expect(errorOf('a')).toBeNull();
  });

  it('stays quiet when focus leaves for the form buttons', () => {
    focus(el('a'));
    setInput(el('a'), 'x');
    blurTo(el('cancel'));
    expect(errorOf('a')).toBeNull();
  });

  it('shows an immediate problem while typing, and hides it once typing can fix it', () => {
    setInput(el('a'), '!');
    expect(errorOf('a')).toBe('A is short');
    setInput(el('a'), 'x');
    expect(errorOf('a')).toBeNull();
  });

  it('after a refused Save, typing hides only that field, until the next Save', () => {
    click(el('save'));
    expect(errorOf('a')).toBe('A is short');
    setInput(el('a'), 'x');
    expect(errorOf('a')).toBeNull();
    expect(errorOf('b')).toBe('B is required');
    click(el('save'));
    expect(errorOf('a')).toBe('A is short');
  });

  it('submit shows everything and focuses the first problem', () => {
    setInput(el('a'), 'xyz');
    click(el('save'));
    expect(ok).toBe(false);
    expect(errorOf('b')).toBe('B is required');
    expect(document.activeElement).toBe(el('b'));
    setInput(el('b'), '1');
    click(el('save'));
    expect(ok).toBe(true);
  });

  it('a backend error and the form message clear on edit; reset clears all', () => {
    click(el('server'));
    click(el('form'));
    expect(errorOf('a')).toBe('Taken');
    setInput(el('b'), '1');
    expect(errorOf('a')).toBe('Taken');
    expect(document.getElementById('form-error')).toBeNull();
    setInput(el('a'), 'xyz');
    expect(errorOf('a')).toBeNull();
    setInput(el('a'), '');
    click(el('save'));
    expect(errorOf('a')).toBe('A is short');
    click(el('reset'));
    expect(errorOf('a')).toBeNull();
  });
});
