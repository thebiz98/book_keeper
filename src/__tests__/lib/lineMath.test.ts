import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOTAL_RE, lineTotal, parseAmount, rateFromTotal } from '../../lib/lineMath';

// DD-82: a typed total (2 decimals) sent as rate = total ÷ qty comes back as round2(qty × rate) = total.
// The Rust test `line_total_roundtrip_test.rs` checks the same vectors through the save path.
describe('lineMath (FR-47, DD-82)', () => {
  it('a typed total survives the roundtrip for every shared vector', () => {
    const file = resolve(__dirname, '../../../src-tauri/tests/fixtures/line_total_vectors.json');
    const vectors = JSON.parse(readFileSync(file, 'utf-8')) as [number, number][];
    expect(vectors.length).toBeGreaterThan(10);
    for (const [qty, total] of vectors) {
      expect(lineTotal(qty, rateFromTotal(qty, total)), `${qty} × (${total} ÷ ${qty})`).toBe(total);
    }
  });

  it('lineTotal rounds half a paisa away from zero', () => {
    expect(lineTotal(10, 102.3)).toBe(1023);
    expect(lineTotal(3, 0.335)).toBe(1.01);
  });

  it('TOTAL_RE accepts up to 2 decimals and nothing else', () => {
    for (const ok of ['', '.', '290', '290.', '290.5', '290.55', '.5']) expect(TOTAL_RE.test(ok), ok).toBe(true);
    for (const bad of ['290.555', '-1', '1e3', '1,000', ' 1', 'abc']) expect(TOTAL_RE.test(bad), bad).toBe(false);
  });

  it('parseAmount: blank and a lone point are not numbers', () => {
    expect(parseAmount('')).toBeNaN();
    expect(parseAmount('.')).toBeNaN();
    expect(parseAmount(' 12.5 ')).toBe(12.5);
  });
});
