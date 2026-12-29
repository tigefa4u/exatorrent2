import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools';

describe('Nostr signer persistence', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.resetModules();
  });

  it('restores the nsec signer from session storage after a reload', async () => {
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);
    localStorage.setItem('exausername', pubkey);
    sessionStorage.setItem('exanostrsecretkey', Array.from(secretKey, (byte) => byte.toString(16).padStart(2, '0')).join(''));

    const core = await import('./core');
    const event = (await core.SignNostrEvent({
      kind: 1,
      created_at: 1700000000,
      tags: [],
      content: 'hello after reload'
    })) as { pubkey: string; content: string; sig: string };

    expect(event.pubkey).toBe(pubkey);
    expect(event.content).toBe('hello after reload');
    expect(event.sig).toHaveLength(128);
  });
});
