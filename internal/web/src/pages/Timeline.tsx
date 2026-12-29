import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import ReplyRoundedIcon from '@mui/icons-material/ReplyRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import { Alert, Avatar, Box, Button, Card, CardContent, CircularProgress, Divider, Stack, TextField, Typography } from '@mui/material';
import Page from '../components/Page';
import { formatDate, useTranslation } from '../i18n';
import { nostrProfile, pushToast, SignNostrEvent } from '../partials/core';
import { useStore } from '../useStore';

interface TimelineEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

function shortPubkey(pubkey: string): string {
  if (pubkey.length <= 16) {
    return pubkey;
  }
  return `${pubkey.slice(0, 8)}…${pubkey.slice(-8)}`;
}

function firstTag(event: TimelineEvent, name: string): string {
  const tag = event.tags.find((item) => item[0] === name);
  return tag?.[1] ?? '';
}

function parentEventId(event: TimelineEvent): string {
  const reply = event.tags.find((tag) => tag[0] === 'e' && tag[3] === 'reply');
  if (reply?.[1]) {
    return reply[1];
  }
  const root = event.tags.find((tag) => tag[0] === 'e' && tag[3] === 'root');
  if (root?.[1]) {
    return root[1];
  }
  return firstTag(event, 'e');
}

function imageUrls(content: string): string[] {
  const matches = content.match(/https?:\/\/[^\s]+?\.(?:png|jpe?g|gif|webp|avif)(?:\?[^\s]*)?/gi);
  return matches ?? [];
}

function base64UrlEncode(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export default function Timeline() {
  const { t } = useTranslation();
  const profile = useStore(nostrProfile);

  const currentPubkey = typeof window !== 'undefined' ? (localStorage.getItem('exausername') ?? '') : '';
  const isNostrUser = /^[0-9a-f]{64}$/i.test(currentPubkey);

  const socketRef = useRef<WebSocket | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notes, setNotes] = useState<Record<string, TimelineEvent>>({});
  const [loading, setLoading] = useState(true);
  const [relayError, setRelayError] = useState(false);
  const [connected, setConnected] = useState(false);

  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replying, setReplying] = useState(false);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    const ws = new WebSocket(`${protocol}${window.location.host}/relay`);
    socketRef.current = ws;
    ws.onopen = () => {
      setConnected(true);
      setRelayError(false);
      ws.send(JSON.stringify(['REQ', 'timeline', { kinds: [1], limit: 200 }]));
    };
    ws.onmessage = (message) => {
      try {
        const data = JSON.parse(message.data);
        if (!Array.isArray(data)) {
          return;
        }
        if (data[0] === 'EVENT' && data[1] === 'timeline' && data[2]?.kind === 1) {
          const event = data[2] as TimelineEvent;
          setNotes((current) => ({ ...current, [event.id]: event }));
          setLoading(false);
        } else if (data[0] === 'EOSE') {
          setLoading(false);
        }
      } catch (err) {
        console.warn('Could not parse relay message', err);
      }
    };
    ws.onerror = () => {
      setRelayError(true);
      setLoading(false);
    };
    ws.onclose = () => {
      setConnected(false);
      setLoading(false);
    };
    return () => {
      ws.close();
      socketRef.current = null;
    };
  }, []);

  const sortedNotes = useMemo(() => Object.values(notes).sort((a, b) => b.created_at - a.created_at), [notes]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, TimelineEvent[]>();
    for (const note of sortedNotes) {
      const parent = parentEventId(note);
      if (parent && notes[parent]) {
        const list = map.get(parent) ?? [];
        list.push(note);
        map.set(parent, list);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.created_at - b.created_at);
    }
    return map;
  }, [notes, sortedNotes]);

  const topLevelNotes = useMemo(
    () =>
      sortedNotes.filter((note) => {
        const parent = parentEventId(note);
        return !parent || !notes[parent];
      }),
    [notes, sortedNotes]
  );

  const publishEvent = (event: TimelineEvent): boolean => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      pushToast('error', t('Relay is not connected.'));
      return false;
    }
    ws.send(JSON.stringify(['EVENT', event]));
    return true;
  };

  const publishNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || posting || !isNostrUser) {
      return;
    }
    setPosting(true);
    try {
      const signed = (await SignNostrEvent({
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        tags: [],
        content
      })) as TimelineEvent;
      if (publishEvent(signed)) {
        setDraft('');
        pushToast('success', t('Note published'));
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? t(err.message) : t('Could not publish note'));
    } finally {
      setPosting(false);
    }
  };

  const publishReply = async (parent: TimelineEvent) => {
    const content = replyDraft.trim();
    if (!content || replying || !isNostrUser) {
      return;
    }
    setReplying(true);
    try {
      const rootTag = parent.tags.find((tag) => tag[0] === 'e' && tag[3] === 'root');
      const tags: string[][] = rootTag?.[1]
        ? [
            ['e', rootTag[1], '', 'root'],
            ['e', parent.id, '', 'reply'],
            ['p', parent.pubkey]
          ]
        : [
            ['e', parent.id, '', 'root'],
            ['p', parent.pubkey]
          ];
      const signed = (await SignNostrEvent({
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        tags,
        content
      })) as TimelineEvent;
      if (publishEvent(signed)) {
        setReplyDraft('');
        setReplyTo(null);
        pushToast('success', t('Reply published'));
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? t(err.message) : t('Could not publish reply'));
    } finally {
      setReplying(false);
    }
  };

  const uploadImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploading || !isNostrUser) {
      return;
    }
    setUploading(true);
    try {
      const now = Math.floor(Date.now() / 1000);
      const authEvent = await SignNostrEvent({
        kind: 24242,
        created_at: now,
        tags: [
          ['t', 'upload'],
          ['expiration', String(now + 600)]
        ],
        content: 'Upload Blob'
      });
      const res = await fetch('/blossom/upload', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          Authorization: `Nostr ${base64UrlEncode(JSON.stringify(authEvent))}`,
          'Content-Type': file.type || 'application/octet-stream'
        },
        body: file
      });
      if (!res.ok) {
        throw new Error(t('Could not upload image.'));
      }
      const descriptor = await res.json();
      if (typeof descriptor?.url !== 'string') {
        throw new Error(t('Could not upload image.'));
      }
      setDraft((current) => (current ? `${current}\n${descriptor.url}` : descriptor.url));
      pushToast('success', t('Image uploaded to Blossom'));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : t('Could not upload image.'));
    } finally {
      setUploading(false);
    }
  };

  const authorName = (pubkey: string): string => {
    if (pubkey.toLowerCase() === currentPubkey.toLowerCase()) {
      return profile?.display_name?.trim() || profile?.name?.trim() || shortPubkey(pubkey);
    }
    return shortPubkey(pubkey);
  };

  const authorAvatar = (pubkey: string): string | undefined => {
    if (pubkey.toLowerCase() === currentPubkey.toLowerCase()) {
      const picture = profile?.picture;
      return picture && /^https?:\/\//i.test(picture) ? picture : undefined;
    }
    return undefined;
  };

  const renderNote = (note: TimelineEvent, depth = 0): ReactNode => {
    const images = imageUrls(note.content);
    const replies = childrenByParent.get(note.id) ?? [];
    const replyOpen = replyTo === note.id;
    return (
      <Box key={note.id} sx={{ ml: depth > 0 ? { xs: 1, sm: 2 } : 0 }}>
        <Card variant="outlined">
          <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Avatar src={authorAvatar(note.pubkey)} sx={{ width: 34, height: 34, bgcolor: 'primary.main' }}>
                {authorName(note.pubkey).slice(0, 1).toUpperCase()}
              </Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }} noWrap>
                  {authorName(note.pubkey)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatDate(note.created_at * 1000)}
                </Typography>
              </Box>
            </Stack>
            <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.content}</Typography>
            {images.map((url) => (
              <Box key={url} component="img" src={url} alt="" loading="lazy" sx={{ maxWidth: '100%', maxHeight: 360, borderRadius: 1, objectFit: 'contain', alignSelf: 'flex-start' }} />
            ))}
            {isNostrUser ? (
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  startIcon={<ReplyRoundedIcon />}
                  onClick={() => {
                    setReplyTo(replyOpen ? null : note.id);
                    setReplyDraft('');
                  }}>
                  {t('Reply')}
                </Button>
              </Stack>
            ) : null}
            {replyOpen ? (
              <Stack
                component="form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void publishReply(note);
                }}
                spacing={1}>
                <TextField value={replyDraft} onChange={(event) => setReplyDraft(event.target.value)} placeholder={t('Write a reply…')} multiline minRows={2} size="small" fullWidth />
                <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                  <Button size="small" onClick={() => setReplyTo(null)}>
                    {t('Cancel')}
                  </Button>
                  <Button type="submit" size="small" variant="contained" disabled={replying || !replyDraft.trim()} startIcon={replying ? <CircularProgress size={14} color="inherit" /> : <SendRoundedIcon />}>
                    {t('Reply')}
                  </Button>
                </Stack>
              </Stack>
            ) : null}
          </CardContent>
        </Card>
        {replies.length > 0 ? (
          <Stack spacing={1.5} sx={{ mt: 1.5, pl: { xs: 1, sm: 2 }, borderLeft: 2, borderColor: 'divider' }}>
            {replies.map((reply) => renderNote(reply, depth + 1))}
          </Stack>
        ) : null}
      </Box>
    );
  };

  return (
    <Page title={t('Timeline')} description={t('Read and publish notes on your local Nostr relay.')}>
      {relayError ? <Alert severity="error">{t('Could not connect to the local relay.')}</Alert> : null}
      {!isNostrUser ? <Alert severity="info">{t('Sign in with a Nostr key to post notes and replies.')}</Alert> : null}
      {isNostrUser ? (
        <Card variant="outlined">
          <Stack component="form" onSubmit={(event) => void publishNote(event)} spacing={1.5} sx={{ p: 2 }}>
            <TextField value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t('What’s happening?')} multiline minRows={3} fullWidth />
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
              <Box>
                <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(event) => void uploadImage(event)} />
                <Button type="button" variant="outlined" size="small" startIcon={uploading ? <CircularProgress size={16} color="inherit" /> : <AttachFileRoundedIcon />} disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                  {t('Image')}
                </Button>
              </Box>
              <Button type="submit" variant="contained" disabled={posting || uploading || !draft.trim() || !connected} startIcon={posting ? <CircularProgress size={16} color="inherit" /> : <SendRoundedIcon />}>
                {t('Post note')}
              </Button>
            </Stack>
          </Stack>
        </Card>
      ) : null}
      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress size={28} />
        </Box>
      ) : topLevelNotes.length === 0 ? (
        <Alert severity="info">{t('No notes yet.')}</Alert>
      ) : (
        <Stack spacing={2}>{topLevelNotes.map((note) => renderNote(note))}</Stack>
      )}
    </Page>
  );
}
