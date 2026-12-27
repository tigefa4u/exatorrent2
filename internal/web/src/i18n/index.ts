import { useMemo } from 'react';
import { get, writable } from '../store';
import { useStore } from '../useStore';
import { idTranslations } from './translations';

export type Language = 'en' | 'id';
type Params = Record<string, string | number>;
export type Translate = (key: string, params?: Params) => string;

const STORAGE_KEY = 'exa-language';

function browserLanguage(): Language {
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('id')) {
    return 'id';
  }
  return 'en';
}

function storedLanguage(): Language {
  if (typeof window === 'undefined') {
    return 'en';
  }
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'id' || stored === 'en') {
      return stored;
    }
  } catch (err) {
    console.warn('Could not read the stored language', err);
  }
  return browserLanguage();
}

export const language = writable<Language>(storedLanguage());

function syncDocumentLanguage(next: Language) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
  }
}

syncDocumentLanguage(get(language));

export function setLanguage(next: Language) {
  language.set(next);
  syncDocumentLanguage(next);
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch (err) {
    console.warn('Could not persist the selected language', err);
  }
}

export function currentLocale(lang: Language = get(language)): string {
  return lang === 'id' ? 'id-ID' : 'en-US';
}

export function translate(lang: Language, key: string, params?: Params): string {
  const template = lang === 'id' ? idTranslations[key] ?? key : key;
  if (!params) {
    return template;
  }
  return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match
  );
}

export function t(key: string, params?: Params): string {
  return translate(get(language), key, params);
}

export function useTranslation(): { language: Language; t: Translate; locale: string } {
  const lang = useStore(language);
  const tFn = useMemo<Translate>(
    () => (key, params) => translate(lang, key, params),
    [lang]
  );
  return { language: lang, t: tFn, locale: currentLocale(lang) };
}

export function formatNumber(value: number, digits?: number, lang: Language = get(language)): string {
  const options =
    digits === undefined
      ? undefined
      : { minimumFractionDigits: digits, maximumFractionDigits: digits };
  return value.toLocaleString(currentLocale(lang), options);
}

export function formatDate(value: string | number | Date, lang: Language = get(language)): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString(currentLocale(lang));
}

export function translateServerMessage(message: string, lang: Language = get(language)): string {
  if (lang !== 'id' || !message) {
    return message;
  }
  const deletedTrackers = /^Deleted (\d+) trackers from TrackerDB$/.exec(message);
  if (deletedTrackers) {
    return `Menghapus ${deletedTrackers[1]} tracker dari TrackerDB`;
  }
  const fileDeleted = /^File(.+) Deleted$/.exec(message);
  if (fileDeleted) {
    return `File ${fileDeleted[1]} dihapus`;
  }
  const userRemoved = /^(.+) User Removed$/.exec(message);
  if (userRemoved) {
    return `Pengguna ${userRemoved[1]} dihapus`;
  }
  const changedType = /^changed usertype of (.+) to (.+)$/.exec(message);
  if (changedType) {
    return `Tipe pengguna ${changedType[1]} diubah menjadi ${changedType[2]}`;
  }
  return idTranslations[message] ?? message;
}
