import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import Dashboard from './Dashboard';

const { sendMock, pushToastMock, requestAndWaitMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  pushToastMock: vi.fn(),
  requestAndWaitMock: vi.fn()
}));

vi.mock('../partials/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../partials/core')>();
  return {
    ...actual,
    Send: sendMock,
    pushToast: pushToastMock,
    RequestAndWait: requestAndWaitMock
  };
});

import { adminmode, diskstats, dontstart, downloadslist, isAdmin, machstats, s3status, terrormsg } from '../partials/core';
import type { DevStats, DiskStats } from '../partials/core';

function renderDashboard() {
  return render(
    <AppTheme>
      <Dashboard />
    </AppTheme>
  );
}

describe('Dashboard S3 remote add flow', () => {
  beforeEach(() => {
    sendMock.mockReset();
    pushToastMock.mockReset();
    requestAndWaitMock.mockReset();
    requestAndWaitMock.mockResolvedValue({ type: 'resp', state: 'success', message: 'torrent added from URL' });
    isAdmin.set(false);
    adminmode.set(false);
    dontstart.set('false');
    downloadslist.set({ has: true, data: [] });
    terrormsg.set({ has: false, msg: '' });
    diskstats.set({} as DiskStats);
    machstats.set({} as DevStats);
    s3status.set({ ready: true, remote_torrents: 0 });
  });

  it('offers remote S3 pieces when S3 is ready and sends data3 only when selected', async () => {
    renderDashboard();

    const remoteSwitch = (await screen.findByRole('switch', { name: 'Store pieces in S3 (remote)' })) as HTMLInputElement;
    fireEvent.change(screen.getByLabelText('Magnet link, infohash, or .torrent URL'), {
      target: { value: 'magnet:?xt=urn:btih:abcdef' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add torrent' }));

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledWith(
        expect.objectContaining({
          command: 'addmagnet',
          data1: 'magnet:?xt=urn:btih:abcdef',
          data2: 'false'
        })
      );
    });
    expect(sendMock.mock.calls.some(([payload]) => payload?.command === 'addmagnet' && !('data3' in payload))).toBe(true);

    fireEvent.change(screen.getByLabelText('Magnet link, infohash, or .torrent URL'), {
      target: { value: 'magnet:?xt=urn:btih:abcdef' }
    });
    fireEvent.click(remoteSwitch);
    fireEvent.click(screen.getByRole('button', { name: 'Add torrent' }));

    await waitFor(() => {
      expect(sendMock).toHaveBeenCalledWith(
        expect.objectContaining({
          command: 'addmagnet',
          data1: 'magnet:?xt=urn:btih:abcdef',
          data2: 'false',
          data3: 'true'
        })
      );
    });
    expect((screen.getByRole('switch', { name: 'Store pieces in S3 (remote)' }) as HTMLInputElement).checked).toBe(false);
  });

  it('hides the remote option when S3 is not ready', async () => {
    s3status.set({ ready: false, remote_torrents: 0 });
    renderDashboard();

    expect(await screen.findByLabelText('Magnet link, infohash, or .torrent URL')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Store pieces in S3 (remote)' })).toBeNull();
  });

  it('adds a torrent from an HTTP(S) URL via addtorrenturl', async () => {
    renderDashboard();
    fireEvent.change(await screen.findByLabelText('Magnet link, infohash, or .torrent URL'), {
      target: { value: 'https://webtorrent.io/torrents/big-buck-bunny.torrent' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add torrent' }));

    await waitFor(() => {
      expect(requestAndWaitMock).toHaveBeenCalledWith(
        expect.objectContaining({
          command: 'addtorrenturl',
          data1: 'https://webtorrent.io/torrents/big-buck-bunny.torrent',
          data2: 'false'
        }),
        expect.any(Function),
        40000
      );
    });
    await waitFor(() => {
      expect(
        (screen.getByLabelText('Magnet link, infohash, or .torrent URL') as HTMLInputElement).value
      ).toBe('');
    });
  });

  it('shows an error when a torrent URL cannot be fetched', async () => {
    requestAndWaitMock.mockResolvedValue({
      type: 'resp',
      state: 'error',
      message: 'unable to add torrent from URL'
    });
    renderDashboard();
    fireEvent.change(await screen.findByLabelText('Magnet link, infohash, or .torrent URL'), {
      target: { value: 'https://example.com/not-a-torrent' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add torrent' }));

    expect(await screen.findByText('Could not fetch the torrent URL.')).toBeTruthy();
  });
});
