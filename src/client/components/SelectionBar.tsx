import { Search, TextSearch } from 'lucide-react';
import { useEffect, useState, type PointerEvent } from 'react';

export function selectedText(): string | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0)
    return null;
  const node = selection.anchorNode;
  const element =
    node instanceof Element ? node : (node?.parentElement ?? null);
  if (!element || !element.closest('.files, .viewer-body')) return null;
  if (element.closest('input, textarea, .composer, .comment-card')) return null;
  const first = selection
    .toString()
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  return first ? first.slice(0, 200) : null;
}

interface SelectionBarProps {
  findLabel: string;
  onFind: (text: string) => void;
  onSearchRepo: (text: string) => void;
}

export function SelectionBar(props: SelectionBarProps) {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    let timer = 0;
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setText(selectedText()), 120);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onChange);
    };
  }, []);

  if (!text) return null;
  const keep = (event: PointerEvent) => event.preventDefault();
  const run = (action: (value: string) => void) => {
    document.getSelection()?.removeAllRanges();
    setText(null);
    action(text);
  };
  return (
    <div className="selection-bar" role="toolbar" aria-label="Selected text">
      <button
        type="button"
        onPointerDown={keep}
        onClick={() => run(props.onFind)}
      >
        <Search size={16} /> {props.findLabel}
      </button>
      <button
        type="button"
        onPointerDown={keep}
        onClick={() => run(props.onSearchRepo)}
      >
        <TextSearch size={16} /> Search repo
      </button>
    </div>
  );
}
