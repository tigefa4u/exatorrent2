import { useState } from 'react';
import InfoRoundedIcon from '@mui/icons-material/InfoRounded';
import VisibilityOffRoundedIcon from '@mui/icons-material/VisibilityOffRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import VpnKeyRoundedIcon from '@mui/icons-material/VpnKeyRounded';
import { Box, Button, Card, CardContent, Chip, CircularProgress, Divider, FormControlLabel, IconButton, InputAdornment, LinearProgress, Stack, Switch, TextField, Typography } from '@mui/material';
import ConfirmDialog from '../components/ConfirmDialog';
import EngineSettingsForm from '../components/EngineSettingsForm';
import Page from '../components/Page';
import S3SettingsForm from '../components/S3SettingsForm';
import Section from '../components/Section';
import { formatNumber, translateServerMessage, useTranslation } from '../i18n';
import { adminmode, diskstats, dontstart, fileSize, isAdmin, nooftrackersintrackerdb, pushToast, RequestAndWait, safeNumber, Send, setDontStartPreference, SignOut, type DiskStats } from '../partials/core';
import slocation from '../slocation';
import { useAnimatedNumber } from '../useAnimatedNumber';
import { useStore } from '../useStore';

function storedUsername(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return localStorage.getItem('exausername') ?? '';
  } catch {
    return '';
  }
}

function DiskUsageMeter({ disk }: { disk: DiskStats }) {
  const { t } = useTranslation();
  const usedPercent = Math.min(100, Math.max(0, safeNumber(disk.usedPercent)));
  const animatedPercent = useAnimatedNumber(usedPercent);
  const color = usedPercent >= 90 ? 'error' : usedPercent >= 75 ? 'warning' : 'primary';

  return (
    <Stack spacing={2}>
      <Box>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'baseline', justifyContent: 'space-between', mb: 0.75 }}
        >
          <Typography variant="body2" color="text.secondary">
            {t('Disk used')}
          </Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {formatNumber(animatedPercent, 1)} %
          </Typography>
        </Stack>
        <LinearProgress
          variant="determinate"
          value={animatedPercent}
          color={color}
          aria-label={t('Disk Usage')}
          sx={{ height: 10, borderRadius: 999 }}
        />
      </Box>
      <Stack spacing={0.75}>
        <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
          {t('Total: {{size}}', { size: fileSize(disk.total) })}
        </Typography>
        <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
          {t('Free: {{size}}', { size: fileSize(disk.free) })}
        </Typography>
        <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
          {t('Used: {{size}} ({{percent}} %)', {
            size: fileSize(disk.used),
            percent: formatNumber(animatedPercent, 1)
          })}
        </Typography>
      </Stack>
    </Stack>
  );
}

export default function Settings() {
  const { t } = useTranslation();
  const admin = useStore(isAdmin);
  const adminMode = useStore(adminmode);
  const dontStart = useStore(dontstart);
  const disk = useStore(diskstats);
  const trackerCount = useStore(nooftrackersintrackerdb);
  const username = storedUsername();

  const [editmode, setEditmode] = useState(false);
  const [newpassword, setNewpassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [changingpw, setChangingpw] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [diskOpen, setDiskOpen] = useState(false);
  const [diskAnimation, setDiskAnimation] = useState(0);
  const [miscOpen, setMiscOpen] = useState(false);
  const [engOpen, setEngOpen] = useState(false);
  const [s3Open, setS3Open] = useState(false);

  const [trdelno, setTrdelno] = useState('');
  const [srno, setSrno] = useState('');
  const [trackersBusy, setTrackersBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const changePassword = async () => {
    if (newpassword.length <= 5) {
      const message = t('Size of New Password must be more than 5');
      setPwError(message);
      pushToast('error', message);
      return;
    }
    if (changingpw) {
      return;
    }
    setChangingpw(true);
    setPwError('');
    try {
      const resp = await RequestAndWait(
        {
          command: 'updatepw',
          data1: newpassword
        },
        (msg) => msg.type === 'resp' && (msg.state === 'error' || (msg.state === 'success' && msg.message === 'Password updated'))
      );
      if (resp.state !== 'success') {
        setPwError(translateServerMessage(resp.message) || t('Could not update password'));
        return;
      }
      setNewpassword('');
      setEditmode(false);
      await SignOut();
    } catch (err) {
      const message = t('Could not update password: {{error}}', {
        error: err instanceof Error ? err.message : t('connection error')
      });
      setPwError(message);
      pushToast('error', message);
    } finally {
      setChangingpw(false);
    }
  };

  const deleteTrackers = async (data1: string) => {
    if (trackersBusy) {
      return;
    }
    setTrackersBusy(true);
    const expected = data1 === 'all' ? 'Deleted All Trackers from TrackerDB' : `Deleted ${data1} trackers from TrackerDB`;
    try {
      const resp = await RequestAndWait(
        {
          command: 'deletetrackersintrackerdb',
          data1,
          aop: 1
        },
        (msg) => msg.type === 'resp' && (msg.state === 'error' || (msg.state === 'success' && msg.message === expected))
      );
      if (resp.state === 'success') {
        Send({ command: 'nooftrackersintrackerdb', aop: 1 });
      }
    } catch (err) {
      pushToast(
        'error',
        t('Could not delete trackers: {{error}}', {
          error: err instanceof Error ? err.message : t('connection error')
        })
      );
    } finally {
      setTrackersBusy(false);
      setPendingDelete(null);
    }
  };

  const pendingDeleteMessage =
    pendingDelete === null
      ? ''
      : pendingDelete === 'all'
        ? t('Delete all trackers from TrackerDB? This cannot be undone.')
        : t('Delete {{count}} trackers from TrackerDB? This cannot be undone.', {
            count: pendingDelete || 0
          });

  return (
    <Page title={t('Settings')}>
      <Card variant="outlined">
        <Stack direction="row" spacing={1} sx={{ px: 2, py: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, flexGrow: 1 }}>
            {t('User Settings')}
          </Typography>
          {admin ? <Chip label={t('admin')} size="small" variant="outlined" color="primary" /> : null}
        </Stack>
        <Divider />
        <CardContent>
          <Stack spacing={2}>
            {!editmode ? (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
                <TextField label={t('Username')} name="username" value={username} disabled size="small" fullWidth sx={{ flexGrow: 1 }} />
                <Button variant="outlined" startIcon={<VpnKeyRoundedIcon />} onClick={() => setEditmode(true)} sx={{ flexShrink: 0 }}>
                  {t('Change password')}
                </Button>
              </Stack>
            ) : (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
                <TextField
                  label={t('New password')}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={newpassword}
                  onChange={(event) => {
                    setNewpassword(event.target.value);
                    if (pwError) {
                      setPwError('');
                    }
                  }}
                  error={Boolean(pwError)}
                  helperText={pwError || t('Must be longer than 5 characters.')}
                  autoComplete="new-password"
                  size="small"
                  fullWidth
                  sx={{ flexGrow: 1 }}
                  slotProps={{
                    input: {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton aria-label={showPassword ? t('Hide password') : t('Show password')} onClick={() => setShowPassword((value) => !value)} onMouseDown={(event) => event.preventDefault()} edge="end" size="small">
                            {showPassword ? <VisibilityOffRoundedIcon fontSize="small" /> : <VisibilityRoundedIcon fontSize="small" />}
                          </IconButton>
                        </InputAdornment>
                      )
                    }
                  }}
                />
                <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                  <Button
                    variant="outlined"
                    disabled={changingpw}
                    onClick={() => {
                      setEditmode(false);
                      setPwError('');
                    }}>
                    {t('Cancel')}
                  </Button>
                  <Button variant="contained" disabled={changingpw} startIcon={changingpw ? <CircularProgress size={16} color="inherit" /> : undefined} onClick={() => void changePassword()}>
                    {t('Update')}
                  </Button>
                </Stack>
              </Stack>
            )}
            <FormControlLabel control={<Switch checked={dontStart === 'true'} onChange={(event) => setDontStartPreference(event.target.checked)} />} label={t("Don't Start Torrents on Add")} labelPlacement="start" sx={{ ml: 0, mr: 0, justifyContent: 'space-between', width: '100%' }} />
            {admin ? <FormControlLabel control={<Switch checked={adminMode} onChange={(event) => adminmode.set(event.target.checked)} />} label={t('Admin mode')} labelPlacement="start" sx={{ ml: 0, mr: 0, justifyContent: 'space-between', width: '100%' }} /> : null}
          </Stack>
        </CardContent>
      </Card>

      <Section
        title={t('Disk Usage')}
        expanded={diskOpen}
        onExpandedChange={(expanded) => {
          setDiskOpen(expanded);
          if (expanded) {
            setDiskAnimation((value) => value + 1);
            Send({ command: 'diskusage' });
          }
        }}
        onRefresh={
          diskOpen
            ? () => {
                Send({ command: 'diskusage' });
              }
            : undefined
        }
        refreshLabel={t('Refresh disk usage')}>
        <DiskUsageMeter key={diskAnimation} disk={disk} />
      </Section>

      {admin ? (
        <Section
          title={t('Misc Settings')}
          expanded={miscOpen}
          onExpandedChange={(expanded) => {
            setMiscOpen(expanded);
            if (expanded) {
              Send({ command: 'nooftrackersintrackerdb', aop: 1 });
            }
          }}
          onRefresh={
            miscOpen
              ? () => {
                  Send({ command: 'nooftrackersintrackerdb', aop: 1 });
                }
              : undefined
          }
          refreshLabel={t('Refresh tracker count')}>
          <Stack spacing={1.5}>
            <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
              {t('Total Number of Trackers in TrackerDB: {{count}}', {
                count: trackerCount
              })}
            </Typography>
            <Button variant="outlined" color="error" fullWidth disabled={trackersBusy} onClick={() => setPendingDelete('all')}>
              {t('Delete All Trackers in TrackerDB')}
            </Button>
            <Button variant="outlined" fullWidth onClick={() => Send({ command: 'trackerdbrefresh', aop: 1 })}>
              {t('Refresh TrackerDB')}
            </Button>
            <Button variant="outlined" fullWidth onClick={() => Send({ command: 'stoponseedratio', aop: 1 })}>
              {t('Seed Ratio Check')}
            </Button>
            <Divider sx={{ my: 0.5 }} />
            <TextField label={t('Delete these many trackers from TrackerDB')} value={trdelno} onChange={(event) => setTrdelno(event.target.value)} type="text" size="small" fullWidth />
            <Button variant="contained" color="error" fullWidth disabled={trackersBusy} onClick={() => setPendingDelete(trdelno ?? '')}>
              {t('Delete Trackers')}
            </Button>
            <Divider sx={{ my: 0.5 }} />
            <TextField label={t('Stop Torrents on Reaching this Seedratio')} value={srno} onChange={(event) => setSrno(event.target.value)} type="text" size="small" fullWidth />
            <Button
              variant="contained"
              fullWidth
              onClick={() =>
                Send({
                  command: 'stoponseedratio',
                  data1: srno,
                  aop: 1
                })
              }>
              {t('Stop Torrents')}
            </Button>
          </Stack>
        </Section>
      ) : null}

      {admin ? (
        <Section
          title={t('Engine Settings')}
          expanded={engOpen}
          onExpandedChange={(expanded) => {
            setEngOpen(expanded);
            if (expanded) {
              Send({ command: 'getconfig', aop: 1 });
            }
          }}
          onRefresh={
            engOpen
              ? () => {
                  Send({ command: 'getconfig', aop: 1 });
                }
              : undefined
          }
          refreshLabel={t('Refresh engine settings')}>
          <EngineSettingsForm />
        </Section>
      ) : null}

      {admin ? (
        <Section
          title={t('S3 Settings')}
          expanded={s3Open}
          onExpandedChange={(expanded) => {
            setS3Open(expanded);
            if (expanded) {
              Send({ command: 'gets3config', aop: 1 });
            }
          }}
          onRefresh={
            s3Open
              ? () => {
                  Send({ command: 'gets3config', aop: 1 });
                }
              : undefined
          }
          refreshLabel={t('Refresh S3 settings')}>
          <S3SettingsForm />
        </Section>
      ) : null}

      <Button variant="outlined" size="large" fullWidth startIcon={<InfoRoundedIcon />} onClick={() => slocation.goto('/about')}>
        {t('About exatorrent')}
      </Button>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete === 'all' ? t('Delete all trackers') : t('Delete trackers')}
        message={pendingDeleteMessage}
        confirmLabel={t('Delete')}
        busy={trackersBusy}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete !== null) {
            void deleteTrackers(pendingDelete);
          }
        }}
      />
    </Page>
  );
}
