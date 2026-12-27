import { useCallback, useEffect, useRef } from 'react';
import {
  Alert,
  Box,
  CircularProgress,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Typography
} from '@mui/material';
import Page from '../components/Page';
import TorrentCard from '../components/TorrentCard';
import { translateServerMessage, useTranslation } from '../i18n';
import { adminmode, downloadslist, isAdmin, Send, terrormsg } from '../partials/core';
import { useStore } from '../useStore';

export default function Torrents() {
  const { t } = useTranslation();
  const admin = useStore(isAdmin);
  const adminMode = useStore(adminmode);
  const list = useStore(downloadslist);
  const errorState = useStore(terrormsg);

  const startedRef = useRef(false);
  const activeModeRef = useRef(false);

  const startStream = useCallback((mode: boolean, stopPrevious: boolean) => {
    if (stopPrevious) {
      Send({ command: 'stopstream' });
    }
    activeModeRef.current = mode;
    if (mode) {
      Send({ command: 'listalltorrents', aop: 1 });
      Send({ command: 'getalltorrents', aop: 1 });
    } else {
      Send({ command: 'listtorrents' });
      Send({ command: 'gettorrents' });
    }
    startedRef.current = true;
  }, []);

  useEffect(() => {
    startStream(adminMode, false);
    return () => {
      Send({ command: 'stopstream' });
      startedRef.current = false;
    };
    // The stream starts once with the current admin mode; the effect below
    // restarts it whenever the mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startStream]);

  useEffect(() => {
    if (!startedRef.current) {
      return;
    }
    if (adminMode !== activeModeRef.current) {
      startStream(adminMode, true);
    }
  }, [adminMode, startStream]);

  const torrents = list.data ?? [];

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', width: '100%' }}>
      <Page
        title={t('Torrents')}
        description={t('Manage your torrents and their download progress.')}
      >
        <Box>
          {admin ? (
            <Paper variant="outlined" sx={{ mb: 2 }}>
              <Stack
                direction="row"
                spacing={2}
                sx={{ px: 2, py: 1, alignItems: 'center', justifyContent: 'space-between' }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle2" component="p">
                    {t('Admin mode')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t('Show torrents owned by every user.')}
                  </Typography>
                </Box>
                <FormControlLabel
                  sx={{ m: 0 }}
                  control={
                    <Switch
                      checked={adminMode}
                      onChange={(event) => adminmode.set(event.target.checked)}
                      slotProps={{ input: { 'aria-label': t('Admin mode') } }}
                    />
                  }
                  label={<Typography variant="body2">{t('Enabled')}</Typography>}
                />
              </Stack>
            </Paper>
          ) : null}

          {!list.has ? (
            <Stack spacing={1.5} sx={{ alignItems: 'center', py: 6 }}>
              <CircularProgress size={28} aria-label={t('Loading torrents')} />
              <Typography color="text.secondary">{t('Loading torrents…')}</Typography>
            </Stack>
          ) : errorState.has ? (
            <Alert severity={errorState.msg === 'No Torrents' ? 'info' : 'error'}>
              {translateServerMessage(errorState.msg) || t('No Torrents')}
            </Alert>
          ) : torrents.length === 0 ? (
            <Alert severity="info">{t('No torrents')}</Alert>
          ) : (
            torrents.map((dl) => (
              <TorrentCard
                key={dl.infohash}
                state={dl.state}
                name={dl.name}
                infohash={dl.infohash}
                bytescompleted={dl.bytescompleted}
                bytesmissing={dl.bytesmissing}
                length={dl.length}
                seeding={dl.seeding}
              />
            ))
          )}
        </Box>
      </Page>
    </Box>
  );
}
