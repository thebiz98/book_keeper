import React from 'react';
import { TextInput, TextInputProps } from './TextInput';
import { cn } from '@/lib/utils';

export interface NumericInputProps
  extends Omit<TextInputProps, 'onChange' | 'value'> {
  value: number;
  onChange: (val: number) => void;
  /**
   * For boxes where blank must not mean 0. A blank or lone "." calls onBlank(true) instead of
   * onChange, and the box stays blank on leaving, with "Enter a number" under it. A number calls onBlank(false), then onChange.
   */
  onBlank?: (blank: boolean) => void;
  allowDecimals?: boolean;
  min?: number;
  max?: number;
  precision?: number;
}

export const NumericInput = React.forwardRef<HTMLInputElement, NumericInputProps>(
  (
    {
      value,
      onChange,
      onBlank,
      allowDecimals = true,
      min,
      max,
      precision = 2,
      autoSelectOnFocus = true,
      className,
      onBlur,
      ...props
    },
    ref
  ) => {
    const [displayVal, setDisplayVal] = React.useState<string>(
      value !== undefined && value !== null ? String(value) : ''
    );

    /** A blank box was left (onBlank only). Not shown while typing, as in useFieldErrors. */
    const [leftBlank, setLeftBlank] = React.useState(false);

    // Re-sync from the prop only when it differs from what the user typed, so
    // "1.50" is not rewritten to "1.5" mid-typing.
    React.useEffect(() => {
      setDisplayVal((prev) => {
        const typed = allowDecimals ? parseFloat(prev) : parseInt(prev, 10);
        // "." on the way to ".5" counts as empty.
        if (value === typed || ((prev === '' || prev === '.') && !value)) return prev;
        return value !== undefined && value !== null ? String(value) : '';
      });
    }, [value, allowDecimals]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      setDisplayVal(raw);
      setLeftBlank(false);

      if (raw === '' || raw === '.' || raw === '-') {
        if (onBlank) onBlank(true);
        else onChange(0);
        return;
      }

      let parsed = allowDecimals ? parseFloat(raw) : parseInt(raw, 10);
      if (isNaN(parsed)) {
        return;
      }

      if (min !== undefined && parsed < min) {
        parsed = min;
      }
      if (max !== undefined && parsed > max) {
        parsed = max;
      }

      onBlank?.(false);
      onChange(parsed);
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      let parsed = allowDecimals ? parseFloat(displayVal) : parseInt(displayVal, 10);
      if (isNaN(parsed) && onBlank) {
        setDisplayVal('');
        if (!e.relatedTarget?.closest('[data-form-actions], [data-modal-close]')) setLeftBlank(true);
        onBlank(true);
        onBlur?.(e);
        return;
      }
      if (isNaN(parsed)) {
        parsed = min !== undefined ? min : 0;
      } else {
        if (min !== undefined && parsed < min) parsed = min;
        if (max !== undefined && parsed > max) parsed = max;
      }
      if (allowDecimals && precision !== undefined && !isNaN(parsed)) {
        setDisplayVal(parsed.toFixed(precision));
      } else {
        setDisplayVal(String(parsed));
      }
      onBlank?.(false);
      onChange(parsed);
      onBlur?.(e);
    };

    return (
      <TextInput
        ref={ref}
        type="number"
        allowNegative={min === undefined || min < 0}
        value={displayVal}
        onChange={handleChange}
        onBlur={handleBlur}
        autoSelectOnFocus={autoSelectOnFocus}
        className={cn('tabular-nums font-mono text-right', className)}
        {...props}
        error={leftBlank && displayVal === '' ? 'Enter a number' : props.error}
      />
    );
  }
);

NumericInput.displayName = 'NumericInput';
export default NumericInput;
