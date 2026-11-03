import { extractUrls, normalizeUrl, detectSource } from '@shared/urls.ts';

test('extractUrls finds every link and trims trailing punctuation', () => {
  expect(extractUrls('자료 여기요 https://a.com/x). 그리고 http://b.kr/y, 끝'))
    .toEqual(['https://a.com/x', 'http://b.kr/y']);
  expect(extractUrls('링크 없음')).toEqual([]);
});
test('normalizeUrl strips tracking params, www/m, trailing slash', () => {
  expect(normalizeUrl('https://www.instagram.com/reel/ABC/?igsh=xyz&utm_source=ig'))
    .toBe('https://instagram.com/reel/ABC');
  expect(normalizeUrl('https://m.facebook.com/reel/123?mibextid=abc')).toBe('https://facebook.com/reel/123');
  expect(normalizeUrl('https://youtu.be/dQw4w9WgXcQ?si=zz')).toBe('https://youtube.com/watch?v=dQw4w9WgXcQ');
  expect(normalizeUrl('https://www.youtube.com/shorts/abc123?feature=share')).toBe('https://youtube.com/shorts/abc123');
  expect(normalizeUrl('https://shop.com/p?id=7&utm_medium=x')).toBe('https://shop.com/p?id=7');
});
test('detectSource uses domain first, then via', () => {
  expect(detectSource('https://www.threads.net/@a/post/1', 'share')).toBe('threads');
  expect(detectSource('https://www.threads.com/@a/post/1', 'share')).toBe('threads');
  expect(detectSource('https://fb.watch/abc', 'share')).toBe('facebook');
  expect(detectSource('https://youtu.be/x', 'paste')).toBe('youtube');
  expect(detectSource('https://smartstore.naver.com/x', 'paste')).toBe('dm');
  expect(detectSource('https://smartstore.naver.com/x', 'import_dm')).toBe('dm');
  expect(detectSource('https://smartstore.naver.com/x', 'share')).toBe('other');
});
