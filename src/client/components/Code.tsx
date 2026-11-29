import { Fragment, memo, type ReactNode } from 'react';
import type { Segment } from '../../shared/schema.ts';
import type { Range } from '../../shared/search.ts';

function segmentClass(style: number, mark: number): string {
  return `${style ? `t${style}` : ''}${mark ? ' wd' : ''}`;
}

function piece(text: string, style: number, mark: number): ReactNode {
  if (style === 0 && mark === 0) return text;
  return <span className={segmentClass(style, mark)}>{text}</span>;
}

export const Code = memo(function Code({
  segs,
  marks,
  current,
}: {
  segs: Segment[];
  marks?: Range[] | null;
  current?: number;
}) {
  if (!marks) {
    return (
      <>
        {segs.map(([text, style, mark], index) => (
          <Fragment key={index}>{piece(text, style, mark)}</Fragment>
        ))}
      </>
    );
  }
  const out: ReactNode[] = [];
  let offset = 0;
  for (const [text, style, mark] of segs) {
    const end = offset + text.length;
    let position = offset;
    while (position < end) {
      const active = marks.find(
        ([from, to]) => from <= position && position < to,
      );
      const upcoming = active
        ? active[1]
        : (marks.find(([from]) => from > position)?.[0] ?? end);
      const next = Math.min(end, upcoming);
      const node = piece(
        text.slice(position - offset, next - offset),
        style,
        mark,
      );
      out.push(
        active ? (
          <mark
            key={out.length}
            className={
              active[0] === current ? 'find-hit find-current' : 'find-hit'
            }
          >
            {node}
          </mark>
        ) : (
          <Fragment key={out.length}>{node}</Fragment>
        ),
      );
      position = next;
    }
    offset = end;
  }
  return <>{out}</>;
});
