import type { Source, Via } from './types.ts';

const TRACKING_PARAMS = new Set(['igsh', 'igshid', 'si', 'fbclid', 'mibextid', 'feature', 'ref']);
const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/g;
const TRAILING_PUNCTUATION = /[).,!?;:\]}>'"」』。、]+$/;

export function extractUrls(text: string): string[] {
  return (text.match(URL_PATTERN) ?? []).map((u) => u.replace(TRAILING_PUNCTUATION, ''));
}

function bareHost(host: string): string {
  return host.toLowerCase().replace(/^(www\.|m\.)/, '');
}

export function normalizeUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  let host = bareHost(u.hostname);
  let path = u.pathname;
  if (host === 'youtu.be') {
    const id = path.slice(1).split('/')[0];
    host = 'youtube.com';
    path = '/watch';
    u.searchParams.set('v', id);
  }
  const kept = [...u.searchParams].filter(([k]) => !k.startsWith('utm_') && !TRACKING_PARAMS.has(k));
  const query = kept.length ? '?' + new URLSearchParams(kept).toString() : '';
  path = path.replace(/\/+$/, '');
  return `${u.protocol}//${host}${path}${query}`;
}

const DOMAIN_SOURCES: [RegExp, Source][] = [
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/, 'facebook'],
  [/(^|\.)threads\.(net|com)$/, 'threads'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
];

export function detectSource(url: string, via: Via): Source {
  let host = '';
  try {
    host = bareHost(new URL(url).hostname);
  } catch {
    // 잘못된 URL은 유입 경로로만 판단
  }
  for (const [pattern, source] of DOMAIN_SOURCES) {
    if (pattern.test(host)) return source;
  }
  return via === 'paste' || via === 'import_dm' ? 'dm' : 'other';
}
