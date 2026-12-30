import React from 'react';
import { cleanNumberText, parseNumberText } from '@/lib/numberText';

export interface NumberBoxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number | null;
  onChange: (value: number | null) => void;
  /** Show 0 as an empty box (a figure not typed yet). */
  blankZero?: boolean;
  allowNegative?: boolean;
}

/** An unstyled box for a value kept as a number. It holds the typed text, so `0.` and `12.` survive. */
export const NumberBox = React.forwardRef<HTMLInputElement, NumberBoxProps>(
  ({ value, onChange, blankZero = false, allowNegative = false, ...props }, ref) => {
    const toText = (v: number | null) => (v === null || (blankZero && v === 0) ? '' : String(v));
    const [text, setText] = React.useState(() => toText(value));

    // Re-sync only when the value differs from what the typed text means.
    React.useEffect(() => {
      setText((prev) => ((parseNumberText(prev) ?? (blankZero ? 0 : null)) === value ? prev : toText(value)));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    return (
      <input
        {...props}
        ref={ref}
        type="text"
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          const next = cleanNumberText(e.target.value, allowNegative, text);
          if (next === null) return;
          setText(next);
          onChange(parseNumberText(next));
        }}
      />
    );
  }
);

NumberBox.displayName = 'NumberBox';
export default NumberBox;
