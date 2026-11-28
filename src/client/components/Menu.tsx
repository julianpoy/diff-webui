import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export type MenuEntry = MenuItem | 'separator';

interface MenuProps {
  anchor: HTMLElement | null;
  open: boolean;
  items: MenuEntry[];
  onClose: () => void;
  label: string;
}

export function Menu({ anchor, open, items, onClose, label }: MenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);

  const place = useCallback(() => {
    if (!anchor || !menuRef.current) return;
    const rect = anchor.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      onClose();
      return;
    }
    const menu = menuRef.current.getBoundingClientRect();
    const margin = 8;
    let top = rect.bottom + 4;
    if (top + menu.height > window.innerHeight - margin)
      top = Math.max(margin, rect.top - menu.height - 4);
    let left = rect.right - menu.width;
    left = Math.min(
      Math.max(margin, left),
      window.innerWidth - menu.width - margin,
    );
    setPosition({ top, left });
  }, [anchor, onClose]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place, items.length]);

  useEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target) || anchor?.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', place, { passive: true, capture: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [open, anchor, onClose, place]);

  if (!open) return null;

  return createPortal(
    <div
      className="menu"
      role="menu"
      aria-label={label}
      ref={menuRef}
      style={
        position
          ? { top: position.top, left: position.left }
          : { visibility: 'hidden', top: 0, left: 0 }
      }
    >
      {items.map((item, index) =>
        item === 'separator' ? (
          <div
            key={`sep-${index}`}
            className="menu-separator"
            role="separator"
          />
        ) : (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            className={`menu-item${item.danger ? ' danger' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <span className="menu-icon">{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

export function useMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const toggle = useCallback(
    (element: HTMLElement) =>
      setAnchor((current) => (current === element ? null : element)),
    [],
  );
  return { anchor, open: anchor !== null, toggle, close };
}
