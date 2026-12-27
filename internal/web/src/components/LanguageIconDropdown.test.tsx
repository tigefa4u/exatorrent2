import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { language, setLanguage } from '../i18n';
import { get } from '../store';
import AppTheme from '../theme/AppTheme';
import LanguageIconDropdown from './LanguageIconDropdown';

describe('LanguageIconDropdown', () => {
  afterEach(() => {
    setLanguage('en');
  });

  it('renders beside the color-mode control and switches to Indonesian', async () => {
    setLanguage('en');
    render(
      <AppTheme>
        <LanguageIconDropdown />
      </AppTheme>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Language' }));
    const indonesian = await screen.findByRole('menuitem', { name: 'Bahasa Indonesia' });
    fireEvent.click(indonesian);

    await waitFor(() => {
      expect(get(language)).toBe('id');
      expect(localStorage.getItem('exa-language')).toBe('id');
      expect(document.documentElement.lang).toBe('id');
      expect(screen.getByRole('button', { name: 'Bahasa' })).toBeTruthy();
    });
  });
});
