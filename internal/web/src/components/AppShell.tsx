import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import DashboardRoundedIcon from '@mui/icons-material/DashboardRounded';
import ForumRoundedIcon from '@mui/icons-material/ForumRounded';
import InfoRoundedIcon from '@mui/icons-material/InfoRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import MenuRoundedIcon from '@mui/icons-material/MenuRounded';
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded';
import NotificationsRoundedIcon from '@mui/icons-material/NotificationsRounded';
import PeopleRoundedIcon from '@mui/icons-material/PeopleRounded';
import PublicRoundedIcon from '@mui/icons-material/PublicRounded';
import RssFeedRoundedIcon from '@mui/icons-material/RssFeedRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import SettingsRoundedIcon from '@mui/icons-material/SettingsRounded';
import SwapVertRoundedIcon from '@mui/icons-material/SwapVertRounded';
import WifiOffRoundedIcon from '@mui/icons-material/WifiOffRounded';
import { AppBar, Avatar, Badge, Box, Breadcrumbs, ButtonBase, Container, Divider, Drawer, IconButton, Link, List, ListItemButton, ListItemIcon, ListItemText, Menu, MenuItem, Stack, Switch, Toolbar, Tooltip, Typography } from '@mui/material';
import type { SvgIconComponent } from '@mui/icons-material';
import { useTranslation } from '../i18n';
import type { Translate } from '../i18n';
import { adminmode, isAdmin, resplist, SignOut, Disconnect, isDisConnected, FetchNostrProfile, nostrProfile } from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';
import ColorModeIconDropdown from '../theme/ColorModeIconDropdown';
import LanguageIconDropdown from './LanguageIconDropdown';

const drawerWidth = 264;

interface NavItem {
  label: string;
  path: string;
  icon: SvgIconComponent;
}

const primaryNavigation: NavItem[] = [
  { label: 'Dashboard', path: '/', icon: DashboardRoundedIcon },
  { label: 'Torrents', path: '/torrents', icon: SwapVertRoundedIcon },
  { label: 'Search', path: '/search', icon: SearchRoundedIcon },
  { label: 'Timeline', path: '/timeline', icon: ForumRoundedIcon },
  { label: 'Nostr Torrents', path: '/nostr', icon: PublicRoundedIcon },
  { label: 'RSS Feed', path: '/rss', icon: RssFeedRoundedIcon },
  { label: 'Notifications', path: '/notifications', icon: NotificationsRoundedIcon },
  { label: 'Settings', path: '/settings', icon: SettingsRoundedIcon }
];

const adminNavigation: NavItem[] = [
  { label: 'Users', path: '/users', icon: PeopleRoundedIcon },
  { label: 'Stats', path: '/stats', icon: BarChartRoundedIcon }
];

const secondaryNavigation: NavItem[] = [{ label: 'About', path: '/about', icon: InfoRoundedIcon }];

function sectionLabel(pathname: string, t: Translate) {
  if (pathname === '/') return t('Dashboard');
  if (pathname === '/torrents') return t('Torrents');
  if (pathname.startsWith('/torrent/')) return t('Torrent details');
  if (pathname === '/search') return t('Search');
  if (pathname === '/nostr') return t('Nostr Torrents');
  if (pathname === '/timeline') return t('Timeline');
  if (pathname === '/rss') return t('RSS Feed');
  if (pathname === '/notifications') return t('Notifications');
  if (pathname === '/settings') return t('Settings');
  if (pathname === '/users') return t('Users');
  if (pathname.startsWith('/user/')) return t('User details');
  if (pathname === '/stats') return t('Stats');
  if (pathname === '/about') return t('About');
  return t('Not Found');
}

function isActive(pathname: string, path: string) {
  if (path === '/') return pathname === '/';
  if (path === '/torrents') return pathname === '/torrents' || pathname.startsWith('/torrent/');
  if (path === '/users') return pathname === '/users' || pathname.startsWith('/user/');
  return pathname === path;
}

interface SidebarContentProps {
  pathname: string;
  admin: boolean;
  adminMode: boolean;
  notificationCount: number;
  username: string;
  usertype: string;
  onNavigate: () => void;
}

function SidebarContent({ pathname, admin, adminMode, notificationCount, username, usertype, onNavigate }: SidebarContentProps) {
  const { t } = useTranslation();
  const profile = useStore(nostrProfile);
  const [accountAnchor, setAccountAnchor] = useState<null | HTMLElement>(null);
  const accountOpen = Boolean(accountAnchor);
  const displayName = profile?.display_name?.trim() || profile?.name?.trim() || username || t('user');
  const avatarSrc = profile?.picture && /^https?:\/\//i.test(profile.picture) ? profile.picture : undefined;
  const secondaryLabel = profile?.nip05 ? `${t(usertype)} · ${profile.nip05}` : t(usertype);

  const go = (path: string) => {
    slocation.goto(path);
    onNavigate();
  };

  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = isActive(pathname, item.path);
    return (
      <ListItemButton
        key={item.path}
        component="a"
        href={item.path}
        selected={active}
        aria-current={active ? 'page' : undefined}
        onClick={(event) => {
          event.preventDefault();
          go(item.path);
        }}
        sx={{ borderRadius: 2, mb: 0.5, px: 1.5, minHeight: 44 }}>
        <ListItemIcon sx={{ minWidth: 38 }}>
          {item.path === '/notifications' && notificationCount > 0 ? (
            <Badge badgeContent={notificationCount} color="error" max={99}>
              <Icon fontSize="small" />
            </Badge>
          ) : (
            <Icon fontSize="small" />
          )}
        </ListItemIcon>
        <ListItemText primary={t(item.label)} />
      </ListItemButton>
    );
  };

  const sectionHeading = (label: string) => (
    <Typography
      variant="overline"
      component="div"
      sx={{
        display: 'block',
        px: 1.5,
        pt: 1.5,
        pb: 0.5,
        color: 'text.secondary',
        lineHeight: 1.2
      }}>
      {label}
    </Typography>
  );

  return (
    <Stack sx={{ height: '100%' }}>
      <ButtonBase
        onClick={() => go('/')}
        sx={{
          width: '100%',
          justifyContent: 'flex-start',
          textAlign: 'left',
          px: 2.25,
          py: 2,
          borderRadius: 0,
          '&:hover': { bgcolor: 'action.hover' }
        }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', width: '100%' }}>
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
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" sx={{ lineHeight: 1.1 }}>
              exatorrent
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t('torrent client')}
            </Typography>
          </Box>
        </Stack>
      </ButtonBase>
      <Divider />
      <Box component="nav" aria-label={t('Main navigation')} sx={{ px: 1, py: 1, flexGrow: 1, overflowY: 'auto' }}>
        {sectionHeading(t('Navigation'))}
        <List component="div" sx={{ p: 0 }}>
          {primaryNavigation.map(renderNavItem)}
        </List>

        {admin ? (
          <>
            {sectionHeading(t('Admin'))}
            <List component="div" sx={{ p: 0 }}>
              {adminNavigation.map(renderNavItem)}
            </List>
            <Box
              sx={{
                mx: 1,
                mt: 1,
                p: 1.5,
                borderRadius: 2,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.default'
              }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {t('Admin mode')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t("Manage all users' torrents")}
                  </Typography>
                </Box>
                <Switch size="small" checked={adminMode} onChange={(event) => adminmode.set(event.target.checked)} slotProps={{ input: { 'aria-label': t('Admin mode') } }} />
              </Stack>
            </Box>
          </>
        ) : null}

        {sectionHeading(t('More'))}
        <List component="div" sx={{ p: 0 }}>
          {secondaryNavigation.map(renderNavItem)}
        </List>
      </Box>
      <Divider />
      <Box sx={{ p: 1.5 }}>
        <Stack direction="row" spacing={1.25} sx={{ p: 1.25, alignItems: 'center', borderRadius: 2, bgcolor: 'action.hover' }}>
          <Avatar src={avatarSrc} sx={{ width: 36, height: 36, bgcolor: 'primary.main' }}>
            {displayName.slice(0, 1).toUpperCase()}
          </Avatar>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
              {displayName}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap>
              {secondaryLabel}
            </Typography>
          </Box>
          <Tooltip title={t('Account options')}>
            <IconButton size="small" aria-label={t('Account options')} aria-controls={accountOpen ? 'account-menu' : undefined} aria-haspopup="true" aria-expanded={accountOpen ? 'true' : undefined} onClick={(event) => setAccountAnchor(event.currentTarget)}>
              <MoreVertRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Menu id="account-menu" anchorEl={accountAnchor} open={accountOpen} onClose={() => setAccountAnchor(null)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
            <MenuItem
              onClick={() => {
                setAccountAnchor(null);
                go('/settings');
              }}>
              <ListItemIcon>
                <SettingsRoundedIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('Change password')}</ListItemText>
            </MenuItem>
            <MenuItem
              onClick={() => {
                setAccountAnchor(null);
                onNavigate();
                Disconnect();
              }}>
              <ListItemIcon>
                <WifiOffRoundedIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('Disconnect')}</ListItemText>
            </MenuItem>
            <MenuItem
              onClick={() => {
                setAccountAnchor(null);
                onNavigate();
                void SignOut();
              }}>
              <ListItemIcon>
                <LogoutRoundedIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t('Sign out')}</ListItemText>
            </MenuItem>
          </Menu>
        </Stack>
      </Box>
    </Stack>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const location = useStore(slocation);
  const admin = useStore(isAdmin);
  const adminMode = useStore(adminmode);
  const notifications = useStore(resplist);
  const disconnected = useStore(isDisConnected);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = location.pathname;
  const username = typeof window !== 'undefined' ? (localStorage.getItem('exausername') ?? '') : '';
  const usertype = typeof window !== 'undefined' ? (localStorage.getItem('exausertype') ?? 'user') : 'user';

  useEffect(() => {
    if (/^[0-9a-f]{64}$/i.test(username)) {
      void FetchNostrProfile();
    } else {
      nostrProfile.set(null);
    }
  }, [username]);

  const navigate = (path: string) => {
    slocation.goto(path);
  };

  const goBack = () => {
    if (window.history.length > 2) {
      window.history.back();
    } else {
      slocation.goto('/');
    }
  };

  const sidebar = <SidebarContent pathname={pathname} admin={admin} adminMode={adminMode} notificationCount={notifications.data.length} username={username} usertype={usertype} onNavigate={() => setMobileOpen(false)} />;

  return (
    <Box sx={{ display: 'flex', minHeight: '100dvh', bgcolor: 'background.default' }}>
      {!desktop ? (
        <AppBar
          position="fixed"
          color="inherit"
          elevation={0}
          sx={{
            bgcolor: 'background.paper',
            backgroundImage: 'none',
            borderBottom: '1px solid',
            borderColor: 'divider'
          }}>
          <Toolbar>
            <IconButton edge="start" onClick={() => setMobileOpen(true)} aria-label={t('Open navigation')} sx={{ mr: 1 }}>
              <MenuRoundedIcon />
            </IconButton>
            <Typography variant="h6" sx={{ flexGrow: 1 }}>
              exatorrent
            </Typography>
            <Tooltip title={t('Notifications')}>
              <IconButton aria-label={t('Notifications')} onClick={() => navigate('/notifications')} disabled={disconnected}>
                <Badge badgeContent={notifications.data.length} color="error" max={99}>
                  <NotificationsRoundedIcon />
                </Badge>
              </IconButton>
            </Tooltip>
            <LanguageIconDropdown />
            <ColorModeIconDropdown aria-label={t('Change color mode')} />
          </Toolbar>
        </AppBar>
      ) : null}

      {desktop ? (
        <Box sx={{ width: drawerWidth, flexShrink: 0 }}>
          <Drawer
            variant="permanent"
            open
            sx={{
              width: drawerWidth,
              '& .MuiDrawer-paper': {
                width: drawerWidth,
                boxSizing: 'border-box',
                borderRight: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.paper',
                backgroundImage: 'none'
              }
            }}>
            {sidebar}
          </Drawer>
        </Box>
      ) : (
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          sx={{
            '& .MuiDrawer-paper': {
              width: drawerWidth,
              boxSizing: 'border-box'
            }
          }}>
          {sidebar}
        </Drawer>
      )}

      <Box component="main" sx={{ flexGrow: 1, minWidth: 0 }}>
        {!desktop ? <Toolbar /> : null}
        <Container maxWidth="xl" sx={{ py: { xs: 2, md: 3 } }}>
          {desktop ? (
            <Stack direction="row" spacing={2} sx={{ mb: 2, alignItems: 'center' }}>
              {pathname !== '/' ? (
                <Tooltip title={t('Go back')}>
                  <IconButton aria-label={t('Go back')} onClick={goBack} size="small">
                    <ArrowBackRoundedIcon />
                  </IconButton>
                </Tooltip>
              ) : null}
              <Breadcrumbs aria-label={t('breadcrumb')} sx={{ flexGrow: 1 }}>
                <Link component="button" type="button" underline="hover" color="inherit" onClick={() => navigate('/')} sx={{ cursor: 'pointer' }}>
                  exatorrent
                </Link>
                <Typography color="text.primary">{sectionLabel(pathname, t)}</Typography>
              </Breadcrumbs>
              <Tooltip title={t('Notifications')}>
                <IconButton aria-label={t('Notifications')} onClick={() => navigate('/notifications')} disabled={disconnected}>
                  <Badge badgeContent={notifications.data.length} color="error" max={99}>
                    <NotificationsRoundedIcon />
                  </Badge>
                </IconButton>
              </Tooltip>
              <LanguageIconDropdown />
              <ColorModeIconDropdown aria-label={t('Change color mode')} />
            </Stack>
          ) : null}
          {children}
        </Container>
      </Box>
    </Box>
  );
}
