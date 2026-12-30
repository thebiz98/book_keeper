import { describe, it, expect } from 'vitest';
import { cleanNumberText, parseNumberText } from '@/lib/numberText';

describe('cleanNumberText', () => {
  it('keeps digits with at most one decimal point', () => {
    for (const ok of ['', '5', '0.5', '.5', '12.', '.']) expect(cleanNumberText(ok, false), ok).toBe(ok);
    for (const bad of ['5e', '5e3', '5-3', '1.2.3', '+5', 'abc', '-']) expect(cleanNumberText(bad, false), bad).toBeNull();
  });

  it('allows a leading "-" only when asked', () => {
    expect(cleanNumberText('-', true)).toBe('-');
    expect(cleanNumberText('-5.5', true)).toBe('-5.5');
    expect(cleanNumberText('5-3', true)).toBeNull();
    expect(cleanNumberText('-5', false)).toBeNull();
  });

  it('drops spaces, commas and the rupee sign from a paste', () => {
    expect(cleanNumberText('₹1,200', false)).toBe('1200');
    expect(cleanNumberText(' ₹ 1,20,000.50 ', false)).toBe('120000.50');
  });

  it('lets a box that already breaks the rule be edited down, never added to', () => {
    expect(cleanNumberText('1e-', false, '1e-7')).toBe('1e-');
    expect(cleanNumberText('1e+2', false, '1e+21')).toBe('1e+2');
    expect(cleanNumberText('1e-75', false, '1e-7')).toBeNull();
    expect(cleanNumberText('5', false, '1e-7')).toBe('5');
    expect(cleanNumberText('1e', false, '15')).toBeNull();
  });

  it('parseNumberText: nothing readable is null', () => {
    for (const none of ['', '.', '-', '  ']) expect(parseNumberText(none), none).toBeNull();
    expect(parseNumberText('0.5')).toBe(0.5);
    expect(parseNumberText('12.')).toBe(12);
    expect(parseNumberText('0')).toBe(0);
  });
});
