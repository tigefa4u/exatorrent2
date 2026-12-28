import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { Alert, Box, Button, CircularProgress, Divider, IconButton, Stack, Switch, TextField, Typography } from '@mui/material';
import { translateServerMessage, useTranslation } from '../i18n';
import { engconfig, pushToast, RequestAndWait } from '../partials/core';
import type { TorcSettings } from '../partials/core';
import { useStore } from '../useStore';

interface EngineFormState {
  disableonlinecache: boolean;
  onlinecacheurl: string;
  trackerrefreshinterval: string;
  trackerlisturls: string[];
  disallowtrackersforuser: boolean;
  disallowtrackersforcache: boolean;
  globalseedratio: string;
  seedratiocheckinterval: string;
  dontremovecacheinfo: boolean;
  lockbydefault: boolean;
  listencompletion: boolean;
  notifyoncomplete: boolean;
  hookposturl: string;
  transcodeoncomplete: boolean;
  transcodeffmpegpath: string;
  transcodevaapidevice: string;
  transcodeqp: string;
  transcodedeletesource: boolean;
}

type FormErrors = Partial<Record<keyof EngineFormState, string>>;

const fieldGridSx = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }
} as const;

const fullWidthFieldSx = { gridColumn: { md: 'span 2' } } as const;

function isConfigLoaded(config: TorcSettings): boolean {
  return typeof config.disableonlinecache === 'boolean' && typeof config.trackerrefreshinterval === 'number' && Array.isArray(config.trackerlisturls);
}

function toForm(config: TorcSettings): EngineFormState {
  return {
    disableonlinecache: Boolean(config.disableonlinecache),
    onlinecacheurl: config.onlinecacheurl ?? '',
    trackerrefreshinterval: config.trackerrefreshinterval != null ? String(config.trackerrefreshinterval) : '60',
    trackerlisturls: Array.isArray(config.trackerlisturls) ? config.trackerlisturls.map((url) => url ?? '') : [],
    disallowtrackersforuser: Boolean(config.disallowtrackersforuser),
    disallowtrackersforcache: Boolean(config.disallowtrackersforcache),
    globalseedratio: config.globalseedratio != null ? String(config.globalseedratio) : '0',
    seedratiocheckinterval: config.seedratiocheckinterval != null ? String(config.seedratiocheckinterval) : '150',
    dontremovecacheinfo: Boolean(config.dontremovecacheinfo),
    lockbydefault: Boolean(config.lockbydefault),
    listencompletion: Boolean(config.listencompletion),
    notifyoncomplete: Boolean(config.notifyoncomplete),
    hookposturl: config.hookposturl ?? '',
    transcodeoncomplete: Boolean(config.transcodeoncomplete),
    transcodeffmpegpath: config.transcodeffmpegpath ?? 'ffmpeg',
    transcodevaapidevice: config.transcodevaapidevice ?? '/dev/dri/renderD128',
    transcodeqp: config.transcodeqp != null ? String(config.transcodeqp) : '22',
    transcodedeletesource: Boolean(config.transcodedeletesource)
  };
}

function isValidHTTPURL(raw: string, allowTemplate: boolean): boolean {
  const candidate = allowTemplate ? raw.split('%s').join('hash') : raw;
  try {
    const url = new URL(candidate);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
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

export default function EngineSettingsForm() {
  const { t } = useTranslation();
  const config = useStore(engconfig);
  const loaded = isConfigLoaded(config);
  const [form, setForm] = useState<EngineFormState>(() => toForm(config));
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isConfigLoaded(config)) {
      setForm(toForm(config));
      setErrors({});
      setServerError('');
      setSaved(false);
    }
  }, [config]);

  const updateField = <K extends keyof EngineFormState>(key: K, value: EngineFormState[K]) => {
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
    setServerError('');
  };

  const updateTrackerUrl = (index: number, value: string) => {
    updateField(
      'trackerlisturls',
      form.trackerlisturls.map((url, urlIndex) => (urlIndex === index ? value : url))
    );
  };

  const addTrackerUrl = () => {
    updateField('trackerlisturls', [...form.trackerlisturls, '']);
  };

  const removeTrackerUrl = (index: number) => {
    updateField(
      'trackerlisturls',
      form.trackerlisturls.filter((_url, urlIndex) => urlIndex !== index)
    );
  };

  const validate = (): { payload: TorcSettings | null; nextErrors: FormErrors } => {
    const nextErrors: FormErrors = {};

    const trackerRefresh = Number(form.trackerrefreshinterval.trim());
    if (!form.trackerrefreshinterval.trim() || !Number.isFinite(trackerRefresh) || !Number.isInteger(trackerRefresh) || trackerRefresh <= 0) {
      nextErrors.trackerrefreshinterval = t('Enter a positive whole number.');
    }

    const seedRatioCheck = Number(form.seedratiocheckinterval.trim());
    if (!form.seedratiocheckinterval.trim() || !Number.isFinite(seedRatioCheck) || !Number.isInteger(seedRatioCheck) || seedRatioCheck <= 0) {
      nextErrors.seedratiocheckinterval = t('Enter a positive whole number.');
    }

    const globalSeedRatio = Number(form.globalseedratio.trim());
    if (!form.globalseedratio.trim() || !Number.isFinite(globalSeedRatio) || globalSeedRatio < 0) {
      nextErrors.globalseedratio = t('Enter zero or a positive number.');
    }

    const onlineCacheURL = form.onlinecacheurl.trim();
    if (onlineCacheURL && !isValidHTTPURL(onlineCacheURL, true)) {
      nextErrors.onlinecacheurl = t('Enter a valid online cache URL.');
    }

    const hookURL = form.hookposturl.trim();
    if (hookURL && !isValidHTTPURL(hookURL, false)) {
      nextErrors.hookposturl = t('Enter a valid webhook URL.');
    }

    const trackerURLs = form.trackerlisturls.map((url) => url.trim()).filter((url) => url.length > 0);
    if (trackerURLs.some((url) => !isValidHTTPURL(url, false))) {
      nextErrors.trackerlisturls = t('Enter valid HTTP(S) URLs.');
    }

    const transcodeQP = Number(form.transcodeqp.trim());
    if (!form.transcodeqp.trim() || !Number.isFinite(transcodeQP) || !Number.isInteger(transcodeQP) || transcodeQP < 1 || transcodeQP > 51) {
      nextErrors.transcodeqp = t('Enter a whole number between 1 and 51.');
    }

    const transcodeFFmpegPath = form.transcodeffmpegpath.trim();
    if (form.transcodeoncomplete && !transcodeFFmpegPath) {
      nextErrors.transcodeffmpegpath = t('FFmpeg path is required when transcoding is enabled.');
    }

    const transcodeVAAPIDevice = form.transcodevaapidevice.trim();
    if (form.transcodeoncomplete && !transcodeVAAPIDevice) {
      nextErrors.transcodevaapidevice = t('VAAPI device is required when transcoding is enabled.');
    }

    if (Object.keys(nextErrors).length > 0) {
      return { payload: null, nextErrors };
    }

    return {
      nextErrors,
      payload: {
        disableonlinecache: form.disableonlinecache,
        onlinecacheurl: onlineCacheURL,
        trackerrefreshinterval: trackerRefresh,
        trackerlisturls: trackerURLs,
        disallowtrackersforuser: form.disallowtrackersforuser,
        disallowtrackersforcache: form.disallowtrackersforcache,
        globalseedratio: globalSeedRatio,
        seedratiocheckinterval: seedRatioCheck,
        dontremovecacheinfo: form.dontremovecacheinfo,
        lockbydefault: form.lockbydefault,
        listencompletion: form.listencompletion,
        hookposturl: hookURL,
        notifyoncomplete: form.notifyoncomplete,
        transcodeoncomplete: form.transcodeoncomplete,
        transcodeffmpegpath: transcodeFFmpegPath,
        transcodevaapidevice: transcodeVAAPIDevice,
        transcodeqp: transcodeQP,
        transcodedeletesource: form.transcodedeletesource
      }
    };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setSaved(false);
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
          command: 'updateconfig',
          data1: encodeBase64Utf8(JSON.stringify(payload)),
          aop: 1
        },
        (msg) => msg.type === 'resp' && (msg.state === 'error' || (msg.state === 'success' && msg.message === 'New Torrent Config File has been set successfully'))
      );
      if (resp.state !== 'success') {
        setServerError(translateServerMessage(resp.message) || t('Could not save engine settings'));
        return;
      }
      setForm(toForm(payload));
      setSaved(true);
    } catch (err) {
      const message = t('Could not save engine settings: {{error}}', {
        error: err instanceof Error ? err.message : t('connection error')
      });
      setServerError(message);
      pushToast('error', message);
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) {
    return (
      <Stack spacing={1.5} sx={{ py: 3, alignItems: 'center' }}>
        <CircularProgress size={24} />
        <Typography variant="body2" color="text.secondary">
          {t('Loading engine settings…')}
        </Typography>
      </Stack>
    );
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <Stack spacing={2.5}>
        <Typography variant="body2" color="text.secondary">
          {t('Edit the fields below, then click Update.')}
        </Typography>
        {serverError ? <Alert severity="error">{serverError}</Alert> : null}
        {saved ? <Alert severity="success">{t('Engine settings saved.')}</Alert> : null}

        <Stack spacing={1.5}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
            {t('Cache and metadata')}
          </Typography>
          <Box sx={fieldGridSx}>
            <SwitchSetting label={t('Disable local cache')} description={t('Do not read from or write to the local torrent metadata cache.')} checked={form.disableonlinecache} disabled={saving} onChange={(checked) => updateField('disableonlinecache', checked)} />
            <SwitchSetting label={t('Keep cache after delete')} description={t('Keep the local .torrent cache when a torrent is deleted.')} checked={form.dontremovecacheinfo} disabled={saving} onChange={(checked) => updateField('dontremovecacheinfo', checked)} />
            <TextField
              label={t('Online cache URL')}
              placeholder="https://itorrents.org/torrent/%s.torrent"
              value={form.onlinecacheurl}
              onChange={(event) => updateField('onlinecacheurl', event.target.value)}
              error={Boolean(errors.onlinecacheurl)}
              helperText={errors.onlinecacheurl || t('Template URL using %s for the infohash. Leave empty to disable.')}
              size="small"
              fullWidth
              sx={fullWidthFieldSx}
            />
          </Box>
        </Stack>

        <Divider />

        <Stack spacing={1.5}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
            {t('Tracker settings')}
          </Typography>
          <Box sx={fieldGridSx}>
            <TextField
              label={t('Tracker refresh interval (minutes)')}
              type="number"
              value={form.trackerrefreshinterval}
              onChange={(event) => updateField('trackerrefreshinterval', event.target.value)}
              error={Boolean(errors.trackerrefreshinterval)}
              helperText={errors.trackerrefreshinterval || t('How often tracker lists are refreshed. Must be greater than 0.')}
              size="small"
              fullWidth
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
            />
            <SwitchSetting label={t('Disallow user trackers')} description={t('Remove trackers added by users and block adding new trackers.')} checked={form.disallowtrackersforuser} disabled={saving} onChange={(checked) => updateField('disallowtrackersforuser', checked)} />
            <SwitchSetting label={t('Disallow cached trackers')} description={t('Remove trackers from metadata fetched from online or local cache.')} checked={form.disallowtrackersforcache} disabled={saving} onChange={(checked) => updateField('disallowtrackersforcache', checked)} />
            <Box sx={fullWidthFieldSx}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1, alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {t('Tracker list URLs')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t('HTTP(S) URLs to fetch tracker lists from.')}
                  </Typography>
                </Box>
                <Button size="small" variant="outlined" startIcon={<AddRoundedIcon />} onClick={addTrackerUrl} disabled={saving}>
                  {t('Add tracker URL')}
                </Button>
              </Stack>
              <Stack spacing={1}>
                {form.trackerlisturls.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    {t('No tracker list URLs configured.')}
                  </Typography>
                ) : (
                  form.trackerlisturls.map((url, index) => (
                    <Stack key={index} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                      <TextField label={t('Tracker list URL {{index}}', { index: index + 1 })} placeholder="https://example.com/trackers.txt" value={url} onChange={(event) => updateTrackerUrl(index, event.target.value)} error={Boolean(errors.trackerlisturls)} size="small" fullWidth />
                      <IconButton aria-label={t('Remove tracker URL {{index}}', { index: index + 1 })} onClick={() => removeTrackerUrl(index)} disabled={saving} sx={{ mt: 0.25 }}>
                        <DeleteOutlineRoundedIcon fontSize="small" />
                      </IconButton>
                    </Stack>
                  ))
                )}
                {errors.trackerlisturls ? (
                  <Typography variant="caption" color="error">
                    {errors.trackerlisturls}
                  </Typography>
                ) : null}
              </Stack>
            </Box>
          </Box>
        </Stack>

        <Divider />

        <Stack spacing={1.5}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
            {t('Seed ratio and completion')}
          </Typography>
          <Box sx={fieldGridSx}>
            <TextField
              label={t('Global seed ratio')}
              type="number"
              value={form.globalseedratio}
              onChange={(event) => updateField('globalseedratio', event.target.value)}
              error={Boolean(errors.globalseedratio)}
              helperText={errors.globalseedratio || t('Stop torrents when they reach this ratio. Use 0 to disable.')}
              size="small"
              fullWidth
              slotProps={{ htmlInput: { min: 0, step: 'any' } }}
            />
            <TextField
              label={t('Seed ratio check interval (minutes)')}
              type="number"
              value={form.seedratiocheckinterval}
              onChange={(event) => updateField('seedratiocheckinterval', event.target.value)}
              error={Boolean(errors.seedratiocheckinterval)}
              helperText={errors.seedratiocheckinterval || t('How often torrents are checked for the global seed ratio. Must be greater than 0.')}
              size="small"
              fullWidth
              slotProps={{ htmlInput: { min: 1, step: 1 } }}
            />
            <SwitchSetting label={t('Lock new torrents by default')} description={t('Require authentication to stream newly added torrents.')} checked={form.lockbydefault} disabled={saving} onChange={(checked) => updateField('lockbydefault', checked)} />
            <SwitchSetting label={t('Watch completion events')} description={t('Enable completion notifications and webhook actions.')} checked={form.listencompletion} disabled={saving} onChange={(checked) => updateField('listencompletion', checked)} />
            <SwitchSetting label={t('Notify on completion')} description={t('Send a notification when a torrent completes.')} checked={form.notifyoncomplete} disabled={saving} onChange={(checked) => updateField('notifyoncomplete', checked)} />
            <TextField
              label={t('Completion webhook URL')}
              placeholder="https://example.com/hook"
              value={form.hookposturl}
              onChange={(event) => updateField('hookposturl', event.target.value)}
              error={Boolean(errors.hookposturl)}
              helperText={errors.hookposturl || t('HTTP(S) endpoint called when a torrent completes. Leave empty to disable.')}
              size="small"
              fullWidth
              sx={fullWidthFieldSx}
            />
          </Box>
        </Stack>

        <Divider />

        <Stack spacing={1.5}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase' }}>
            {t('Automatic H.265 transcoding')}
          </Typography>
          <Box sx={fieldGridSx}>
            <SwitchSetting
              label={t('Transcode completed torrents')}
              description={t('After a torrent completes, transcode H.264 videos to H.265 MKV with FFmpeg VAAPI.')}
              checked={form.transcodeoncomplete}
              disabled={saving}
              onChange={(checked) => updateField('transcodeoncomplete', checked)}
            />
            <SwitchSetting
              label={t('Delete source after transcode')}
              description={t('Delete the original video after the H.265 output is verified and smaller. Stops seeding that file.')}
              checked={form.transcodedeletesource}
              disabled={saving}
              onChange={(checked) => updateField('transcodedeletesource', checked)}
            />
            <TextField
              label={t('FFmpeg path')}
              placeholder="ffmpeg"
              value={form.transcodeffmpegpath}
              onChange={(event) => updateField('transcodeffmpegpath', event.target.value)}
              error={Boolean(errors.transcodeffmpegpath)}
              helperText={errors.transcodeffmpegpath || t('FFmpeg executable used for transcoding. Leave the default to use PATH.')}
              size="small"
              fullWidth
              sx={fullWidthFieldSx}
            />
            <TextField
              label={t('VAAPI render device')}
              placeholder="/dev/dri/renderD128"
              value={form.transcodevaapidevice}
              onChange={(event) => updateField('transcodevaapidevice', event.target.value)}
              error={Boolean(errors.transcodevaapidevice)}
              helperText={errors.transcodevaapidevice || t('DRM render node used by FFmpeg VAAPI encoding.')}
              size="small"
              fullWidth
            />
            <TextField
              label={t('HEVC QP')}
              type="number"
              value={form.transcodeqp}
              onChange={(event) => updateField('transcodeqp', event.target.value)}
              error={Boolean(errors.transcodeqp)}
              helperText={errors.transcodeqp || t('Constant QP for hevc_vaapi (1-51, lower is higher quality).')}
              size="small"
              fullWidth
              slotProps={{ htmlInput: { min: 1, max: 51, step: 1 } }}
            />
          </Box>
        </Stack>

        <Divider />
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between' }}>
          <Typography variant="caption" color="text.secondary">
            {t('Changes take effect immediately.')}
          </Typography>
          <Button type="submit" variant="contained" disabled={saving} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined} sx={{ minWidth: 120 }}>
            {saving ? t('Saving…') : t('Update')}
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
