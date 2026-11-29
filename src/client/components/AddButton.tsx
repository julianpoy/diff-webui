import { Plus } from 'lucide-react';
import type { PointerEvent } from 'react';

export function hoverHandlers(setHover: (value: boolean) => void) {
  return {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== 'touch') setHover(true);
    },
    onPointerLeave: () => setHover(false),
  };
}

export function AddButton({ selection }: { selection: boolean }) {
  return (
    <button
      type="button"
      className={`line-add${selection ? ' for-selection' : ''}`}
      data-line-add=""
      aria-label={
        selection ? 'Comment on selected lines' : 'Comment on this line'
      }
      title={selection ? 'Comment on selected lines' : 'Comment on this line'}
    >
      <Plus size={14} strokeWidth={2.5} />
    </button>
  );
}
