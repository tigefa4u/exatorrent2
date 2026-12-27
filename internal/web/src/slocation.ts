import { get, writable } from './store';

export type LocationState = Pick<Location, 'pathname' | 'search' | 'hash'>;

function currentLocation(): LocationState {
  if (typeof window === 'undefined') {
    return { pathname: '/', search: '', hash: '' };
  }
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash
  };
}

const store = writable<LocationState>(currentLocation());

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    store.set(currentLocation());
  });
}

function navigate(path: string, replace: boolean) {
  if (typeof window === 'undefined') {
    return;
  }
  if (replace) {
    window.history.replaceState(null, '', path);
  } else {
    window.history.pushState(null, '', path);
  }
  store.set(currentLocation());
}

const slocation = {
  subscribe: store.subscribe,
  goto: (path: string) => navigate(path, false),
  replace: (path: string) => navigate(path, true),
  get pathname() {
    return get(store).pathname;
  },
  get search() {
    return get(store).search;
  },
  get hash() {
    return get(store).hash;
  }
};

export default slocation;
