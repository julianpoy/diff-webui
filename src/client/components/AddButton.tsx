import { Plus } from 'lucide-react';

export const canHover =
  typeof window !== 'undefined' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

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
