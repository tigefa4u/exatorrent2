import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import CurrencyRates, { hasIdrMarker } from './CurrencyRates';

describe('CurrencyRates', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('detects the $IDR marker only as a whole word', () => {
    expect(hasIdrMarker('Harga dalam $IDR hari ini')).toBe(true);
    expect(hasIdrMarker('$idr')).toBe(true);
    expect(hasIdrMarker('$IDRX')).toBe(false);
    expect(hasIdrMarker('IDR')).toBe(false);
  });

  it('fetches and displays Frankfurter IDR exchange rates', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          { date: '2026-12-29', base: 'IDR', quote: 'USD', rate: 0.0000625 },
          { date: '2026-12-29', base: 'IDR', quote: 'EUR', rate: 0.000058 },
          { date: '2026-12-29', base: 'IDR', quote: 'SGD', rate: 0.000083 }
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppTheme>
        <CurrencyRates />
      </AppTheme>
    );

    await waitFor(() => expect(screen.getByText(/1 USD =/)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('https://api.frankfurter.dev/v2/rates?base=IDR&quotes=USD,EUR,GBP,JPY,SGD,MYR,AUD,CAD,CHF,CNY');
    expect(screen.getByText('2026-12-29')).toBeTruthy();
    expect(screen.getByText(/1 EUR =/)).toBeTruthy();
    expect(screen.getByText(/1 SGD =/)).toBeTruthy();
  });
});
