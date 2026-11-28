import {
  SquareArrowRight,
  SquareDashedPlus,
  SquareDot,
  SquareMinus,
  SquarePlus,
  SquareSquare,
} from 'lucide-react';
import type { FileStatus } from '../../shared/schema.ts';

const labels: Record<FileStatus, string> = {
  added: 'Added',
  deleted: 'Deleted',
  modified: 'Modified',
  renamed: 'Renamed',
  copied: 'Copied',
  untracked: 'Untracked',
};

export function statusLabel(status: FileStatus): string {
  return labels[status];
}

export function StatusIcon({
  status,
  size = 16,
}: {
  status: FileStatus;
  size?: number;
}) {
  const props = {
    size,
    className: `status-icon status-${status}`,
    'aria-label': labels[status],
    role: 'img',
  };
  switch (status) {
    case 'added':
      return <SquarePlus {...props} />;
    case 'deleted':
      return <SquareMinus {...props} />;
    case 'renamed':
      return <SquareArrowRight {...props} />;
    case 'copied':
      return <SquareSquare {...props} />;
    case 'untracked':
      return <SquareDashedPlus {...props} />;
    case 'modified':
      return <SquareDot {...props} />;
  }
}
