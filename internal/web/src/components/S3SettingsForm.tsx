import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Divider, Stack, Switch, TextField, Typography } from '@mui/material';
import { translateServerMessage, useTranslation } from '../i18n';
import { pushToast, RequestAndWait, s3config, Send } from '../partials/core';
import type { S3ConfigView, S3GuardMode } from '../partials/core';
import { useStore } from '../useStore';

interface S3FormState {
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  path_style: boolean;
  access_key_id: string;
  secret_access_key: string;
  guard: S3GuardMode;
  assembly_bytes: string;
  read_cache_bytes: string;
  read_window: string;
  get_workers: string;
  put_workers: string;
  archive_auto: boolean;
}

interface S3ConfigPayload {
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  path_style: boolean;
  access_key_id: string;
  secret_access_key: string;
  guard: S3GuardMode;
  assembly_bytes: number;
  read_cache_bytes: number;
  read_window: number;
  get_workers: number;
  put_workers: number;
  archive_auto: boolean;
}

type FormErrors = Partial<Record<keyof S3FormState, string>>;

const DEFAULT_ASSEMBLY_BYTES = 256 * 1024 * 1024;
const DEFAULT_READ_CACHE_BYTES = 128 * 1024 * 1024;
const DEFAULT_READ_WINDOW = 4;
const DEFAULT_GET_WORKERS = 32;
const DEFAULT_PUT_WORKERS = 32;

const fieldGridSx = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }
} as const;

const fullWidthFieldSx = { gridColumn: { md: 'span 2' } } as const;

function isS3ConfigLoaded(config: S3ConfigView): boolean {
  return typeof config.enabled === 'boolean' && typeof config.secret_access_key_set === 'boolean' && (config.guard === 'StableEtag' || config.guard === 'Version') && typeof config.assembly_bytes === 'number';
}

function numberString(value: number | undefined, fallback: number): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : String(fallback);
}

function toForm(config: S3ConfigView): S3FormState {
  return {
    enabled: Boolean(config.enabled),
    endpoint: config.endpoint ?? '',
    region: config.region ?? 'us-east-1',
    bucket: config.bucket ?? '',
    prefix: config.prefix ?? '',
    path_style: Boolean(config.path_style),
    access_key_id: config.access_key_id ?? '',
    secret_access_key: '',
    guard: config.guard === 'Version' ? 'Version' : 'StableEtag',
    assembly_bytes: numberString(config.assembly_bytes, DEFAULT_ASSEMBLY_BYTES),
    read_cache_bytes: numberString(config.read_cache_bytes, DEFAULT_READ_CACHE_BYTES),
    read_window: numberString(config.read_window, DEFAULT_READ_WINDOW),
    get_workers: numberString(config.get_workers, DEFAULT_GET_WORKERS),
    put_workers: numberString(config.put_workers, DEFAULT_PUT_WORKERS),
    archive_auto: Boolean(config.archive_auto)
  };
}

function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return window.btoa(binary);
}

function parseInteger(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && Number.isInteger(parsed) ? parsed : null;
}

interface SwitchSettingProps {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function SwitchSetting({ label, description, checked, disabled, onChange }: SwitchSettingProps) {
  return (
    <Stack
      direction="row"
      spacing={2}
      sx={{
        p: 1.5,
        minHeight: 86,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 2,
        alignItems: 'center',
        justifyContent: 'space-between'
      }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {description}
        </Typography>
      </Box>
      <Switch checked={checked} disabled={disabled} onChange={(_event, next) => onChange(next)} slotProps={{ input: { 'aria-label': label } }} />
    </Stack>
  );
}

function fieldTitle(label: string) {
  return (
    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
      {label}
    </Typography>
  );
}

export default function S3SettingsForm() {
  const { t } = useTranslation();
  const config = useStore(s3config);
  const loaded = isS3ConfigLoaded(config);
  const [form, setForm] = useState<S3FormState>(() => toForm(config));
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState('');
  const [saved, setSaved] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [restartRequired, setRestartRequired] = useState(Boolean(config.restart_required));
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState('');
  const [testMessage, setTestMessage] = useState('');

  useEffect(() => {
    if (isS3ConfigLoaded(config)) {
      setForm(toForm(config));
      setErrors({});
      setServerError('');
      setRestartRequired(Boolean(config.restart_required));
    } else {
      Send({ command: 'gets3config', aop: 1 });
    }
  }, [config]);

  const translateS3Response = (message: string): string => {
    const testFailedPrefix = 'S3 connection test failed: ';
    if (message.startsWith(testFailedPrefix)) {
      return t('S3 connection test failed: {{error}}', { error: message.slice(testFailedPrefix.length) });
    }
    return translateServerMessage(message);
  };

  const updateField = <K extends keyof S3FormState>(key: K, value: S3FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) {
        return current;
      }
      const next = { ...current };
      delete next[key];
      return next;
    });
    setSaved(false);
    setSavedMessage('');
    setServerError('');
    setTestError('');
    setTestMessage('');
  };

  const validate = (): { payload: S3ConfigPayload | null; nextErrors: FormErrors } => {
    const nextErrors: FormErrors = {};

    if (form.guard !== 'StableEtag' && form.guard !== 'Version') {
      nextErrors.guard = t('Select a valid guard mode.');
    }

    const assemblyBytes = parseInteger(form.assembly_bytes);
    if (assemblyBytes === null || assemblyBytes <= 0) {
      nextErrors.assembly_bytes = t('Enter a positive whole number.');
    }

    const readCacheBytes = parseInteger(form.read_cache_bytes);
    if (readCacheBytes === null || readCacheBytes < 0) {
      nextErrors.read_cache_bytes = t('Enter zero or a positive whole number.');
    }

    const readWindow = parseInteger(form.read_window);
    if (readWindow === null || readWindow <= 0) {
      nextErrors.read_window = t('Enter a positive whole number.');
    }

    const getWorkers = parseInteger(form.get_workers);
    if (getWorkers === null || getWorkers <= 0) {
      nextErrors.get_workers = t('Enter a positive whole number.');
    }

    const putWorkers = parseInteger(form.put_workers);
    if (putWorkers === null || putWorkers <= 0) {
      nextErrors.put_workers = t('Enter a positive whole number.');
    }

    if (Object.keys(nextErrors).length > 0 || assemblyBytes === null || readCacheBytes === null || readWindow === null || getWorkers === null || putWorkers === null) {
      return { payload: null, nextErrors };
    }

    return {
      nextErrors,
      payload: {
        enabled: form.enabled,
        endpoint: form.endpoint.trim(),
        region: form.region.trim(),
        bucket: form.bucket.trim(),
        prefix: form.prefix.trim(),
        path_style: form.path_style,
        access_key_id: form.access_key_id.trim(),
        secret_access_key: form.secret_access_key.trim(),
        guard: form.guard,
        assembly_bytes: assemblyBytes,
        read_cache_bytes: readCacheBytes,
        read_window: readWindow,
        get_workers: getWorkers,
        put_workers: putWorkers,
        archive_auto: form.archive_auto
      }
    };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || testing) {
      return;
    }
    setSaved(false);
    setSavedMessage('');
    setServerError('');
    const { payload, nextErrors } = validate();
    setErrors(nextErrors);
    if (!payload) {
      return;
    }
    setSaving(true);
    try {
      const resp = await RequestAndWait(
        {
          command: 'sets3config',
          data1: encodeBase64Utf8(JSON.stringify(payload)),
          aop: 1
        },
        (msg) => msg.type === 'resp' && (msg.state === 'error' || (msg.state === 'success' && msg.message.startsWith('S3 configuration saved')))
      );
      if (resp.state !== 'success') {
        const message = translateServerMessage(resp.message) || t('Could not save S3 settings');
        setServerError(message);
        pushToast('error', message);
        return;
      }
      const restartRequired = resp.message.includes('restart exatorrent');
      const message = restartRequired ? t('S3 configuration saved; restart exatorrent to apply runtime changes') : t('S3 configuration saved');
      setForm((current) => ({ ...current, secret_access_key: '' }));
      setSaved(true);
      setSavedMessage(message);
      setRestartRequired(restartRequired || Boolean(config.restart_required));
      const secretSet = payload.secret_access_key !== '' || (payload.access_key_id === (config.access_key_id ?? '') && config.secret_access_key_set);
      s3config.update((current) => ({
        ...current,
        ...payload,
        secret_access_key: undefined,
        secret_access_key_set: secretSet,
        restart_required: current.restart_required || restartRequired
      }));
      pushToast('success', message);
    } catch (err) {
      const message = t('Could not save S3 settings: {{error}}', {
        error: err instanceof Error ? err.message : t('connection error')
      });
      setServerError(message);
      pushToast('error', message);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (saving || testing) {
      return;
    }
    setTestError('');
    setTestMessage('');
    setServerError('');
    const { payload, nextErrors } = validate();
    setErrors(nextErrors);
    if (!payload) {
      return;
    }
    setTesting(true);
    try {
      const resp = await RequestAndWait(
        {
          command: 'tests3',
          data1: encodeBase64Utf8(JSON.stringify(payload)),
          aop: 1
        },
        (msg) => msg.type === 'resp' && (msg.state === 'error' || (msg.state === 'success' && msg.message === 'S3 connection test passed'))
      );
      if (resp.state !== 'success') {
        const message = translateS3Response(resp.message) || t('S3 connection test failed');
        setTestError(message);
        pushToast('error', message);
        return;
      }
      const message = translateS3Response(resp.message) || t('S3 connection test passed');
      setTestMessage(message);
      pushToast('success', message);
    } catch (err) {
      const message = t('Could not test S3 connection: {{error}}', {
        error: err instanceof Error ? err.message : t('connection error')
      });
      setTestError(message);
      pushToast('error', message);
    } finally {
      setTesting(false);
    }
  };

  if (!loaded) {
    return (
      <Stack spacing={1.5} sx={{ py: 3, alignItems: 'center' }}>
        <CircularProgress size={24} />
        <Typography variant="body2" color="text.secondary">
          {t('Loading S3 settings…')}
        </Typography>
      </Stack>
    );
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <Stack spacing={2.5}>
        <Typography variant="body2" color="text.secondary">
          {t('Edit the S3 fields below, then save. Secrets are never shown.')}
        </Typography>
        {config.restart_required || restartRequired ? <Alert severity="warning">{t('Restart exatorrent to apply the saved S3 configuration.')}</Alert> : null}
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" color={config.ready ? 'success' : 'default'} label={config.ready ? t('S3 ready') : t('S3 not ready')} />
          <Chip size="small" variant="outlined" label={t('{{count}} remote torrents', { count: typeof config.remote_torrents === 'number' ? config.remote_torrents : 0 })} />
        </Stack>
        {serverError ? <Alert severity="error">{serverError}</Alert> : null}
        {saved ? <Alert severity="success">{savedMessage || t('S3 settings saved.')}</Alert> : null}
        {testError ? <Alert severity="error">{testError}</Alert> : null}
        {testMessage ? <Alert severity="success">{testMessage}</Alert> : null}

        <Stack spacing={1.5}>
          {fieldTitle(t('Connection'))}
          <Box sx={fieldGridSx}>
            <SwitchSetting label={t('Enable S3')} description={t('Use S3-compatible storage for remote pieces and archives.')} checked={form.enabled} disabled={saving || testing} onChange={(checked) => updateField('enabled', checked)} />
            <SwitchSetting label={t('Path-style addressing')} description={t('Use path-style bucket URLs (required by some S3-compatible services).')} checked={form.path_style} disabled={saving || testing} onChange={(checked) => updateField('path_style', checked)} />
            <TextField
              label={t('Endpoint')}
              placeholder="https://s3.example.com"
              value={form.endpoint}
              onChange={(event) => updateField('endpoint', event.target.value)}
              helperText={t('Leave empty to use the AWS default endpoint.')}
              size="small"
              fullWidth
              sx={fullWidthFieldSx}
              disabled={saving || testing}
            />
            <TextField label={t('Region')} placeholder="us-east-1" value={form.region} onChange={(event) => updateField('region', event.target.value)} helperText={t('Region used for signing and bucket selection.')} size="small" fullWidth disabled={saving || testing} />
            <TextField label={t('Bucket')} value={form.bucket} onChange={(event) => updateField('bucket', event.target.value)} helperText={t('Bucket used for remote pieces and archives.')} size="small" fullWidth disabled={saving || testing} />
            <TextField label={t('Prefix')} placeholder="exatorrent" value={form.prefix} onChange={(event) => updateField('prefix', event.target.value)} helperText={t('Optional key prefix inside the bucket.')} size="small" fullWidth disabled={saving || testing} />
          </Box>
        </Stack>

        <Divider />

        <Stack spacing={1.5}>
          {fieldTitle(t('Credentials'))}
          <Box sx={fieldGridSx}>
            <TextField
              label={t('Access key ID')}
              placeholder={t('Optional')}
              value={form.access_key_id}
              onChange={(event) => updateField('access_key_id', event.target.value)}
              helperText={t('Leave empty to use the AWS default credential chain.')}
              autoComplete="off"
              size="small"
              fullWidth
              disabled={saving || testing}
            />
            <TextField
              label={t('Secret access key')}
              type="password"
              placeholder={config.secret_access_key_set ? t('Leave blank to keep the saved secret.') : ''}
              value={form.secret_access_key}
              onChange={(event) => updateField('secret_access_key', event.target.value)}
              helperText={config.secret_access_key_set ? t('A secret access key is stored. Leave blank to keep it.') : t('Stored securely and never shown again.')}
              autoComplete="new-password"
              size="small"
              fullWidth
              disabled={saving || testing}
            />
            <TextField
              select
              label={t('Guard')}
              value={form.guard}
              onChange={(event) => updateField('guard', event.target.value as S3GuardMode)}
              error={Boolean(errors.guard)}
              helperText={errors.guard || t('How uploaded objects are protected from changes.')}
              size="small"
              fullWidth
              disabled={saving || testing}
              slotProps={{ select: { native: true } }}>
              <option value="StableEtag">{t('Stable ETag')}</option>
              <option value="Version">{t('Version ID')}</option>
            </TextField>
          </Box>
        </Stack>

        <Divider />

        <Stack spacing={1.5}>
          {fieldTitle(t('Performance'))}
          <Box sx={fieldGridSx}>
            <TextField
              label={t('Assembly bytes')}
              type="number"
              value={form.assembly_bytes}
              onChange={(event) => updateField('assembly_bytes', event.target.value)}
              error={Boolean(errors.assembly_bytes)}
              helperText={errors.assembly_bytes || t('Bytes buffered while assembling a piece. Must be greater than 0.')}
              size="small"
              fullWidth
              disabled={saving || testing}
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
            />
            <TextField
              label={t('Read cache bytes')}
              type="number"
              value={form.read_cache_bytes}
              onChange={(event) => updateField('read_cache_bytes', event.target.value)}
              error={Boolean(errors.read_cache_bytes)}
              helperText={errors.read_cache_bytes || t('Bytes cached for reads. Must be zero or greater.')}
              size="small"
              fullWidth
              disabled={saving || testing}
              slotProps={{ htmlInput: { min: 0, step: 1 } }}
            />
            <TextField
              label={t('Read window')}
              type="number"
              value={form.read_window}
              onChange={(event) => updateField('read_window', event.target.value)}
              error={Boolean(errors.read_window)}
              helperText={errors.read_window || t('Number of pieces fetched ahead. Must be greater than 0.')}
              size="small"
              fullWidth
              disabled={saving || testing}
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
            />
            <TextField
              label={t('Get workers')}
              type="number"
              value={form.get_workers}
              onChange={(event) => updateField('get_workers', event.target.value)}
              error={Boolean(errors.get_workers)}
              helperText={errors.get_workers || t('Concurrent S3 download workers. Must be greater than 0.')}
              size="small"
              fullWidth
              disabled={saving || testing}
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
            />
            <TextField
              label={t('Put workers')}
              type="number"
              value={form.put_workers}
              onChange={(event) => updateField('put_workers', event.target.value)}
              error={Boolean(errors.put_workers)}
              helperText={errors.put_workers || t('Concurrent S3 upload workers. Must be greater than 0.')}
              size="small"
              fullWidth
              disabled={saving || testing}
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
            />
          </Box>
        </Stack>

        <Divider />

        <Stack spacing={1.5}>
          {fieldTitle(t('Automatic archiving'))}
          <Box sx={fieldGridSx}>
            <SwitchSetting label={t('Archive completed torrents automatically')} description={t('Automatically upload completed local torrents to S3. Local files are kept.')} checked={form.archive_auto} disabled={saving || testing} onChange={(checked) => updateField('archive_auto', checked)} />
          </Box>
        </Stack>

        <Divider />
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between' }}>
          <Typography variant="caption" color="text.secondary">
            {t('Saving S3 settings may require an exatorrent restart.')}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button variant="outlined" onClick={() => void handleTest()} disabled={saving || testing} startIcon={testing ? <CircularProgress size={16} /> : undefined} sx={{ minWidth: 140 }}>
              {testing ? t('Testing…') : t('Test connection')}
            </Button>
            <Button type="submit" variant="contained" disabled={saving || testing} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined} sx={{ minWidth: 120 }}>
              {saving ? t('Saving…') : t('Save')}
            </Button>
          </Stack>
        </Stack>
      </Stack>
    </Box>
  );
}
