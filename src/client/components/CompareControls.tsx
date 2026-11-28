import { Check, ChevronRight } from 'lucide-react';
import { describeComparison } from '../../shared/commits.ts';
import {
  allLayers,
  isImpliedLayer,
  layerLabels,
  toggleLayer,
} from '../../shared/layers.ts';
import type { BaseInfo, CommitRange, Layer } from '../../shared/schema.ts';
import { CommitPicker } from './CommitPicker.tsx';
import { toast } from './Toasts.tsx';

interface CompareControlsProps {
  layers: Layer[];
  onLayers: (layers: Layer[]) => void;
  baseName: string | null;
  baseInfo: BaseInfo | null;
  range: CommitRange | null;
  onRange: (range: CommitRange | null) => void;
  onPickBase: () => void;
  ignoreWhitespace: boolean;
  onWhitespace: (value: boolean) => void;
}

const layerHints: Record<Layer, string> = {
  commits: 'Commits on this branch since it split from the base branch',
  staged: 'Changes added to the index',
  unstaged: 'Changes in the working tree that are not staged',
  untracked: 'New files that git does not track yet',
};

const layerShortHints: Record<Layer, string> = {
  commits: 'on this branch',
  staged: 'in the index',
  unstaged: 'in the working tree',
  untracked: 'new files',
};

export function CompareControls(props: CompareControlsProps) {
  const { layers, onLayers, baseName, baseInfo, range } = props;
  const shas = baseInfo?.commits.map((commit) => commit.sha) ?? [];

  return (
    <div className="compare">
      <div className="layer-chips" role="group" aria-label="Changes to include">
        {allLayers.map((layer) => {
          const active = layers.includes(layer);
          const implied = active && isImpliedLayer(layers, layer);
          return (
            <button
              key={layer}
              type="button"
              className={`layer-tile${active ? ' active' : ''}${implied ? ' implied' : ''}`}
              aria-pressed={active}
              title={layerHints[layer]}
              onClick={() => {
                if (implied) {
                  toast(
                    'Staged changes sit between commits and unstaged changes, so they must stay included.',
                  );
                  return;
                }
                onLayers(toggleLayer(layers, layer));
              }}
            >
              <span className="layer-check" aria-hidden="true">
                {active ? <Check size={13} strokeWidth={3} /> : null}
              </span>
              <span className="layer-text">
                <span className="layer-name">{layerLabels[layer]}</span>
                <span className="layer-hint">{layerShortHints[layer]}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="compare-summary">
        {describeComparison(layers, baseName, range, shas)}
      </p>
      {layers.includes('commits') ? (
        <div className="base-block">
          <button
            type="button"
            className="base-button"
            onClick={props.onPickBase}
          >
            <span className="base-label">Base</span>
            <span className="base-name">{baseName ?? 'Default branch'}</span>
            <ChevronRight size={16} />
          </button>
          {baseInfo ? (
            <CommitPicker
              info={baseInfo}
              range={range}
              onRange={props.onRange}
              uncommitted={layers.some((layer) => layer !== 'commits')}
              onCommitsOnly={() => onLayers(['commits'])}
            />
          ) : (
            <p className="commit-empty muted">Loading commits…</p>
          )}
        </div>
      ) : null}
      <label className="switch-row">
        <span>Hide whitespace changes</span>
        <input
          type="checkbox"
          className="switch"
          checked={props.ignoreWhitespace}
          onChange={(event) => props.onWhitespace(event.target.checked)}
        />
      </label>
    </div>
  );
}
