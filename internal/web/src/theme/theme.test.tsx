import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useColorScheme, useTheme } from '@mui/material/styles';
import { setLanguage } from '../i18n';
import AppTheme from './AppTheme';

function ModeProbe() {
  const { mode, setMode } = useColorScheme();
  return (
    <div>
      <span data-testid="mode">{mode ?? 'unset'}</span>
      <button type="button" onClick={() => setMode('dark')}>
        dark
      </button>
      <button type="button" onClick={() => setMode('light')}>
        light
      </button>
      <button type="button" onClick={() => setMode('system')}>
        system
      </button>
    </div>
  );
}

describe('AppTheme color mode', () => {
  it('defaults to system and persists light/dark selection', async () => {
    render(
      <AppTheme>
        <ModeProbe />
      </AppTheme>
    );

    await waitFor(() => {
      expect(screen.getByTestId('mode').textContent).toBe('system');
    });

    fireEvent.click(screen.getByText('dark'));
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-mui-color-scheme')).toBe('dark');
      expect(localStorage.getItem('mui-mode')).toBe('dark');
    });

    fireEvent.click(screen.getByText('light'));
    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-mui-color-scheme')).toBe('light');
      expect(localStorage.getItem('mui-mode')).toBe('light');
    });
  });
});

function LocaleProbe() {
  const theme = useTheme();
  const components = theme.components as
    | Record<string, { defaultProps?: { labelRowsPerPage?: string } }>
    | undefined;
  return (
    <span data-testid="mui-locale">
      {components?.MuiTablePagination?.defaultProps?.labelRowsPerPage ?? ''}
    </span>
  );
}

describe('AppTheme MUI locale', () => {
  it('switches MUI built-in locale text between Indonesian and English', async () => {
    setLanguage('id');
    render(
      <AppTheme>
        <LocaleProbe />
      </AppTheme>
    );

    await waitFor(() => {
      expect(screen.getByTestId('mui-locale').textContent).toBe('Baris per halaman:');
    });

    act(() => {
      setLanguage('en');
    });

    await waitFor(() => {
      expect(screen.getByTestId('mui-locale').textContent).toBe('');
    });
    setLanguage('en');
  });
});
