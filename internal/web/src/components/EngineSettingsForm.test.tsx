import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import EngineSettingsForm from './EngineSettingsForm';

const { requestAndWaitMock, pushToastMock } = vi.hoisted(() => ({
  requestAndWaitMock: vi.fn(),
  pushToastMock: vi.fn()
}));

vi.mock('../partials/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../partials/core')>();
  return {
    ...actual,
    RequestAndWait: requestAndWaitMock,
    pushToast: pushToastMock
  };
});

import { engconfig } from '../partials/core';
import type { TorcSettings } from '../partials/core';

const baseConfig: TorcSettings = {
  disableonlinecache: false,
  onlinecacheurl: '',
  trackerrefreshinterval: 60,
  trackerlisturls: ['https://example.com/trackers.txt'],
  disallowtrackersforuser: false,
  disallowtrackersforcache: false,
  globalseedratio: 0,
  seedratiocheckinterval: 150,
  dontremovecacheinfo: false,
  lockbydefault: false,
  listencompletion: false,
  hookposturl: '',
  notifyoncomplete: false,
  transcodeoncomplete: false,
  transcodeffmpegpath: 'ffmpeg',
  transcodevaapidevice: '/dev/dri/renderD128',
  transcodeqp: 22,
  transcodedeletesource: false
};

describe('EngineSettingsForm', () => {
  beforeEach(() => {
    engconfig.set({ ...baseConfig, trackerlisturls: [...baseConfig.trackerlisturls] });
    requestAndWaitMock.mockReset();
    pushToastMock.mockReset();
  });

  it('renders a structured form instead of a raw JSON textarea', async () => {
    render(
      <AppTheme>
        <EngineSettingsForm />
      </AppTheme>
    );

    expect(await screen.findByLabelText('Tracker refresh interval (minutes)')).toBeTruthy();
    expect(document.querySelector('textarea')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Disable local cache' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Lock new torrents by default' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Transcode completed torrents' })).toBeTruthy();
    expect((await screen.findByLabelText('FFmpeg path') as HTMLInputElement).value).toBe('ffmpeg');
    expect((screen.getByLabelText('VAAPI render device') as HTMLInputElement).value).toBe('/dev/dri/renderD128');
    expect((screen.getByLabelText('HEVC QP') as HTMLInputElement).value).toBe('22');
    expect((screen.getByLabelText('Tracker list URL 1') as HTMLInputElement).value).toBe('https://example.com/trackers.txt');
  });

  it('validates numeric fields before sending an update', async () => {
    render(
      <AppTheme>
        <EngineSettingsForm />
      </AppTheme>
    );

    fireEvent.change(await screen.findByLabelText('Tracker refresh interval (minutes)'), {
      target: { value: '0' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    expect((await screen.findAllByText('Enter a positive whole number.')).length).toBeGreaterThan(0);
    expect(requestAndWaitMock).not.toHaveBeenCalled();
  });

  it('submits the typed config as base64 JSON and reports success', async () => {
    requestAndWaitMock.mockResolvedValueOnce({
      type: 'resp',
      state: 'success',
      message: 'New Torrent Config File has been set successfully'
    });
    render(
      <AppTheme>
        <EngineSettingsForm />
      </AppTheme>
    );

    fireEvent.change(await screen.findByLabelText('Tracker refresh interval (minutes)'), {
      target: { value: '30' }
    });
    fireEvent.click(screen.getByRole('switch', { name: 'Transcode completed torrents' }));
    fireEvent.change(screen.getByLabelText('HEVC QP'), { target: { value: '24' } });
    fireEvent.change(screen.getByLabelText('VAAPI render device'), { target: { value: '/dev/dri/renderD129' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    await waitFor(() => {
      expect(requestAndWaitMock).toHaveBeenCalledTimes(1);
    });
    const payload = requestAndWaitMock.mock.calls[0]?.[0];
    expect(payload).toMatchObject({ command: 'updateconfig', aop: 1 });
    const decoded = JSON.parse(window.atob(payload.data1)) as TorcSettings;
    expect(decoded.trackerrefreshinterval).toBe(30);
    expect(decoded.trackerlisturls).toEqual(['https://example.com/trackers.txt']);
    expect(decoded.lockbydefault).toBe(false);
    expect(decoded.transcodeoncomplete).toBe(true);
    expect(decoded.transcodeffmpegpath).toBe('ffmpeg');
    expect(decoded.transcodevaapidevice).toBe('/dev/dri/renderD129');
    expect(decoded.transcodeqp).toBe(24);
    expect(decoded.transcodedeletesource).toBe(false);
    expect(await screen.findByText('Engine settings saved.')).toBeTruthy();
  });

  it('validates transcode QP and required paths', async () => {
    render(
      <AppTheme>
        <EngineSettingsForm />
      </AppTheme>
    );

    fireEvent.change(await screen.findByLabelText('HEVC QP'), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(await screen.findByText('Enter a whole number between 1 and 51.')).toBeTruthy();
    expect(requestAndWaitMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('HEVC QP'), { target: { value: '24' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Transcode completed torrents' }));
    fireEvent.change(screen.getByLabelText('FFmpeg path'), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(await screen.findByText('FFmpeg path is required when transcoding is enabled.')).toBeTruthy();
    expect(requestAndWaitMock).not.toHaveBeenCalled();
  });
});
