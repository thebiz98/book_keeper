import React from 'react';
import { cn } from '@/lib/utils';
import { NumberBox } from '../ui/NumberBox';

export interface QuantityInputProps {
  quantity: number;
  onChange: (qty: number) => void;
  baseUnit: string;
  unitsPerBundle?: number;
  bundleName?: string;
  maxStock?: number;
  className?: string;
  disabled?: boolean;
  /** The caller shows the bundle conversion line itself (e.g. in a fixed helper slot). */
  hideConversion?: boolean;
  id?: string;
  'aria-label'?: string;
}

export const QuantityInput: React.FC<QuantityInputProps> = ({
  quantity,
  onChange,
  baseUnit,
  unitsPerBundle = 1,
  bundleName,
  maxStock,
  className,
  disabled = false,
  hideConversion = false,
  id,
  'aria-label': ariaLabel,
}) => {
  const isBundle = unitsPerBundle > 1 && bundleName;
  const totalBaseUnits = Math.round(quantity * unitsPerBundle * 1e6) / 1e6;
  const isExceedingStock = maxStock !== undefined && totalBaseUnits > maxStock;

  return (
    <div className={cn('flex flex-col gap-0.5', className)}>
      <div className="relative flex items-center">
        <NumberBox
          id={id}
          aria-label={ariaLabel}
          value={quantity}
          blankZero
          // A blank box is 0, which the caller refuses with its own message.
          onChange={(v) => onChange(v ?? 0)}
          disabled={disabled}
          className={cn(
            'w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm px-3 py-1.5 pr-14 tabular-nums font-mono text-right focus:outline-none focus:ring-2 focus:ring-blue-500',
            isExceedingStock && 'border-rose-500 focus:ring-rose-500',
            disabled && 'opacity-50 cursor-not-allowed bg-slate-50 dark:bg-slate-800'
          )}
        />
        <span className="absolute right-2.5 text-xs font-medium text-slate-400 dark:text-slate-500 pointer-events-none select-none uppercase">
          {bundleName || baseUnit}
        </span>
      </div>

      {isBundle && !hideConversion && (
        <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums font-mono">
          {quantity} {bundleName} × {unitsPerBundle} = {totalBaseUnits} {baseUnit}
        </span>
      )}

      {isExceedingStock && (
        <span role="alert" className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
          Exceeds available stock ({maxStock} {baseUnit})
        </span>
      )}
    </div>
  );
};

export default QuantityInput;
