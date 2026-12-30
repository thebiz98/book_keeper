import React from 'react';
import type { LineLots, LotPick } from '@/types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { LotPicker } from './LotPicker';

export interface LotPickDialogProps {
  isOpen: boolean;
  onClose: () => void;
  itemName: string;
  baseUnit: string;
  /** The line quantity in base units. */
  needed: number;
  line: LineLots | null;
  picks: LotPick[];
  onChange: (picks: LotPick[]) => void;
  autoLabel?: string;
  /** Extra text or controls under the list. */
  children?: React.ReactNode;
}

/** FR-63: the lots of a line already on the bill. Changes apply at once, so the bill preview follows. */
export const LotPickDialog: React.FC<LotPickDialogProps> = ({
  isOpen, onClose, itemName, baseUnit, needed, line, picks, onChange, autoLabel, children,
}) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title="Choose lots"
    description={`${itemName}: ${Number(needed.toFixed(3))} ${baseUnit}`}
    size="xl"
    footer={
      <Button size="sm" data-testid="lots-done" onClick={onClose}>
        Done
      </Button>
    }
  >
    <div className="flex flex-col gap-3 py-1">
      {line && line.lots.length > 0 ? (
        <LotPicker
          lots={line.lots}
          picks={picks}
          onChange={onChange}
          needed={needed}
          baseUnit={baseUnit}
          drawCost={line.drawCost}
          pickError={line.pickError}
          autoLabel={autoLabel}
        />
      ) : (
        <p className="text-sm text-slate-500">No lots with stock.</p>
      )}
      {children}
    </div>
  </Modal>
);

export default LotPickDialog;
