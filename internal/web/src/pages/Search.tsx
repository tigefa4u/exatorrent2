import { useCallback, useEffect, useState } from 'react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import CalendarMonthRoundedIcon from '@mui/icons-material/CalendarMonthRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import SettingsRoundedIcon from '@mui/icons-material/SettingsRounded';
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
import { dontstart, fileSize, isAdmin, pushToast, RequestAndWait } from '../partials/core';
import { useStore } from '../useStore';

interface JackettConfigState {
  configured: boolean;
  url: string;
  hasApiKey: boolean;
}

interface JackettResult {
  title: string;
  detailsUrl: string;
  downloadUrl: string;
  magnetUrl: string;
  infoHash: string;
  indexer: string;
  category: string;
  size: number;
  seeders: number;
  peers: number;
  publishDate: string;
}

interface JackettSearchResponse {
  query: string;
  results: JackettResult[];
}

function resultKey(item: JackettResult): string {
  return item.infoHash || item.magnetUrl || item.downloadUrl || item.title;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Could not read torrent file'));
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read torrent file'));
    reader.readAsDataURL(blob);
  });
}

export default function Search() {
  const { t } = useTranslation();
  const admin = useStore(isAdmin);
  const dontStart = useStore(dontstart);

  const [config, setConfig] = useState<JackettConfigState | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState('');
  const [showConfig, setShowConfig] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<JackettResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [adding, setAdding] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigError('');
    try {
      const res = await fetch('/api/jackett/config', {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      const data = (await res.json()) as JackettConfigState;
      setConfig(data);
      setUrlDraft(data.url || '');
    } catch (err) {
      setConfigError(t('Could not load Jackett settings.'));
    } finally {
      setConfigLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const saveConfig = async () => {
    setSavingConfig(true);
    setConfigError('');
    try {
      const res = await fetch('/api/jackett/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlDraft, apiKey: keyDraft, clear: false })
      });
      if (!res.ok) {
        const message = (await res.text()).trim();
        setConfigError(message || t('Could not save Jackett settings.'));
        return;
      }
      const data = (await res.json()) as JackettConfigState;
      setConfig(data);
      setKeyDraft('');
      setShowConfig(false);
      pushToast('success', t('Jackett settings saved'));
    } catch (err) {
      setConfigError(t('Could not save Jackett settings.'));
    } finally {
      setSavingConfig(false);
    }
  };

  const clearConfig = async () => {
    setSavingConfig(true);
    setConfigError('');
    try {
      const res = await fetch('/api/jackett/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear: true })
      });
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      setConfig({ configured: false, url: '', hasApiKey: false });
      setUrlDraft('');
      setKeyDraft('');
      setResults(null);
      setShowConfig(false);
      pushToast('success', t('Jackett settings cleared'));
    } catch (err) {
      setConfigError(t('Could not save Jackett settings.'));
    } finally {
      setSavingConfig(false);
    }
  };

  const runSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed || searching) {
      return;
    }
    setSearching(true);
    setSearchError('');
    setResults(null);
    setAdded({});
    try {
      const res = await fetch(`/api/jackett/search?q=${encodeURIComponent(trimmed)}`, {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) {
        throw new Error(String(res.status));
      }
      const data = (await res.json()) as JackettSearchResponse;
      const sorted = [...(data.results ?? [])].sort((a, b) => {
        if (b.seeders !== a.seeders) {
          return b.seeders - a.seeders;
        }
        return new Date(b.publishDate || 0).getTime() - new Date(a.publishDate || 0).getTime();
      });
      setResults(sorted);
    } catch (err) {
      setSearchError(t('Search failed. Check your Jackett connection.'));
    } finally {
      setSearching(false);
    }
  };

  const addResult = async (item: JackettResult) => {
    const key = resultKey(item);
    if ((!item.magnetUrl && !item.downloadUrl) || adding[key] || added[key]) {
      return;
    }
    const dontStartValue = dontStart === 'true' ? 'true' : 'false';
    setAdding((current) => ({ ...current, [key]: true }));
    try {
      let resp;
      if (item.magnetUrl) {
        resp = await RequestAndWait(
          { command: 'addmagnet', data1: item.magnetUrl, data2: dontStartValue },
          (msg) =>
            msg.type === 'resp' &&
            (msg.state === 'error' || (msg.state === 'success' && msg.message === 'torrent spec added')),
          40000
        );
      } else {
        const res = await fetch(item.downloadUrl, { credentials: 'same-origin', cache: 'no-store' });
        if (!res.ok) {
          throw new Error(t('Could not fetch the torrent URL.'));
        }
        const encoded = await blobToBase64(await res.blob());
        resp = await RequestAndWait(
          { command: 'addtorrent', data1: encoded, data2: dontStartValue },
          (msg) =>
            msg.type === 'resp' &&
            (msg.state === 'error' || (msg.state === 'success' && msg.message === 'torrent spec added')),
          40000
        );
      }
      if (resp.state === 'success') {
        setAdded((current) => ({ ...current, [key]: true }));
        pushToast('success', translateServerMessage(resp.message));
      } else {
        pushToast('error', translateServerMessage(resp.message) || t('Could not fetch the torrent URL.'));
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

  const showConfigForm = admin && (showConfig || !config?.configured);

  return (
    <Page
      title={t('Search')}
      description={t('Search torrents through your Jackett indexers.')}
      actions={
        admin ? (
          <Button
            variant="outlined"
            startIcon={<SettingsRoundedIcon />}
            onClick={() => setShowConfig((value) => !value)}>
            {t('Jackett Settings')}
          </Button>
        ) : null
      }>
      {configError ? <Alert severity="error">{configError}</Alert> : null}

      {configLoading ? (
        <Skeleton variant="rounded" height={140} />
      ) : (
        <>
          {!config?.configured && !admin ? (
            <Alert severity="info">
              {t('Jackett search is not configured. Ask an administrator to set it.')}
            </Alert>
          ) : null}

          {showConfigForm ? (
            <Card variant="outlined">
              <CardContent>
                <Stack spacing={2}>
                  <Box>
                    <Typography variant="h6" component="h2" sx={{ fontWeight: 600 }}>
                      {t('Jackett Settings')}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {t('Optional. Set your Jackett server URL and API key to enable search.')}
                    </Typography>
                  </Box>
                  <TextField
                    label={t('Jackett URL')}
                    value={urlDraft}
                    onChange={(event) => setUrlDraft(event.target.value)}
                    placeholder="http://localhost:9117"
                    autoComplete="off"
                    size="small"
                    fullWidth
                  />
                  <TextField
                    label={t('API key')}
                    type="password"
                    value={keyDraft}
                    onChange={(event) => setKeyDraft(event.target.value)}
                    placeholder={config?.hasApiKey ? t('Leave blank to keep the saved key') : ''}
                    autoComplete="off"
                    size="small"
                    fullWidth
                  />
                  <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    {config?.configured ? (
                      <Button onClick={() => setShowConfig(false)}>{t('Cancel')}</Button>
                    ) : null}
                    {config?.configured ? (
                      <Button
                        color="error"
                        variant="outlined"
                        onClick={() => void clearConfig()}
                        disabled={savingConfig}>
                        {t('Remove')}
                      </Button>
                    ) : null}
                    <Button
                      variant="contained"
                      onClick={() => void saveConfig()}
                      disabled={savingConfig || !urlDraft.trim() || (!keyDraft.trim() && !config?.hasApiKey)}>
                      {t('Save')}
                    </Button>
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          ) : null}

          {config?.configured ? (
            <>
              <Card variant="outlined">
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ p: 2 }}>
                  <TextField
                    label={t('Search torrents')}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void runSearch();
                      }
                    }}
                    size="small"
                    fullWidth
                  />
                  <Button
                    variant="contained"
                    startIcon={
                      searching ? <CircularProgress size={16} color="inherit" /> : <SearchRoundedIcon />
                    }
                    onClick={() => void runSearch()}
                    aria-busy={searching}
                    sx={{ flexShrink: 0 }}>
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
                    <Skeleton key={index} variant="rounded" height={210} />
                  ))}
                </Box>
              ) : results === null ? (
                <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                  <SearchRoundedIcon sx={{ fontSize: 48, mb: 1 }} />
                  <Typography variant="h6" component="p" color="inherit">
                    {t('Search your Jackett indexers')}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {t('Enter a title above and press Search.')}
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
                    const key = resultKey(item);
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
                            {item.indexer ? <Chip label={item.indexer} color="primary" variant="outlined" /> : null}
                            {item.category ? <Chip label={item.category} /> : null}
                            {item.size > 0 ? <Chip label={fileSize(item.size)} /> : null}
                          </Stack>
                          <Typography
                            variant="subtitle1"
                            component="h2"
                            sx={{ fontWeight: 600, lineHeight: 1.35 }}>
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
                                {formatNumber(item.peers)} {t('Peers')}
                              </Typography>
                            </Stack>
                          </Stack>
                          {item.publishDate ? (
                            <Stack
                              direction="row"
                              spacing={0.75}
                              sx={{ alignItems: 'center', color: 'text.secondary', mt: 'auto' }}>
                              <CalendarMonthRoundedIcon sx={{ fontSize: 15 }} />
                              <Typography variant="caption">{formatDate(item.publishDate)}</Typography>
                            </Stack>
                          ) : null}
                        </CardContent>
                        <Divider />
                        <Stack
                          direction="row"
                          spacing={1}
                          sx={{
                            p: 1.5,
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            rowGap: 1
                          }}>
                          <Button
                            component="a"
                            href={item.detailsUrl || undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            size="small"
                            disabled={!item.detailsUrl}
                            startIcon={<OpenInNewRoundedIcon />}>
                            {t('Open details')}
                          </Button>
                          <Button
                            variant="contained"
                            size="small"
                            disabled={(!item.magnetUrl && !item.downloadUrl) || isAdding || isAdded}
                            startIcon={
                              isAdded ? (
                                <CheckRoundedIcon />
                              ) : isAdding ? (
                                <CircularProgress size={16} color="inherit" />
                              ) : (
                                <AddRoundedIcon />
                              )
                            }
                            onClick={() => void addResult(item)}>
                            {isAdded ? t('Added') : t('Add')}
                          </Button>
                        </Stack>
                      </Card>
                    );
                  })}
                </Box>
              )}
            </>
          ) : null}
        </>
      )}
    </Page>
  );
}
