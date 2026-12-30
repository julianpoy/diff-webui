import { useDiffActions } from '../diffContext.ts';
import type { DiffFile } from '../../shared/schema.ts';
import type { ViewedState } from './FileDiff.tsx';

export function ViewedToggle({
  file,
  viewedState,
}: {
  file: DiffFile;
  viewedState: ViewedState;
}) {
  const actions = useDiffActions();
  return (
    <label
      className="viewed-toggle"
      onClick={(event) => event.stopPropagation()}
    >
      <input
        type="checkbox"
        checked={viewedState === 'viewed'}
        onChange={() => actions.toggleViewed(file)}
        aria-label={`Mark ${file.path} as viewed`}
      />
      <span className="viewed-box" aria-hidden="true" />
      <span className="viewed-label">Viewed</span>
    </label>
  );
}
