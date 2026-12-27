import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import Dashboard from './Dashboard';

const { sendMock, pushToastMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  pushToastMock: vi.fn()
}));

vi.mock('../partials/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../partials/core')>();
  return {
    ...actual,
    Send: sendMock,
    pushToast: pushToastMock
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
    fireEvent.change(screen.getByLabelText('Magnet link or infohash'), {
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

    fireEvent.change(screen.getByLabelText('Magnet link or infohash'), {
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

    expect(await screen.findByLabelText('Magnet link or infohash')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Store pieces in S3 (remote)' })).toBeNull();
  });
});
