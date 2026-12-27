import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import ArchiveRoundedIcon from '@mui/icons-material/ArchiveRounded';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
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
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Card,
  IconButton,
  Stack,
  Tooltip,
  Typography
} from '@mui/material';
import ConfirmDialog from '../components/ConfirmDialog';
import Page from '../components/Page';
import ProgStat from '../components/ProgStat';
import Section from '../components/Section';
import TorrentCard from '../components/TorrentCard';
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

export default function Torrent() {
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

  const [fileProgressOpen, setFileProgressOpen] = useState(false);
  const [browseFilesOpen, setBrowseFilesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [miscOpen, setMiscOpen] = useState(false);
  const [firstTimeTis, setFirstTimeTis] = useState(true);
  const [trackerError, setTrackerError] = useState('');

  const [abandoning, setAbandoning] = useState(false);
  const abandoningRef = useRef(false);
  const [deletingPath, setDeletingPath] = useState('');
  const deletingPathRef = useRef('');

  const [abandonConfirm, setAbandonConfirm] = useState<AbandonConfirm | null>(null);
  const [deleteConfirmPath, setDeleteConfirmPath] = useState<string | null>(null);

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
    setFirstTimeTis(true);
    setTrackerError('');
    setAbandonConfirm(null);
    setDeleteConfirmPath(null);
    return () => {
      Send({ command: 'stopstream' });
      document.title = 'exatorrent';
    };
  }, [infohash]);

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

  const openFile = (filepath: string) => {
    fileviewpath.set(filepath);
    fileviewinfohash.set(infohash);
    slocation.goto('/file');
  };

  const refreshTorrentFiles = () => {
    Send({ command: 'gettorrentfiles', data1: infohash });
  };

  const refreshFsDir = () => {
    Send({ command: 'getfsdirinfo', data1: infohash });
  };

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
      setTrackerError('Error: Maximum Tracker File Size is 5MB');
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
      setTrackerError('Could not read the tracker file');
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
        'Could not abandon torrent: ' + (err instanceof Error ? err.message : 'connection error')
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
        'Could not delete file: ' + (err instanceof Error ? err.message : 'connection error')
      );
    } finally {
      deletingPathRef.current = '';
      setDeletingPath('');
    }
  };

  const state = torrentInfo.state;
  const showFileProgress = state === 'active' || state === 'inactive';
  const showStats = state === 'active' || state === 'inactive' || state === 'loading';
  const seedRatio = safeRatio(stats.BytesWrittenData, stats.BytesReadData);
  const displayHash = torrentInfo.infohash || infohash;

  const statRows: Array<[string, string | number]> = [
    ['Total Peers', safeNumber(stats.TotalPeers)],
    ['Pending Peers', safeNumber(stats.PendingPeers)],
    ['Active Peers', safeNumber(stats.ActivePeers)],
    ['Connected Seeders', safeNumber(stats.ConnectedSeeders)],
    ['Half Open Peers', safeNumber(stats.HalfOpenPeers)],
    ['Written', fileSize(stats.BytesWritten)],
    ['WrittenData', fileSize(stats.BytesWrittenData)],
    ['Read', fileSize(stats.BytesRead)],
    ['ReadData', fileSize(stats.BytesReadData)],
    ['ReadUsefulData', fileSize(stats.BytesReadUsefulData)],
    [
      'Seed Ratio',
      seedRatio.toLocaleString('en-US', {
        maximumFractionDigits: 5,
        minimumFractionDigits: 5
      })
    ],
    ['Chunks Written', safeNumber(stats.ChunksWritten)],
    ['Chunks Read', safeNumber(stats.ChunksRead)],
    ['Chunks Read Useful', safeNumber(stats.ChunksReadUseful)],
    ['Chunks Read Wasted', safeNumber(stats.ChunksReadWasted)],
    ['Metadata Chunks Read', safeNumber(stats.MetadataChunksRead)],
    ['Piece Dirtied Good', safeNumber(stats.PiecesDirtiedGood)],
    ['Piece Dirtied Bad', safeNumber(stats.PiecesDirtiedBad)]
  ];

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', width: '100%' }}>
      <Page
        title={torrentInfo.name || 'Torrent'}
        description={displayHash ? `Infohash ${displayHash}` : 'Torrent details'}
      >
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
              }}
            >
              {!adminMode ? (
                <Button
                  size="small"
                  color="inherit"
                  startIcon={<PersonRemoveRoundedIcon />}
                  disabled={abandoning}
                  onClick={() => setAbandonConfirm({ mode: 'normal' })}
                >
                  Abandon
                </Button>
              ) : null}
              <Button
                component="a"
                href={apiFileUrl('torrent', infohash, '', { dl: 'tar' })}
                target="_blank"
                rel="noopener noreferrer"
                download
                size="small"
                color="inherit"
                startIcon={<ArchiveRoundedIcon />}
              >
                Tar
              </Button>
              <Button
                component="a"
                href={apiFileUrl('torrent', infohash, '', { dl: 'zip' })}
                target="_blank"
                rel="noopener noreferrer"
                download
                size="small"
                color="inherit"
                startIcon={<FolderZipRoundedIcon />}
              >
                Zip
              </Button>
            </Stack>
          </Card>

          {showFileProgress ? (
            <Section
              title="File Progress"
              icon={<InsertDriveFileRoundedIcon color="action" />}
              expanded={fileProgressOpen}
              onExpandedChange={handleFileProgressChange}
              onRefresh={fileProgressOpen ? refreshTorrentFiles : undefined}
            >
              <Stack spacing={1}>
                {files.map((file) => (
                  <Box
                    key={file.path}
                    sx={{ bgcolor: 'action.hover', borderRadius: 1, px: 1.5, py: 1.5 }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap'
                      }}
                    >
                      <ButtonBase
                        onClick={() => openFile(file.path)}
                        sx={{
                          flexGrow: 1,
                          minWidth: 0,
                          borderRadius: 1,
                          px: 0.5,
                          py: 0.25,
                          justifyContent: 'flex-start',
                          textAlign: 'left',
                          '&:hover': { bgcolor: 'action.selected' }
                        }}
                      >
                        <Typography variant="body2" sx={{ fontWeight: 500, wordBreak: 'break-all' }}>
                          {file.displaypath}
                        </Typography>
                      </ButtonBase>
                      {file.priority === 1 ? (
                        <Tooltip title="Stop this file">
                          <IconButton
                            size="small"
                            aria-label={`Stop file ${file.displaypath}`}
                            onClick={() => toggleFile(file, 'stopfile')}
                          >
                            <PauseCircleOutlineRoundedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      ) : file.priority === 0 ? (
                        <Tooltip title="Start this file">
                          <IconButton
                            size="small"
                            aria-label={`Start file ${file.displaypath}`}
                            onClick={() => toggleFile(file, 'startfile')}
                          >
                            <PlayCircleOutlineRoundedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      ) : null}
                    </Stack>
                    <ProgStat
                      bytescompleted={file.bytescompleted}
                      length={file.length}
                      offset={file.offset}
                    />
                  </Box>
                ))}
              </Stack>
            </Section>
          ) : null}

          <Section
            title="Browse Files"
            icon={<FolderRoundedIcon color="action" />}
            expanded={browseFilesOpen}
            onExpandedChange={handleBrowseFilesChange}
            onRefresh={browseFilesOpen ? refreshFsDir : undefined}
          >
            <Stack spacing={1}>
              {fsdir.map((file) => (
                <Box
                  key={file.path}
                  sx={{ bgcolor: 'action.hover', borderRadius: 1, px: 1.5, py: 1.5 }}
                >
                  <ButtonBase
                    onClick={() => {
                      if (file.isdir) {
                        Send({
                          command: 'getfsdirinfo',
                          data1: infohash,
                          data2: file.path
                        });
                      } else {
                        openFile(file.path);
                      }
                    }}
                    sx={{
                      width: '100%',
                      borderRadius: 1,
                      px: 0.5,
                      py: 0.25,
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      '&:hover': { bgcolor: 'action.selected' }
                    }}
                  >
                    <Typography variant="body2" sx={{ fontWeight: 500, wordBreak: 'break-all' }}>
                      {file.name}
                    </Typography>
                  </ButtonBase>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap'
                    }}
                  >
                    <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                      {file.isdir ? 'Directory' : fileSize(file.size)}
                    </Typography>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      {file.isdir ? (
                        <>
                          <Tooltip title="Download as zip">
                            <IconButton
                              component="a"
                              href={apiFileUrl('torrent', infohash, file.path ?? '', { dl: 'zip' })}
                              target="_blank"
                              rel="noopener noreferrer"
                              download
                              size="small"
                              aria-label={`Download ${file.name} as zip`}
                            >
                              <FolderZipRoundedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Download as tar">
                            <IconButton
                              component="a"
                              href={apiFileUrl('torrent', infohash, file.path ?? '', { dl: 'tar' })}
                              target="_blank"
                              rel="noopener noreferrer"
                              download
                              size="small"
                              aria-label={`Download ${file.name} as tar`}
                            >
                              <ArchiveRoundedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </>
                      ) : null}
                      {state === 'removed' ? (
                        <Tooltip title="Delete file">
                          <span>
                            <IconButton
                              size="small"
                              color="error"
                              aria-label={`Delete ${file.path}`}
                              disabled={deletingPath !== ''}
                              onClick={() => setDeleteConfirmPath(file.path)}
                            >
                              <DeleteOutlineRoundedIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      ) : null}
                    </Stack>
                  </Stack>
                </Box>
              ))}
            </Stack>
          </Section>

          {showStats ? (
            <Section
              title="Stats"
              icon={<BarChartRoundedIcon color="action" />}
              expanded={statsOpen}
              onExpandedChange={handleStatsChange}
              onRefresh={statsOpen ? refreshStats : undefined}
            >
              <Stack spacing={0.75}>
                {statRows.map(([label, value]) => (
                  <Stack
                    key={label}
                    direction="row"
                    spacing={2}
                    sx={{
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap'
                    }}
                  >
                    <Typography variant="body2" color="text.secondary">
                      {label}
                    </Typography>
                    <Typography variant="body2" sx={{ wordBreak: 'break-all', textAlign: 'right' }}>
                      {value}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            </Section>
          ) : null}

          {admin ? (
            <Section
              title="Users who Own this Torrent"
              icon={<PeopleRoundedIcon color="action" />}
              expanded={usersOpen}
              onExpandedChange={handleUsersChange}
              onRefresh={usersOpen ? refreshUsers : undefined}
            >
              <Stack spacing={1}>
                {users.map((eachuser) => (
                  <Box
                    key={eachuser}
                    sx={{ bgcolor: 'action.hover', borderRadius: 1, px: 1.5, py: 1 }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                    >
                      <Typography
                        variant="body2"
                        sx={{ fontWeight: 500, wordBreak: 'break-all', flexGrow: 1 }}
                      >
                        {eachuser}
                      </Typography>
                      <Tooltip title={`Remove ${eachuser}'s access`}>
                        <span>
                          <IconButton
                            size="small"
                            aria-label={`Remove ${eachuser}'s access`}
                            disabled={abandoning}
                            onClick={() =>
                              setAbandonConfirm({ mode: 'admin', targetUser: eachuser })
                            }
                          >
                            <CloseRoundedIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
                  </Box>
                ))}
              </Stack>
            </Section>
          ) : null}

          <Section
            title="Misc"
            icon={<SettingsRoundedIcon color="action" />}
            expanded={miscOpen}
            onExpandedChange={handleMiscChange}
            onRefresh={miscOpen ? refreshTorrentInfoStat : undefined}
          >
            <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
              {showStats ? (
                <>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ textAlign: 'center', wordBreak: 'break-all' }}
                  >
                    Added at {times.addedat}
                  </Typography>
                  {state === 'active' ? (
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ textAlign: 'center', wordBreak: 'break-all' }}
                    >
                      Started At {times.startedat}
                    </Typography>
                  ) : null}
                  <Button
                    component="label"
                    variant="outlined"
                    startIcon={<AttachFileRoundedIcon />}
                    fullWidth
                    sx={{ maxWidth: 720 }}
                  >
                    Add Trackers (List)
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
                    }}
                  >
                    Download Torrent File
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
                    }}
                  >
                    Allow Data Upload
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
                    }}
                  >
                    Disallow Data Upload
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
                    }}
                  >
                    Allow Data Download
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
                    }}
                  >
                    Disallow Data Download
                  </Button>
                </Stack>
              ) : null}
            </Stack>
          </Section>
        </Box>
      </Page>

      <ConfirmDialog
        open={abandonConfirm !== null}
        title={abandonConfirm?.mode === 'admin' ? 'Remove user access' : 'Abandon torrent'}
        message={
          abandonConfirm?.mode === 'admin' && abandonConfirm.targetUser
            ? `Remove ${abandonConfirm.targetUser}'s access to this torrent?`
            : 'Abandon this torrent? You will lose access to it.'
        }
        confirmLabel={abandonConfirm?.mode === 'admin' ? 'Remove' : 'Abandon'}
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
        title="Delete file"
        message={
          deleteConfirmPath
            ? `Delete "${deleteConfirmPath}" permanently? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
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
