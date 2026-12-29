import { useEffect, useState } from 'react';
import { Box, Chip, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from '../i18n';

const QUOTES = ['USD', 'EUR', 'GBP', 'JPY', 'SGD', 'MYR', 'AUD', 'CAD', 'CHF', 'CNY'];
const FRANKFURTER_URL = `https://api.frankfurter.dev/v2/rates?base=IDR&quotes=${QUOTES.join(',')}`;
const IDR_MARKER = /(?:^|[^A-Za-z0-9_])\$IDR(?=$|[^A-Za-z0-9_])/i;

export interface FrankfurterRate {
  date: string;
  base: string;
  quote: string;
  rate: number;
}

export function hasIdrMarker(content: string): boolean {
  return IDR_MARKER.test(content);
}

let ratesPromise: Promise<FrankfurterRate[]> | null = null;

function loadRates(): Promise<FrankfurterRate[]> {
  if (!ratesPromise) {
    ratesPromise = fetch(FRANKFURTER_URL)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Could not load exchange rates');
        }
        const data = await res.json();
        if (!Array.isArray(data)) {
          throw new Error('Could not load exchange rates');
        }
        const order = new Map(QUOTES.map((quote, index) => [quote, index]));
        return (data as FrankfurterRate[]).filter((entry) => entry && typeof entry.quote === 'string' && typeof entry.rate === 'number' && Number.isFinite(entry.rate) && entry.rate > 0).sort((a, b) => (order.get(a.quote) ?? QUOTES.length) - (order.get(b.quote) ?? QUOTES.length));
      })
      .catch((err) => {
        ratesPromise = null;
        throw err;
      });
  }
  return ratesPromise;
}

function formatIdrPerUnit(quote: string, rate: number): string {
  const perUnit = 1 / rate;
  const formatted = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: perUnit >= 100 ? 2 : 4
  }).format(perUnit);
  return `1 ${quote} = ${formatted} IDR`;
}

export default function CurrencyRates() {
  const { t } = useTranslation();
  const [rates, setRates] = useState<FrankfurterRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadRates()
      .then((data) => {
        if (cancelled) {
          return;
        }
        setRates(data);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setError(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const date = rates[0]?.date;

  return (
    <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <Typography variant="caption" sx={{ fontWeight: 700 }}>
            {t('IDR exchange rates')}
          </Typography>
          {date ? (
            <Typography variant="caption" color="text.secondary">
              {date}
            </Typography>
          ) : null}
        </Stack>
        {loading ? (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <CircularProgress size={16} />
            <Typography variant="caption" color="text.secondary">
              {t('Loading exchange rates…')}
            </Typography>
          </Stack>
        ) : error ? (
          <Typography variant="caption" color="error">
            {t('Could not load exchange rates.')}
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {rates.map((entry) => (
              <Chip key={entry.quote} size="small" variant="outlined" label={formatIdrPerUnit(entry.quote, entry.rate)} />
            ))}
          </Box>
        )}
        <Typography variant="caption" color="text.secondary">
          {t('Rates from Frankfurter')}
        </Typography>
      </Stack>
    </Paper>
  );
}
