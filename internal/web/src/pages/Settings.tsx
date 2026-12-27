import { useEffect, useState } from 'react';
import InfoRoundedIcon from '@mui/icons-material/InfoRounded';
import VisibilityOffRoundedIcon from '@mui/icons-material/VisibilityOffRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import VpnKeyRoundedIcon from '@mui/icons-material/VpnKeyRounded';
import {
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Stack,
  Switch,
  TextField,
  Typography
} from '@mui/material';
import ConfirmDialog from '../components/ConfirmDialog';
import Page from '../components/Page';
import Section from '../components/Section';
import { formatNumber, translateServerMessage, useTranslation } from '../i18n';
import {
  adminmode,
  diskstats,
  dontstart,
  engconfig,
  fileSize,
  isAdmin,
  nooftrackersintrackerdb,
  pushToast,
  RequestAndWait,
  safeNumber,
  Send,
  setDontStartPreference,
  SignOut
} from '../partials/core';
import slocation from '../slocation';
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

export default function Settings() {
  const { t } = useTranslation();
  const admin = useStore(isAdmin);
  const adminMode = useStore(adminmode);
  const dontStart = useStore(dontstart);
  const disk = useStore(diskstats);
  const trackerCount = useStore(nooftrackersintrackerdb);
  const config = useStore(engconfig);
  const username = storedUsername();

  const [editmode, setEditmode] = useState(false);
  const [newpassword, setNewpassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [changingpw, setChangingpw] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [diskOpen, setDiskOpen] = useState(false);
  const [miscOpen, setMiscOpen] = useState(false);
  const [engOpen, setEngOpen] = useState(false);

  const [trdelno, setTrdelno] = useState('');
  const [srno, setSrno] = useState('');
  const [trackersBusy, setTrackersBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const [engsettingsstring, setEngsettingsstring] = useState(() =>
    JSON.stringify(config, null, 2)
  );

  useEffect(() => {
    setEngsettingsstring(JSON.stringify(config, null, 2));
  }, [config]);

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
        (msg) =>
          msg.type === 'resp' &&
          (msg.state === 'error' ||
            (msg.state === 'success' && msg.message === 'Password updated'))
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
    const expected =
      data1 === 'all'
        ? 'Deleted All Trackers from TrackerDB'
        : `Deleted ${data1} trackers from TrackerDB`;
    try {
      const resp = await RequestAndWait(
        {
          command: 'deletetrackersintrackerdb',
          data1,
          aop: 1
        },
        (msg) =>
          msg.type === 'resp' &&
          (msg.state === 'error' ||
            (msg.state === 'success' && msg.message === expected))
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

  const updateEngConfig = () => {
    if (engsettingsstring.length === 0) {
      pushToast('error', t('Empty Config!'));
      return;
    }
    try {
      const b64config = window.btoa(engsettingsstring);
      Send({
        command: 'updateconfig',
        data1: b64config,
        aop: 1
      });
    } catch (err) {
      pushToast(
        'error',
        t('Could not update config: {{error}}', {
          error: err instanceof Error ? err.message : t('encoding error')
        })
      );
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
        <Stack
          direction="row"
          spacing={1}
          sx={{ px: 2, py: 1.5, alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, flexGrow: 1 }}>
            {t('User Settings')}
          </Typography>
          {admin ? (
            <Chip label={t('admin')} size="small" variant="outlined" color="primary" />
          ) : null}
        </Stack>
        <Divider />
        <CardContent>
          <Stack spacing={2}>
            {!editmode ? (
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ alignItems: { sm: 'center' } }}
              >
                <TextField
                  label={t('Username')}
                  name="username"
                  value={username}
                  disabled
                  size="small"
                  fullWidth
                  sx={{ flexGrow: 1 }}
                />
                <Button
                  variant="outlined"
                  startIcon={<VpnKeyRoundedIcon />}
                  onClick={() => setEditmode(true)}
                  sx={{ flexShrink: 0 }}
                >
                  {t('Change password')}
                </Button>
              </Stack>
            ) : (
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ alignItems: { sm: 'flex-start' } }}
              >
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
                          <IconButton
                            aria-label={showPassword ? t('Hide password') : t('Show password')}
                            onClick={() => setShowPassword((value) => !value)}
                            onMouseDown={(event) => event.preventDefault()}
                            edge="end"
                            size="small"
                          >
                            {showPassword ? (
                              <VisibilityOffRoundedIcon fontSize="small" />
                            ) : (
                              <VisibilityRoundedIcon fontSize="small" />
                            )}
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
                    }}
                  >
                    {t('Cancel')}
                  </Button>
                  <Button
                    variant="contained"
                    disabled={changingpw}
                    startIcon={
                      changingpw ? <CircularProgress size={16} color="inherit" /> : undefined
                    }
                    onClick={() => void changePassword()}
                  >
                    {t('Update')}
                  </Button>
                </Stack>
              </Stack>
            )}
            <FormControlLabel
              control={
                <Switch
                  checked={dontStart === 'true'}
                  onChange={(event) => setDontStartPreference(event.target.checked)}
                />
              }
              label={t("Don't Start Torrents on Add")}
              labelPlacement="start"
              sx={{ ml: 0, mr: 0, justifyContent: 'space-between', width: '100%' }}
            />
            {admin ? (
              <FormControlLabel
                control={
                  <Switch
                    checked={adminMode}
                    onChange={(event) => adminmode.set(event.target.checked)}
                  />
                }
                label={t('Admin mode')}
                labelPlacement="start"
                sx={{ ml: 0, mr: 0, justifyContent: 'space-between', width: '100%' }}
              />
            ) : null}
          </Stack>
        </CardContent>
      </Card>

      <Section
        title={t('Disk Usage')}
        expanded={diskOpen}
        onExpandedChange={(expanded) => {
          setDiskOpen(expanded);
          if (expanded) {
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
        refreshLabel={t('Refresh disk usage')}
      >
        <Stack spacing={1}>
          <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
            {t('Total: {{size}}', { size: fileSize(disk.total) })}
          </Typography>
          <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
            {t('Free: {{size}}', { size: fileSize(disk.free) })}
          </Typography>
          <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
            {t('Used: {{size}} ({{percent}} %)', {
              size: fileSize(disk.used),
              percent: formatNumber(safeNumber(disk.usedPercent))
            })}
          </Typography>
        </Stack>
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
          refreshLabel={t('Refresh tracker count')}
        >
          <Stack spacing={1.5}>
            <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
              {t('Total Number of Trackers in TrackerDB: {{count}}', {
                count: trackerCount
              })}
            </Typography>
            <Button
              variant="outlined"
              color="error"
              fullWidth
              disabled={trackersBusy}
              onClick={() => setPendingDelete('all')}
            >
              {t('Delete All Trackers in TrackerDB')}
            </Button>
            <Button
              variant="outlined"
              fullWidth
              onClick={() => Send({ command: 'trackerdbrefresh', aop: 1 })}
            >
              {t('Refresh TrackerDB')}
            </Button>
            <Button
              variant="outlined"
              fullWidth
              onClick={() => Send({ command: 'stoponseedratio', aop: 1 })}
            >
              {t('Seed Ratio Check')}
            </Button>
            <Divider sx={{ my: 0.5 }} />
            <TextField
              label={t('Delete these many trackers from TrackerDB')}
              value={trdelno}
              onChange={(event) => setTrdelno(event.target.value)}
              type="text"
              size="small"
              fullWidth
            />
            <Button
              variant="contained"
              color="error"
              fullWidth
              disabled={trackersBusy}
              onClick={() => setPendingDelete(trdelno ?? '')}
            >
              {t('Delete Trackers')}
            </Button>
            <Divider sx={{ my: 0.5 }} />
            <TextField
              label={t('Stop Torrents on Reaching this Seedratio')}
              value={srno}
              onChange={(event) => setSrno(event.target.value)}
              type="text"
              size="small"
              fullWidth
            />
            <Button
              variant="contained"
              fullWidth
              onClick={() =>
                Send({
                  command: 'stoponseedratio',
                  data1: srno,
                  aop: 1
                })
              }
            >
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
          refreshLabel={t('Refresh engine settings')}
          actions={
            engOpen ? (
              <Button size="small" variant="contained" onClick={updateEngConfig}>
                {t('Update')}
              </Button>
            ) : undefined
          }
        >
          <TextField
            label={t('Engine configuration (JSON)')}
            multiline
            fullWidth
            minRows={12}
            maxRows={24}
            helperText={t('Edit the JSON configuration, then click Update.')}
            value={engsettingsstring}
            onChange={(event) => setEngsettingsstring(event.target.value)}
            slotProps={{
              htmlInput: {
                spellCheck: false,
                autoComplete: 'off',
                autoCapitalize: 'off',
                autoCorrect: 'off'
              }
            }}
            sx={{ '& textarea': { fontFamily: 'monospace', fontSize: 13 } }}
          />
        </Section>
      ) : null}

      <Button
        variant="outlined"
        size="large"
        fullWidth
        startIcon={<InfoRoundedIcon />}
        onClick={() => slocation.goto('/about')}
      >
        {t('About exatorrent')}
      </Button>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={
          pendingDelete === 'all' ? t('Delete all trackers') : t('Delete trackers')
        }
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
