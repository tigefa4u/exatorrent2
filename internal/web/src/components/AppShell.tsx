import { useState } from 'react';
import type { ReactNode } from 'react';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import DashboardRoundedIcon from '@mui/icons-material/DashboardRounded';
import InfoRoundedIcon from '@mui/icons-material/InfoRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import MenuRoundedIcon from '@mui/icons-material/MenuRounded';
import MoreVertRoundedIcon from '@mui/icons-material/MoreVertRounded';
import NotificationsRoundedIcon from '@mui/icons-material/NotificationsRounded';
import PeopleRoundedIcon from '@mui/icons-material/PeopleRounded';
import SettingsRoundedIcon from '@mui/icons-material/SettingsRounded';
import SwapVertRoundedIcon from '@mui/icons-material/SwapVertRounded';
import WifiOffRoundedIcon from '@mui/icons-material/WifiOffRounded';
import {
  AppBar,
  Avatar,
  Badge,
  Box,
  Breadcrumbs,
  Container,
  Divider,
  Drawer,
  FormControlLabel,
  IconButton,
  Link,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Stack,
  Switch,
  Toolbar,
  Tooltip,
  Typography
} from '@mui/material';
import type { SvgIconComponent } from '@mui/icons-material';
import { useTranslation } from '../i18n';
import type { Translate } from '../i18n';
import { adminmode, isAdmin, resplist, SignOut, Disconnect, isDisConnected } from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';
import ColorModeIconDropdown from '../theme/ColorModeIconDropdown';
import LanguageIconDropdown from './LanguageIconDropdown';

const drawerWidth = 250;

interface NavItem {
  label: string;
  path: string;
  icon: SvgIconComponent;
  adminOnly?: boolean;
}

const navigation: NavItem[] = [
  { label: 'Dashboard', path: '/', icon: DashboardRoundedIcon },
  { label: 'Torrents', path: '/torrents', icon: SwapVertRoundedIcon },
  { label: 'Notifications', path: '/notifications', icon: NotificationsRoundedIcon },
  { label: 'Settings', path: '/settings', icon: SettingsRoundedIcon },
  { label: 'Users', path: '/users', icon: PeopleRoundedIcon, adminOnly: true },
  { label: 'Stats', path: '/stats', icon: BarChartRoundedIcon, adminOnly: true },
  { label: 'About', path: '/about', icon: InfoRoundedIcon }
];

function sectionLabel(pathname: string, t: Translate) {
  if (pathname === '/') return t('Dashboard');
  if (pathname === '/torrents') return t('Torrents');
  if (pathname.startsWith('/torrent/')) return t('Torrent details');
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

function SidebarContent({
  pathname,
  admin,
  adminMode,
  notificationCount,
  username,
  usertype,
  onNavigate
}: SidebarContentProps) {
  const { t } = useTranslation();
  const [accountAnchor, setAccountAnchor] = useState<null | HTMLElement>(null);
  const accountOpen = Boolean(accountAnchor);

  const go = (path: string) => {
    slocation.goto(path);
    onNavigate();
  };

  return (
    <Stack sx={{ height: '100%' }}>
      <Stack
        direction="row"
        spacing={1.5}
        sx={{ px: 2, py: 1.75, minHeight: 64, cursor: 'pointer', alignItems: 'center' }}
        onClick={() => go('/')}
        role="link"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            go('/');
          }
        }}
      >
        <Box
          sx={{
            width: 34,
            height: 34,
            borderRadius: '999px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'primary.contrastText',
            backgroundImage: 'linear-gradient(135deg, hsl(210, 98%, 60%) 0%, hsl(210, 100%, 35%) 100%)'
          }}
        >
          <SwapVertRoundedIcon fontSize="small" />
        </Box>
        <Box>
          <Typography variant="h6" sx={{ lineHeight: 1.1 }}>
            exatorrent
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {t('torrent client')}
          </Typography>
        </Box>
      </Stack>
      <Divider />
      <List
        component="nav"
        aria-label={t('Main navigation')}
        sx={{ px: 1, overflowY: 'auto', flexGrow: 1 }}
        subheader={<ListSubheader component="div">{t('Navigation')}</ListSubheader>}
      >
        {navigation
          .filter((item) => !item.adminOnly || admin)
          .map((item) => {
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
                sx={{ borderRadius: 2, mb: 0.5 }}
              >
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
          })}
        {admin ? (
          <ListItem disablePadding sx={{ px: 0, mt: 1 }}>
            <FormControlLabel
              sx={{ mx: 1, width: '100%' }}
              control={
                <Switch
                  size="small"
                  checked={adminMode}
                  onChange={(event) => adminmode.set(event.target.checked)}
                />
              }
              label={<Typography variant="body2">{t('Admin mode')}</Typography>}
            />
          </ListItem>
        ) : null}
      </List>
      <Divider />
      <Stack direction="row" spacing={1.5} sx={{ p: 2, alignItems: 'center' }}>
        <Avatar sx={{ width: 36, height: 36 }}>{username.slice(0, 1).toUpperCase()}</Avatar>
        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
            {username || t('user')}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            {t(usertype)}
          </Typography>
        </Box>
        <Tooltip title={t('Account options')}>
          <IconButton
            size="small"
            aria-label={t('Account options')}
            aria-controls={accountOpen ? 'account-menu' : undefined}
            aria-haspopup="true"
            aria-expanded={accountOpen ? 'true' : undefined}
            onClick={(event) => setAccountAnchor(event.currentTarget)}
          >
            <MoreVertRoundedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Menu
          id="account-menu"
          anchorEl={accountAnchor}
          open={accountOpen}
          onClose={() => setAccountAnchor(null)}
          anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
          transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        >
          <MenuItem
            onClick={() => {
              setAccountAnchor(null);
              go('/settings');
            }}
          >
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
            }}
          >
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
            }}
          >
            <ListItemIcon>
              <LogoutRoundedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>{t('Sign out')}</ListItemText>
          </MenuItem>
        </Menu>
      </Stack>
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
  const username = typeof window !== 'undefined' ? localStorage.getItem('exausername') ?? '' : '';
  const usertype =
    typeof window !== 'undefined' ? localStorage.getItem('exausertype') ?? 'user' : 'user';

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

  const sidebar = (
    <SidebarContent
      pathname={pathname}
      admin={admin}
      adminMode={adminMode}
      notificationCount={notifications.data.length}
      username={username}
      usertype={usertype}
      onNavigate={() => setMobileOpen(false)}
    />
  );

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
          }}
        >
          <Toolbar>
            <IconButton
              edge="start"
              onClick={() => setMobileOpen(true)}
              aria-label={t('Open navigation')}
              sx={{ mr: 1 }}
            >
              <MenuRoundedIcon />
            </IconButton>
            <Typography variant="h6" sx={{ flexGrow: 1 }}>
              exatorrent
            </Typography>
            <Tooltip title={t('Notifications')}>
              <IconButton
                aria-label={t('Notifications')}
                onClick={() => navigate('/notifications')}
                disabled={disconnected}
              >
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
            }}
          >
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
          }}
        >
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
                <Link
                  component="button"
                  type="button"
                  underline="hover"
                  color="inherit"
                  onClick={() => navigate('/')}
                  sx={{ cursor: 'pointer' }}
                >
                  exatorrent
                </Link>
                <Typography color="text.primary">{sectionLabel(pathname, t)}</Typography>
              </Breadcrumbs>
              <Tooltip title={t('Notifications')}>
                <IconButton
                  aria-label={t('Notifications')}
                  onClick={() => navigate('/notifications')}
                  disabled={disconnected}
                >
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
