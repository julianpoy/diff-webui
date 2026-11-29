import { CircleAlert, Check, Info } from 'lucide-react';
import { createStore, useStore } from '../state/store.ts';

type ToastKind = 'info' | 'success' | 'error';

interface ToastAction {
  label: string;
  run: () => void;
}

interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
  action: ToastAction | null;
}

const toastStore = createStore<Toast[]>([]);
let nextId = 1;

function dismiss(id: number) {
  toastStore.update((list) => list.filter((item) => item.id !== id));
}

export function toast(
  message: string,
  kind: ToastKind = 'info',
  action: ToastAction | null = null,
) {
  const id = nextId++;
  toastStore.update((list) => [
    ...list.slice(-2),
    { id, message, kind, action },
  ]);
  window.setTimeout(
    () => dismiss(id),
    action ? 8000 : kind === 'error' ? 5000 : 2600,
  );
}

export function Toasts() {
  const toasts = useStore(toastStore);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((item) => (
        <div
          key={item.id}
          className={`toast toast-${item.kind}`}
          role={item.kind === 'error' ? 'alert' : 'status'}
        >
          {item.kind === 'error' ? (
            <CircleAlert size={16} />
          ) : item.kind === 'success' ? (
            <Check size={16} />
          ) : (
            <Info size={16} />
          )}
          <span>{item.message}</span>
          {item.action ? (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                dismiss(item.id);
                item.action?.run();
              }}
            >
              {item.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
