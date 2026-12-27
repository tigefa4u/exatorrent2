import { useEffect, useState } from 'react';
import { Box, Divider, Stack, Typography } from '@mui/material';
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
import { useStore } from '../useStore';

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={0.5}
      sx={{ py: 0.75, justifyContent: 'space-between' }}
    >
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 500, wordBreak: 'break-all' }}>
        {value}
      </Typography>
    </Stack>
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

  return (
    <Page title={t('Stats')}>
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
          <Stack divider={<Divider flexItem />}>
            <StatRow label={t('Arch')} value={info.arch} />
            <StatRow label={t('CPU Model')} value={info.cpumodel} />
            <StatRow label={t('Go Version')} value={info.goversion} />
            <StatRow label={t('Hostname')} value={info.hostname} />
            <StatRow label={t('CPU No')} value={String(info.numbercpu)} />
            <StatRow label={t('OS')} value={info.os} />
            <StatRow label={t('Platform')} value={info.platform} />
            <StatRow
              label={t('Started at')}
              value={formatDate(info.startedat)}
            />
            <StatRow label={t('Total Mem')} value={fileSize(info.totalmem)} />
          </Stack>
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
        <Stack divider={<Divider flexItem />}>
          <StatRow label={t('CPU Cycles')} value={formatNumber(safeNumber(stats.cpucycles))} />
          <StatRow label={t('Disk Free')} value={fileSize(stats.diskfree)} />
          <StatRow
            label={t('Disk Free(Bytes)')}
            value={String(safeNumber(stats.diskfree))}
          />
          <StatRow
            label={t('Disk Percent')}
            value={`${formatNumber(safeNumber(stats.diskpercent))} %`}
          />
          <StatRow
            label={t('Memory Percent')}
            value={`${formatNumber(safeNumber(stats.mempercent))} %`}
          />
          <StatRow label={t('Go Mem')} value={fileSize(stats.gomem)} />
          <StatRow label={t('Go Mem(sys)')} value={fileSize(stats.gomemsys)} />
          <StatRow label={t('Goroutines')} value={formatNumber(safeNumber(stats.goroutines))} />
        </Stack>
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
            variant="body2"
            sx={{ m: 0, whiteSpace: 'pre', fontFamily: 'monospace', fontSize: 13 }}
          >
            {torcText}
          </Typography>
        </Box>
      </Section>
    </Page>
  );
}
