import { useEffect } from 'react';
import WifiOffRoundedIcon from '@mui/icons-material/WifiOffRounded';
import { Box, Button, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from '../i18n';
import { Connect, SignOut } from '../partials/core';

export default function Disconnect() {
  const { t } = useTranslation();

  useEffect(() => {
    document.title = t('exatorrent - Disconnected');
    return () => {
      document.title = 'exatorrent';
    };
  }, [t]);

  return (
    <Box
      sx={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2,
        bgcolor: 'background.default'
      }}
    >
      <Paper variant="outlined" sx={{ width: '100%', maxWidth: 440, p: 4 }}>
        <Stack spacing={3} sx={{ alignItems: 'center' }}>
          <WifiOffRoundedIcon color="error" sx={{ fontSize: 56 }} />
          <Stack spacing={0.5} sx={{ alignItems: 'center' }}>
            <Typography variant="h5" component="h1">
              {t('Disconnected')}
            </Typography>
            <Typography color="text.secondary" sx={{ textAlign: 'center' }}>
              {t('The connection to the exatorrent server was lost.')}
            </Typography>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ width: '100%' }}>
            <Button
              variant="contained"
              color="success"
              fullWidth
              onClick={() => Connect()}
              sx={{ flex: 1 }}
            >
              {t('Reconnect')}
            </Button>
            <Button
              variant="outlined"
              color="error"
              fullWidth
              onClick={() => void SignOut()}
              sx={{ flex: 1 }}
            >
              {t('Sign out')}
            </Button>
          </Stack>
        </Stack>
      </Paper>
    </Box>
  );
}
