import { CircleAlert, Check, Info } from 'lucide-react';
import { createStore, useStore } from '../state/store.ts';

type ToastKind = 'info' | 'success' | 'error';

interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

const toastStore = createStore<Toast[]>([]);
let nextId = 1;

export function toast(message: string, kind: ToastKind = 'info') {
  const id = nextId++;
  toastStore.update((list) => [...list.slice(-2), { id, message, kind }]);
  window.setTimeout(
    () => toastStore.update((list) => list.filter((item) => item.id !== id)),
    kind === 'error' ? 5000 : 2600,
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
        </div>
      ))}
    </div>
  );
}
