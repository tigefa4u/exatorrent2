import { afterEach, describe, expect, it } from 'vitest';
import { get } from '../store';
import {
  formatDate,
  formatNumber,
  language,
  setLanguage,
  t,
  translateServerMessage
} from './index';

describe('localization', () => {
  afterEach(() => {
    setLanguage('en');
  });

  it('translates UI strings and interpolates values', () => {
    setLanguage('id');
    expect(t('Dashboard')).toBe('Dasbor');
    expect(t('{{count}} active', { count: 2 })).toBe('2 aktif');
    expect(t('Version: {{version}}', { version: 'v1.0.0' })).toBe('Versi: v1.0.0');
    expect(t('Missing key')).toBe('Missing key');
  });

  it('translates common server messages and dynamic patterns', () => {
    setLanguage('id');
    expect(translateServerMessage('Torrent Started')).toBe('Torrent dimulai');
    expect(translateServerMessage('Deleted 3 trackers from TrackerDB')).toBe(
      'Menghapus 3 tracker dari TrackerDB'
    );
    expect(translateServerMessage('Filemovie.mp4 Deleted')).toBe('File movie.mp4 dihapus');
    expect(translateServerMessage('alice User Removed')).toBe('Pengguna alice dihapus');
    expect(translateServerMessage('changed usertype of bob to admin')).toBe(
      'Tipe pengguna bob diubah menjadi admin'
    );

    setLanguage('en');
    expect(translateServerMessage('Torrent Started')).toBe('Torrent Started');
  });

  it('formats numbers and dates using the selected locale', () => {
    setLanguage('id');
    expect(formatNumber(1234.5, 2)).toBe('1.234,50');
    expect(formatDate('not-a-date')).toBe('');
    expect(formatDate('2026-01-02T03:04:05Z')).not.toBe('');

    setLanguage('en');
    expect(formatNumber(1234.5, 2)).toBe('1,234.50');
  });

  it('persists the selected language and updates the document language', () => {
    setLanguage('id');
    expect(get(language)).toBe('id');
    expect(localStorage.getItem('exa-language')).toBe('id');
    expect(document.documentElement.lang).toBe('id');

    setLanguage('en');
    expect(get(language)).toBe('en');
    expect(localStorage.getItem('exa-language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
