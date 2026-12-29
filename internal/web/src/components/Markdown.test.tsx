import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AppTheme from '../theme/AppTheme';
import MarkdownContent from './Markdown';

describe('MarkdownContent', () => {
  it('renders GitHub Flavored Markdown features', () => {
    const content = ['# Hello', '', '**bold** and ~~strike~~', '', '- [x] done', '', '| A | B |', '| - | - |', '| 1 | 2 |', '', '[link](https://example.com)'].join('\n');
    render(
      <AppTheme>
        <MarkdownContent content={content} />
      </AppTheme>
    );

    expect(screen.getByRole('heading', { name: 'Hello' })).toBeTruthy();
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.getByText('strike').tagName).toBe('DEL');
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('table')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'link' });
    expect(link.getAttribute('href')).toBe('https://example.com');
    expect(link.getAttribute('target')).toBe('_blank');
  });
});
