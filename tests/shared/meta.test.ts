import { parseMetaHtml, fetchPageMeta } from '@shared/meta.ts';

test('parseMetaHtml prefers og tags, falls back to <title>', () => {
  expect(parseMetaHtml('<meta property="og:title" content="무선 충전기"><meta property="og:image" content="https://i/x.jpg"><title>t</title>'))
    .toEqual({ title: '무선 충전기', description: null, thumbnailUrl: 'https://i/x.jpg' });
  expect(parseMetaHtml('<title>그냥 제목</title>')).toEqual({ title: '그냥 제목', description: null, thumbnailUrl: null });
});

test('parseMetaHtml handles content-before-property and entities', () => {
  expect(parseMetaHtml('<meta content="A &amp; B" property="og:title"><meta name="description" content="설명">'))
    .toEqual({ title: 'A & B', description: '설명', thumbnailUrl: null });
});

test('fetchPageMeta uses youtube oembed and returns null on failure', async () => {
  const seen: string[] = [];
  const ok = async (u: string) => {
    seen.push(u);
    return new Response(JSON.stringify({ title: '쇼츠', thumbnail_url: 'https://y/t.jpg' }));
  };
  expect(await fetchPageMeta('https://youtube.com/shorts/abc', { fetchFn: ok as unknown as typeof fetch }))
    .toEqual({ title: '쇼츠', description: null, thumbnailUrl: 'https://y/t.jpg' });
  expect(seen[0]).toContain('youtube.com/oembed');
  const bad = async () => new Response('', { status: 403 });
  expect(await fetchPageMeta('https://instagram.com/reel/x', { fetchFn: bad as unknown as typeof fetch })).toBeNull();
});
