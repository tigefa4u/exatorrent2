import { useEffect } from 'react';
import { CssBaseline, Typography } from '@mui/material';
import AppShell from './components/AppShell';
import Toasts from './components/Toasts';
import About from './pages/About';
import Dashboard from './pages/Dashboard';
import Disconnect from './pages/Disconnect';
import File from './pages/File';
import Nostr from './pages/Nostr';
import Notifications from './pages/Notifications';
import Rss from './pages/Rss';
import Search from './pages/Search';
import Settings from './pages/Settings';
import Signin from './pages/Signin';
import Timeline from './pages/Timeline';
import Stats from './pages/Stats';
import Torrent from './pages/Torrent';
import Torrents from './pages/Torrents';
import User from './pages/User';
import Users from './pages/Users';
import { language as languageStore, useTranslation } from './i18n';
import { Connect, isAdmin, isDisConnected } from './partials/core';
import slocation from './slocation';
import AppTheme from './theme/AppTheme';
import { useStore } from './useStore';

function NotFound() {
  const { t } = useTranslation();
  return (
    <Typography variant="h5" color="error" sx={{ py: 6, textAlign: 'center' }}>
      {t('Not Found')}
    </Typography>
  );
}

export default function App() {
  const language = useStore(languageStore);
  const location = useStore(slocation);
  const admin = useStore(isAdmin);
  const disconnected = useStore(isDisConnected);
  const pathname = location.pathname;
  const isSignin = pathname === '/signin';
  const isFile = pathname === '/file';

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    if (!isSignin && !isFile && !disconnected) {
      Connect();
    }
  }, [isSignin, isFile, disconnected]);

  let content;
  if (isSignin) {
    content = <Signin />;
  } else if (isFile) {
    content = <File />;
  } else if (disconnected) {
    content = <Disconnect />;
  } else {
    let page;
    if (pathname === '/') {
      page = <Dashboard />;
    } else if (pathname === '/notifications') {
      page = <Notifications />;
    } else if (pathname === '/torrents') {
      page = <Torrents />;
    } else if (pathname === '/rss') {
      page = <Rss />;
    } else if (pathname === '/search') {
      page = <Search />;
    } else if (pathname === '/nostr') {
      page = <Nostr />;
    } else if (pathname === '/timeline') {
      page = <Timeline />;
    } else if (pathname === '/settings') {
      page = <Settings />;
    } else if (pathname === '/stats' && admin === true) {
      page = <Stats />;
    } else if (pathname === '/users' && admin === true) {
      page = <Users />;
    } else if (pathname.startsWith('/user/') && admin === true) {
      page = <User />;
    } else if (pathname.startsWith('/torrent/')) {
      page = <Torrent />;
    } else if (pathname === '/about') {
      page = <About />;
    } else {
      page = <NotFound />;
    }
    content = <AppShell>{page}</AppShell>;
  }

  return (
    <AppTheme>
      <CssBaseline enableColorScheme />
      {content}
      <Toasts />
    </AppTheme>
  );
}
