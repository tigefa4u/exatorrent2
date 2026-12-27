import { useSyncExternalStore } from 'react';
import type { Readable } from './store';
import { get } from './store';

export function useStore<T>(store: Readable<T>): T {
  return useSyncExternalStore(
    store.subscribe,
    () => get(store),
    () => get(store)
  );
}
