import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AppTheme from '../theme/AppTheme';
import Section from './Section';

function renderSection() {
  return render(
    <AppTheme>
      <Section title="Files" onRefresh={vi.fn()}>
        <p>Section content</p>
      </Section>
    </AppTheme>
  );
}

describe('Section', () => {
  it('keeps content unmounted while collapsed and expands from the heading button', () => {
    renderSection();
    expect(screen.getByRole('heading', { name: 'Files' })).toBeTruthy();
    expect(screen.queryByText('Section content')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Expand Files' }));
    expect(screen.getByText('Section content')).toBeTruthy();
  });

  it('renders the refresh action outside the toggle button', () => {
    renderSection();
    const toggle = screen.getByRole('button', { name: 'Expand Files' });
    const refresh = screen.getByRole('button', { name: 'Refresh Files' });
    expect(toggle.contains(refresh)).toBe(false);
  });
});
