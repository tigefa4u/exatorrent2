import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import Settings from './Settings';

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn() }));

vi.mock('../partials/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../partials/core')>();
  return {
    ...actual,
    Send: sendMock
  };
});

import { diskstats, isAdmin } from '../partials/core';

function renderSettings() {
  return render(
    <AppTheme>
      <Settings />
    </AppTheme>
  );
}

describe('Settings disk usage', () => {
  beforeEach(() => {
    sendMock.mockReset();
    isAdmin.set(false);
    diskstats.set({ total: 1000, free: 400, used: 600, usedPercent: 60 });
  });

  it('animates the disk usage progress meter to the reported percentage', async () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Expand Disk Usage' }));
    expect(sendMock).toHaveBeenCalledWith({ command: 'diskusage' });

    const meter = await screen.findByRole('progressbar', { name: 'Disk Usage' });
    await waitFor(
      () => {
        expect(meter.getAttribute('aria-valuenow')).toBe('60');
      },
      { timeout: 2000 }
    );
  });
});
