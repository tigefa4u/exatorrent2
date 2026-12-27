import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import S3SettingsForm from './S3SettingsForm';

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

import { s3config } from '../partials/core';
import type { S3ConfigView } from '../partials/core';

const baseConfig: S3ConfigView = {
  enabled: true,
  endpoint: 'https://s3.example.com',
  region: 'us-east-1',
  bucket: 'exatorrent',
  prefix: 'pieces',
  path_style: true,
  access_key_id: 'access-key',
  secret_access_key: 'should-never-be-shown',
  secret_access_key_set: true,
  guard: 'StableEtag',
  assembly_bytes: 268435456,
  read_cache_bytes: 134217728,
  read_window: 4,
  get_workers: 32,
  put_workers: 32,
  archive_auto: false,
  ready: true,
  remote_torrents: 2,
  restart_required: false
};

function renderForm() {
  return render(
    <AppTheme>
      <S3SettingsForm />
    </AppTheme>
  );
}

describe('S3SettingsForm', () => {
  beforeEach(() => {
    s3config.set({ ...baseConfig });
    requestAndWaitMock.mockReset();
    pushToastMock.mockReset();
  });

  it('renders the saved configuration in a structured form', async () => {
    renderForm();

    expect(((await screen.findByLabelText('Endpoint')) as HTMLInputElement).value).toBe('https://s3.example.com');
    expect((screen.getByLabelText('Region') as HTMLInputElement).value).toBe('us-east-1');
    expect((screen.getByLabelText('Bucket') as HTMLInputElement).value).toBe('exatorrent');
    expect((screen.getByLabelText('Prefix') as HTMLInputElement).value).toBe('pieces');
    expect((screen.getByLabelText('Access key ID') as HTMLInputElement).value).toBe('access-key');
    expect((screen.getByLabelText('Guard') as HTMLSelectElement).value).toBe('StableEtag');
    expect((screen.getByLabelText('Assembly bytes') as HTMLInputElement).value).toBe('268435456');
    expect((screen.getByLabelText('Read window') as HTMLInputElement).value).toBe('4');
    expect(screen.getByRole('switch', { name: 'Enable S3' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Path-style addressing' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Archive completed torrents automatically' })).toBeTruthy();
    expect(screen.getByText('2 remote torrents')).toBeTruthy();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('never displays the saved secret and keeps it when the field is blank', async () => {
    renderForm();

    const secret = (await screen.findByLabelText('Secret access key')) as HTMLInputElement;
    expect(secret.value).toBe('');
    expect(secret.type).toBe('password');
    expect(secret.placeholder).toBe('Leave blank to keep the saved secret.');
    expect(screen.getByText('A secret access key is stored. Leave blank to keep it.')).toBeTruthy();
    expect(document.body.textContent ?? '').not.toContain('should-never-be-shown');
  });

  it('saves the configuration as base64 JSON with an admin operation flag', async () => {
    requestAndWaitMock.mockResolvedValueOnce({
      type: 'resp',
      state: 'success',
      message: 'S3 configuration saved'
    });
    renderForm();

    fireEvent.change(await screen.findByLabelText('Bucket'), { target: { value: 'new-bucket' } });
    fireEvent.change(screen.getByLabelText('Guard'), { target: { value: 'Version' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(requestAndWaitMock).toHaveBeenCalledTimes(1);
    });
    const payload = requestAndWaitMock.mock.calls[0]?.[0];
    expect(payload).toMatchObject({ command: 'sets3config', aop: 1 });
    const decoded = JSON.parse(window.atob(payload.data1)) as S3ConfigView;
    expect(decoded.endpoint).toBe('https://s3.example.com');
    expect(decoded.bucket).toBe('new-bucket');
    expect(decoded.prefix).toBe('pieces');
    expect(decoded.path_style).toBe(true);
    expect(decoded.access_key_id).toBe('access-key');
    expect(decoded.secret_access_key).toBe('');
    expect(decoded.guard).toBe('Version');
    expect(decoded.assembly_bytes).toBe(268435456);
    expect(decoded.read_cache_bytes).toBe(134217728);
    expect(decoded.read_window).toBe(4);
    expect(decoded.get_workers).toBe(32);
    expect(decoded.put_workers).toBe(32);
    expect(decoded.archive_auto).toBe(false);
    expect(pushToastMock).toHaveBeenCalledWith('success', 'S3 configuration saved');
    expect(await screen.findByText('S3 configuration saved')).toBeTruthy();
  });

  it('tests the current form values as base64 JSON with an admin operation flag', async () => {
    requestAndWaitMock.mockResolvedValueOnce({
      type: 'resp',
      state: 'success',
      message: 'S3 connection test passed'
    });
    renderForm();

    fireEvent.change(await screen.findByLabelText('Endpoint'), { target: { value: 'https://minio.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));

    await waitFor(() => {
      expect(requestAndWaitMock).toHaveBeenCalledTimes(1);
    });
    const payload = requestAndWaitMock.mock.calls[0]?.[0];
    expect(payload).toMatchObject({ command: 'tests3', aop: 1 });
    const decoded = JSON.parse(window.atob(payload.data1)) as S3ConfigView;
    expect(decoded.endpoint).toBe('https://minio.example.com');
    expect(decoded.bucket).toBe('exatorrent');
    expect(decoded.secret_access_key).toBe('');
    expect(await screen.findByText('S3 connection test passed')).toBeTruthy();
    expect(pushToastMock).toHaveBeenCalledWith('success', 'S3 connection test passed');
  });

  it('validates numeric fields and guard selection before sending', async () => {
    renderForm();

    fireEvent.change(await screen.findByLabelText('Assembly bytes'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Read cache bytes'), { target: { value: '-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));

    expect(await screen.findByText('Enter a positive whole number.')).toBeTruthy();
    expect(screen.getByText('Enter zero or a positive whole number.')).toBeTruthy();
    expect(requestAndWaitMock).not.toHaveBeenCalled();
  });

  it('shows the restart warning reported by the server', async () => {
    requestAndWaitMock.mockResolvedValueOnce({
      type: 'resp',
      state: 'success',
      message: 'S3 configuration saved; restart exatorrent to apply runtime changes'
    });
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Restart exatorrent to apply the saved S3 configuration.')).toBeTruthy();
    expect(pushToastMock).toHaveBeenCalledWith('success', 'S3 configuration saved; restart exatorrent to apply runtime changes');
  });
});
