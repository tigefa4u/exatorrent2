import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import {
  Box,
  Card,
  Collapse,
  Divider,
  IconButton,
  Stack,
  Tooltip,
  Typography
} from '@mui/material';
import { useTranslation } from '../i18n';

interface SectionProps {
  title: string;
  icon?: ReactNode;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onRefresh?: () => void;
  refreshLabel?: string;
  actions?: ReactNode;
  children: ReactNode;
}

export default function Section({
  title,
  icon,
  defaultExpanded = false,
  expanded,
  onExpandedChange,
  onRefresh,
  refreshLabel,
  actions,
  children
}: SectionProps) {
  const { t } = useTranslation();
  const contentId = useId();
  const [innerExpanded, setInnerExpanded] = useState(defaultExpanded);
  const isExpanded = expanded ?? innerExpanded;
  const refreshAriaLabel = refreshLabel ?? t('Refresh {{title}}', { title });
  const toggleLabel = isExpanded
    ? t('Collapse {{title}}', { title })
    : t('Expand {{title}}', { title });

  const toggle = () => {
    const next = !isExpanded;
    setInnerExpanded(next);
    onExpandedChange?.(next);
  };

  return (
    <Card variant="outlined" sx={{ mb: 2, overflow: 'hidden' }}>
      <Stack direction="row" spacing={1.5} sx={{ p: 2, alignItems: 'center' }}>
        {icon}
        <Typography variant="subtitle1" component="h2" sx={{ flexGrow: 1, fontWeight: 600 }}>
          {title}
        </Typography>
        {onRefresh ? (
          <Tooltip title={refreshAriaLabel}>
            <IconButton size="small" onClick={onRefresh} aria-label={refreshAriaLabel}>
              <RefreshRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
        {actions}
        <IconButton
          size="small"
          onClick={toggle}
          aria-expanded={isExpanded}
          aria-controls={contentId}
          aria-label={toggleLabel}
        >
          <ExpandMoreRoundedIcon
            sx={{
              transition: 'transform 150ms',
              transform: isExpanded ? 'rotate(180deg)' : 'none'
            }}
          />
        </IconButton>
      </Stack>
      <Collapse in={isExpanded} timeout="auto" unmountOnExit>
        <Divider />
        <Box id={contentId} sx={{ p: 2 }}>
          {children}
        </Box>
      </Collapse>
    </Card>
  );
}
