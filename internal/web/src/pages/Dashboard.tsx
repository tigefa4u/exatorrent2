import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloudDownloadRoundedIcon from '@mui/icons-material/CloudDownloadRounded';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import MemoryRoundedIcon from '@mui/icons-material/MemoryRounded';
import SpeedRoundedIcon from '@mui/icons-material/SpeedRounded';
import StorageRoundedIcon from '@mui/icons-material/StorageRounded';
import SwapVertRoundedIcon from '@mui/icons-material/SwapVertRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import { Alert, Box, Button, Card, CardContent, Chip, Divider, FormControlLabel, LinearProgress, List, ListItem, ListItemButton, Skeleton, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import Page from '../components/Page';
import { formatNumber, translateServerMessage, useTranslation } from '../i18n';
import type { Translate } from '../i18n';
import { adminmode, diskstats, dontstart, downloadslist, fileSize, isAdmin, machstats, progressPercent, pushToast, RequestAndWait, s3status, safeNumber, Send, setDontStartPreference, terrormsg } from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';

type AddMode = 'magnet' | 'file';

interface MetricCardProps {
  icon: ReactNode;
  label: string;
  value: string;
  caption?: string;
  progress?: number;
  loading?: boolean;
}

function MetricCard({ icon, label, value, caption, progress, loading }: MetricCardProps) {
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack spacing={1.25}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.secondary' }}>
            {icon}
            <Typography variant="body2" sx={{ fontWeight: 500 }}>
              {label}
            </Typography>
          </Stack>
          {loading ? (
            <Skeleton width={90} height={36} />
          ) : (
            <Typography variant="h5" component="p">
              {value}
            </Typography>
          )}
          {caption ? (
            <Typography variant="caption" color="text.secondary">
              {caption}
            </Typography>
          ) : null}
          {progress !== undefined ? <LinearProgress variant="determinate" value={Math.min(100, Math.max(0, progress))} aria-label={label} /> : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

function torrentStateLabel(state: string, seeding: boolean | undefined, t: Translate) {
  if (state === 'active') {
    return seeding ? t('Seeding') : t('Active');
  }
  if (state === 'inactive') {
    return t('Stopped');
  }
  if (state === 'loading') {
    return t('Loading');
  }
  if (state === 'removed') {
    return t('Removed');
  }
  return state || t('Unknown');
}

function torrentStateColor(state: string): 'success' | 'default' | 'warning' | 'error' | 'info' {
  if (state === 'active') return 'success';
  if (state === 'inactive') return 'default';
  if (state === 'loading') return 'warning';
  if (state === 'removed') return 'error';
  return 'info';
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Could not read torrent file'));
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read torrent file'));
    reader.readAsDataURL(file);
  });
}

export default function Dashboard() {
  const { t } = useTranslation();
  const [addMode, setAddMode] = useState<AddMode>('magnet');
  const [torrentInput, setTorrentInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [addError, setAddError] = useState('');
  const [adding, setAdding] = useState(false);
  const [remoteAdd, setRemoteAdd] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRefreshTimerRef = useRef<number | null>(null);
  const [streamGeneration, setStreamGeneration] = useState(0);

  const admin = useStore(isAdmin);
  const adminMode = useStore(adminmode);
  const list = useStore(downloadslist);
  const errorState = useStore(terrormsg);
  const disk = useStore(diskstats);
  const machine = useStore(machstats);
  const dontStart = useStore(dontstart);
  const s3Ready = useStore(s3status).ready;

  useEffect(() => {
    if (admin && adminMode) {
      Send({ command: 'listalltorrents', aop: 1 });
      Send({ command: 'getalltorrents', aop: 1 });
    } else {
      Send({ command: 'listtorrents' });
      Send({ command: 'gettorrents' });
    }
    Send({ command: 'diskusage' });
    Send({ command: 'gets3status' });
    if (admin) {
      Send({ command: 'machstats', aop: 1 });
    }
    return () => {
      Send({ command: 'stopstream' });
    };
  }, [admin, adminMode, streamGeneration]);

  useEffect(() => {
    if (!s3Ready) {
      setRemoteAdd(false);
    }
  }, [s3Ready]);

  useEffect(() => {
    return () => {
      if (streamRefreshTimerRef.current !== null) {
        window.clearTimeout(streamRefreshTimerRef.current);
        streamRefreshTimerRef.current = null;
      }
    };
  }, []);

  const scheduleStreamRefresh = () => {
    if (streamRefreshTimerRef.current !== null) {
      window.clearTimeout(streamRefreshTimerRef.current);
    }
    streamRefreshTimerRef.current = window.setTimeout(() => {
      streamRefreshTimerRef.current = null;
      setStreamGeneration((generation) => generation + 1);
    }, 1000);
  };

  const torrents = list.data ?? [];
  const totalCount = torrents.length;
  const activeCount = torrents.filter((torrent) => torrent.state === 'active').length;
  const seedingCount = torrents.filter((torrent) => torrent.state === 'active' && torrent.seeding === true).length;
  const totalLength = torrents.reduce((total, torrent) => total + safeNumber(torrent.length), 0);
  const totalCompleted = torrents.reduce((total, torrent) => total + safeNumber(torrent.bytescompleted), 0);
  const overallProgress = progressPercent(totalCompleted, totalLength);
  const diskPercent = safeNumber(disk.usedPercent);
  const loading = !list.has;

  const handleAdd = async () => {
    setAddError('');
    if (adding) {
      return;
    }
    const dontStartValue = dontStart === 'true' ? 'true' : 'false';
    if (addMode === 'magnet') {
      const value = torrentInput.trim();
      if (!value) {
        setAddError(t('Enter a magnet link, infohash, or .torrent URL.'));
        return;
      }
      if (/^https?:\/\//i.test(value)) {
        setAdding(true);
        try {
          const resp = await RequestAndWait(
            {
              command: 'addtorrenturl',
              data1: value,
              data2: dontStartValue,
              ...(s3Ready && remoteAdd ? { data3: 'true' } : {})
            },
            (msg) =>
              msg.type === 'resp' &&
              (msg.state === 'error' ||
                (msg.state === 'success' && msg.message === 'torrent added from URL')),
            40000
          );
          if (resp.state === 'success') {
            setTorrentInput('');
            setRemoteAdd(false);
            scheduleStreamRefresh();
          } else {
            setAddError(t('Could not fetch the torrent URL.'));
          }
        } catch (err) {
          setAddError(t('Could not fetch the torrent URL.'));
        } finally {
          setAdding(false);
        }
        return;
      }
      Send({
        command: value.startsWith('magnet:') ? 'addmagnet' : 'addinfohash',
        data1: value,
        data2: dontStartValue,
        ...(s3Ready && remoteAdd ? { data3: 'true' } : {})
      });
      setTorrentInput('');
      setRemoteAdd(false);
      scheduleStreamRefresh();
      return;
    }

    if (!selectedFile) {
      setAddError(t('Select a .torrent file first.'));
      return;
    }
    if (selectedFile.size > 5242880) {
      setAddError(t('Maximum torrent file size is 5 MB.'));
      return;
    }
    setAdding(true);
    try {
      const encoded = await fileToBase64(selectedFile);
      Send({
        command: 'addtorrent',
        data1: encoded,
        data2: dontStartValue,
        ...(s3Ready && remoteAdd ? { data3: 'true' } : {})
      });
      setSelectedFile(null);
      setRemoteAdd(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      scheduleStreamRefresh();
    } catch (err) {
      const message = err instanceof Error ? t(err.message) : t('Could not read torrent file');
      setAddError(message);
      pushToast('error', message);
    } finally {
      setAdding(false);
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setAddError('');
    if (file && file.size > 5242880) {
      setSelectedFile(null);
      setAddError(t('Maximum torrent file size is 5 MB.'));
      event.target.value = '';
      return;
    }
    setSelectedFile(file);
  };

  return (
    <Page
      title={t('Dashboard')}
      description={t('Overview of your torrents and downloads.')}
      actions={
        <Button variant="outlined" startIcon={<SwapVertRoundedIcon />} onClick={() => slocation.goto('/torrents')}>
          {t('All torrents')}
        </Button>
      }>
      <Card variant="outlined">
        <CardContent>
          <Stack spacing={2}>
            <Box>
              <Typography variant="h6" component="h2">
                {t('Add a torrent')}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {t('Add a magnet link, infohash, .torrent URL, or .torrent file (file maximum 5 MB).')}
              </Typography>
            </Box>
            <ToggleButtonGroup
              value={addMode}
              exclusive
              size="small"
              fullWidth
              aria-label={t('Torrent input type')}
              onChange={(_event, value: AddMode | null) => {
                if (value) {
                  setAddMode(value);
                  setAddError('');
                }
              }}>
              <ToggleButton value="magnet">
                <LinkRoundedIcon fontSize="small" sx={{ mr: 1 }} />
                {t('Magnet / Infohash / URL')}
              </ToggleButton>
              <ToggleButton value="file">
                <UploadFileRoundedIcon fontSize="small" sx={{ mr: 1 }} />
                {t('Torrent file')}
              </ToggleButton>
            </ToggleButtonGroup>
            {addMode === 'magnet' ? (
              <TextField
                label={t('Magnet link, infohash, or .torrent URL')}
                placeholder={t('magnet:?xt=urn:btih:…, infohash, or .torrent URL')}
                value={torrentInput}
                onChange={(event) => setTorrentInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void handleAdd();
                  }
                }}
                fullWidth
                size="small"
              />
            ) : (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
                <Button component="label" variant="outlined" startIcon={<UploadFileRoundedIcon />} sx={{ alignSelf: { xs: 'flex-start', sm: 'center' } }}>
                  {t('Choose .torrent file')}
                  <input ref={fileInputRef} type="file" hidden accept=".torrent,application/x-bittorrent" onChange={handleFileChange} />
                </Button>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {selectedFile ? `${selectedFile.name} (${fileSize(selectedFile.size)})` : t('No file selected')}
                </Typography>
              </Stack>
            )}
            {addError ? <Alert severity="error">{addError}</Alert> : null}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between' }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { xs: 'flex-start', sm: 'center' }, flexWrap: 'wrap' }}>
                <FormControlLabel control={<Switch checked={dontStart !== 'true'} onChange={(event) => setDontStartPreference(!event.target.checked)} />} label={<Typography variant="body2">{t('Start after adding')}</Typography>} />
                {s3Ready ? <FormControlLabel control={<Switch checked={remoteAdd} onChange={(event) => setRemoteAdd(event.target.checked)} />} label={<Typography variant="body2">{t('Store pieces in S3 (remote)')}</Typography>} /> : null}
              </Stack>
              <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => void handleAdd()} disabled={adding}>
                {t('Add torrent')}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))'
        }}>
        <MetricCard icon={<SwapVertRoundedIcon fontSize="small" />} label={t('Torrents')} value={String(totalCount)} caption={`${t('{{count}} active', { count: activeCount })}${seedingCount > 0 ? ` · ${t('{{count}} seeding', { count: seedingCount })}` : ''}`} loading={loading} />
        <MetricCard icon={<CloudDownloadRoundedIcon fontSize="small" />} label={t('Downloaded')} value={fileSize(totalCompleted)} caption={t('of {{size}}', { size: fileSize(totalLength) })} progress={overallProgress} loading={loading} />
        <MetricCard
          icon={<StorageRoundedIcon fontSize="small" />}
          label={t('Disk used')}
          value={`${formatNumber(diskPercent, 1)}%`}
          caption={t('{{used}} of {{total}}', {
            used: fileSize(disk.used),
            total: fileSize(disk.total)
          })}
          progress={diskPercent}
          loading={disk.total === 0}
        />
        {admin ? (
          <>
            <MetricCard
              icon={<SpeedRoundedIcon fontSize="small" />}
              label={t('Server CPU')}
              value={`${formatNumber(safeNumber(machine.cpucycles), 1)}%`}
              caption={t('{{count}} goroutines', {
                count: safeNumber(machine.goroutines)
              })}
              progress={safeNumber(machine.cpucycles)}
            />
            <MetricCard icon={<MemoryRoundedIcon fontSize="small" />} label={t('Server memory')} value={`${formatNumber(safeNumber(machine.mempercent), 1)}%`} caption={t('Go memory {{size}}', { size: fileSize(machine.gomem) })} progress={safeNumber(machine.mempercent)} />
          </>
        ) : null}
      </Box>

      <Card variant="outlined">
        <Stack direction="row" spacing={2} sx={{ px: 2, py: 1.5, alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="h2">
            {t('Recent torrents')}
          </Typography>
          <Button size="small" onClick={() => slocation.goto('/torrents')}>
            {t('View all')}
          </Button>
        </Stack>
        <Divider />
        {loading ? (
          <Stack spacing={2} sx={{ p: 2 }}>
            <Skeleton variant="rounded" height={48} />
            <Skeleton variant="rounded" height={48} />
          </Stack>
        ) : torrents.length === 0 ? (
          <Alert severity="info" sx={{ m: 2 }}>
            {errorState.msg ? translateServerMessage(errorState.msg) : t('No torrents yet. Add a magnet link, infohash, or .torrent file above.')}
          </Alert>
        ) : (
          <List disablePadding>
            {torrents.slice(0, 5).map((torrent, index) => {
              const percent = progressPercent(torrent.bytescompleted, torrent.length);
              return (
                <ListItem key={torrent.infohash} disablePadding divider={index < Math.min(torrents.length, 5) - 1}>
                  <ListItemButton onClick={() => slocation.goto(`/torrent/${torrent.infohash}`)} sx={{ py: 1.5 }}>
                    <Stack spacing={1} sx={{ width: '100%', minWidth: 0 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Typography variant="body2" noWrap sx={{ flexGrow: 1, minWidth: 0, fontWeight: 600 }}>
                          {torrent.name || torrent.infohash}
                        </Typography>
                        {torrent.remote ? <Chip size="small" variant="outlined" color="info" label={t('S3 remote')} /> : null}
                        <Chip size="small" label={torrentStateLabel(torrent.state, torrent.seeding, t)} color={torrentStateColor(torrent.state)} />
                      </Stack>
                      <LinearProgress variant="determinate" value={percent} aria-label={t('Torrent progress')} />
                      <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
                        <Typography variant="caption" color="text.secondary">
                          {fileSize(torrent.bytescompleted)} / {fileSize(torrent.length)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatNumber(percent, 2)}%
                        </Typography>
                      </Stack>
                    </Stack>
                  </ListItemButton>
                </ListItem>
              );
            })}
          </List>
        )}
      </Card>
    </Page>
  );
}
