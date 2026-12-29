import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateSecretKey, getPublicKey as getNostrPublicKey, nip19 } from 'nostr-tools';
import {
  apiFileUrl,
  Connect,
  Disconnect,
  dontstart,
  downloadslist,
  encodePathSegments,
  FetchNostrProfile,
  fileSize,
  isAdmin,
  isDisConnected,
  nostrProfile,
  progressPercent,
  resplist,
  safeNumber,
  safeRatio,
  Send,
  setDontStartPreference,
  SignIn,
  SignInWithNostr,
  SignInWithNsec,
  SignNostrEvent,
  SocketHandler,
  toasts
} from './core';
import { get } from '../store';

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  url: string;
  readyState = FakeWebSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  sent: string[] = [];
  static instances: FakeWebSocket[] = [];

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }
}

describe('core helpers', () => {
  it('keeps numeric and size calculations safe', () => {
    expect(safeNumber(undefined)).toBe(0);
    expect(safeNumber(Number.NaN)).toBe(0);
    expect(safeNumber(12)).toBe(12);
    expect(safeRatio(1, 0)).toBe(0);
    expect(safeRatio(3, 4)).toBe(0.75);
    expect(progressPercent(5, 10)).toBe(50);
    expect(progressPercent(15, 10)).toBe(100);
    expect(progressPercent(1, 0)).toBe(0);
    expect(fileSize(0)).toBe('0 B');
    expect(fileSize(1024)).toBe('1.000 KB');
    expect(fileSize(Number.POSITIVE_INFINITY)).toBe('0 B');
  });

  it('encodes file paths and preserves download tokens', () => {
    expect(encodePathSegments('/dir one/a b#c?.mp4')).toBe('dir%20one/a%20b%23c%3F.mp4');
    expect(apiFileUrl('stream', 'ABCDEF', 'dir one/a b#c?.mp4', { token: 'tok123' })).toBe('/api/stream/ABCDEF/dir%20one/a%20b%23c%3F.mp4?token=tok123');
    expect(apiFileUrl('torrent', 'ABCDEF', '', { dl: 'tar' })).toBe('/api/torrent/ABCDEF/?dl=tar');
  });

  it('persists the dontstart preference', () => {
    setDontStartPreference(true);
    expect(localStorage.getItem('dontstart')).toBe('true');
    expect(get(dontstart)).toBe('true');
    setDontStartPreference(false);
    expect(localStorage.getItem('dontstart')).toBe('false');
    expect(get(dontstart)).toBe('false');
  });
});

describe('authentication flow', () => {
  beforeEach(() => {
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('signs in, sets the admin flag, connects, and never stores the password', async () => {
    Disconnect();
    isDisConnected.set(false);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ usertype: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await SignIn('adminuser', 'supersecret');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }
      })
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toEqual({ data1: 'adminuser', data2: 'supersecret' });
    expect(localStorage.getItem('exausername')).toBe('adminuser');
    expect(localStorage.getItem('exausertype')).toBe('admin');
    expect(localStorage.getItem('exapassword')).toBeNull();
    expect(get(isAdmin)).toBe(true);
    Disconnect();
    isDisConnected.set(false);
  });

  it('reports rate limiting without treating it as a generic error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })));
    await expect(SignIn('adminuser', 'supersecret')).rejects.toThrow('Too many authentication attempts');
  });

  it('reports invalid credentials', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 400 })));
    await expect(SignIn('adminuser', 'supersecret')).rejects.toThrow('Invalid username or password');
  });

  it('rejects disabled accounts and clears the issued session', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ usertype: 'disabled' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(SignIn('adminuser', 'supersecret')).rejects.toThrow('This account is disabled');
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/logout', expect.objectContaining({ method: 'POST', credentials: 'same-origin' }));
    expect(localStorage.getItem('exausername')).toBeNull();
  });

  it('signs in with a NIP-42 AUTH event', async () => {
    Disconnect();
    isDisConnected.set(false);
    const pubkey = 'c'.repeat(64);
    const signEvent = vi.fn().mockImplementation(async (event) => ({
      ...event,
      id: 'a'.repeat(64),
      sig: 'b'.repeat(128)
    }));
    Object.defineProperty(window, 'nostr', {
      configurable: true,
      value: {
        getPublicKey: vi.fn().mockResolvedValue(pubkey),
        signEvent
      }
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ challenge: 'challenge-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ usertype: 'admin' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    await SignInWithNostr();

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/nostr/auth', expect.objectContaining({ method: 'GET', credentials: 'same-origin' }));
    expect(signEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        pubkey,
        kind: 22242,
        tags: [
          ['relay', window.location.origin],
          ['challenge', 'challenge-1']
        ],
        content: ''
      })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/nostr/auth',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }
      })
    );
    expect(localStorage.getItem('exausername')).toBe(pubkey);
    expect(localStorage.getItem('exausertype')).toBe('admin');
    expect(get(isAdmin)).toBe(true);
    delete (window as unknown as { nostr?: unknown }).nostr;
    Disconnect();
    isDisConnected.set(false);
  });

  it('reports when no Nostr extension is available', async () => {
    delete (window as unknown as { nostr?: unknown }).nostr;
    await expect(SignInWithNostr()).rejects.toThrow('Nostr extension not found');
  });

  it('signs in with an nsec key and never stores it', async () => {
    Disconnect();
    isDisConnected.set(false);
    localStorage.clear();
    const secretKey = generateSecretKey();
    const nsec = nip19.nsecEncode(secretKey);
    const pubkey = getNostrPublicKey(secretKey);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ challenge: 'challenge-nsec' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ usertype: 'admin' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    await SignInWithNsec(nsec);

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/nostr/auth', expect.objectContaining({ method: 'GET', credentials: 'same-origin' }));
    const body = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(body).toMatchObject({
      pubkey,
      kind: 22242,
      tags: [
        ['relay', window.location.origin],
        ['challenge', 'challenge-nsec']
      ],
      content: ''
    });
    expect(typeof body.sig).toBe('string');
    expect(body.sig).toHaveLength(128);
    expect(localStorage.getItem('exausername')).toBe(pubkey);
    expect(localStorage.getItem('exausertype')).toBe('admin');
    expect(localStorage.getItem('exapassword')).toBeNull();
    expect(localStorage.getItem('exasession')).toBeNull();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) {
        expect(localStorage.getItem(key)).not.toContain(nsec);
      }
    }
    Disconnect();
    isDisConnected.set(false);
  });

  it('rejects invalid nsec keys', async () => {
    await expect(SignInWithNsec('not-an-nsec')).rejects.toThrow('Invalid nsec key');
  });

  it('signs later events with the in-memory nsec key', async () => {
    Disconnect();
    isDisConnected.set(false);
    localStorage.clear();
    const secretKey = generateSecretKey();
    const nsec = nip19.nsecEncode(secretKey);
    const pubkey = getNostrPublicKey(secretKey);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ challenge: 'challenge-memory' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ usertype: 'user' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
    vi.stubGlobal('fetch', fetchMock);
    await SignInWithNsec(nsec);

    const event = (await SignNostrEvent({
      kind: 1,
      created_at: 1700000000,
      tags: [],
      content: 'hello timeline'
    })) as { pubkey: string; kind: number; content: string; id: string; sig: string };

    expect(event.pubkey).toBe(pubkey);
    expect(event.kind).toBe(1);
    expect(event.content).toBe('hello timeline');
    expect(event.id).toHaveLength(64);
    expect(event.sig).toHaveLength(128);
    Disconnect();
    isDisConnected.set(false);
  });

  it('fetches Nostr profile metadata for a pubkey account', async () => {
    const pubkey = 'd'.repeat(64);
    localStorage.setItem('exausername', pubkey);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ profile: { pubkey, name: 'alice', display_name: 'Alice' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const profile = await FetchNostrProfile();

    expect(fetchMock).toHaveBeenCalledWith('/api/nostr/profile', expect.objectContaining({ method: 'GET', credentials: 'same-origin' }));
    expect(profile?.display_name).toBe('Alice');
    expect(get(nostrProfile)?.name).toBe('alice');
    localStorage.clear();
  });
});

describe('websocket protocol', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    downloadslist.set({ has: false, data: [] });
    resplist.set({ has: false, data: [] });
    toasts.set([]);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('stores torrent stream data and clears the empty-state message', () => {
    const data = [{ infohash: 'a'.repeat(40), state: 'active', length: 100, bytescompleted: 50 }];
    SocketHandler({
      data: JSON.stringify({ type: 'torrentstream', data })
    } as MessageEvent);

    expect(get(downloadslist)).toEqual({ has: true, data });
  });

  it('records responses and creates a dismissible toast', () => {
    vi.useFakeTimers();
    SocketHandler({
      data: JSON.stringify({
        type: 'resp',
        state: 'error',
        message: 'boom',
        infohash: 'abc'
      })
    } as MessageEvent);

    expect(get(resplist).data[0]?.message).toBe('boom');
    expect(get(toasts)).toHaveLength(1);
    expect(get(toasts)[0]?.message).toBe('boom');
    vi.runAllTimers();
    expect(get(toasts)).toHaveLength(0);
  });

  it('queues messages sent while connecting and flushes them when open', () => {
    FakeWebSocket.instances = [];
    Disconnect();
    isDisConnected.set(false);
    vi.stubGlobal('WebSocket', FakeWebSocket);
    Connect();
    Send({ command: 'version' });
    const ws = FakeWebSocket.instances[0];
    expect(ws).toBeTruthy();
    expect(ws.sent).toHaveLength(0);
    ws.readyState = FakeWebSocket.OPEN;
    ws.onopen?.(new Event('open'));
    expect(ws.sent).toEqual([JSON.stringify({ command: 'version' })]);
    Disconnect();
    isDisConnected.set(false);
  });
});
