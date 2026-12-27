export interface Readable<T> {
  subscribe(run: (value: T) => void): () => void;
}

export interface Writable<T> extends Readable<T> {
  set(value: T): void;
  update(updater: (value: T) => T): void;
}

export function writable<T>(initial: T): Writable<T> {
  let value = initial;
  const subscribers = new Set<(value: T) => void>();

  const notify = () => {
    for (const run of Array.from(subscribers)) {
      run(value);
    }
  };

  return {
    subscribe(run) {
      subscribers.add(run);
      run(value);
      return () => {
        subscribers.delete(run);
      };
    },
    set(next) {
      value = next;
      notify();
    },
    update(updater) {
      value = updater(value);
      notify();
    }
  };
}

export function get<T>(store: Readable<T>): T {
  let value!: T;
  const unsubscribe = store.subscribe((next) => {
    value = next;
  });
  unsubscribe();
  return value;
}
