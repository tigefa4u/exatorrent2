import { useEffect, useState } from 'react';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ManageAccountsRoundedIcon from '@mui/icons-material/ManageAccountsRounded';
import PeopleRoundedIcon from '@mui/icons-material/PeopleRounded';
import PersonAddRoundedIcon from '@mui/icons-material/PersonAddRounded';
import VisibilityOffRoundedIcon from '@mui/icons-material/VisibilityOffRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import {
  Box,
  Button,
  Card,
  FormControl,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import Page from '../components/Page';
import Section from '../components/Section';
import Useredit from '../components/Useredit';
import type { UserType } from '../components/Useredit';
import { formatDate, useTranslation } from '../i18n';
import { isAdmin, Send, userconnlist, userlist } from '../partials/core';
import slocation from '../slocation';
import { useStore } from '../useStore';

function typenotostring(t: number): UserType {
  switch (t) {
    case 0:
      return 'user';
    case 1:
      return 'admin';
    case -1:
      return 'disabled';
    default:
      return 'user';
  }
}

export default function Users() {
  const { t } = useTranslation();
  const admin = useStore(isAdmin);
  const connections = useStore(userconnlist);
  const users = useStore(userlist);

  const [connOpen, setConnOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const [newusername, setNewusername] = useState('');
  const [newpassword, setNewpassword] = useState('');
  const [newusertype, setNewusertype] = useState<UserType>('user');
  const [pwvisible, setPwvisible] = useState(false);

  useEffect(() => {
    if (!admin) {
      slocation.goto('/');
    }
  }, [admin]);

  const addUser = () => {
    Send({
      command: 'adduser',
      data1: newusername,
      data2: newpassword,
      data3: newusertype,
      aop: 1
    });
  };

  return (
    <Page title={t('Users')}>
      <Section
        title={t('User Connections')}
        icon={<PeopleRoundedIcon fontSize="small" />}
        expanded={connOpen}
        onExpandedChange={(expanded) => {
          setConnOpen(expanded);
          if (expanded) {
            Send({ command: 'listuserconns', aop: 1 });
          }
        }}
        onRefresh={
          connOpen
            ? () => {
                Send({ command: 'listuserconns', aop: 1 });
              }
            : undefined
        }
        refreshLabel={t('Refresh user connections')}
      >
        {connections.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('No connected users.')}
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {connections.map((eachuser) => (
              <Card key={eachuser.username} variant="outlined">
                <Stack direction="row" spacing={1} sx={{ p: 1.5, alignItems: 'center' }}>
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-all' }}>
                      {eachuser.username}
                      {eachuser.isadmin === true ? ' (admin)' : ''}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t('Connected at {{time}}', { time: formatDate(eachuser.contime) })}
                    </Typography>
                  </Box>
                  <Tooltip title={t('Kick {{username}}', { username: eachuser.username })}>
                    <IconButton
                      size="small"
                      aria-label={t('Kick {{username}}', { username: eachuser.username })}
                      onClick={() =>
                        Send({
                          command: 'kickuser',
                          data1: eachuser.username,
                          aop: 1
                        })
                      }
                    >
                      <CloseRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              </Card>
            ))}
          </Stack>
        )}
      </Section>

      <Section
        title={t('Manage Users')}
        icon={<ManageAccountsRoundedIcon fontSize="small" />}
        expanded={manageOpen}
        onExpandedChange={(expanded) => {
          setManageOpen(expanded);
          if (expanded) {
            Send({ command: 'getusers', aop: 1 });
          }
        }}
        onRefresh={
          manageOpen
            ? () => {
                Send({ command: 'getusers', aop: 1 });
              }
            : undefined
        }
        refreshLabel={t('Refresh users')}
      >
        {users.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('No users found.')}
          </Typography>
        ) : (
          <Stack spacing={1.5}>
            {users.map((eachuser) => (
              <Useredit
                key={eachuser.Username}
                username={eachuser.Username}
                selected={typenotostring(eachuser.UserType)}
                timestring={formatDate(eachuser.CreatedAt)}
              />
            ))}
          </Stack>
        )}
      </Section>

      <Section
        title={t('Add User')}
        icon={<PersonAddRoundedIcon fontSize="small" />}
        expanded={addOpen}
        onExpandedChange={setAddOpen}
      >
        <Stack spacing={2}>
          <TextField
            id="new-username"
            label={t('Username')}
            name="username"
            value={newusername}
            onChange={(event) => setNewusername(event.target.value)}
            autoComplete="off"
            size="small"
            fullWidth
          />
          <TextField
            id="new-password"
            label={t('Password')}
            name="password"
            type={pwvisible ? 'text' : 'password'}
            value={newpassword}
            onChange={(event) => setNewpassword(event.target.value)}
            autoComplete="current-password"
            size="small"
            fullWidth
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={pwvisible ? t('Hide password') : t('Show password')}
                      onClick={() => setPwvisible((value) => !value)}
                      onMouseDown={(event) => event.preventDefault()}
                      edge="end"
                      size="small"
                    >
                      {pwvisible ? (
                        <VisibilityOffRoundedIcon fontSize="small" />
                      ) : (
                        <VisibilityRoundedIcon fontSize="small" />
                      )}
                    </IconButton>
                  </InputAdornment>
                )
              }
            }}
          />
          <FormControl fullWidth size="small">
              <InputLabel id="new-user-type-label">{t('User type')}</InputLabel>
            <Select
              labelId="new-user-type-label"
              id="new-user-type"
              value={newusertype}
              label={t('User type')}
              onChange={(event) => setNewusertype(event.target.value as UserType)}
            >
              <MenuItem value="user">{t('User')}</MenuItem>
              <MenuItem value="disabled">{t('Disabled')}</MenuItem>
              <MenuItem value="admin">{t('Admin')}</MenuItem>
            </Select>
          </FormControl>
          <Button variant="contained" fullWidth onClick={addUser}>
            {t('Add User')}
          </Button>
        </Stack>
      </Section>
    </Page>
  );
}
