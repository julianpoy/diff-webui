import { useSyncExternalStore } from 'react';
import type { z } from 'zod';

export interface Store<T> {
  get(): T;
  set(next: T): void;
  update(updater: (previous: T) => T): void;
  subscribe(listener: () => void): () => void;
}

export function readStorage(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function writeStorage(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export function createStore<T>(
  initial: T,
  onChange?: (value: T) => void,
): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  const set = (next: T) => {
    if (Object.is(next, value)) return;
    value = next;
    onChange?.(value);
    for (const listener of listeners) listener();
  };
  return {
    get: () => value,
    set,
    update: (updater) => set(updater(value)),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function persistentStore<S extends z.ZodType>(
  key: string,
  schema: S,
  fallback: z.infer<S>,
): Store<z.infer<S>> {
  const parsed = schema.safeParse(readStorage(key));
  return createStore<z.infer<S>>(
    parsed.success ? parsed.data : fallback,
    (value) => writeStorage(key, value),
  );
}

export function keyedStores<S extends z.ZodType>(
  prefix: string,
  schema: S,
  fallback: () => z.infer<S>,
) {
  const stores = new Map<string, Store<z.infer<S>>>();
  return (scope: string): Store<z.infer<S>> => {
    const key = `${prefix}:${scope}`;
    let store = stores.get(key);
    if (!store) {
      store = persistentStore(key, schema, fallback());
      stores.set(key, store);
    }
    return store;
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
