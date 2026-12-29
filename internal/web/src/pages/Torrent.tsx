import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import ArchiveRoundedIcon from '@mui/icons-material/ArchiveRounded';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import CloudDownloadRoundedIcon from '@mui/icons-material/CloudDownloadRounded';
import CloudUploadRoundedIcon from '@mui/icons-material/CloudUploadRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import FolderRoundedIcon from '@mui/icons-material/FolderRounded';
import FolderZipRoundedIcon from '@mui/icons-material/FolderZipRounded';
import InsertDriveFileRoundedIcon from '@mui/icons-material/InsertDriveFileRounded';
import PauseCircleOutlineRoundedIcon from '@mui/icons-material/PauseCircleOutlineRounded';
import PeopleRoundedIcon from '@mui/icons-material/PeopleRounded';
import PersonRemoveRoundedIcon from '@mui/icons-material/PersonRemoveRounded';
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded';
import SettingsRoundedIcon from '@mui/icons-material/SettingsRounded';
import { Alert, Box, Button, ButtonBase, Card, IconButton, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import ConfirmDialog from '../components/ConfirmDialog';
import DefinitionTable from '../components/DefinitionTable';
import Page from '../components/Page';
import ProgStat from '../components/ProgStat';
import Section from '../components/Section';
import TorrentCard from '../components/TorrentCard';
import { formatDate, formatNumber, useTranslation } from '../i18n';
import type { Translate } from '../i18n';
import {
  adminmode,
  apiFileUrl,
  fileSize,
  fileviewinfohash,
  fileviewpath,
  fsdirinfo,
  isAdmin,
  istrntlocked,
  pushToast,
  s3archive,
  s3status,
  safeNumber,
  safeRatio,
  Send,
  torrentfiles,
  torrentinfo,
  torrentstats,
  torctime,
  usersfortorrent,
  WaitForTorrentAction,
  type DlObject,
  type TorrentFile
} from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';

type AbandonConfirm = { mode: 'normal' } | { mode: 'admin'; targetUser: string };

function pathnameInfohash(pathname: string) {
  const segment = pathname.split('/').reverse()[0] ?? '';
  try {
    return decodeURIComponent(segment);
  } catch (err) {
    return segment;
  }
}

function archiveStateLabel(state: string | undefined, t: Translate) {
  if (state === 'uploaded') return t('Uploaded');
  if (state === 'uploading') return t('Uploading');
  if (state === 'failed') return t('Failed');
  if (state === 'queued') return t('Queued');
  return t('Unknown');
}

export default function Torrent() {
  const { t } = useTranslation();
  const location = useStore(slocation);
  const infohash = pathnameInfohash(location.pathname ?? '/');

  const admin = useStore(isAdmin);
  const adminMode = useStore(adminmode);
  const torrentInfo = useStore(torrentinfo);
  const stats = useStore(torrentstats);
  const users = useStore(usersfortorrent);
  const times = useStore(torctime);
  const fsdir = useStore(fsdirinfo);
  const files = useStore(torrentfiles);
  const locked = useStore(istrntlocked);
  const s3State = useStore(s3status);
  const s3archives = useStore(s3archive);

  const [fileProgressOpen, setFileProgressOpen] = useState(false);
  const [browseFilesOpen, setBrowseFilesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [miscOpen, setMiscOpen] = useState(false);
  const [firstTimeTis, setFirstTimeTis] = useState(true);
  const [trackerError, setTrackerError] = useState('');
  const [fsdirLoaded, setFsdirLoaded] = useState(false);
  const fsdirRequests = useRef(0);

  const [abandoning, setAbandoning] = useState(false);
  const abandoningRef = useRef(false);
  const [deletingPath, setDeletingPath] = useState('');
  const deletingPathRef = useRef('');

  const [abandonConfirm, setAbandonConfirm] = useState<AbandonConfirm | null>(null);
  const [deleteConfirmPath, setDeleteConfirmPath] = useState<string | null>(null);
  const [archivePending, setArchivePending] = useState(false);

  useEffect(() => {
    torrentinfo.set({} as DlObject);
    Send({ command: 'listtorrentinfo', data1: infohash });
    Send({ command: 'gettorrentinfo', data1: infohash });
    Send({ command: 'istorrentlocked', data1: infohash });
    setFileProgressOpen(false);
    setBrowseFilesOpen(false);
    setStatsOpen(false);
    setUsersOpen(false);
    setMiscOpen(false);
    setFsdirLoaded(false);
    fsdirRequests.current = 0;
    setFirstTimeTis(true);
    setTrackerError('');
    setAbandonConfirm(null);
    setDeleteConfirmPath(null);
    setArchivePending(false);
    return () => {
      Send({ command: 'stopstream' });
      document.title = 'exatorrent';
    };
  }, [infohash]);

  useEffect(() => {
    if (fsdirRequests.current > 0) {
      setFsdirLoaded(true);
    }
  }, [fsdir]);

  useEffect(() => {
    if (torrentInfo.name || torrentInfo.infohash) {
      document.title = `${torrentInfo.name ?? ''} (${torrentInfo.infohash ?? ''})`;
    } else {
      document.title = 'exatorrent';
    }
    return () => {
      document.title = 'exatorrent';
    };
  }, [torrentInfo.name, torrentInfo.infohash]);

  const archiveInfohash = torrentInfo.infohash || infohash;
  const archiveStatus = s3archives[archiveInfohash] ?? s3archives[infohash];
  const archiveState = archiveStatus?.state;
  const shouldPollArchive = archiveState === 'uploading' || archiveState === 'queued' || archivePending;

  useEffect(() => {
    if (!s3State.ready) {
      return;
    }
    Send({ command: 'gets3archive', data1: infohash });
  }, [infohash, s3State.ready]);

  useEffect(() => {
    if (!shouldPollArchive) {
      return;
    }
    const timer = window.setInterval(() => {
      Send({ command: 'gets3archive', data1: infohash });
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }, [shouldPollArchive, infohash]);

  useEffect(() => {
    if (archivePending && (archiveState === 'uploaded' || archiveState === 'failed')) {
      setArchivePending(false);
    }
  }, [archivePending, archiveState]);

  useEffect(() => {
    if (!archivePending) {
      return;
    }
    const timer = window.setTimeout(() => {
      setArchivePending(false);
    }, 30000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [archivePending]);

  const openFile = (filepath: string) => {
    fileviewpath.set(filepath);
    fileviewinfohash.set(infohash);
    slocation.goto('/file');
  };

  const refreshTorrentFiles = () => {
    Send({ command: 'gettorrentfiles', data1: infohash });
  };

  const requestFsDir = (path?: string) => {
    fsdirRequests.current += 1;
    Send({
      command: 'getfsdirinfo',
      data1: infohash,
      ...(path ? { data2: path } : {})
    });
  };
  const refreshFsDir = () => requestFsDir();

  const refreshStats = () => {
    Send({ command: 'gettorrentstats', data1: infohash });
  };

  const refreshUsers = () => {
    Send({ command: 'listusersfortorrent', data1: infohash, aop: 1 });
  };

  const refreshTorrentInfoStat = () => {
    Send({ command: 'gettorrentinfostat', data1: infohash });
  };

  const handleFileProgressChange = (expanded: boolean) => {
    setFileProgressOpen(expanded);
    if (expanded) {
      refreshTorrentFiles();
    }
  };

  const handleBrowseFilesChange = (expanded: boolean) => {
    setBrowseFilesOpen(expanded);
    if (expanded) {
      refreshFsDir();
    }
  };

  const handleStatsChange = (expanded: boolean) => {
    setStatsOpen(expanded);
    if (expanded) {
      refreshStats();
    }
  };

  const handleUsersChange = (expanded: boolean) => {
    setUsersOpen(expanded);
    if (expanded) {
      refreshUsers();
    }
  };

  const handleMiscChange = (expanded: boolean) => {
    setMiscOpen(expanded);
    if (firstTimeTis) {
      refreshTorrentInfoStat();
      setFirstTimeTis(false);
    }
  };

  const toggleFile = (file: TorrentFile, command: 'stopfile' | 'startfile') => {
    Send({
      command,
      data1: infohash,
      data2: file.path,
      ...(adminMode ? { aop: 1 } : {})
    });
    window.setTimeout(() => {
      Send({ command: 'gettorrentfiles', data1: infohash });
    }, 1000);
  };

  const readTracker = (event: ChangeEvent<HTMLInputElement>) => {
    setTrackerError('');
    const input = event.target;
    const file = input.files?.[0];
    if (!file) {
      input.value = '';
      return;
    }
    if (file.size > 5242880) {
      setTrackerError(t('Error: Maximum Tracker File Size is 5MB'));
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      const result = loadEvent.target?.result;
      if (typeof result !== 'string') {
        return;
      }
      const trackerfilestring = btoa(result);
      Send({
        command: 'addtrackerstotorrent',
        data1: infohash,
        data2: trackerfilestring,
        ...(adminMode ? { aop: 1 } : {})
      });
    };
    reader.onerror = () => {
      setTrackerError(t('Could not read the tracker file'));
    };
    reader.readAsBinaryString(file);
    input.value = '';
  };

  const abandonTorrent = async (targetUser?: string, adminAction = false) => {
    if (abandoningRef.current) {
      return;
    }
    abandoningRef.current = true;
    setAbandoning(true);
    try {
      const wait = WaitForTorrentAction(infohash, 'Torrent Abandoned');
      Send({
        command: 'abandontorrent',
        data1: infohash,
        ...(adminAction && targetUser ? { data2: targetUser } : {}),
        ...(adminAction ? { aop: 1 } : {})
      });
      const resp = await wait;
      if (resp.state === 'success') {
        if (adminAction) {
          Send({ command: 'listusersfortorrent', data1: infohash, aop: 1 });
        } else {
          slocation.goto('/');
        }
      }
    } catch (err) {
      pushToast(
        'error',
        t('Could not abandon torrent: {{error}}', {
          error: err instanceof Error ? err.message : t('connection error')
        })
      );
    } finally {
      abandoningRef.current = false;
      setAbandoning(false);
    }
  };

  const deleteFilePath = async (filepath?: string) => {
    if (!filepath) {
      return;
    }
    if (deletingPathRef.current !== '') {
      return;
    }
    deletingPathRef.current = filepath;
    setDeletingPath(filepath);
    try {
      const payload = {
        command: 'deletefilepath',
        data1: infohash,
        data2: filepath,
        ...(adminMode ? { aop: 1 } : {})
      };
      const wait = WaitForTorrentAction(infohash, `File${filepath} Deleted`);
      Send(payload);
      const resp = await wait;
      if (resp.state === 'success') {
        Send({ command: 'getfsdirinfo', data1: infohash });
      }
    } catch (err) {
      pushToast(
        'error',
        t('Could not delete file: {{error}}', {
          error: err instanceof Error ? err.message : t('connection error')
        })
      );
    } finally {
      deletingPathRef.current = '';
      setDeletingPath('');
    }
  };

  const extractRemoteTorrent = () => {
    Send({
      command: 'extracts3',
      data1: infohash,
      ...(adminMode ? { aop: 1 } : {})
    });
  };

  const archiveToS3 = () => {
    setArchivePending(true);
    Send({
      command: 'archives3',
      data1: infohash,
      ...(adminMode ? { aop: 1 } : {})
    });
    Send({ command: 'gets3archive', data1: infohash });
  };

  const state = torrentInfo.state;
  const showFileProgress = state === 'active' || state === 'inactive';
  const showStats = state === 'active' || state === 'inactive' || state === 'loading';
  const seedRatio = safeRatio(stats.BytesWrittenData, stats.BytesReadData);
  const displayHash = torrentInfo.infohash || infohash;
  const remote = Boolean(torrentInfo.remote);
  const length = safeNumber(torrentInfo.length);
  const completed = safeNumber(torrentInfo.bytescompleted);
  const isCompletedLocal = !remote && length > 0 && completed >= length && (state === 'active' || state === 'inactive');
  const canArchiveToS3 = isCompletedLocal && s3State.ready;

  const statRows: Array<[string, string | number]> = [
    [t('Total Peers'), formatNumber(safeNumber(stats.TotalPeers))],
    [t('Pending Peers'), formatNumber(safeNumber(stats.PendingPeers))],
    [t('Active Peers'), formatNumber(safeNumber(stats.ActivePeers))],
    [t('Connected Seeders'), formatNumber(safeNumber(stats.ConnectedSeeders))],
    [t('Half Open Peers'), formatNumber(safeNumber(stats.HalfOpenPeers))],
    [t('Written'), fileSize(stats.BytesWritten)],
    [t('WrittenData'), fileSize(stats.BytesWrittenData)],
    [t('Read'), fileSize(stats.BytesRead)],
    [t('ReadData'), fileSize(stats.BytesReadData)],
    [t('ReadUsefulData'), fileSize(stats.BytesReadUsefulData)],
    [t('Seed Ratio'), formatNumber(seedRatio, 5)],
    [t('Chunks Written'), formatNumber(safeNumber(stats.ChunksWritten))],
    [t('Chunks Read'), formatNumber(safeNumber(stats.ChunksRead))],
    [t('Chunks Read Useful'), formatNumber(safeNumber(stats.ChunksReadUseful))],
    [t('Chunks Read Wasted'), formatNumber(safeNumber(stats.ChunksReadWasted))],
    [t('Metadata Chunks Read'), formatNumber(safeNumber(stats.MetadataChunksRead))],
    [t('Piece Dirtied Good'), formatNumber(safeNumber(stats.PiecesDirtiedGood))],
    [t('Piece Dirtied Bad'), formatNumber(safeNumber(stats.PiecesDirtiedBad))]
  ];

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', width: '100%' }}>
      <Page title={torrentInfo.name || 'Torrent'} description={displayHash ? t('Infohash {{hash}}', { hash: displayHash }) : t('Torrent details')}>
        <Box>
          <TorrentCard
            key={infohash}
            state={torrentInfo.state}
            name={torrentInfo.name}
            infohash={displayHash}
            bytescompleted={torrentInfo.bytescompleted}
            bytesmissing={torrentInfo.bytesmissing}
            length={torrentInfo.length}
            seeding={torrentInfo.seeding}
            remote={torrentInfo.remote}
            locked={locked}
            isTorrentPage
          />

          <Card variant="outlined" sx={{ mb: 2 }}>
            <Stack
              direction="row"
              spacing={1}
              sx={{
                p: 1,
                alignItems: 'center',
                justifyContent: 'space-around',
                flexWrap: 'wrap'
              }}>
              {!adminMode ? (
                <Button size="small" color="inherit" startIcon={<PersonRemoveRoundedIcon />} disabled={abandoning} onClick={() => setAbandonConfirm({ mode: 'normal' })}>
                  {t('Abandon')}
                </Button>
              ) : null}
              <Button component="a" href={apiFileUrl('torrent', infohash, '', { dl: 'tar' })} target="_blank" rel="noopener noreferrer" download size="small" color="inherit" startIcon={<ArchiveRoundedIcon />}>
                Tar
              </Button>
              <Button component="a" href={apiFileUrl('torrent', infohash, '', { dl: 'zip' })} target="_blank" rel="noopener noreferrer" download size="small" color="inherit" startIcon={<FolderZipRoundedIcon />}>
                Zip
              </Button>
            </Stack>
          </Card>

          {remote || canArchiveToS3 || archiveStatus ? (
            <Card variant="outlined" sx={{ mb: 2 }}>
              <Stack spacing={1.5} sx={{ p: 2 }}>
                {remote ? (
                  <>
                    <Typography variant="body2" color="text.secondary">
                      {t('This torrent stores its pieces in S3. Extract a local copy if you need the files on disk.')}
                    </Typography>
                    <Button variant="outlined" startIcon={<CloudDownloadRoundedIcon />} onClick={extractRemoteTorrent} sx={{ alignSelf: 'flex-start' }}>
                      {t('Extract to local files')}
                    </Button>
                  </>
                ) : null}
                {canArchiveToS3 ? (
                  <>
                    <Typography variant="body2" color="text.secondary">
                      {t('Upload the local files to S3 as an archive. Local files are kept.')}
                    </Typography>
                    <Button variant="outlined" startIcon={<CloudUploadRoundedIcon />} onClick={archiveToS3} disabled={archiveState === 'uploading' || archiveState === 'queued'} sx={{ alignSelf: 'flex-start' }}>
                      {t('Archive to S3')}
                    </Button>
                  </>
                ) : null}
                {archiveStatus ? (
                  <Alert severity={archiveState === 'failed' ? 'error' : archiveState === 'uploaded' ? 'success' : 'info'}>
                    <Stack spacing={0.25}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {archiveStateLabel(archiveState, t)}
                      </Typography>
                      {archiveStatus.message ? <Typography variant="caption">{archiveStatus.message}</Typography> : null}
                      {archiveStatus.updated_at ? (
                        <Typography variant="caption" color="text.secondary">
                          {t('Updated at {{time}}', { time: formatDate(archiveStatus.updated_at) })}
                        </Typography>
                      ) : null}
                    </Stack>
                  </Alert>
                ) : null}
              </Stack>
            </Card>
          ) : null}

          {showFileProgress ? (
            <Section title={t('File Progress')} icon={<InsertDriveFileRoundedIcon color="action" />} expanded={fileProgressOpen} onExpandedChange={handleFileProgressChange} onRefresh={fileProgressOpen ? refreshTorrentFiles : undefined}>
              <TableContainer>
                <Table size="small" aria-label={t('File Progress')}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('File')}</TableCell>
                      <TableCell align="right">{t('Actions')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {files.map((file) => (
                      <TableRow key={file.path} hover>
                        <TableCell>
                          <ButtonBase
                            onClick={() => openFile(file.path)}
                            sx={{
                              maxWidth: '100%',
                              borderRadius: 1,
                              px: 0.5,
                              py: 0.25,
                              justifyContent: 'flex-start',
                              textAlign: 'left',
                              '&:hover': { bgcolor: 'action.hover' }
                            }}>
                            <Typography variant="body2" sx={{ fontWeight: 500, wordBreak: 'break-all', color: 'text.primary' }}>
                              {file.displaypath}
                            </Typography>
                          </ButtonBase>
                          <ProgStat bytescompleted={file.bytescompleted} length={file.length} offset={file.offset} />
                        </TableCell>
                        <TableCell align="right" sx={{ verticalAlign: 'top' }}>
                          {file.priority === 1 ? (
                            <Tooltip title={t('Stop this file')}>
                              <IconButton size="small" aria-label={t('Stop file {{path}}', { path: file.displaypath })} onClick={() => toggleFile(file, 'stopfile')}>
                                <PauseCircleOutlineRoundedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          ) : file.priority === 0 ? (
                            <Tooltip title={t('Start this file')}>
                              <IconButton size="small" aria-label={t('Start file {{path}}', { path: file.displaypath })} onClick={() => toggleFile(file, 'startfile')}>
                                <PlayCircleOutlineRoundedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Section>
          ) : null}

          <Section title={t('Browse Files')} icon={<FolderRoundedIcon color="action" />} expanded={browseFilesOpen} onExpandedChange={handleBrowseFilesChange} onRefresh={browseFilesOpen ? refreshFsDir : undefined}>
            {!fsdirLoaded ? (
              <Typography variant="body2" color="text.secondary">
                {t('Loading…')}
              </Typography>
            ) : fsdir.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t('No files.')}
              </Typography>
            ) : (
              <TableContainer>
                <Table size="small" aria-label={t('Browse Files')}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('Name')}</TableCell>
                      <TableCell align="right">{t('Size')}</TableCell>
                      <TableCell align="right">{t('Actions')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {fsdir.map((file) => (
                      <TableRow key={file.path} hover>
                        <TableCell>
                          <ButtonBase
                            onClick={() => {
                              if (file.isdir) {
                                requestFsDir(file.path);
                              } else {
                                openFile(file.path);
                              }
                            }}
                            sx={{
                              maxWidth: '100%',
                              gap: 1,
                              borderRadius: 1,
                              px: 0.5,
                              py: 0.25,
                              justifyContent: 'flex-start',
                              textAlign: 'left',
                              '&:hover': { bgcolor: 'action.hover' }
                            }}>
                            {file.isdir ? (
                              <FolderRoundedIcon fontSize="small" color="action" />
                            ) : (
                              <InsertDriveFileRoundedIcon fontSize="small" color="action" />
                            )}
                            <Typography variant="body2" sx={{ fontWeight: 500, wordBreak: 'break-all', color: 'text.primary' }}>
                              {file.name}
                            </Typography>
                          </ButtonBase>
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {file.isdir ? t('Directory') : fileSize(file.size)}
                        </TableCell>
                        <TableCell align="right">
                          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                            {file.isdir ? (
                              <>
                                <Tooltip title={t('Download as zip')}>
                                  <IconButton component="a" href={apiFileUrl('torrent', infohash, file.path ?? '', { dl: 'zip' })} target="_blank" rel="noopener noreferrer" download size="small" aria-label={t('Download {{name}} as zip', { name: file.name })}>
                                    <FolderZipRoundedIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                                <Tooltip title={t('Download as tar')}>
                                  <IconButton component="a" href={apiFileUrl('torrent', infohash, file.path ?? '', { dl: 'tar' })} target="_blank" rel="noopener noreferrer" download size="small" aria-label={t('Download {{name}} as tar', { name: file.name })}>
                                    <ArchiveRoundedIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              </>
                            ) : null}
                            {state === 'removed' && !remote ? (
                              <Tooltip title={t('Delete file')}>
                                <Box component="span">
                                  <IconButton size="small" color="error" aria-label={t('Delete {{path}}', { path: file.path })} disabled={deletingPath !== ''} onClick={() => setDeleteConfirmPath(file.path)}>
                                    <DeleteOutlineRoundedIcon fontSize="small" />
                                  </IconButton>
                                </Box>
                              </Tooltip>
                            ) : null}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Section>

          {showStats ? (
            <Section title={t('Stats')} icon={<BarChartRoundedIcon color="action" />} expanded={statsOpen} onExpandedChange={handleStatsChange} onRefresh={statsOpen ? refreshStats : undefined}>
              <DefinitionTable
                caption={t('Torrent statistics')}
                rows={statRows.map(([label, value]) => ({ label, value }))}
              />
            </Section>
          ) : null}

          {admin ? (
            <Section title={t('Users who Own this Torrent')} icon={<PeopleRoundedIcon color="action" />} expanded={usersOpen} onExpandedChange={handleUsersChange} onRefresh={usersOpen ? refreshUsers : undefined}>
              <TableContainer>
                <Table size="small" aria-label={t('Users who Own this Torrent')}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('User')}</TableCell>
                      <TableCell align="right">{t('Actions')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {users.map((eachuser) => (
                      <TableRow key={eachuser} hover>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 500, wordBreak: 'break-all', color: 'text.primary' }}>
                            {eachuser}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Tooltip title={t('Remove user access')}>
                            <Box component="span">
                              <IconButton size="small" aria-label={t('Remove user access')} disabled={abandoning} onClick={() => setAbandonConfirm({ mode: 'admin', targetUser: eachuser })}>
                                <CloseRoundedIcon fontSize="small" />
                              </IconButton>
                            </Box>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Section>
          ) : null}

          <Section title={t('Misc')} icon={<SettingsRoundedIcon color="action" />} expanded={miscOpen} onExpandedChange={handleMiscChange} onRefresh={miscOpen ? refreshTorrentInfoStat : undefined}>
            <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
              {showStats ? (
                <>
                  <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', wordBreak: 'break-all' }}>
                    {t('Added at {{time}}', { time: formatDate(times.addedat) })}
                  </Typography>
                  {state === 'active' ? (
                    <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', wordBreak: 'break-all' }}>
                      {t('Started At {{time}}', { time: formatDate(times.startedat) })}
                    </Typography>
                  ) : null}
                  <Button component="label" variant="outlined" startIcon={<AttachFileRoundedIcon />} fullWidth sx={{ maxWidth: 720 }}>
                    {t('Add Trackers (List)')}
                    <input type="file" accept=".txt" hidden onChange={readTracker} />
                  </Button>
                  {trackerError ? (
                    <Alert severity="error" sx={{ width: '100%', maxWidth: 720 }}>
                      {trackerError}
                    </Alert>
                  ) : null}
                  <Button
                    variant="outlined"
                    startIcon={<DownloadRoundedIcon />}
                    fullWidth
                    sx={{ maxWidth: 720 }}
                    onClick={() => {
                      Send({
                        command: 'gettorrentmetainfo',
                        data1: infohash
                      });
                    }}>
                    {t('Download Torrent File')}
                  </Button>
                </>
              ) : null}
              {admin && adminMode ? (
                <Stack spacing={1} sx={{ width: '100%', maxWidth: 720 }}>
                  <Button
                    variant="outlined"
                    fullWidth
                    onClick={() => {
                      Send({
                        command: 'changedataload',
                        data1: infohash,
                        data2: 'upload',
                        data3: 'allow',
                        aop: 1
                      });
                    }}>
                    {t('Allow Data Upload')}
                  </Button>
                  <Button
                    variant="outlined"
                    fullWidth
                    onClick={() => {
                      Send({
                        command: 'changedataload',
                        data1: infohash,
                        data2: 'upload',
                        data3: 'disallow',
                        aop: 1
                      });
                    }}>
                    {t('Disallow Data Upload')}
                  </Button>
                  <Button
                    variant="outlined"
                    fullWidth
                    onClick={() => {
                      Send({
                        command: 'changedataload',
                        data1: infohash,
                        data2: 'download',
                        data3: 'allow',
                        aop: 1
                      });
                    }}>
                    {t('Allow Data Download')}
                  </Button>
                  <Button
                    variant="outlined"
                    fullWidth
                    onClick={() => {
                      Send({
                        command: 'changedataload',
                        data1: infohash,
                        data2: 'download',
                        data3: 'disallow',
                        aop: 1
                      });
                    }}>
                    {t('Disallow Data Download')}
                  </Button>
                </Stack>
              ) : null}
            </Stack>
          </Section>
        </Box>
      </Page>

      <ConfirmDialog
        open={abandonConfirm !== null}
        title={abandonConfirm?.mode === 'admin' ? t('Remove user access') : t('Abandon torrent')}
        message={
          abandonConfirm?.mode === 'admin' && abandonConfirm.targetUser
            ? t("Remove {{user}}'s access to this torrent?", {
                user: abandonConfirm.targetUser
              })
            : t('Abandon this torrent? You will lose access to it.')
        }
        confirmLabel={abandonConfirm?.mode === 'admin' ? t('Remove') : t('Abandon')}
        busy={abandoning}
        onCancel={() => {
          if (!abandoningRef.current) {
            setAbandonConfirm(null);
          }
        }}
        onConfirm={() => {
          const action = abandonConfirm;
          setAbandonConfirm(null);
          if (action?.mode === 'admin') {
            void abandonTorrent(action.targetUser, true);
          } else {
            void abandonTorrent();
          }
        }}
      />

      <ConfirmDialog
        open={deleteConfirmPath !== null}
        title={t('Delete file')}
        message={
          deleteConfirmPath
            ? t('Delete "{{path}}" permanently? This cannot be undone.', {
                path: deleteConfirmPath
              })
            : ''
        }
        confirmLabel={t('Delete')}
        busy={deletingPath !== ''}
        onCancel={() => {
          if (deletingPathRef.current === '') {
            setDeleteConfirmPath(null);
          }
        }}
        onConfirm={() => {
          const filepath = deleteConfirmPath;
          setDeleteConfirmPath(null);
          if (filepath) {
            void deleteFilePath(filepath);
          }
        }}
      />
    </Box>
  );
}
