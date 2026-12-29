import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AppTheme from '../theme/AppTheme';
import DefinitionTable from './DefinitionTable';

describe('DefinitionTable', () => {
  it('renders label/value rows as a semantic table with an accessible caption', () => {
    render(
      <AppTheme>
        <DefinitionTable
          caption="Torrent statistics"
          rows={[
            { label: 'Total Peers', value: '12' },
            { label: 'Seed Ratio', value: '1.25000' }
          ]}
        />
      </AppTheme>
    );

    expect(screen.getByRole('table', { name: 'Torrent statistics' })).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: 'Total Peers' })).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: 'Seed Ratio' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '12' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '1.25000' })).toBeTruthy();
  });
});
