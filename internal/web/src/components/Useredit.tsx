import { useEffect, useId, useRef, useState } from 'react';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import DeleteRoundedIcon from '@mui/icons-material/DeleteRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import LockResetRoundedIcon from '@mui/icons-material/LockResetRounded';
import {
  Box,
  Button,
  Card,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import ConfirmDialog from './ConfirmDialog';
import { useTranslation } from '../i18n';
import { pushToast, RequestAndWait, Send } from '../partials/core';
import slocation from '../slocation';

export type UserType = 'user' | 'disabled' | 'admin';

interface UsereditProps {
  username?: string;
  timestring?: string;
  selected?: UserType;
}

export default function Useredit({
  username = '',
  timestring = '',
  selected = 'disabled'
}: UsereditProps) {
  const { t } = useTranslation();
  const [oldselected] = useState<UserType>(selected);
  const [selectedValue, setSelectedValue] = useState<UserType>(selected);
  const [usereditmode, setUsereditmode] = useState(false);
  const [newpw, setNewpw] = useState('');
  const [utchangeallowed, setUtchangeallowed] = useState(false);
  const [removingUser, setRemovingUser] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const previousSelected = useRef<UserType>(selected);
  const typeLabelId = useId();

  useEffect(() => {
    setUtchangeallowed(true);
  }, []);

  useEffect(() => {
    if (previousSelected.current !== selected) {
      previousSelected.current = selected;
      setSelectedValue(selected);
    }
  }, [selected]);

  const removeUser = async () => {
    if (removingUser) {
      return;
    }
    setRemovingUser(true);
    try {
      const resp = await RequestAndWait(
        {
          command: 'removeuser',
          data1: username,
          aop: 1
        },
        (msg) =>
          msg.type === 'resp' &&
          (msg.state === 'error' ||
            (msg.state === 'success' && msg.message === `${username} User Removed`))
      );
      if (resp.state === 'success') {
        Send({ command: 'getusers', aop: 1 });
      }
    } catch (err) {
      pushToast(
        'error',
        t('Could not remove user: {{error}}', {
          error: err instanceof Error ? err.message : t('connection error')
        })
      );
    } finally {
      setRemovingUser(false);
      setConfirmRemove(false);
    }
  };

  const updateuser = () => {
    if (newpw.length > 5) {
      Send({
        command: 'updatepw',
        data1: username,
        data2: newpw,
        aop: 1
      });
    }
    if (utchangeallowed) {
      if (selectedValue !== oldselected) {
        Send({
          command: 'changeusertype',
          data1: username,
          data2: selectedValue,
          aop: 1
        });
      } else {
        pushToast('error', t('Same Usertype Selected'));
      }
    }
  };

  const revokeToken = () => {
    Send({ command: 'revoketoken', data1: username, aop: 1 });
  };

  return (
    <Card variant="outlined">
      <Stack spacing={1.5} sx={{ p: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Stack spacing={0.25} sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography
              variant="subtitle1"
              component="h3"
              sx={{ fontWeight: 600, wordBreak: 'break-all' }}
            >
              {username}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
              {t('Created at {{time}}', { time: timestring })}
            </Typography>
          </Stack>
          <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
            <Tooltip title={usereditmode ? t('Close edit') : t('Edit user')}>
              <IconButton
                size="small"
                aria-label={t('Edit user')}
                aria-pressed={usereditmode}
                onClick={() => setUsereditmode((value) => !value)}
              >
                <EditRoundedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('Remove user')}>
              <Box component="span">
                <IconButton
                  size="small"
                  color="error"
                  aria-label={t('Remove user {{username}}', { username })}
                  disabled={removingUser}
                  onClick={() => setConfirmRemove(true)}
                >
                  <DeleteRoundedIcon fontSize="small" />
                </IconButton>
              </Box>
            </Tooltip>
            <Tooltip title={t("View user's torrents")}>
              <IconButton
                size="small"
                aria-label={t('View torrents for {{username}}', { username })}
                onClick={() => slocation.goto(`/user/${encodeURIComponent(username)}`)}
              >
                <ArrowForwardRoundedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
        {usereditmode ? (
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{ alignItems: { sm: 'center' } }}
            >
              <TextField
                id={`change-pw-${username}`}
                label={t('New password')}
                placeholder={t('Enter New Password')}
                type="password"
                size="small"
                fullWidth
                value={newpw}
                onChange={(event) => setNewpw(event.target.value)}
                autoComplete="new-password"
                sx={{ flexGrow: 1 }}
              />
              <Button
                variant="outlined"
                color="warning"
                startIcon={<LockResetRoundedIcon />}
                onClick={revokeToken}
                sx={{ flexShrink: 0 }}
              >
                {t('Revoke token')}
              </Button>
            </Stack>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{ alignItems: { sm: 'center' } }}
            >
              <FormControl size="small" sx={{ flexGrow: 1, minWidth: 160 }}>
                <InputLabel id={typeLabelId}>{t('User type')}</InputLabel>
                <Select
                  labelId={typeLabelId}
                  value={selectedValue}
                  label={t('User type')}
                  onChange={(event) => setSelectedValue(event.target.value as UserType)}
                >
                  <MenuItem value="user">{t('User')}</MenuItem>
                  <MenuItem value="disabled">{t('Disabled')}</MenuItem>
                  <MenuItem value="admin">{t('Admin')}</MenuItem>
                </Select>
              </FormControl>
              <Button variant="contained" onClick={updateuser} sx={{ flexShrink: 0 }}>
                {t('Update')}
              </Button>
            </Stack>
          </Stack>
        ) : null}
      </Stack>
      <ConfirmDialog
        open={confirmRemove}
        title={t('Remove user')}
        message={t('Remove user "{{username}}"? This cannot be undone.', { username })}
        confirmLabel={t('Remove')}
        busy={removingUser}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void removeUser()}
      />
    </Card>
  );
}
