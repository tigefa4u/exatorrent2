import { useState } from 'react';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import TranslateRoundedIcon from '@mui/icons-material/TranslateRounded';
import {
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip
} from '@mui/material';
import type { IconButtonOwnProps } from '@mui/material/IconButton';
import { setLanguage, useTranslation } from '../i18n';
import type { Language } from '../i18n';

export default function LanguageIconDropdown(props: IconButtonOwnProps) {
  const { language, t } = useTranslation();
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const open = Boolean(anchorEl);

  const choose = (next: Language) => () => {
    setLanguage(next);
    setAnchorEl(null);
  };

  return (
    <>
      <Tooltip title={t('Language')}>
        <IconButton
          {...props}
          size="small"
          disableRipple
          aria-label={t('Language')}
          aria-controls={open ? 'language-menu' : undefined}
          aria-haspopup="true"
          aria-expanded={open ? 'true' : undefined}
          onClick={(event) => setAnchorEl(event.currentTarget)}
        >
          <TranslateRoundedIcon />
        </IconButton>
      </Tooltip>
      <Menu
        id="language-menu"
        anchorEl={anchorEl}
        open={open}
        onClose={() => setAnchorEl(null)}
        onClick={() => setAnchorEl(null)}
        slotProps={{
          paper: {
            variant: 'outlined',
            elevation: 0,
            sx: { my: '4px' }
          }
        }}
        transformOrigin={{ horizontal: 'right', vertical: 'top' }}
        anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
      >
        <MenuItem selected={language === 'en'} onClick={choose('en')} lang="en">
          <ListItemIcon sx={{ minWidth: 28 }}>
            {language === 'en' ? <CheckRoundedIcon fontSize="small" /> : null}
          </ListItemIcon>
          <ListItemText>English</ListItemText>
        </MenuItem>
        <MenuItem selected={language === 'id'} onClick={choose('id')} lang="id">
          <ListItemIcon sx={{ minWidth: 28 }}>
            {language === 'id' ? <CheckRoundedIcon fontSize="small" /> : null}
          </ListItemIcon>
          <ListItemText>Bahasa Indonesia</ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
