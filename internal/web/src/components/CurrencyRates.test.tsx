import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import CurrencyRates, { findCurrencyMarker } from './CurrencyRates';

describe('CurrencyRates', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('detects supported currency markers as whole words', () => {
    expect(findCurrencyMarker('Harga dalam $IDR hari ini')).toBe('IDR');
    expect(findCurrencyMarker('$usd')).toBe('USD');
    expect(findCurrencyMarker('$EUR')).toBe('EUR');
    expect(findCurrencyMarker('$IDRX')).toBeNull();
    expect(findCurrencyMarker('IDR')).toBeNull();
  });

  it('fetches and displays Frankfurter rates for the marked currency', async () => {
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
        <CurrencyRates base="IDR" />
      </AppTheme>
    );

    await waitFor(() => expect(screen.getByText(/1 USD =/)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/api/rates?base=IDR');
    expect(screen.getByText('2026-12-29')).toBeTruthy();
    expect(screen.getByText(/1 EUR =/)).toBeTruthy();
    expect(screen.getByText(/1 SGD =/)).toBeTruthy();
  });

  it('renders direct rates for a non-IDR base', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          { date: '2026-12-29', base: 'USD', quote: 'IDR', rate: 18443 },
          { date: '2026-12-29', base: 'USD', quote: 'EUR', rate: 0.85 }
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppTheme>
        <CurrencyRates base="USD" />
      </AppTheme>
    );

    await waitFor(() => expect(screen.getByText(/1 USD = 18,443 IDR/)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/api/rates?base=USD');
    expect(screen.getByText(/1 USD = 0.85 EUR/)).toBeTruthy();
  });
});
