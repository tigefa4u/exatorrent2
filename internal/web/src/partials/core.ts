import { finalizeEvent, getPublicKey, nip19 } from 'nostr-tools';
import { writable, get } from '../store';
import type { Writable } from '../store';
import slocation from '../slocation';

export interface DlObject {
  infohash: string;
  name?: string;
  bytescompleted?: number;
  bytesmissing?: number;
  length?: number;
  state: string;
  seeding?: boolean;
  remote?: boolean;
}

export interface RespObject {
  type: string;
  state: string;
  infohash?: string;
  message: string;
}

export interface FsFile {
  name: string;
  path: string;
  size: number;
  isdir: boolean;
}

export interface TorrentFile {
  bytescompleted: number;
  displaypath: string;
  length: number;
  offset: number;
  path: string;
  priority: number;
}

export interface DevInfo {
  arch: string;
  numbercpu: number;
  cpumodel: string;
  hostname: string;
  platform: string;
  os: string;
  totalmem: number;
  goversion: string;
  startedat: string;
}
export interface DevStats {
  cpucycles: number;
  diskfree: number;
  diskpercent: number;
  mempercent: number;
  gomem: number;
  gomemsys: number;
  goroutines: number;
}

export interface TorrentStats {
  TotalPeers: number;
  PendingPeers: number;
  ActivePeers: number;
  ConnectedSeeders: number;
  HalfOpenPeers: number;
  BytesWritten: number;
  BytesWrittenData: number;
  BytesRead: number;
  BytesReadData: number;
  BytesReadUsefulData: number;
  ChunksWritten: number;
  ChunksRead: number;
  ChunksReadUseful: number;
  ChunksReadWasted: number;
  MetadataChunksRead: number;
  PiecesDirtiedGood: number;
  PiecesDirtiedBad: number;
}

export interface UserConn {
  username: string;
  isadmin: boolean;
  contime: string;
}

export interface Userrepr {
  Username: string;
  Token: string;
  UserType: number;
  CreatedAt: string;
}

export interface TorcSettings {
  disableonlinecache: boolean;
  onlinecacheurl: string;
  trackerrefreshinterval: number;
  trackerlisturls: string[];
  disallowtrackersforuser: boolean;
  disallowtrackersforcache: boolean;
  globalseedratio: number;
  seedratiocheckinterval: number;
  dontremovecacheinfo: boolean;
  lockbydefault: boolean;
  listencompletion: boolean;
  hookposturl: string;
  notifyoncomplete: boolean;
  transcodeoncomplete: boolean;
  transcodeffmpegpath: string;
  transcodevaapidevice: string;
  transcodeqp: number;
  transcodedeletesource: boolean;
}

export type S3GuardMode = 'StableEtag' | 'Version';

export interface S3ConfigView {
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  path_style: boolean;
  access_key_id?: string;
  secret_access_key?: string;
  secret_access_key_set: boolean;
  guard: S3GuardMode;
  assembly_bytes: number;
  read_cache_bytes: number;
  read_window: number;
  get_workers: number;
  put_workers: number;
  archive_auto: boolean;
  ready: boolean;
  remote_torrents: number;
  restart_required: boolean;
}

export interface S3Status {
  ready: boolean;
  remote_torrents: number;
}

export type S3ArchiveState = 'uploaded' | 'uploading' | 'failed' | 'queued';

export interface S3ArchiveStatus {
  infohash: string;
  state: S3ArchiveState | string;
  message?: string;
  updated_at: string;
}

export interface DiskStats {
  total: number;
  free: number;
  used: number;
  usedPercent: number;
}

export interface NostrProfile {
  pubkey: string;
  name?: string;
  display_name?: string;
  about?: string;
  picture?: string;
  banner?: string;
  nip05?: string;
  website?: string;
  bot?: boolean;
  updated_at?: number;
}

export let socket: WebSocket | undefined;

function readStoredPreference(key: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return localStorage.getItem(key);
  } catch (err) {
    console.warn('Could not read stored preference', key, err);
    return null;
  }
}

export const isSignedIn = writable(false);
export const isDisConnected = writable(false);

export const dontstart = writable(readStoredPreference('dontstart') === 'true' ? 'true' : 'false');
export const isAdmin = writable(readStoredPreference('exausertype') === 'admin');
export const downloadslist: Writable<{ has: boolean; data: DlObject[] }> = writable({
  has: false,
  data: []
});
export const torrentinfo: Writable<DlObject> = writable({} as DlObject);
export const istrntlocked: Writable<boolean> = writable(false);
export const resplist: Writable<{ has: boolean; data: RespObject[] }> = writable({
  has: false,
  data: []
});

export const torrentstats: Writable<TorrentStats> = writable({} as TorrentStats);

export const torcstatus: Writable<Object> = writable({});
export const machinfo: Writable<DevInfo> = writable({} as DevInfo);
export const machstats: Writable<DevStats> = writable({} as DevStats);

export const fsdirinfo: Writable<FsFile[]> = writable([]);
export const torrentfiles: Writable<TorrentFile[]> = writable([]);

export const fileviewpath: Writable<string> = writable('');
export const fileviewinfohash: Writable<string> = writable('');

export const fsfileinfo: Writable<FsFile> = writable({} as FsFile);
export const torrentfileinfo: Writable<TorrentFile> = writable({} as TorrentFile);
export const adminmode: Writable<boolean> = writable(false);

export const usersfortorrent: Writable<string[]> = writable([] as string[]);
export const torrentsforuser: Writable<string[]> = writable([] as string[]);

export const userconnlist: Writable<UserConn[]> = writable([] as UserConn[]);
export const userlist: Writable<Userrepr[]> = writable([] as Userrepr[]);
export const engconfig: Writable<TorcSettings> = writable({} as TorcSettings);
export const s3config: Writable<S3ConfigView> = writable({} as S3ConfigView);
export const s3status: Writable<S3Status> = writable({ ready: false, remote_torrents: 0 });
export const s3archive: Writable<Record<string, S3ArchiveStatus>> = writable({});

export const torctime: Writable<{ addedat: string; startedat: string }> = writable({ addedat: '', startedat: '' });

export const diskstats: Writable<DiskStats> = writable({} as DiskStats);
export const nostrProfile: Writable<NostrProfile | null> = writable(null);
const NOSTR_SECRET_KEY_STORAGE = 'exanostrsecretkey';
let nostrSecretKey: Uint8Array | null = null;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function discardStoredNostrSecretKey() {
  try {
    sessionStorage.removeItem(NOSTR_SECRET_KEY_STORAGE);
  } catch (err) {
    console.warn('Could not clear the Nostr secret key', err);
  }
}

function clearNostrSecretKey() {
  if (nostrSecretKey) {
    nostrSecretKey.fill(0);
    nostrSecretKey = null;
  }
  discardStoredNostrSecretKey();
}

function setNostrSecretKey(secretKey: Uint8Array) {
  clearNostrSecretKey();
  nostrSecretKey = secretKey;
  try {
    sessionStorage.setItem(NOSTR_SECRET_KEY_STORAGE, bytesToHex(secretKey));
  } catch (err) {
    console.warn('Could not persist the Nostr secret key for this session', err);
  }
}

function restoreNostrSecretKey() {
  const username = readStoredPreference('exausername') ?? '';
  if (!/^[0-9a-f]{64}$/i.test(username)) {
    discardStoredNostrSecretKey();
    return;
  }
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(NOSTR_SECRET_KEY_STORAGE);
  } catch (err) {
    console.warn('Could not read the stored Nostr secret key', err);
    return;
  }
  if (!stored || !/^[0-9a-f]{64}$/i.test(stored)) {
    discardStoredNostrSecretKey();
    return;
  }
  try {
    const secretKey = hexToBytes(stored);
    if (getPublicKey(secretKey).toLowerCase() !== username.toLowerCase()) {
      secretKey.fill(0);
      discardStoredNostrSecretKey();
      return;
    }
    nostrSecretKey = secretKey;
  } catch (err) {
    console.warn('Could not restore the stored Nostr secret key', err);
    discardStoredNostrSecretKey();
  }
}

restoreNostrSecretKey();

export const nooftrackersintrackerdb: Writable<number> = writable(0);

export const hasMachinfo: Writable<boolean> = writable(false);

export const terrormsg: Writable<{ has: boolean; msg: string }> = writable({ has: true, msg: '' });
export const versionstr: Writable<string> = writable('');
export const versionchecked: Writable<boolean> = writable(false);
export const downloadToken: Writable<string> = writable('');

export interface ToastObject {
  id: number;
  state: string;
  message: string;
}

export const toasts: Writable<ToastObject[]> = writable([]);

export function setDontStartPreference(value: boolean) {
  const next = value ? 'true' : 'false';
  localStorage.setItem('dontstart', next);
  dontstart.set(next);
}

let toastSeq = 0;
const MAX_TOASTS = 5;

export function pushToast(state: string, message: string) {
  const text = message || (state === 'error' ? 'Error' : state);
  const id = ++toastSeq;
  toasts.update((list) => [{ id, state, message: text }, ...list].slice(0, MAX_TOASTS));
  setTimeout(
    () => {
      dismissToast(id);
    },
    state === 'error' ? 8000 : 4000
  );
}

export function dismissToast(id: number) {
  toasts.update((list) => list.filter((toast) => toast.id !== id));
}

type ResponseWaiter = {
  predicate: (msg: RespObject) => boolean;
  resolve: (msg: RespObject) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const MAX_RESPONSES = 100;
const MAX_PENDING_SENDS = 200;
const BASE_RECONNECT_DELAY = 1000;
const MAX_RECONNECT_DELAY = 30000;
const RESPONSE_TIMEOUT = 15000;

let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
let manualDisconnect = false;
let connectionEpoch = 0;
let pendingSends: any[] = [];
const responseWaiters = new Set<ResponseWaiter>();

function clearReconnectTimer() {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function disposeSocket() {
  const ws = socket;
  socket = undefined;
  if (!ws) {
    return;
  }
  ws.onopen = null;
  ws.onmessage = null;
  ws.onclose = null;
  ws.onerror = null;
  if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
    try {
      ws.close();
    } catch (err) {
      console.warn('Could not close websocket', err);
    }
  }
}

function rejectAllWaiters(reason: string) {
  for (const waiter of Array.from(responseWaiters)) {
    clearTimeout(waiter.timer);
    responseWaiters.delete(waiter);
    waiter.reject(new Error(reason));
  }
}

function settleResponseWaiters(msg: RespObject) {
  for (const waiter of Array.from(responseWaiters)) {
    let matches = false;
    try {
      matches = waiter.predicate(msg);
    } catch (err) {
      console.warn('Response predicate failed', err);
    }
    if (matches) {
      clearTimeout(waiter.timer);
      responseWaiters.delete(waiter);
      waiter.resolve(msg);
    }
  }
}

function addNotification(entry: RespObject) {
  resplist.update((list) => {
    const data = [entry, ...(list?.data ?? [])].slice(0, MAX_RESPONSES);
    return { has: data.length > 0, data };
  });
}

function isS3FormResponse(message: string): boolean {
  // S3SettingsForm shows its own translated toast for these responses.
  return message.startsWith('S3 configuration saved') || message.startsWith('S3 connection test') || message.startsWith('s3:') || message === 'empty S3 config' || message === 'error decoding S3 config' || message.startsWith('unable to load S3 config');
}

function queueSend(value: any) {
  if (pendingSends.length >= MAX_PENDING_SENDS) {
    console.warn('Pending send queue is full; dropping message', value);
    return;
  }
  pendingSends.push(value);
}

function flushPendingSends() {
  const current = socket;
  if (!current || current.readyState !== WebSocket.OPEN) {
    return;
  }
  const queued = pendingSends;
  pendingSends = [];
  for (const value of queued) {
    try {
      current.send(JSON.stringify(value));
    } catch (err) {
      console.warn('Failed to flush queued websocket message', err);
    }
  }
}

function clearAuthState(clearPreferences: boolean) {
  localStorage.removeItem('exausername');
  localStorage.removeItem('exapassword');
  localStorage.removeItem('exasession');
  localStorage.removeItem('exausertype');
  if (clearPreferences) {
    localStorage.removeItem('dontstart');
    dontstart.set('false');
  }
  pendingSends = [];
  isAdmin.set(false);
  nostrProfile.set(null);
  clearNostrSecretKey();
  adminmode.set(false);
  isDisConnected.set(false);
  downloadToken.set('');
  resplist.set({ has: false, data: [] });
  downloadslist.set({ has: false, data: [] });
  torrentinfo.set({} as DlObject);
  istrntlocked.set(false);
  s3status.set({ ready: false, remote_torrents: 0 });
  s3archive.set({});
}

let handleAuthFailure = () => {
  manualDisconnect = true;
  connectionEpoch++;
  clearReconnectTimer();
  rejectAllWaiters('Session expired');
  disposeSocket();
  clearAuthState(false);
  if (typeof window !== 'undefined' && window.location.pathname !== '/signin') {
    try {
      sessionStorage.setItem('exa_redirect', window.location.pathname + window.location.search);
    } catch (err) {
      console.warn('Could not preserve redirect target', err);
    }
  }
  slocation.goto('/signin');
};

let scheduleReconnect = () => {
  if (manualDisconnect) {
    return;
  }
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }
  if (reconnectTimer !== null) {
    return;
  }
  const delay = Math.min(MAX_RECONNECT_DELAY, BASE_RECONNECT_DELAY * 2 ** Math.min(reconnectAttempts, 5));
  reconnectAttempts++;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    Connect();
  }, delay);
};

let verifySessionAndReconnect = async () => {
  const epoch = connectionEpoch;
  try {
    const res = await fetch('/api/auth', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (epoch !== connectionEpoch) {
      return;
    }
    if (res.status === 401 || res.status === 403) {
      handleAuthFailure();
      return;
    }
    if (!res.ok) {
      scheduleReconnect();
      return;
    }
    let data: any = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }
    if (epoch !== connectionEpoch) {
      return;
    }
    const usertype = data?.usertype;
    if (usertype === 'disabled') {
      handleAuthFailure();
      return;
    }
    if (typeof usertype === 'string') {
      localStorage.setItem('exausertype', usertype);
      isAdmin.set(usertype === 'admin');
    }
    scheduleReconnect();
  } catch (err) {
    if (epoch !== connectionEpoch) {
      return;
    }
    console.warn('Could not verify session; will retry connection', err);
    scheduleReconnect();
  }
};

let handleSocketClose = () => {
  pendingSends = [];
  isDisConnected.set(true);
  rejectAllWaiters('Connection closed');
  if (manualDisconnect) {
    return;
  }
  void verifySessionAndReconnect();
};

let wonopenfn = () => {
  reconnectAttempts = 0;
  clearReconnectTimer();
  isDisConnected.set(false);
  localStorage.getItem('exausertype') === 'admin' ? isAdmin.set(true) : isAdmin.set(false);
  flushPendingSends();
  queueMicrotask(() => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      Send({ command: 'gets3status' });
    }
  });
  const curobj = get(slocation);
  if (curobj?.pathname === '/signin') {
    let target = '/';
    try {
      target = sessionStorage.getItem('exa_redirect') || '/';
      sessionStorage.removeItem('exa_redirect');
    } catch (err) {
      console.warn('Could not read redirect target', err);
    }
    slocation.goto(target);
  }
};

let werrorfn = (event?: Event) => {
  console.warn('WebSocket connection error', event);
};

export let Connect = () => {
  manualDisconnect = false;
  clearReconnectTimer();
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }
  connectionEpoch++;
  const ws = new WebSocket((window.location.protocol === 'https:' ? 'wss://' : 'ws://') + window.location.host + '/api/socket');
  socket = ws;

  ws.onopen = () => {
    if (ws !== socket) {
      return;
    }
    wonopenfn();
  };
  ws.onmessage = (event) => {
    if (ws !== socket) {
      return;
    }
    SocketHandler(event);
  };
  ws.onclose = () => {
    if (ws !== socket) {
      return;
    }
    handleSocketClose();
  };
  ws.onerror = (event) => {
    if (ws !== socket) {
      return;
    }
    werrorfn(event);
  };
};

export let Disconnect = () => {
  manualDisconnect = true;
  connectionEpoch++;
  clearReconnectTimer();
  pendingSends = [];
  rejectAllWaiters('Disconnected');
  disposeSocket();
  isDisConnected.set(true);
};

const finishSignIn = async (res: Response, username: string) => {
  clearNostrSecretKey();
  let data: any;
  try {
    data = await res.json();
  } catch (err) {
    throw new Error('Invalid server response');
  }
  if (data?.usertype === 'disabled') {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    } catch (err) {
      console.warn('Could not clear disabled session', err);
    }
    throw new Error('This account is disabled');
  }
  localStorage.setItem('exausername', username);
  localStorage.setItem('exausertype', data?.usertype ?? 'user');
  localStorage.removeItem('exasession');
  localStorage.removeItem('exapassword');
  isAdmin.set(data?.usertype === 'admin');
  manualDisconnect = true;
  connectionEpoch++;
  clearReconnectTimer();
  disposeSocket();
  Connect();
};

export let SignIn = async (username: string, password: string) => {
  let res: Response;
  try {
    res = await fetch('/api/auth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data1: username, data2: password })
    });
  } catch (err) {
    throw new Error('Unable to reach server');
  }
  if (!res.ok) {
    if (res.status === 429) {
      throw new Error('Too many authentication attempts. Try again later.');
    }
    if (res.status === 400 || res.status === 401) {
      throw new Error('Invalid username or password');
    }
    throw new Error('Error Authenticating');
  }
  await finishSignIn(res, username);
};

type NostrProvider = {
  getPublicKey: () => Promise<string>;
  signEvent: (event: { pubkey: string; kind: number; created_at: number; tags: string[][]; content: string }) => Promise<unknown>;
};

const requestNostrChallenge = async (): Promise<string> => {
  let challengeRes: Response;
  try {
    challengeRes = await fetch('/api/nostr/auth', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store'
    });
  } catch (err) {
    throw new Error('Unable to reach server');
  }
  if (!challengeRes.ok) {
    if (challengeRes.status === 429) {
      throw new Error('Too many authentication attempts. Try again later.');
    }
    throw new Error('Error Authenticating');
  }
  let challengeData: any;
  try {
    challengeData = await challengeRes.json();
  } catch (err) {
    throw new Error('Invalid server response');
  }
  const challenge = challengeData?.challenge;
  if (typeof challenge !== 'string' || !challenge) {
    throw new Error('Invalid server response');
  }
  return challenge;
};

const submitNostrAuth = async (signedEvent: unknown, pubkey: string) => {
  let res: Response;
  try {
    res = await fetch('/api/nostr/auth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signedEvent)
    });
  } catch (err) {
    throw new Error('Unable to reach server');
  }
  if (!res.ok) {
    if (res.status === 429) {
      throw new Error('Too many authentication attempts. Try again later.');
    }
    if (res.status === 400 || res.status === 401) {
      throw new Error('Nostr authentication failed');
    }
    throw new Error('Error Authenticating');
  }
  await finishSignIn(res, pubkey);
};

export let SignInWithNostr = async () => {
  const provider = (window as unknown as { nostr?: NostrProvider }).nostr;
  if (!provider?.getPublicKey || !provider?.signEvent) {
    throw new Error('Nostr extension not found');
  }
  let pubkey: string;
  try {
    pubkey = await provider.getPublicKey();
  } catch (err) {
    throw new Error('Could not read Nostr public key');
  }
  if (!pubkey) {
    throw new Error('Could not read Nostr public key');
  }
  const challenge = await requestNostrChallenge();
  let signedEvent: unknown;
  try {
    signedEvent = await provider.signEvent({
      pubkey,
      kind: 22242,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ['relay', window.location.origin],
        ['challenge', challenge]
      ],
      content: ''
    });
  } catch (err) {
    throw new Error('Nostr signing was cancelled');
  }
  if (!signedEvent) {
    throw new Error('Nostr signing failed');
  }
  await submitNostrAuth(signedEvent, pubkey);
};

export let SignInWithNsec = async (nsec: string) => {
  let secretKey: Uint8Array;
  try {
    const decoded = nip19.decode(nsec.trim());
    if (decoded.type !== 'nsec') {
      throw new Error('not an nsec key');
    }
    secretKey = decoded.data as Uint8Array;
  } catch (err) {
    throw new Error('Invalid nsec key');
  }
  let pubkey: string;
  try {
    pubkey = getPublicKey(secretKey);
  } catch (err) {
    throw new Error('Invalid nsec key');
  }
  const challenge = await requestNostrChallenge();
  let signedEvent: unknown;
  try {
    signedEvent = finalizeEvent(
      {
        kind: 22242,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['relay', window.location.origin],
          ['challenge', challenge]
        ],
        content: ''
      },
      secretKey
    );
  } catch (err) {
    secretKey.fill(0);
    throw new Error('Nostr signing failed');
  }
  try {
    await submitNostrAuth(signedEvent, pubkey);
  } catch (err) {
    secretKey.fill(0);
    throw err;
  }
  clearNostrSecretKey();
  setNostrSecretKey(secretKey);
};

export interface NostrEventTemplate {
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
}

export let SignNostrEvent = async (template: NostrEventTemplate) => {
  const loggedInPubkey = readStoredPreference('exausername') ?? '';
  if (!/^[0-9a-f]{64}$/i.test(loggedInPubkey)) {
    throw new Error('Nostr signer unavailable');
  }
  const provider = (window as unknown as { nostr?: NostrProvider }).nostr;
  if (provider?.getPublicKey && provider?.signEvent) {
    try {
      const pubkey = await provider.getPublicKey();
      if (pubkey.toLowerCase() === loggedInPubkey.toLowerCase()) {
        return await provider.signEvent({ ...template, pubkey });
      }
    } catch (err) {
      console.warn('Could not use the Nostr extension signer', err);
    }
  }
  if (nostrSecretKey && getPublicKey(nostrSecretKey).toLowerCase() === loggedInPubkey.toLowerCase()) {
    return finalizeEvent(template, nostrSecretKey);
  }
  throw new Error('Nostr signer unavailable');
};

export let FetchNostrProfile = async (refresh = false) => {
  const username = readStoredPreference('exausername') ?? '';
  if (!/^[0-9a-f]{64}$/i.test(username)) {
    nostrProfile.set(null);
    return null;
  }
  try {
    const res = await fetch(`/api/nostr/profile${refresh ? '?refresh=1' : ''}`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (!res.ok) {
      return null;
    }
    const data = await res.json();
    const profile = data?.profile;
    if (profile && typeof profile === 'object') {
      const normalized = profile as NostrProfile;
      nostrProfile.set(normalized);
      return normalized;
    }
  } catch (err) {
    console.warn('Could not fetch Nostr profile', err);
  }
  nostrProfile.set(null);
  return null;
};

export let SocketHandler = (event: MessageEvent) => {
  console.log('On Message:', event.data);
  if (typeof event.data !== 'string' || event.data.trim().length === 0) {
    console.warn('Ignoring empty websocket frame');
    return;
  }
  let msg: any;
  try {
    msg = JSON.parse(event.data);
  } catch (err) {
    console.warn('Ignoring malformed websocket frame', err);
    return;
  }
  if (msg === null || typeof msg !== 'object') {
    console.warn('Ignoring non-object websocket frame');
    return;
  }
  console.log(msg);
  settleResponseWaiters(msg as RespObject);

  switch (msg.type) {
    case 'resp': {
      const resp = msg as RespObject;
      if ((resp.state === 'error' || resp.state === 'success') && !isS3FormResponse(resp.message || '')) {
        pushToast(resp.state, resp.message || resp.state);
      }
      addNotification(resp);
      break;
    }
    case 'nfn': {
      const nfn = msg as RespObject;
      if (nfn.state === 'error') {
        pushToast('error', nfn.message || 'Error');
      }
      addNotification(nfn);
      break;
    }
    case 'torrentstream':
      if (!(msg.data == null)) {
        terrormsg.set({ has: false, msg: '' });
        downloadslist.set({ has: true, data: msg.data as DlObject[] });
      } else {
        terrormsg.set({ has: true, msg: 'No Torrents' });
        downloadslist.set({ has: true, data: [] as DlObject[] });
      }
      break;
    case 'torrentinfo':
      if (!(msg.data == null)) {
        terrormsg.set({ has: false, msg: '' });
        torrentinfo.set({
          infohash: msg.data?.infohash,
          name: msg.data?.name,
          bytescompleted: msg.data?.bytescompleted,
          bytesmissing: msg.data?.bytesmissing,
          length: msg.data?.length,
          state: msg.data?.state,
          seeding: msg.data?.seeding,
          remote: msg.data?.remote
        } as DlObject);
      } else {
        terrormsg.set({ has: true, msg: 'No Torrent Info' });
        torrentinfo.set({} as DlObject);
      }
      break;
    case 'torrentinfostat':
      if (!(msg.data == null)) {
        torctime.set({
          addedat: msg.data?.AddedAt ?? '',
          startedat: msg.data?.StartedAt ?? ''
        });
      } else {
        torctime.set({ addedat: '', startedat: '' });
      }
      break;
    case 'torrentstats':
      console.log(msg);
      if (!(msg.data == null)) {
        torrentstats.set(msg.data as TorrentStats);
      } else {
        torrentstats.set({} as TorrentStats);
      }
      break;
    case 'fsdirinfo':
      console.log(msg);
      if (!(msg.data == null)) {
        fsdirinfo.set(msg.data as FsFile[]);
      } else {
        fsdirinfo.set([]);
      }
      break;
    case 'torrentfiles':
      console.log(msg);
      if (!(msg.data == null)) {
        torrentfiles.set(msg.data as TorrentFile[]);
      } else {
        torrentfiles.set([]);
      }
      break;
    case 'torrentmetainfo':
      const linkSource = `data:application/x-bittorrent;base64,${msg?.data}`;
      const downloadLink = document.createElement('a');
      downloadLink.href = linkSource;
      downloadLink.download = `${msg?.infohash}.torrent`;
      downloadLink.click();
      break;
    case 'torrentfileinfo':
      console.log(msg);
      if (!(msg.data == null)) {
        torrentfileinfo.set(msg.data as TorrentFile);
      } else {
        torrentfileinfo.set({} as TorrentFile);
      }
      break;
    case 'fsfileinfo':
      console.log(msg);
      if (!(msg.data == null)) {
        fsfileinfo.set(msg.data as FsFile);
      } else {
        fsfileinfo.set({} as FsFile);
      }
      break;
    case 'usersfortorrent':
      console.log(msg);
      if (!(msg.data == null)) {
        usersfortorrent.set(msg.data as string[]);
      } else {
        usersfortorrent.set([]);
      }
      break;
    case 'torrentsforuser':
      console.log(msg);
      if (!(msg.data == null)) {
        torrentsforuser.set(msg.data as string[]);
      } else {
        torrentsforuser.set([]);
      }
      break;
    case 'torcstatus':
      console.log(msg);
      if (!(msg.data == null)) {
        torcstatus.set(msg.data as TorrentStats);
      } else {
        torcstatus.set({});
      }
      break;
    case 'torrentlockstate':
      console.log(msg);
      if (!(msg.data == null)) {
        istrntlocked.set(msg.data === true);
      } else {
        istrntlocked.set(false);
      }
      break;
    case 'userconn':
      console.log(msg);
      if (!(msg.data == null)) {
        userconnlist.set(msg.data as UserConn[]);
      } else {
        userconnlist.set([] as UserConn[]);
      }
      break;
    case 'users':
      console.log(msg);
      if (!(msg.data == null)) {
        userlist.set(msg.data as Userrepr[]);
      } else {
        userlist.set([] as Userrepr[]);
      }
      break;
    case 'engconf':
      console.log(msg);
      if (!(msg.data == null)) {
        engconfig.set(msg.data as TorcSettings);
      } else {
        engconfig.set({} as TorcSettings);
      }
      break;
    case 's3config':
      if (!(msg.data == null)) {
        s3config.set(msg.data as S3ConfigView);
      } else {
        s3config.set({} as S3ConfigView);
      }
      break;
    case 's3status':
      if (!(msg.data == null)) {
        s3status.set(msg.data as S3Status);
      } else {
        s3status.set({ ready: false, remote_torrents: 0 });
      }
      break;
    case 's3archive': {
      const infohash = typeof msg.infohash === 'string' ? msg.infohash : '';
      if (!infohash) {
        break;
      }
      s3archive.update((list) => {
        const next = { ...list };
        if (msg.data == null) {
          delete next[infohash];
        } else {
          const status = msg.data as S3ArchiveStatus;
          next[infohash] = { ...status, infohash: status.infohash || infohash };
        }
        return next;
      });
      break;
    }
    case 'machinfo':
      console.log(msg);
      if (!(msg.data == null)) {
        hasMachinfo.set(true);
        machinfo.set(msg.data as DevInfo);
      } else {
        machinfo.set({} as DevInfo);
      }
      break;
    case 'machstats':
      console.log(msg);
      if (!(msg.data == null)) {
        machstats.set(msg.data as DevStats);
      } else {
        machstats.set({} as DevStats);
      }
      break;
    case 'diskusage':
      console.log(msg);
      if (!(msg.data == null)) {
        diskstats.set(msg.data as DiskStats);
      } else {
        diskstats.set({} as DiskStats);
      }
      break;
    case 'version':
      console.log(msg);
      if (!(msg.data == null)) {
        versionchecked.set(true);
        versionstr.set(msg.data as string);
      } else {
        versionstr.set('');
      }
      break;
    case 'nooftrackersintrackerdb':
      console.log(msg);
      if (!(msg.data == null)) {
        nooftrackersintrackerdb.set(msg.data as number);
      } else {
        nooftrackersintrackerdb.set(0);
      }
      break;
    case 'downloadtoken':
      if (typeof msg.data === 'string') {
        downloadToken.set(msg.data);
      } else {
        downloadToken.set('');
      }
      break;
  }
};

export let SignOut = async () => {
  manualDisconnect = true;
  connectionEpoch++;
  clearReconnectTimer();
  pendingSends = [];
  rejectAllWaiters('Signed out');
  try {
    await fetch('/api/logout', {
      method: 'POST',
      credentials: 'same-origin'
    });
  } catch (err) {
    console.log(err);
  }
  disposeSocket();
  clearAuthState(true);
  try {
    sessionStorage.removeItem('exa_redirect');
  } catch (err) {
    console.warn('Could not clear redirect target', err);
  }
  slocation.goto('/signin');
};

export let Send = (value: any) => {
  console.log('sending ', value);
  const current = socket;
  if (current?.readyState === WebSocket.OPEN) {
    try {
      current.send(JSON.stringify(value));
    } catch (err) {
      console.warn('Failed to send websocket message', err);
    }
    return;
  }
  if (manualDisconnect || get(isDisConnected)) {
    console.warn('Not connected; dropping websocket message', value);
    return;
  }
  queueSend(value);
  if (current?.readyState !== WebSocket.CONNECTING) {
    Connect();
  }
};

export function WaitForResponse(predicate: (msg: RespObject) => boolean, timeoutMs: number = RESPONSE_TIMEOUT): Promise<RespObject> {
  return new Promise((resolve, reject) => {
    const waiter: ResponseWaiter = {
      predicate,
      resolve,
      reject,
      timer: setTimeout(() => {
        responseWaiters.delete(waiter);
        reject(new Error('Timed out waiting for server response'));
      }, timeoutMs)
    };
    responseWaiters.add(waiter);
  });
}

export let RequestAndWait = (payload: any, predicate: (msg: RespObject) => boolean, timeoutMs: number = RESPONSE_TIMEOUT): Promise<RespObject> => {
  const wait = WaitForResponse(predicate, timeoutMs);
  Send(payload);
  return wait;
};

export let WaitForTorrentAction = (infohash: string, successMessage: string, timeoutMs: number = RESPONSE_TIMEOUT): Promise<RespObject> => {
  return WaitForResponse((msg) => msg.infohash === infohash && ((msg.type === 'resp' && msg.state === 'success' && msg.message === successMessage) || ((msg.type === 'resp' || msg.type === 'nfn') && msg.state === 'error')), timeoutMs);
};

export let safeNumber = (value: number | null | undefined): number => {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
};

export let safeRatio = (numerator: number | null | undefined, denominator: number | null | undefined): number => {
  const n = safeNumber(numerator);
  const d = safeNumber(denominator);
  if (d <= 0) {
    return 0;
  }
  const ratio = n / d;
  return Number.isFinite(ratio) ? ratio : 0;
};

export let progressPercent = (completed: number | null | undefined, length: number | null | undefined): number => {
  const c = safeNumber(completed);
  const l = safeNumber(length);
  if (l <= 0) {
    return 0;
  }
  const percent = (c / l) * 100;
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
};

export let encodePathSegments = (filepath: string): string => {
  return filepath
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
};

export let apiFileUrl = (kind: 'torrent' | 'stream', infohash: string, filepath: string, options: { dl?: string; token?: string } = {}): string => {
  let url = `/api/${kind}/${encodeURIComponent(infohash)}/${encodePathSegments(filepath ?? '')}`;
  const params = new URLSearchParams();
  if (options.dl !== undefined) {
    params.set('dl', options.dl);
  }
  if (options.token !== undefined) {
    params.set('token', options.token);
  }
  const query = params.toString();
  if (query.length > 0) {
    url += `?${query}`;
  }
  return url;
};

export let fileSize = (b: number | null | undefined) => {
  if (typeof b !== 'number' || !Number.isFinite(b)) {
    return '0 B';
  }
  let value = b;
  let u = 0;
  const s = 1024;
  while ((value >= s || -value >= s) && u < ' KMGTPEZY'.length - 1) {
    value /= s;
    u++;
  }
  return (u ? value.toFixed(3) + ' ' : value) + ' KMGTPEZY'[u] + 'B';
};

export let fileType = (filepath: string): string => {
  let ext = filepath.split('.').pop() ?? '';
  let vidext = ['webm', 'mkv', 'flv', 'vob', 'ogv', 'ogg', 'rrc', 'gifv', 'mng', 'mov', 'avi', 'qt', 'wmv', 'yuv', 'rm', 'asf', 'amv', 'mp4', 'm4p', 'm4v', 'mpg', 'mp2', 'mpeg', 'mpe', 'mpv', 'm4v', 'svi', '3gp', '3g2', 'mxf', 'roq', 'nsv', 'flv', 'f4v', 'f4p', 'f4a', 'f4b'];
  let audext = ['aac', 'aiff', 'ape', 'au', 'flac', 'gsm', 'it', 'm3u', 'm4a', 'mid', 'mod', 'mp3', 'mpa', 'pls', 'ra', 's3m', 'sid', 'wav', 'wma', 'xm'];
  if (vidext.includes(ext)) {
    return 'video';
  } else if (audext.includes(ext)) {
    return 'audio';
  }
  return 'unknown';
};
