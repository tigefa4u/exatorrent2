import { useEffect, useState } from 'react';
import { Box, Chip, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from '../i18n';

const SUPPORTED_CURRENCIES = ['IDR', 'USD', 'EUR', 'GBP', 'JPY', 'SGD', 'MYR', 'AUD', 'CAD', 'CHF', 'CNY'];
const CURRENCY_MARKER = /(?:^|[^A-Za-z0-9_])\$([A-Za-z]{3})(?=$|[^A-Za-z0-9_])/g;
const ratesPromises = new Map<string, Promise<FrankfurterRate[]>>();

export interface FrankfurterRate {
  date: string;
  base: string;
  quote: string;
  rate: number;
}

export function findCurrencyMarker(content: string): string | null {
  for (const match of content.matchAll(CURRENCY_MARKER)) {
    const code = match[1].toUpperCase();
    if (SUPPORTED_CURRENCIES.includes(code)) {
      return code;
    }
  }
  return null;
}

function loadRates(base: string): Promise<FrankfurterRate[]> {
  let promise = ratesPromises.get(base);
  if (!promise) {
    promise = fetch(`/api/rates?base=${encodeURIComponent(base)}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Could not load exchange rates');
        }
        const data = await res.json();
        if (!Array.isArray(data)) {
          throw new Error('Could not load exchange rates');
        }
        return (data as FrankfurterRate[]).filter(
          (entry) => entry && typeof entry.quote === 'string' && typeof entry.rate === 'number' && Number.isFinite(entry.rate) && entry.rate > 0
        );
      })
      .catch((err) => {
        ratesPromises.delete(base);
        throw err;
      });
    ratesPromises.set(base, promise);
  }
  return promise;
}

function formatRate(base: string, quote: string, rate: number): string {
  const perUnit = base === 'IDR' ? 1 / rate : rate;
  const formatted = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: perUnit >= 100 ? 2 : 4
  }).format(perUnit);
  return base === 'IDR' ? `1 ${quote} = ${formatted} IDR` : `1 ${base} = ${formatted} ${quote}`;
}

export default function CurrencyRates({ base }: { base: string }) {
  const { t } = useTranslation();
  const [rates, setRates] = useState<FrankfurterRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    loadRates(base)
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
  }, [base]);

  const date = rates[0]?.date;

  return (
    <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <Typography variant="caption" sx={{ fontWeight: 700 }}>
            {t('{{base}} exchange rates', { base })}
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
              <Chip key={entry.quote} size="small" variant="outlined" label={formatRate(base, entry.quote, entry.rate)} />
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
