import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import HubRoundedIcon from '@mui/icons-material/HubRounded';
import MemoryRoundedIcon from '@mui/icons-material/MemoryRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import SpeedRoundedIcon from '@mui/icons-material/SpeedRounded';
import StorageRoundedIcon from '@mui/icons-material/StorageRounded';
import { Box, Button, Card, CardContent, CircularProgress, Stack, Typography } from '@mui/material';
import DefinitionTable from '../components/DefinitionTable';
import Page from '../components/Page';
import Section from '../components/Section';
import { formatDate, formatNumber, useTranslation } from '../i18n';
import {
  fileSize,
  hasMachinfo,
  isAdmin,
  machinfo,
  machstats,
  safeNumber,
  Send,
  torcstatus
} from '../partials/core';
import slocation from '../slocation';
import { useAnimatedNumber } from '../useAnimatedNumber';
import { useStore } from '../useStore';

type MetricColor = 'primary' | 'warning' | 'error';

const statCardSx = {
  height: '100%',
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
} as const;

function clampPercent(value: number | null | undefined): number {
  return Math.min(100, Math.max(0, safeNumber(value)));
}

function metricColor(value: number): MetricColor {
  if (value >= 90) return 'error';
  if (value >= 75) return 'warning';
  return 'primary';
}

function RingStat({
  icon,
  label,
  value,
  caption
}: {
  icon: ReactNode;
  label: string;
  value: number;
  caption: string;
}) {
  const animated = useAnimatedNumber(value);
  const color = metricColor(animated);

  return (
    <Card variant="outlined" sx={statCardSx}>
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
            {label}
          </Typography>
          <Box sx={{ color: `${color}.main`, display: 'inline-flex' }}>{icon}</Box>
        </Stack>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mt: 1.5 }}>
          <Box sx={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
            <CircularProgress
              variant="determinate"
              value={animated}
              size={86}
              thickness={5.5}
              color={color}
              enableTrackSlot
              aria-label={label}
              sx={{ '& .MuiCircularProgress-track': { opacity: 0.5 } }}
            />
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
              <Typography
                variant="body1"
                component="p"
                sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {formatNumber(animated, 1)}%
              </Typography>
            </Box>
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-word' }}>
            {caption}
          </Typography>
        </Stack>
      </CardContent>
    </Card>
  );
}

function RuntimeStat({
  goroutines,
  goMem,
  goMemSys
}: {
  goroutines: number;
  goMem: number;
  goMemSys: number;
}) {
  const { t } = useTranslation();
  const animated = useAnimatedNumber(goroutines);

  return (
    <Card variant="outlined" sx={statCardSx}>
      <CardContent sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
            {t('Goroutines')}
          </Typography>
          <Box sx={{ color: 'primary.main', display: 'inline-flex' }}>
            <HubRoundedIcon fontSize="small" />
          </Box>
        </Stack>
        <Typography
          variant="h4"
          component="p"
          sx={{ fontWeight: 700, mt: 1.5, fontVariantNumeric: 'tabular-nums' }}>
          {formatNumber(animated)}
        </Typography>
        <Stack direction="row" spacing={2} sx={{ mt: 'auto', pt: 1.5, flexWrap: 'wrap', rowGap: 1 }}>
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {t('Go Mem')}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {fileSize(goMem)}
            </Typography>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {t('Go Mem(sys)')}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {fileSize(goMemSys)}
            </Typography>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}

export default function Stats() {
  const { t } = useTranslation();
  const admin = useStore(isAdmin);
  const hasInfo = useStore(hasMachinfo);
  const info = useStore(machinfo);
  const stats = useStore(machstats);
  const clientStatus = useStore(torcstatus);

  const [infoOpen, setInfoOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [torcOpen, setTorcOpen] = useState(false);

  useEffect(() => {
    if (!admin) {
      slocation.goto('/');
    }
  }, [admin]);

  useEffect(() => {
    Send({ command: 'machstats', aop: 1 });
    Send({ command: 'torcstatus', aop: 1 });
  }, []);

  const torcText =
    typeof clientStatus === 'string'
      ? clientStatus
      : (JSON.stringify(clientStatus, null, 2) ?? '');

  const cpuPercent = clampPercent(stats.cpucycles);
  const memoryPercent = clampPercent(stats.mempercent);
  const diskPercent = clampPercent(stats.diskpercent);

  const refreshStats = () => {
    Send({ command: 'machstats', aop: 1 });
    Send({ command: 'torcstatus', aop: 1 });
  };

  return (
    <Page
      title={t('Stats')}
      description={t('Live resource usage and client status.')}
      actions={
        <Button variant="outlined" startIcon={<RefreshRoundedIcon />} onClick={refreshStats}>
          {t('Refresh')}
        </Button>
      }>
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: {
            xs: '1fr',
            sm: 'repeat(2, minmax(0, 1fr))',
            lg: 'repeat(4, minmax(0, 1fr))'
          }
        }}>
        <RingStat
          icon={<SpeedRoundedIcon fontSize="small" />}
          label={t('Server CPU')}
          value={cpuPercent}
          caption={t('Current CPU load')}
        />
        <RingStat
          icon={<MemoryRoundedIcon fontSize="small" />}
          label={t('Server memory')}
          value={memoryPercent}
          caption={t('Current memory usage')}
        />
        <RingStat
          icon={<StorageRoundedIcon fontSize="small" />}
          label={t('Disk used')}
          value={diskPercent}
          caption={t('Free: {{size}}', { size: fileSize(stats.diskfree) })}
        />
        <RuntimeStat
          goroutines={safeNumber(stats.goroutines)}
          goMem={stats.gomem}
          goMemSys={stats.gomemsys}
        />
      </Box>

      <Section
        title={t('Device Info')}
        expanded={infoOpen}
        onExpandedChange={(expanded) => {
          setInfoOpen(expanded);
          if (expanded && !hasInfo) {
            Send({ command: 'machinfo', aop: 1 });
          }
        }}
      >
        {hasInfo ? (
          <DefinitionTable
            caption={t('Device Info')}
            rows={[
              { label: t('Arch'), value: info.arch },
              { label: t('CPU Model'), value: info.cpumodel },
              { label: t('Go Version'), value: info.goversion },
              { label: t('Hostname'), value: info.hostname },
              { label: t('CPU No'), value: String(info.numbercpu) },
              { label: t('OS'), value: info.os },
              { label: t('Platform'), value: info.platform },
              { label: t('Started at'), value: formatDate(info.startedat) },
              { label: t('Total Mem'), value: fileSize(info.totalmem) }
            ]}
          />
        ) : (
          <Typography variant="body2" color="text.secondary">
            {t('Loading device information…')}
          </Typography>
        )}
      </Section>

      <Section
        title={t('Device Stats')}
        expanded={statsOpen}
        onExpandedChange={(expanded) => {
          setStatsOpen(expanded);
          if (expanded) {
            Send({ command: 'machstats', aop: 1 });
          }
        }}
        onRefresh={
          statsOpen
            ? () => {
                Send({ command: 'machstats', aop: 1 });
              }
            : undefined
        }
        refreshLabel={t('Refresh device stats')}
      >
        <DefinitionTable
          caption={t('Device Stats')}
          rows={[
            {
              label: t('CPU Cycles'),
              value: formatNumber(safeNumber(stats.cpucycles))
            },
            { label: t('Disk Free'), value: fileSize(stats.diskfree) },
            {
              label: t('Disk Free(Bytes)'),
              value: String(safeNumber(stats.diskfree))
            },
            {
              label: t('Disk Percent'),
              value: `${formatNumber(safeNumber(stats.diskpercent))} %`
            },
            {
              label: t('Memory Percent'),
              value: `${formatNumber(safeNumber(stats.mempercent))} %`
            },
            { label: t('Go Mem'), value: fileSize(stats.gomem) },
            { label: t('Go Mem(sys)'), value: fileSize(stats.gomemsys) },
            {
              label: t('Goroutines'),
              value: formatNumber(safeNumber(stats.goroutines))
            }
          ]}
        />
      </Section>

      <Section
        title={t('Torrent Client Status')}
        expanded={torcOpen}
        onExpandedChange={(expanded) => {
          setTorcOpen(expanded);
          if (expanded) {
            Send({ command: 'torcstatus', aop: 1 });
          }
        }}
        onRefresh={
          torcOpen
            ? () => {
                Send({ command: 'torcstatus', aop: 1 });
              }
            : undefined
        }
        refreshLabel={t('Refresh torrent client status')}
      >
        <Box
          sx={{
            bgcolor: 'action.hover',
            borderRadius: 1,
            p: 1.5,
            overflowX: 'auto'
          }}
        >
          <Typography
            component="pre"
            variant="mono"
            sx={{ m: 0, whiteSpace: 'pre' }}
          >
            {torcText}
          </Typography>
        </Box>
      </Section>
    </Page>
  );
}
