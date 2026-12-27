import { useRef, useState } from 'react';
import AddCircleOutlineRoundedIcon from '@mui/icons-material/AddCircleOutlineRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import LockOpenRoundedIcon from '@mui/icons-material/LockOpenRounded';
import LockRoundedIcon from '@mui/icons-material/LockRounded';
import PauseCircleOutlineRoundedIcon from '@mui/icons-material/PauseCircleOutlineRounded';
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded';
import RemoveCircleOutlineRoundedIcon from '@mui/icons-material/RemoveCircleOutlineRounded';
import {
  Button,
  ButtonBase,
  Card,
  CardActions,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  LinearProgress,
  Stack,
  Typography
} from '@mui/material';
import ConfirmDialog from './ConfirmDialog';
import { formatNumber, useTranslation } from '../i18n';
import type { Translate } from '../i18n';
import {
  adminmode,
  dontstart,
  fileSize,
  progressPercent,
  pushToast,
  Send,
  WaitForTorrentAction
} from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';

export interface TorrentCardProps {
  state?: string;
  name?: string;
  infohash?: string;
  bytescompleted?: number;
  bytesmissing?: number;
  length?: number;
  seeding?: boolean;
  isTorrentPage?: boolean;
  locked?: boolean;
}

function stateLabel(state: string, seeding: boolean | undefined, t: Translate) {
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

function stateColor(state: string): 'success' | 'default' | 'warning' | 'error' | 'info' {
  if (state === 'active') return 'success';
  if (state === 'inactive') return 'default';
  if (state === 'loading') return 'warning';
  if (state === 'removed') return 'error';
  return 'info';
}

export default function TorrentCard({
  state = '',
  name,
  infohash = '',
  bytescompleted,
  bytesmissing,
  length,
  seeding,
  isTorrentPage = false,
  locked = false
}: TorrentCardProps) {
  const { t } = useTranslation();
  const adminMode = useStore(adminmode);
  const dontStart = useStore(dontstart);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [confirmAction, setConfirmAction] = useState<'remove' | 'delete' | null>(null);

  const progress = progressPercent(bytescompleted, length);

  const beginAction = () => {
    if (busyRef.current) {
      return false;
    }
    busyRef.current = true;
    setBusy(true);
    return true;
  };

  const endAction = () => {
    busyRef.current = false;
    setBusy(false);
  };

  const refresh = () => {
    if (!isTorrentPage) {
      Send({
        command: adminMode ? 'listalltorrents' : 'listtorrents',
        ...(adminMode ? { aop: 1 } : {})
      });
    } else {
      Send({
        command: 'listtorrentinfo',
        data1: infohash
      });
    }
  };

  const removeTorrent = async () => {
    if (!beginAction()) {
      return;
    }
    try {
      const payload = {
        command: 'removetorrent',
        data1: infohash,
        ...(adminMode ? { aop: 1 } : {})
      };
      const wait = WaitForTorrentAction(infohash, 'Torrent Removed');
      Send(payload);
      const resp = await wait;
      if (resp.state === 'success') {
        refresh();
      }
    } catch (err) {
      pushToast(
        'error',
        t('Could not remove torrent: {{error}}', {
          error: err instanceof Error ? err.message : t('connection error')
        })
      );
    } finally {
      endAction();
    }
  };

  const deleteTorrent = async () => {
    if (!beginAction()) {
      return;
    }
    try {
      const payload = {
        command: 'deletetorrent',
        data1: infohash,
        ...(adminMode ? { aop: 1 } : {})
      };
      const wait = WaitForTorrentAction(infohash, 'Torrent Deleted');
      Send(payload);
      const resp = await wait;
      if (resp.state === 'success') {
        if (isTorrentPage) {
          slocation.goto('/');
        } else {
          refresh();
        }
      }
    } catch (err) {
      pushToast(
        'error',
        t('Could not delete torrent: {{error}}', {
          error: err instanceof Error ? err.message : t('connection error')
        })
      );
    } finally {
      endAction();
    }
  };

  const stopTorrent = () => {
    Send({
      command: 'stoptorrent',
      data1: infohash,
      ...(adminMode ? { aop: 1 } : {})
    });
    refresh();
  };

  const startTorrent = () => {
    Send({
      command: 'starttorrent',
      data1: infohash,
      ...(adminMode ? { aop: 1 } : {})
    });
    refresh();
  };

  const addTorrent = () => {
    Send({
      command: 'addinfohash',
      data1: infohash,
      data2: dontStart === 'true' ? 'true' : 'false'
    });
    refresh();
  };

  const toggleLock = () => {
    Send({
      command: 'toggletorrentlock',
      data1: infohash
    });
    window.setTimeout(() => {
      Send({ command: 'istorrentlocked', data1: infohash });
    }, 1000);
  };

  const onTorrentPage = state === 'active' || state === 'inactive';
  const canRemove = state === 'active' || state === 'loading' || state === 'inactive';

  return (
    <>
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent sx={{ '&:last-child': { pb: 1.5 } }}>
          <Stack spacing={1.25}>
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                rowGap: 0.5
              }}
            >
              <Typography
                variant="caption"
                color="text.secondary"
                noWrap
                title={infohash}
                sx={{ fontFamily: 'monospace', flexGrow: 1, minWidth: 0 }}
              >
                {infohash}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip
                  size="small"
                  variant="outlined"
                  label={stateLabel(state, seeding, t)}
                  color={stateColor(state)}
                />
                {onTorrentPage ? (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ whiteSpace: 'nowrap' }}
                  >
                    {seeding === true ? `${t('(Seeding)')} ` : ''}
                    {t('{{size}} remaining', { size: fileSize(bytesmissing ?? 0) })}
                  </Typography>
                ) : null}
              </Stack>
            </Stack>

            {state !== 'removed' && name ? (
              isTorrentPage ? (
                <Typography
                  variant="h6"
                  component="h2"
                  sx={{ fontWeight: 600, lineHeight: 1.3, wordBreak: 'break-all' }}
                >
                  {name}
                </Typography>
              ) : (
                <ButtonBase
                  onClick={() => slocation.goto(`/torrent/${encodeURIComponent(infohash)}`)}
                  sx={{
                    alignSelf: 'flex-start',
                    maxWidth: '100%',
                    borderRadius: 1,
                    px: 0.25,
                    py: 0.25,
                    textAlign: 'left',
                    justifyContent: 'flex-start',
                    '&:hover': { bgcolor: 'action.hover' }
                  }}
                >
                  <Typography
                    variant="h6"
                    component="span"
                    sx={{ fontWeight: 600, lineHeight: 1.3, wordBreak: 'break-all' }}
                  >
                    {name}
                  </Typography>
                </ButtonBase>
              )
            ) : null}

            {onTorrentPage ? (
              <Stack spacing={0.75}>
                <LinearProgress
                  variant="determinate"
                  value={progress}
                  aria-label={t('Torrent progress')}
                  sx={{ height: 6, borderRadius: 999 }}
                />
                <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="caption" color="text.secondary">
                    {fileSize(bytescompleted ?? 0)} / {fileSize(length ?? 0)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {formatNumber(progress, 2)} %
                  </Typography>
                </Stack>
              </Stack>
            ) : null}
          </Stack>
        </CardContent>
        <Divider />
        <CardActions
          disableSpacing
          sx={{ px: 1, py: 1, justifyContent: 'space-around', flexWrap: 'wrap', gap: 1 }}
        >
          {canRemove ? (
            <Button
              size="small"
              color="inherit"
              startIcon={<RemoveCircleOutlineRoundedIcon />}
              disabled={busy}
              onClick={() => setConfirmAction('remove')}
            >
              {t('Remove')}
            </Button>
          ) : state === 'removed' ? (
            <Button
              size="small"
              color="error"
              startIcon={<DeleteOutlineRoundedIcon />}
              disabled={busy}
              onClick={() => setConfirmAction('delete')}
            >
              {t('Delete')}
            </Button>
          ) : null}

          {state === 'loading' ? (
            <Button
              size="small"
              color="inherit"
              disabled
              startIcon={<CircularProgress size={16} aria-label={t('Loading')} />}
            >
              {t('Loading')}
            </Button>
          ) : state === 'active' ? (
            <Button
              size="small"
              color="inherit"
              startIcon={<PauseCircleOutlineRoundedIcon />}
              onClick={stopTorrent}
            >
              {t('Stop')}
            </Button>
          ) : state === 'removed' ? (
            <Button
              size="small"
              color="inherit"
              startIcon={<AddCircleOutlineRoundedIcon />}
              onClick={addTorrent}
            >
              {t('Add')}
            </Button>
          ) : state === 'inactive' ? (
            <Button
              size="small"
              color="inherit"
              startIcon={<PlayCircleOutlineRoundedIcon />}
              onClick={startTorrent}
            >
              {t('Start')}
            </Button>
          ) : null}

          {isTorrentPage ? (
            <Button
              size="small"
              color="inherit"
              startIcon={locked ? <LockRoundedIcon /> : <LockOpenRoundedIcon />}
              onClick={toggleLock}
              aria-pressed={locked}
            >
              {locked ? t('Locked') : t('Unlocked')}
            </Button>
          ) : (
            <Button
              size="small"
              color="inherit"
              startIcon={<ArrowForwardRoundedIcon />}
              onClick={() => slocation.goto(`/torrent/${encodeURIComponent(infohash)}`)}
            >
              {t('View')}
            </Button>
          )}
        </CardActions>
      </Card>

      <ConfirmDialog
        open={confirmAction === 'remove'}
        title={t('Remove torrent')}
        message={t('Remove this torrent from the client? Downloaded data is kept.')}
        confirmLabel={t('Remove')}
        busy={busy}
        onCancel={() => {
          if (!busyRef.current) {
            setConfirmAction(null);
          }
        }}
        onConfirm={() => {
          setConfirmAction(null);
          void removeTorrent();
        }}
      />
      <ConfirmDialog
        open={confirmAction === 'delete'}
        title={t('Delete torrent')}
        message={t('Delete this torrent and all downloaded data? This cannot be undone.')}
        confirmLabel={t('Delete')}
        busy={busy}
        onCancel={() => {
          if (!busyRef.current) {
            setConfirmAction(null);
          }
        }}
        onConfirm={() => {
          setConfirmAction(null);
          void deleteTorrent();
        }}
      />
    </>
  );
}
