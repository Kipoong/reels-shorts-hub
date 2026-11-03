import type { PageMeta } from './types.ts';

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function metaContent(html: string, key: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (name?.toLowerCase() !== key) continue;
    const content = tag.match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i);
    const value = content?.[1] ?? content?.[2];
    if (value?.trim()) return decodeEntities(value);
  }
  return null;
}

export function parseMetaHtml(html: string): PageMeta {
  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  return {
    title: metaContent(html, 'og:title') ?? (titleTag?.trim() ? decodeEntities(titleTag) : null),
    description: metaContent(html, 'og:description') ?? metaContent(html, 'description'),
    thumbnailUrl: metaContent(html, 'og:image'),
  };
}

export async function fetchPageMeta(
  url: string,
  opts: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
): Promise<PageMeta | null> {
  const fetchFn = opts.fetchFn ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 3000);
  try {
    const isYoutube = /^https?:\/\/([^/]+\.)?(youtube\.com|youtu\.be)\//i.test(url);
    const target = isYoutube ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}` : url;
    const res = await fetchFn(target, { headers: { 'user-agent': USER_AGENT }, signal: controller.signal });
    if (!res.ok) return null;
    let meta: PageMeta;
    if (isYoutube) {
      const body = await res.json();
      meta = { title: body.title ?? null, description: null, thumbnailUrl: body.thumbnail_url ?? null };
    } else {
      meta = parseMetaHtml(await res.text());
    }
    return meta.title || meta.thumbnailUrl ? meta : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
