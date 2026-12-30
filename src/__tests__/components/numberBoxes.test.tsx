import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, useState } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '../testUtils';
import { TextInput } from '@/components/ui/TextInput';
import { NumericInput } from '@/components/ui/NumericInput';
import { NumberBox } from '@/components/ui/NumberBox';
import { setInput } from '../pages/helpers';
import { typeKeys } from './typeKeys';

beforeEach(() => {
  document.body.innerHTML = '';
});

const box = () => document.querySelector('input') as HTMLInputElement;

describe('TextInput type="number"', () => {
  function mount(initial = '') {
    const onValue = vi.fn();
    const Host = () => {
      const [v, setV] = useState(initial);
      return (
        <TextInput
          type="number"
          min={0}
          step="any"
          value={v}
          onChange={(e) => {
            onValue(e.target.value);
            setV(e.target.value);
          }}
        />
      );
    };
    render(<Host />);
    return onValue;
  }

  it('is a text box with a decimal keypad and no min or step', () => {
    mount();
    expect(box().type).toBe('text');
    expect(box().inputMode).toBe('decimal');
    expect(box().hasAttribute('min')).toBe(false);
    expect(box().hasAttribute('step')).toBe(false);
  });

  it('"5e" stays "5"', () => {
    const onValue = mount();
    typeKeys(box(), '5e');
    expect(box().value).toBe('5');
    expect(onValue.mock.calls).toEqual([['5']]);
  });

  it('cleans a pasted amount before the caller reads it', () => {
    const onValue = mount();
    setInput(box(), '₹1,200');
    expect(box().value).toBe('1200');
    expect(onValue).toHaveBeenLastCalledWith('1200');
  });

  it('a stored value in exponent form can still be deleted', () => {
    mount(String(1e-7));
    for (const next of ['1e-', '1e', '1', '']) {
      setInput(box(), next);
      expect(box().value).toBe(next);
    }
  });
});

describe('NumericInput', () => {
  function mount(initial = 0) {
    const onValue = vi.fn();
    const Host = () => {
      const [v, setV] = useState(initial);
      return (
        <NumericInput
          value={v}
          min={0}
          onChange={(n) => {
            onValue(n);
            setV(n);
          }}
        />
      );
    };
    render(<Host />);
    setInput(box(), '');
    return onValue;
  }

  it('"5e" leaves 5 and sends 5; "-" cannot be typed', () => {
    const onValue = mount();
    typeKeys(box(), '-5e');
    expect(box().value).toBe('5');
    expect(onValue).toHaveBeenLastCalledWith(5);
  });

  it.each(['0.5', '.5'])('"%s" can be typed key by key over an old value', (text) => {
    const onValue = mount(7);
    typeKeys(box(), text);
    expect(box().value).toBe(text);
    expect(onValue).toHaveBeenLastCalledWith(0.5);
  });
});

describe('NumberBox', () => {
  function mount(initial: number | null, blankZero = false) {
    const onValue = vi.fn();
    let set: (v: number | null) => void = () => {};
    const Host = () => {
      const [v, setV] = useState(initial);
      set = setV;
      return (
        <NumberBox
          value={v}
          blankZero={blankZero}
          onChange={(n) => {
            onValue(n);
            setV(blankZero ? (n ?? 0) : n);
          }}
        />
      );
    };
    render(<Host />);
    return { onValue, set: (v: number | null) => act(() => set(v)) };
  }

  it.each(['0.5', '12.', '1.50'])('"%s" survives key by key typing', (text) => {
    const { onValue } = mount(null);
    typeKeys(box(), text);
    expect(box().value).toBe(text);
    expect(onValue).toHaveBeenLastCalledWith(Number(text));
  });

  it('blankZero starts blank and still takes "0" then ".5"', () => {
    const { onValue } = mount(0, true);
    expect(box().value).toBe('');
    typeKeys(box(), '0.5');
    expect(box().value).toBe('0.5');
    expect(onValue).toHaveBeenLastCalledWith(0.5);
  });

  it('reports null for "." and follows a value set from outside', () => {
    const { onValue, set } = mount(3);
    setInput(box(), '.');
    expect(onValue).toHaveBeenLastCalledWith(null);
    expect(box().value).toBe('.');
    set(8);
    expect(box().value).toBe('8');
  });
});

describe('guard', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.name === '__tests__') return [];
      const p = join(dir, e.name);
      return e.isDirectory() ? files(p) : /\.tsx?$/.test(e.name) ? [p] : [];
    });
  // Each `<input ...` up to its closing "/>", across lines.
  const rawNumberInput = (source: string) =>
    source
      .split(/<input\b/)
      .slice(1)
      .some((rest) => /\btype\s*=\s*\{?\s*["'`]number/.test(rest.split('/>')[0]));

  it('the check finds a number input over several lines', () => {
    expect(rawNumberInput('<input\n  onChange={(e) => x(e)}\n  type="number"\n/>')).toBe(true);
    expect(rawNumberInput('<input type="text" />\n<TextInput type="number" />')).toBe(false);
  });

  it('no file renders a raw number input', () => {
    const all = files(join(process.cwd(), 'src'));
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter((f) => rawNumberInput(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
