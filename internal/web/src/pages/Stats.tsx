import { useEffect, useState } from 'react';
import { Box, Typography } from '@mui/material';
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
import { useStore } from '../useStore';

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
