import { useEffect } from 'react';
import { Card, ListItemButton, Stack, Typography } from '@mui/material';
import Page from '../components/Page';
import { useTranslation } from '../i18n';
import { adminmode, isAdmin, Send, torrentsforuser } from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';

export default function User() {
  const { t } = useTranslation();
  const location = useStore(slocation);
  const admin = useStore(isAdmin);
  const torrents = useStore(torrentsforuser);

  const segment = location.pathname.split('/').filter(Boolean).pop() ?? '';
  let username = segment;
  try {
    username = decodeURIComponent(segment);
  } catch {
    username = segment;
  }

  useEffect(() => {
    if (!admin) {
      slocation.goto('/');
    }
    torrentsforuser.set([]);
    adminmode.set(true);
    Send({ command: 'listtorrentsforuser', data1: username, aop: 1 });
  }, [admin, username]);

  return (
    <Page
      title={t('User: {{username}}', { username })}
      description={t('Torrents owned by this user.')}
    >
      {Array.isArray(torrents) && torrents.length > 0 ? (
        <Stack spacing={1.5}>
          {torrents.map((trnt) => (
            <Card key={trnt} variant="outlined">
              <ListItemButton
                onClick={() => {
                  if (typeof trnt === 'string' && trnt.length > 0) {
                    slocation.goto(`/torrent/${trnt}`);
                  }
                }}
                sx={{ px: 2, py: 1.75 }}
              >
                <Typography variant="body1" sx={{ fontWeight: 700, wordBreak: 'break-all' }}>
                  {trnt}
                </Typography>
              </ListItemButton>
            </Card>
          ))}
        </Stack>
      ) : (
        <Typography variant="h5" color="error" sx={{ textAlign: 'center', py: 4 }}>
          {t('User owns no Torrents')}
        </Typography>
      )}
    </Page>
  );
}
