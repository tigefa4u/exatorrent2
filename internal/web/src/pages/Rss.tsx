import { useCallback, useEffect, useState } from 'react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import CalendarMonthRoundedIcon from '@mui/icons-material/CalendarMonthRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import RssFeedRoundedIcon from '@mui/icons-material/RssFeedRounded';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  Skeleton,
  Stack,
  TextField,
  Typography
} from '@mui/material';
import Page from '../components/Page';
import { formatDate, formatNumber, translateServerMessage, useTranslation } from '../i18n';
import { dontstart, pushToast, RequestAndWait } from '../partials/core';
import { useStore } from '../useStore';

interface RssItem {
  title: string;
  pageUrl: string;
  torrentUrl: string;
  magnetUrl: string;
  infoHash: string;
  category: string;
  size: string;
  publishedAt: string;
  seeders: number;
  leechers: number;
  downloads: number;
  trusted: boolean;
  remake: boolean;
}

interface RssFeed {
  user: string;
  source: string;
  feedTitle: string;
  fetchedAt: string;
  stale: boolean;
  items: RssItem[];
}

const RSS_USER_STORAGE_KEY = 'exa-rss-user';
const DEFAULT_RSS_USER = 'Judas';

function storedRssUser(): string {
  if (typeof window === 'undefined') {
    return DEFAULT_RSS_USER;
  }
  try {
    return localStorage.getItem(RSS_USER_STORAGE_KEY)?.trim() || DEFAULT_RSS_USER;
  } catch {
    return DEFAULT_RSS_USER;
  }
}

function itemKey(item: RssItem): string {
  return item.infoHash || item.torrentUrl || item.title;
}

export default function Rss() {
  const { t } = useTranslation();
  const dontStart = useStore(dontstart);
  const [user, setUser] = useState(storedRssUser);
  const [userDraft, setUserDraft] = useState(user);
  const [feed, setFeed] = useState<RssFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const loadFeed = useCallback(
    async (force = false) => {
      setRefreshing(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (user) {
          params.set('user', user);
        }
        if (force) {
          params.set('refresh', '1');
        }
        const query = params.toString();
        const res = await fetch(`/api/rss${query ? `?${query}` : ''}`, {
          credentials: 'same-origin',
          cache: 'no-store'
        });
        if (!res.ok) {
          throw new Error(String(res.status));
        }
        const data = (await res.json()) as RssFeed;
        setFeed(data);
        setAdded({});
      } catch (err) {
        setError(t('Could not load the RSS feed.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t, user]
  );

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const applyUser = () => {
    const next = userDraft.trim();
    if (!next) {
      return;
    }
    try {
      localStorage.setItem(RSS_USER_STORAGE_KEY, next);
    } catch (err) {
      console.warn('Could not save the RSS user preference', err);
    }
    if (next === user) {
      void loadFeed(false);
      return;
    }
    setFeed(null);
    setError('');
    setAdded({});
    setLoading(true);
    setUser(next);
  };

  const addTorrent = async (item: RssItem) => {
    const key = itemKey(item);
    const source = item.magnetUrl || item.torrentUrl;
    if (!source || adding[key] || added[key]) {
      return;
    }
    const command = item.magnetUrl ? 'addmagnet' : 'addtorrenturl';
    const successMessage = command === 'addmagnet' ? 'torrent spec added' : 'torrent added from URL';
    setAdding((current) => ({ ...current, [key]: true }));
    try {
      const resp = await RequestAndWait(
        {
          command,
          data1: source,
          data2: dontStart === 'true' ? 'true' : 'false'
        },
        (msg) =>
          msg.type === 'resp' &&
          (msg.state === 'error' || (msg.state === 'success' && msg.message === successMessage)),
        40000
      );
      if (resp.state === 'success') {
        setAdded((current) => ({ ...current, [key]: true }));
        pushToast('success', translateServerMessage(resp.message));
      } else {
        pushToast('error', translateServerMessage(resp.message) || t('Could not fetch the torrent URL.'));
      }
    } catch (err) {
      pushToast('error', t('Could not fetch the torrent URL.'));
    } finally {
      setAdding((current) => ({ ...current, [key]: false }));
    }
  };

  return (
    <Page
      title={t('RSS Feed')}
      description={t('Latest torrents from {{user}} on nyaa.si.', { user: feed?.user || user })}
      actions={
        <Button
          variant="outlined"
          startIcon={refreshing ? <CircularProgress size={16} color="inherit" /> : <RefreshRoundedIcon />}
          onClick={() => void loadFeed(true)}
          disabled={refreshing}>
          {t('Refresh')}
        </Button>
      }>
      <Card variant="outlined">
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{
            p: 2,
            alignItems: { xs: 'flex-start', sm: 'center' },
            justifyContent: 'space-between'
          }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
            <Box
              sx={{
                width: 44,
                height: 44,
                borderRadius: 2,
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
              <RssFeedRoundedIcon />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                {feed?.feedTitle || t('RSS Feed')}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                {feed?.source || `https://nyaa.si/?page=rss&u=${encodeURIComponent(user)}`}
              </Typography>
            </Box>
          </Stack>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            <Chip color="primary" variant="outlined" label={t('{{count}} items', { count: feed?.items.length ?? 0 })} />
            {feed?.fetchedAt ? (
              <Typography variant="caption" color="text.secondary">
                {t('Updated {{time}}', { time: formatDate(feed.fetchedAt) })}
              </Typography>
            ) : null}
          </Stack>
        </Stack>
        <Divider />
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ p: 2, alignItems: { xs: 'stretch', sm: 'flex-start' } }}>
          <TextField
            label={t('Nyaa user')}
            value={userDraft}
            onChange={(event) => setUserDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                applyUser();
              }
            }}
            helperText={t('Follow any nyaa.si uploader. The feed is saved per uploader.')}
            size="small"
            autoComplete="off"
            sx={{ maxWidth: { sm: 280 }, width: '100%' }}
          />
          <Button
            variant="outlined"
            onClick={applyUser}
            disabled={!userDraft.trim() || userDraft.trim() === user}
            sx={{ alignSelf: { xs: 'stretch', sm: 'flex-start' }, mt: { sm: 0 } }}>
            {t('Update')}
          </Button>
        </Stack>
      </Card>

      {feed?.stale ? (
        <Alert severity="warning">
          {t('Showing the saved RSS feed because nyaa.si could not be reached.')}
        </Alert>
      ) : null}

      {loading ? (
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 360px), 1fr))'
          }}>
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} variant="rounded" height={230} />
          ))}
        </Box>
      ) : error ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => void loadFeed(true)}>
              {t('Retry')}
            </Button>
          }>
          {error}
        </Alert>
      ) : !feed || feed.items.length === 0 ? (
        <Alert severity="info">{t('No torrents')}</Alert>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 360px), 1fr))'
          }}>
          {feed.items.map((item) => {
            const key = itemKey(item);
            const isAdding = Boolean(adding[key]);
            const isAdded = Boolean(added[key]);
            return (
              <Card
                key={key}
                variant="outlined"
                sx={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  transition: 'transform 180ms ease, border-color 180ms ease',
                  '&:hover': {
                    transform: 'translateY(-2px)',
                    borderColor: 'primary.main'
                  },
                  '@media (prefers-reduced-motion: reduce)': {
                    transition: 'none',
                    '&:hover': {
                      transform: 'none'
                    }
                  }
                }}>
                <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                  <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                    {item.category ? <Chip label={item.category} color="primary" variant="outlined" /> : null}
                    {item.size ? <Chip label={item.size} /> : null}
                    {item.trusted ? <Chip label={t('Trusted')} color="success" variant="outlined" /> : null}
                    {item.remake ? <Chip label={t('Remake')} color="warning" variant="outlined" /> : null}
                  </Stack>
                  <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, lineHeight: 1.35 }}>
                    {item.title}
                  </Typography>
                  <Stack
                    direction="row"
                    spacing={2}
                    sx={{ flexWrap: 'wrap', rowGap: 0.5, color: 'text.secondary' }}>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                      <ArrowUpwardRoundedIcon sx={{ fontSize: 15 }} />
                      <Typography variant="caption">
                        {formatNumber(item.seeders)} {t('Seeders')}
                      </Typography>
                    </Stack>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                      <ArrowDownwardRoundedIcon sx={{ fontSize: 15 }} />
                      <Typography variant="caption">
                        {formatNumber(item.leechers)} {t('Leechers')}
                      </Typography>
                    </Stack>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                      <DownloadRoundedIcon sx={{ fontSize: 15 }} />
                      <Typography variant="caption">
                        {formatNumber(item.downloads)} {t('Downloads')}
                      </Typography>
                    </Stack>
                  </Stack>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.secondary', mt: 'auto' }}>
                    <CalendarMonthRoundedIcon sx={{ fontSize: 15 }} />
                    <Typography variant="caption">{formatDate(item.publishedAt)}</Typography>
                  </Stack>
                </CardContent>
                <Divider />
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ p: 1.5, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 1 }}>
                  <Button
                    component="a"
                    href={item.pageUrl || undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    size="small"
                    disabled={!item.pageUrl}
                    startIcon={<OpenInNewRoundedIcon />}>
                    {t('Open on nyaa.si')}
                  </Button>
                  <Button
                    variant="contained"
                    size="small"
                    disabled={(!item.magnetUrl && !item.torrentUrl) || isAdding || isAdded}
                    startIcon={
                      isAdded ? (
                        <CheckRoundedIcon />
                      ) : isAdding ? (
                        <CircularProgress size={16} color="inherit" />
                      ) : (
                        <AddRoundedIcon />
                      )
                    }
                    onClick={() => void addTorrent(item)}>
                    {isAdded ? t('Added') : t('Add')}
                  </Button>
                </Stack>
              </Card>
            );
          })}
        </Box>
      )}
    </Page>
  );
}
