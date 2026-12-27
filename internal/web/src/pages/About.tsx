import { useEffect } from 'react';
import GitHubIcon from '@mui/icons-material/GitHub';
import { Button, Card, CardContent, Stack, Typography } from '@mui/material';
import Page from '../components/Page';
import { useTranslation } from '../i18n';
import { Send, versionchecked, versionstr } from '../partials/core';
import { useStore } from '../useStore';

const SOURCE_URL = 'https://github.com/tigefa4u/exatorrent2';

export default function About() {
  const { t } = useTranslation();
  const versionChecked = useStore(versionchecked);
  const version = useStore(versionstr);

  useEffect(() => {
    if (!versionChecked) {
      Send({ command: 'version' });
    }
  }, [versionChecked]);

  return (
    <Page title={t('About exatorrent')}>
      <Card variant="outlined" sx={{ maxWidth: 720, width: '100%', mx: 'auto' }}>
        <CardContent>
          <Stack spacing={2.5} sx={{ alignItems: 'center', textAlign: 'center', py: 2 }}>
            <Typography variant="h6" component="p" color="primary">
              {t('exatorrent is torrent client')}
            </Typography>
            <Stack spacing={0.5} sx={{ alignItems: 'center' }}>
              <Typography variant="body1" sx={{ fontFamily: 'monospace' }}>
                {t('License: GPLv3')}
              </Typography>
              <Typography variant="body1" sx={{ fontFamily: 'monospace' }}>
                {t('Version: {{version}}', { version })}
              </Typography>
            </Stack>
            <Button
              variant="contained"
              startIcon={<GitHubIcon />}
              component="a"
              href={SOURCE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('Source')}
            </Button>
          </Stack>
        </CardContent>
      </Card>
    </Page>
  );
}
