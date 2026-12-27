import NotificationsNoneRoundedIcon from '@mui/icons-material/NotificationsNoneRounded';
import {
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Stack,
  Typography
} from '@mui/material';
import Page from '../components/Page';
import { translateServerMessage, useTranslation } from '../i18n';
import { resplist } from '../partials/core';
import type { RespObject } from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';

function NotificationContent({ resp }: { resp: RespObject }) {
  const { t, language } = useTranslation();
  return (
    <CardContent>
      <Typography variant="body1" sx={{ fontWeight: 700, wordBreak: 'break-all' }}>
        {translateServerMessage(resp.message, language)}
      </Typography>
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ mt: 0.5, wordBreak: 'break-all' }}
      >
        {t(resp.type)} {t(resp.state)}
        {resp.infohash ? ` ( ${resp.infohash} )` : ''}
      </Typography>
    </CardContent>
  );
}

export default function Notifications() {
  const { t } = useTranslation();
  const list = useStore(resplist);
  const hasEntries = list?.has === true && Array.isArray(list.data) && list.data.length > 0;

  return (
    <Page title={t('Notifications')}>
      {hasEntries ? (
        <Stack spacing={2}>
          <Button
            variant="outlined"
            fullWidth
            onClick={() => resplist.set({ has: false, data: [] })}
          >
            {t('Clear All')}
          </Button>
          <Stack spacing={1.5}>
            {list.data.map((resp, index) => {
              const infohash =
                typeof resp.infohash === 'string' && resp.infohash.length > 0
                  ? resp.infohash
                  : '';
              return (
                <Card key={`${index}-${resp.type}-${resp.message}`} variant="outlined">
                  {infohash ? (
                    <CardActionArea onClick={() => slocation.goto(`/torrent/${infohash}`)}>
                      <NotificationContent resp={resp} />
                    </CardActionArea>
                  ) : (
                    <NotificationContent resp={resp} />
                  )}
                </Card>
              );
            })}
          </Stack>
        </Stack>
      ) : (
        <Box
          sx={{
            py: 6,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 1.5,
            color: 'text.secondary'
          }}
        >
          <NotificationsNoneRoundedIcon sx={{ fontSize: 56 }} />
          <Typography variant="h6" component="p" color="inherit">
            {t('No Notifications')}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
            {t('Server responses and notifications will appear here.')}
          </Typography>
        </Box>
      )}
    </Page>
  );
}
