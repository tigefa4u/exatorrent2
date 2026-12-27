import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from '../store';
import { Connect, Disconnect, downloadslist, isDisConnected, s3archive, s3config, s3status, SocketHandler, torrentinfo } from './core';
import type { S3ConfigView } from './core';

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

function dispatch(message: unknown) {
  SocketHandler({ data: JSON.stringify(message) } as MessageEvent);
}

const config: S3ConfigView = {
  enabled: true,
  endpoint: 'https://s3.example.com',
  region: 'us-east-1',
  bucket: 'bucket',
  prefix: '',
  path_style: false,
  secret_access_key_set: true,
  guard: 'StableEtag',
  assembly_bytes: 1,
  read_cache_bytes: 0,
  read_window: 1,
  get_workers: 1,
  put_workers: 1,
  archive_auto: false,
  ready: true,
  remote_torrents: 0,
  restart_required: false
};

describe('S3 websocket protocol', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    s3config.set({} as S3ConfigView);
    s3status.set({ ready: false, remote_torrents: 0 });
    s3archive.set({});
    torrentinfo.set({} as import('./core').DlObject);
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    Disconnect();
    isDisConnected.set(false);
  });

  it('stores the S3 config and status views', () => {
    dispatch({ type: 's3config', data: config });
    expect(get(s3config)).toEqual(config);

    dispatch({ type: 's3status', data: { ready: true, remote_torrents: 3 } });
    expect(get(s3status)).toEqual({ ready: true, remote_torrents: 3 });
  });

  it('stores and clears archive status by infohash', () => {
    dispatch({
      type: 's3archive',
      infohash: 'abc',
      data: { infohash: 'abc', state: 'uploaded', message: 'Archived 1 files to S3', updated_at: '2026-01-01T00:00:00Z' }
    });
    expect(get(s3archive).abc?.state).toBe('uploaded');

    dispatch({ type: 's3archive', infohash: 'abc', data: null });
    expect(get(s3archive).abc).toBeUndefined();
  });

  it('requests S3 status automatically when the socket opens', async () => {
    Disconnect();
    isDisConnected.set(false);
    Connect();
    const ws = FakeWebSocket.instances[0];
    expect(ws).toBeTruthy();
    ws!.readyState = FakeWebSocket.OPEN;
    ws!.onopen?.(new Event('open'));
    await Promise.resolve();

    expect(ws!.sent.map((raw) => JSON.parse(raw))).toContainEqual({ command: 'gets3status' });
  });

  it('threads the remote flag from torrent payloads', () => {
    downloadslist.set({ has: false, data: [] });
    dispatch({ type: 'torrentinfo', data: { infohash: 'abc', state: 'active', remote: true } });
    expect(get(torrentinfo).remote).toBe(true);
  });
});
