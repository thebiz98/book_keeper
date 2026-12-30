import { describe, it, expect } from 'vitest';
import { phoneCannotRecover, phoneProblem, taxIdProblem } from '@/lib/contactRules';

// Same examples as src-tauri/src/core/contact_rules.rs; change both together.
const VALID_PHONES = [
  '',
  '  ',
  '9876543210',
  '6000000000',
  ' 9876543210 ',
  '98765 43210',
  '98765-43210',
  '+91 98765 43210',
  '+919876543210',
  '+91-11-99887766',
  '011-99887766',
  '01199887766',
];

const BAD_CHAR_PHONES = [
  '98765@43210',
  '98765abcde',
  '9876543210+',
  '++919876543210',
  '(011) 99887766',
  '98765\t43210',
  '\u096F\u096E\u096D\u096C\u096B\u096A\u0969\u0968\u0967\u0966',
  '\uFF19876543210',
  '987654321\u20B9',
];

const INVALID_PHONES = [
  '98765',
  '5876543210',
  '98765432101',
  '12345678901',
  '+92 9876543210',
  '+91 98765',
  '+91 0987654321',
  '+91 98765 432100',
  '+',
  '00123456789',
  '919876543210',
  '-',
  '- -',
];

const VALID_TAX_IDS = [
  '',
  '  ',
  '07ABCDE1234F1Z5',
  '07abcde1234f1z5',
  ' 29AAAAA0000A1ZX ',
  'ABCDE1234F',
  'abcde1234f',
];

const INVALID_TAX_IDS = [
  '-',
  'ABCDE1234',
  'ABCDE12345',
  'ABCD11234F',
  '07ABCDE1234F1Z',
  '07ABCDE1234F1Z55',
  'AAABCDE1234F1Z5',
  '07ABCDE1234F1Z-',
  'ABCDE 1234F',
  'ABCDE1234\u00C9',
  '07ABCDE1234F1Z\u096B',
];

const CHARS = 'Phone can only have digits, spaces, hyphens and a leading +91';
const FORM = 'Enter a 10-digit mobile number, or a landline with its STD code';

describe('contactRules', () => {
  it('accepts valid phones', () => {
    for (const p of VALID_PHONES) expect(phoneProblem(p), p).toBeNull();
  });

  it('rejects bad characters and bad shapes with their messages', () => {
    for (const p of BAD_CHAR_PHONES) expect(phoneProblem(p), p).toBe(CHARS);
    for (const p of INVALID_PHONES) expect(phoneProblem(p), p).toBe(FORM);
  });

  it('never calls a prefix of a valid phone hopeless', () => {
    for (const p of VALID_PHONES) {
      for (let i = 0; i <= p.length; i++) expect(phoneCannotRecover(p.slice(0, i)), p.slice(0, i)).toBe(false);
    }
    for (const p of ['+', '+9']) expect(phoneCannotRecover(p)).toBe(false);
  });

  it('calls a phone hopeless when more typing cannot fix it', () => {
    for (const p of BAD_CHAR_PHONES) expect(phoneCannotRecover(p), p).toBe(true);
    for (const p of ['5', '00', '98765432101', '012345678901', '+92', '+910', '919876543210']) {
      expect(phoneCannotRecover(p), p).toBe(true);
    }
  });

  it('checks tax IDs', () => {
    for (const t of VALID_TAX_IDS) expect(taxIdProblem(t), t).toBeNull();
    for (const t of INVALID_TAX_IDS) {
      expect(taxIdProblem(t), t).toBe('Enter a 15-character GSTIN or a 10-character PAN');
    }
  });

  it('does not check a value unchanged from the loaded one', () => {
    expect(phoneProblem(' 12345 ', '12345')).toBeNull();
    expect(phoneProblem('123456', '12345')).toBe(FORM);
    expect(taxIdProblem('old-id', 'old-id ')).toBeNull();
  });
});
