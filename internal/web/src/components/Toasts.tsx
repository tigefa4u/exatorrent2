import { Alert, Snackbar, Stack } from '@mui/material';
import { translateServerMessage, useTranslation } from '../i18n';
import { dismissToast, toasts } from '../partials/core';
import { useStore } from '../useStore';

export default function Toasts() {
  const { language } = useTranslation();
  const list = useStore(toasts);

  return (
    <Snackbar
      open={list.length > 0}
      autoHideDuration={null}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      onClose={(_event, reason) => {
        if (reason === 'clickaway') {
          return;
        }
        if (list[0]) {
          dismissToast(list[0].id);
        }
      }}
      sx={{
        '& .MuiSnackbarContent-root': {
          minWidth: 0,
          width: '100%',
          p: 0,
          bgcolor: 'transparent',
          boxShadow: 'none'
        }
      }}
    >
      <Stack spacing={1} sx={{ width: { xs: 'calc(100vw - 32px)', sm: 480 }, maxWidth: '100%' }}>
        {list.map((toast) => (
          <Alert
            key={toast.id}
            severity={toast.state === 'error' ? 'error' : 'success'}
            variant="filled"
            onClose={() => dismissToast(toast.id)}
            sx={{ width: '100%', boxShadow: 6 }}
          >
            {translateServerMessage(toast.message, language)}
          </Alert>
        ))}
      </Stack>
    </Snackbar>
  );
}
