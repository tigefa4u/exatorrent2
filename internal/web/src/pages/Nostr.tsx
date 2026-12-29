import { useState } from 'react';
import type { FormEvent } from 'react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CalendarMonthRoundedIcon from '@mui/icons-material/CalendarMonthRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import PublicRoundedIcon from '@mui/icons-material/PublicRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Divider, Skeleton, Stack, TextField, Typography } from '@mui/material';
import Page from '../components/Page';
import { formatDate, translateServerMessage, useTranslation } from '../i18n';
import { dontstart, fileSize, pushToast, RequestAndWait } from '../partials/core';
import { useStore } from '../useStore';

interface NostrTorrentFile {
  name: string;
  size?: number;
}

interface NostrTorrent {
  eventId: string;
  pubkey: string;
  title: string;
  description: string;
  infoHash: string;
  magnetUrl: string;
  files?: NostrTorrentFile[];
  trackers?: string[];
  categories?: string[];
  tags?: string[];
  createdAt: number;
}

interface NostrTorrentSearchResponse {
  query: string;
  results: NostrTorrent[];
}

function shortPubkey(pubkey: string): string {
  if (pubkey.length <= 16) {
    return pubkey;
  }
  return `${pubkey.slice(0, 8)}…${pubkey.slice(-8)}`;
}

export default function Nostr() {
  const { t } = useTranslation();
  const dontStart = useStore(dontstart);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NostrTorrent[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const runSearch = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const trimmed = query.trim();
    if (searching) {
      return;
    }
    setSearching(true);
    setSearchError('');
    setResults(null);
    setAdded({});
    try {
      const params = new URLSearchParams();
      if (trimmed) {
        params.set('q', trimmed);
      }
      const queryString = params.toString();
      const res = await fetch(`/api/nostr/torrents${queryString ? `?${queryString}` : ''}`, {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      const data = (await res.json()) as NostrTorrentSearchResponse;
      setResults(data.results ?? []);
    } catch (err) {
      setSearchError(t('Nostr torrent search failed.'));
    } finally {
      setSearching(false);
    }
  };

  const addTorrent = async (item: NostrTorrent) => {
    const key = item.eventId || item.infoHash;
    if (!item.magnetUrl || adding[key] || added[key]) {
      return;
    }
    const dontStartValue = dontStart === 'true' ? 'true' : 'false';
    setAdding((current) => ({ ...current, [key]: true }));
    try {
      const resp = await RequestAndWait({ command: 'addmagnet', data1: item.magnetUrl, data2: dontStartValue }, (msg) => msg.type === 'resp' && (msg.state === 'error' || (msg.state === 'success' && msg.message === 'torrent spec added')), 40000);
      if (resp.state === 'success') {
        setAdded((current) => ({ ...current, [key]: true }));
        pushToast('success', translateServerMessage(resp.message));
      } else {
        pushToast('error', translateServerMessage(resp.message) || t('Could not add torrent.'));
      }
    } catch (err) {
      pushToast(
        'error',
        t('Could not add torrent: {{error}}', {
          error: err instanceof Error ? err.message : t('connection error')
        })
      );
    } finally {
      setAdding((current) => ({ ...current, [key]: false }));
    }
  };

  return (
    <Page title={t('Nostr Torrents')} description={t('Search torrents published as NIP-35 events on Nostr relays.')}>
      <Card variant="outlined">
        <Stack component="form" onSubmit={(event) => void runSearch(event)} direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField label={t('Search Nostr torrents')} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('Release title, category, or tag')} size="small" fullWidth />
          <Button type="submit" variant="contained" disabled={searching} startIcon={searching ? <CircularProgress size={16} color="inherit" /> : <SearchRoundedIcon />} sx={{ flexShrink: 0 }}>
            {searching ? t('Searching…') : t('Search')}
          </Button>
        </Stack>
      </Card>

      {searchError ? <Alert severity="error">{searchError}</Alert> : null}

      {searching ? (
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 380px), 1fr))'
          }}>
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} variant="rounded" height={250} />
          ))}
        </Box>
      ) : results === null ? (
        <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
          <PublicRoundedIcon sx={{ fontSize: 48, mb: 1 }} />
          <Typography variant="h6" component="p" color="inherit">
            {t('Search Nostr torrents')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('Enter a title above or search with an empty query for recent torrents.')}
          </Typography>
        </Box>
      ) : results.length === 0 ? (
        <Alert severity="info">{t('No results.')}</Alert>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 380px), 1fr))'
          }}>
          {results.map((item) => {
            const key = item.eventId || item.infoHash;
            const isAdding = Boolean(adding[key]);
            const isAdded = Boolean(added[key]);
            const visibleFiles = item.files?.slice(0, 4) ?? [];
            const extraFiles = (item.files?.length ?? 0) - visibleFiles.length;
            const labels = [...(item.categories ?? []), ...(item.tags ?? [])].filter(Boolean).slice(0, 8);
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
                    {labels.map((label, index) => (
                      <Chip key={`${label}-${index}`} label={label} size="small" />
                    ))}
                  </Stack>
                  <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, lineHeight: 1.35 }}>
                    {item.title}
                  </Typography>
                  {item.description ? (
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{
                        whiteSpace: 'pre-wrap',
                        overflow: 'hidden',
                        display: '-webkit-box',
                        WebkitLineClamp: 4,
                        WebkitBoxOrient: 'vertical'
                      }}>
                      {item.description}
                    </Typography>
                  ) : null}
                  {visibleFiles.length > 0 ? (
                    <Stack spacing={0.25}>
                      {visibleFiles.map((file) => (
                        <Typography key={file.name} variant="caption" color="text.secondary" noWrap>
                          {file.name}
                          {file.size ? ` · ${fileSize(file.size)}` : ''}
                        </Typography>
                      ))}
                      {extraFiles > 0 ? (
                        <Typography variant="caption" color="text.secondary">
                          {t('{{count}} more files', { count: extraFiles })}
                        </Typography>
                      ) : null}
                    </Stack>
                  ) : null}
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.secondary', mt: 'auto', flexWrap: 'wrap' }}>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                      <CalendarMonthRoundedIcon sx={{ fontSize: 15 }} />
                      <Typography variant="caption">{formatDate(item.createdAt * 1000)}</Typography>
                    </Stack>
                    <Typography variant="caption">·</Typography>
                    <Typography variant="caption" title={item.pubkey}>
                      {shortPubkey(item.pubkey)}
                    </Typography>
                  </Stack>
                </CardContent>
                <Divider />
                <Stack direction="row" spacing={1} sx={{ p: 1.5, alignItems: 'center', justifyContent: 'space-between' }}>
                  <Typography variant="caption" color="text.secondary" noWrap title={item.infoHash}>
                    {item.infoHash.slice(0, 12)}…
                  </Typography>
                  <Button variant="contained" size="small" disabled={isAdding || isAdded} startIcon={isAdded ? <CheckRoundedIcon /> : isAdding ? <CircularProgress size={16} color="inherit" /> : <AddRoundedIcon />} onClick={() => void addTorrent(item)}>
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
