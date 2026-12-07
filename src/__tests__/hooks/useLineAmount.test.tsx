import { describe, expect, it } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useLineAmount, type LineAmount } from '@/hooks/useLineAmount';

/** Renders the hook with a qty the test can change, like an entry row does. */
function setup(initialQty = 1) {
  const ref: { a: LineAmount | null; setQty: (q: number) => void } = { a: null, setQty: () => {} };
  function Probe() {
    const [qty, setQty] = useState(initialQty);
    ref.a = useLineAmount(qty, { price: 'price msg' });
    ref.setQty = setQty;
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  const a = () => ref.a as LineAmount;
  const run = (f: () => void) => act(f);
  /** What an entry row does on a qty change: freeze first, then the new qty. */
  const changeQty = (q: number) =>
    run(() => {
      a().freeze();
      ref.setQty(q);
    });
  return { a, run, changeQty };
}

describe('useLineAmount (FR-47, DD-82)', () => {
  it('price mode: the total follows qty × price', () => {
    const { a, run, changeQty } = setup(1);
    expect(a().totalText).toBe('');
    run(() => a().editPrice('102.3'));
    expect(a().totalText).toBe('102.30');
    changeQty(10);
    expect(a().totalText).toBe('1023.00');
    expect(a().fromTotal).toBe(false);
    expect(a().resolve()).toEqual({ ok: true, rate: 102.3 });
  });

  it('a typed total sets the price (2dp shown) and resolves at full precision', () => {
    const { a, run } = setup(3);
    run(() => a().editPrice('100'));
    run(() => a().editTotal('1000'));
    expect(a().priceText).toBe('333.33');
    expect(a().totalText).toBe('1000');
    expect(a().fromTotal).toBe(true);
    expect(a().resolve()).toEqual({ ok: true, rate: 1000 / 3 });
  });

  it('a qty change after a typed total keeps the derived rate (computed with the old qty)', () => {
    const { a, run, changeQty } = setup(3);
    run(() => a().editTotal('1000'));
    changeQty(6);
    expect(a().fromTotal).toBe(false);
    expect(a().priceText).toBe('333.33');
    expect(a().totalText).toBe('2000.00');
    expect(a().resolve()).toEqual({ ok: true, rate: 1000 / 3 });
  });

  it('a typed total is kept while qty is not usable yet', () => {
    const { a, run, changeQty } = setup(NaN);
    run(() => a().editTotal('50'));
    changeQty(4);
    expect(a().fromTotal).toBe(true);
    expect(a().priceText).toBe('12.50');
    expect(a().resolve()).toEqual({ ok: true, rate: 12.5 });
  });

  it('editing the price leaves total mode', () => {
    const { a, run } = setup(3);
    run(() => a().editTotal('290'));
    run(() => a().editPrice('90'));
    expect(a().fromTotal).toBe(false);
    expect(a().totalText).toBe('270.00');
    expect(a().resolve()).toEqual({ ok: true, rate: 90 });
  });

  it('a cleared total counts as untouched; more than 2 decimals is ignored', () => {
    const { a, run } = setup(2);
    run(() => a().editPrice('10'));
    run(() => a().editTotal(''));
    expect(a().totalText).toBe('');
    expect(a().resolve()).toEqual({ ok: true, rate: 10 });
    let accepted = true;
    run(() => {
      accepted = a().editTotal('1.234');
    });
    expect(accepted).toBe(false);
    expect(a().totalText).toBe('');
  });

  it('setPrice and reset leave total mode', () => {
    const { a, run } = setup(2);
    run(() => a().editTotal('30'));
    run(() => a().setPrice(12));
    expect(a().priceText).toBe('12');
    expect(a().totalText).toBe('24.00');
    run(() => a().editTotal('30'));
    run(() => a().reset());
    expect(a().priceText).toBe('');
    expect(a().fromTotal).toBe(false);
  });

  it('reports the field to fix', () => {
    const { a, run, changeQty } = setup(0);
    run(() => a().editPrice('5'));
    expect(a().resolve()).toMatchObject({ ok: false, field: 'qty' });
    changeQty(2);
    run(() => a().editPrice(''));
    expect(a().resolve()).toEqual({ ok: false, field: 'price', message: 'price msg' });
    run(() => a().editPrice('-1'));
    expect(a().resolve()).toMatchObject({ ok: false, field: 'price' });
    run(() => a().editTotal('.'));
    expect(a().resolve()).toEqual({ ok: false, field: 'total', message: 'Enter a valid total' });
  });
});
