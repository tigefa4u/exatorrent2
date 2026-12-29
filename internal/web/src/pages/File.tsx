import { useEffect, useRef, useState } from 'react';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import {
  Alert,
  Box,
  Button,
  Container,
  IconButton,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import {
  apiFileUrl,
  Connect,
  downloadToken,
  fileSize,
  fileType,
  fileviewinfohash,
  fileviewpath,
  fsfileinfo,
  isDisConnected,
  Send
} from '../partials/core';
import { useTranslation } from '../i18n';
import slocation from '../slocation';
import { useStore } from '../useStore';

export default function File() {
  const { t } = useTranslation();
  const path = useStore(fileviewpath);
  const infohash = useStore(fileviewinfohash);
  const token = useStore(downloadToken);
  const fsFileInfo = useStore(fsfileinfo);
  const disconnected = useStore(isDisConnected);

  const [stream, setStream] = useState(false);
  const wasDisconnectedRef = useRef(false);

  const requestFileInfo = () => {
    downloadToken.set('');
    Send({
      command: 'getfsfileinfo',
      data1: infohash,
      data2: path
    });
    Send({
      command: 'getdownloadtoken',
      data1: infohash,
      data2: path
    });
  };

  useEffect(() => {
    Connect();
    requestFileInfo();
    return () => {
      document.title = 'exatorrent';
    };
    // Request the file info once for the file that was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (disconnected !== wasDisconnectedRef.current) {
      wasDisconnectedRef.current = disconnected;
      if (disconnected === false) {
        requestFileInfo();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disconnected]);

  useEffect(() => {
    document.title = fsFileInfo.name || 'exatorrent';
    return () => {
      document.title = 'exatorrent';
    };
  }, [fsFileInfo.name]);

  const fileUrl = apiFileUrl(stream ? 'stream' : 'torrent', infohash, path);
  const fileUrlWithToken = apiFileUrl(stream ? 'stream' : 'torrent', infohash, path, { token });
  const ft = fileType(path);
  const hasFile = Boolean(path && infohash);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const host = typeof window !== 'undefined' ? window.location.host : '';
  const protocol = typeof window !== 'undefined' ? window.location.protocol : '';

  const fileOriginUrl = `${origin}${fileUrl}`;
  const fileDownloadUrl = `${origin}${fileUrlWithToken}`;
  const vlcUrl = `vlc://${origin}${fileUrlWithToken}`;
  const mpvUrl = `intent://${host}${fileUrlWithToken}#Intent;type=video/any;package=is.xyz.mpv;scheme=${protocol.slice(0, -1)};end;`;

  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 2) {
      window.history.back();
    } else {
      slocation.goto('/');
    }
  };

  return (
    <Container maxWidth="sm" sx={{ py: { xs: 2, md: 3 } }}>
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2 }}
      >
        <Tooltip title={t('Go back')}>
          <IconButton edge="start" aria-label={t('Go back')} onClick={goBack}>
            <ArrowBackRoundedIcon />
          </IconButton>
        </Tooltip>
        <Button
          variant="text"
          onClick={() => slocation.goto('/')}
          sx={{ textTransform: 'none', typography: 'h5', fontWeight: 700, color: 'text.primary' }}
        >
          exatorrent
        </Button>
        <Box sx={{ width: 40 }} aria-hidden />
      </Stack>

      {!hasFile ? (
        <Alert severity="info">
          {t("No file selected. Open a file from a torrent's Browse Files section.")}
        </Alert>
      ) : (
        <Stack spacing={2} sx={{ alignItems: 'stretch' }}>
          {ft === 'video' || ft === 'audio' ? (
            <Box sx={{ display: 'flex', justifyContent: 'center' }}>
              {ft === 'video' ? (
                <Box
                  component="video"
                  controls
                  src={fileUrl}
                  sx={{
                    width: '100%',
                    maxHeight: '70vh',
                    borderRadius: 2,
                    bgcolor: 'common.black'
                  }}
                />
              ) : (
                <Box component="audio" controls src={fileUrl} sx={{ width: '100%' }} />
              )}
            </Box>
          ) : null}

          <Box>
            <Typography
              color="text.secondary"
              sx={{ textAlign: 'center', wordBreak: 'break-all' }}
            >
              {fsFileInfo.name}
            </Typography>
            <Typography color="text.secondary" noWrap sx={{ textAlign: 'center' }}>
              ({fileSize(fsFileInfo.size)})
            </Typography>
          </Box>

          <Paper variant="outlined">
            <Stack
              direction="row"
              spacing={2}
              sx={{ px: 2, py: 1, alignItems: 'center', justifyContent: 'space-between' }}
            >
              <Typography variant="body2" color="text.secondary">
                {t('Use Stream API')}
              </Typography>
              <Switch
                checked={stream}
                onChange={(event) => setStream(event.target.checked)}
                slotProps={{ input: { 'aria-label': t('Use Stream API') } }}
              />
            </Stack>
          </Paper>

          {ft === 'video' || ft === 'audio' ? (
            <>
              <Button
                component="a"
                href={vlcUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="contained"
                color="warning"
                fullWidth
                startIcon={<PlayArrowRoundedIcon />}
              >
                {t('Play in VLC')}
              </Button>
              <Button
                component="a"
                href={mpvUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="contained"
                color="secondary"
                fullWidth
                startIcon={<PlayArrowRoundedIcon />}
                sx={{ display: { xs: 'flex', md: 'none' } }}
              >
                {t('Play in MPV')}
              </Button>
            </>
          ) : null}

          <TextField
            label={t('File URL')}
            value={fileOriginUrl}
            fullWidth
            size="small"
            slotProps={{
              input: {
                readOnly: true,
                sx: {
                  fontFamily: (theme) => theme.typography.mono.fontFamily,
                  fontSize: (theme) => theme.typography.mono.fontSize
                }
              }
            }}
          />

          <Button
            component="a"
            href={fileDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            download
            variant="contained"
            fullWidth
            startIcon={<DownloadRoundedIcon />}
          >
            {t('Download')}
          </Button>
        </Stack>
      )}
    </Container>
  );
}
