import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import KeyRoundedIcon from '@mui/icons-material/KeyRounded';
import SwapVertRoundedIcon from '@mui/icons-material/SwapVertRounded';
import VisibilityOffRoundedIcon from '@mui/icons-material/VisibilityOffRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import { Alert, Box, Button, Card, CircularProgress, FormControl, FormLabel, IconButton, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import { SignIn, SignInWithNostr, SignInWithNsec } from '../partials/core';
import { useTranslation } from '../i18n';
import slocation from '../slocation';
import LanguageIconDropdown from '../components/LanguageIconDropdown';
import ColorModeIconDropdown from '../theme/ColorModeIconDropdown';

export default function Signin() {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [usernameError, setUsernameError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [authError, setAuthError] = useState('');
  const [busy, setBusy] = useState(false);
  const [nostrBusy, setNostrBusy] = useState(false);
  const [nsec, setNsec] = useState('');
  const [showNsec, setShowNsec] = useState(false);
  const [nsecError, setNsecError] = useState('');
  const [nsecBusy, setNsecBusy] = useState(false);

  const getRedirectTarget = () => {
    try {
      return sessionStorage.getItem('exa_redirect') || '/';
    } catch (err) {
      console.warn('Could not read redirect target', err);
      return '/';
    }
  };

  const completeSignIn = (target: string) => {
    try {
      sessionStorage.removeItem('exa_redirect');
    } catch (err) {
      console.warn('Could not clear redirect target', err);
    }
    slocation.goto(target);
  };

  useEffect(() => {
    try {
      const stored = localStorage.getItem('exausername');
      if (stored) {
        setUsername(stored);
      }
    } catch (err) {
      console.warn('Could not read the saved username', err);
    }
  }, []);

  useEffect(() => {
    document.title = t('Sign in - exatorrent');
    return () => {
      document.title = 'exatorrent';
    };
  }, [t]);

  const validate = () => {
    let valid = true;
    if (!username) {
      setUsernameError(t('Username is required.'));
      valid = false;
    } else if (username.length <= 5) {
      setUsernameError(t('Username must be longer than 5 characters.'));
      valid = false;
    } else {
      setUsernameError('');
    }

    if (!password) {
      setPasswordError(t('Password is required.'));
      valid = false;
    } else if (password.length <= 5) {
      setPasswordError(t('Password must be longer than 5 characters.'));
      valid = false;
    } else {
      setPasswordError('');
    }
    return valid;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError('');
    if (busy || nostrBusy || nsecBusy || !validate()) {
      return;
    }
    setBusy(true);
    try {
      const target = getRedirectTarget();
      await SignIn(username, password);
      setPassword('');
      completeSignIn(target);
    } catch (err) {
      setAuthError(err instanceof Error ? t(err.message) : t('Error authenticating'));
    } finally {
      setBusy(false);
    }
  };

  const handleNostrSignIn = async () => {
    setAuthError('');
    if (busy || nostrBusy || nsecBusy) {
      return;
    }
    setNostrBusy(true);
    try {
      const target = getRedirectTarget();
      await SignInWithNostr();
      completeSignIn(target);
    } catch (err) {
      setAuthError(err instanceof Error ? t(err.message) : t('Error authenticating'));
    } finally {
      setNostrBusy(false);
    }
  };

  const handleNsecSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError('');
    if (busy || nostrBusy || nsecBusy) {
      return;
    }
    if (!nsec.trim()) {
      setNsecError(t('Nostr secret key is required.'));
      return;
    }
    setNsecError('');
    setNsecBusy(true);
    try {
      const target = getRedirectTarget();
      await SignInWithNsec(nsec);
      setNsec('');
      completeSignIn(target);
    } catch (err) {
      setAuthError(err instanceof Error ? t(err.message) : t('Error authenticating'));
    } finally {
      setNsecBusy(false);
    }
  };

  return (
    <Box
      sx={(theme) => ({
        minHeight: '100dvh',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2,
        backgroundImage: 'radial-gradient(ellipse at 50% 50%, hsl(210, 100%, 97%), hsl(0, 0%, 100%))',
        ...theme.applyStyles('dark', {
          backgroundImage: 'radial-gradient(at 50% 50%, hsla(210, 100%, 16%, 0.5), hsl(220, 30%, 5%))'
        })
      })}>
      <Stack direction="row" spacing={0.5} sx={{ position: 'fixed', top: '1rem', right: '1rem', zIndex: 1, alignItems: 'center' }}>
        <LanguageIconDropdown />
        <ColorModeIconDropdown aria-label={t('Change color mode')} />
      </Stack>
      <Card
        variant="outlined"
        sx={{
          width: '100%',
          maxWidth: 450,
          p: { xs: 3, sm: 4 },
          display: 'flex',
          flexDirection: 'column',
          gap: 2
        }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Box
            sx={{
              width: 38,
              height: 38,
              borderRadius: '999px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'primary.contrastText',
              backgroundImage: 'linear-gradient(135deg, hsl(210, 98%, 60%) 0%, hsl(210, 100%, 35%) 100%)'
            }}>
            <SwapVertRoundedIcon fontSize="small" />
          </Box>
          <Typography variant="h5" component="div">
            exatorrent
          </Typography>
        </Stack>
        <Stack spacing={0.5}>
          <Typography component="h1" variant="h4" sx={{ width: '100%', fontSize: 'clamp(2rem, 10vw, 2.15rem)' }}>
            {t('Sign in')}
          </Typography>
          <Typography color="text.secondary">{t('Sign in to your exatorrent account')}</Typography>
        </Stack>
        {authError ? <Alert severity="error">{authError}</Alert> : null}
        <Box component="form" onSubmit={handleSubmit} noValidate sx={{ display: 'flex', flexDirection: 'column', width: '100%', gap: 2 }}>
          <FormControl>
            <FormLabel htmlFor="username">{t('Username')}</FormLabel>
            <TextField
              error={Boolean(usernameError)}
              helperText={usernameError}
              id="username"
              name="username"
              type="text"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (usernameError) {
                  setUsernameError('');
                }
              }}
              placeholder={t('your username')}
              autoComplete="username"
              autoFocus
              required
              fullWidth
              variant="outlined"
              color={usernameError ? 'error' : 'primary'}
            />
          </FormControl>
          <FormControl>
            <FormLabel htmlFor="password">{t('Password')}</FormLabel>
            <TextField
              error={Boolean(passwordError)}
              helperText={passwordError}
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (passwordError) {
                  setPasswordError('');
                }
              }}
              placeholder="••••••"
              autoComplete="current-password"
              required
              fullWidth
              variant="outlined"
              color={passwordError ? 'error' : 'primary'}
              slotProps={{
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton aria-label={showPassword ? t('Hide password') : t('Show password')} onClick={() => setShowPassword((value) => !value)} onMouseDown={(event) => event.preventDefault()} edge="end">
                        {showPassword ? <VisibilityOffRoundedIcon /> : <VisibilityRoundedIcon />}
                      </IconButton>
                    </InputAdornment>
                  )
                }
              }}
            />
          </FormControl>
          <Button type="submit" variant="contained" size="large" fullWidth disabled={busy || nostrBusy || nsecBusy} startIcon={busy ? <CircularProgress size={18} color="inherit" /> : undefined}>
            {busy ? t('Signing in…') : t('Sign in')}
          </Button>
          <Button type="button" variant="outlined" size="large" fullWidth disabled={busy || nostrBusy || nsecBusy} onClick={() => void handleNostrSignIn()} startIcon={nostrBusy ? <CircularProgress size={18} color="inherit" /> : <KeyRoundedIcon />}>
            {nostrBusy ? t('Signing in…') : t('Sign in with Nostr')}
          </Button>
          <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
            {t('Uses your Nostr browser extension (NIP-07).')}
          </Typography>
        </Box>
        <Box component="form" onSubmit={handleNsecSignIn} noValidate sx={{ display: 'flex', flexDirection: 'column', width: '100%', gap: 2, borderTop: 1, borderColor: 'divider', pt: 2 }}>
          <FormControl>
            <FormLabel htmlFor="nsec">{t('Nostr secret key (nsec)')}</FormLabel>
            <TextField
              error={Boolean(nsecError)}
              helperText={nsecError}
              id="nsec"
              name="nsec"
              type={showNsec ? 'text' : 'password'}
              value={nsec}
              onChange={(event) => {
                setNsec(event.target.value);
                if (nsecError) {
                  setNsecError('');
                }
              }}
              placeholder="nsec1…"
              autoComplete="off"
              spellCheck={false}
              required
              fullWidth
              variant="outlined"
              color={nsecError ? 'error' : 'primary'}
              slotProps={{
                htmlInput: { autoCapitalize: 'none' },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton aria-label={showNsec ? t('Hide nsec') : t('Show nsec')} onClick={() => setShowNsec((value) => !value)} onMouseDown={(event) => event.preventDefault()} edge="end">
                        {showNsec ? <VisibilityOffRoundedIcon /> : <VisibilityRoundedIcon />}
                      </IconButton>
                    </InputAdornment>
                  )
                }
              }}
            />
          </FormControl>
          <Button type="submit" variant="outlined" size="large" fullWidth disabled={busy || nostrBusy || nsecBusy} startIcon={nsecBusy ? <CircularProgress size={18} color="inherit" /> : <KeyRoundedIcon />}>
            {nsecBusy ? t('Signing in…') : t('Sign in with nsec')}
          </Button>
          <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
            {t('Used locally and never stored.')}
          </Typography>
        </Box>
      </Card>
    </Box>
  );
}
