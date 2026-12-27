import { describe, expect, it } from 'vitest';
import { get, writable } from './store';

describe('store', () => {
  it('notifies subscribers immediately and on updates', () => {
    const store = writable(1);
    const seen: number[] = [];
    const unsubscribe = store.subscribe((value) => seen.push(value));

    store.set(2);
    store.update((value) => value + 1);
    expect(seen).toEqual([1, 2, 3]);
    expect(get(store)).toBe(3);

    unsubscribe();
    store.set(4);
    expect(seen).toEqual([1, 2, 3]);
  });
});
