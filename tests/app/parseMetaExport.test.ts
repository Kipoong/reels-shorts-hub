import JSZip from 'jszip';
import { parseMetaExport } from '../../src/features/add/parseMetaExport';
import { fixMetaEncoding } from '../../src/features/add/fixMetaEncoding';

const mojibake = (s: string) => String.fromCharCode(...new TextEncoder().encode(s));

test('fixMetaEncoding restores double-encoded Korean and leaves normal text', () => {
  expect(fixMetaEncoding(mojibake('충전기 자료'))).toBe('충전기 자료');
  expect(fixMetaEncoding('이미 정상')).toBe('이미 정상');
});

test('parses saved posts and DM links, dedupes, ignores unrelated', async () => {
  const zip = new JSZip();
  zip.file('your_instagram_activity/saved/saved_posts.json', JSON.stringify({
    saved_saved_media: [{ title: 'shop_kr', string_map_data: { 'Saved on': { href: 'https://www.instagram.com/reel/AAA/' } } }],
  }));
  zip.file('your_instagram_activity/messages/inbox/shop_1/message_1.json', JSON.stringify({
    messages: [
      { content: mojibake('자료입니다 https://smartstore.naver.com/x?utm_source=ig') },
      { content: '고마워요' },
      { share: { link: 'https://instagram.com/reel/AAA?igsh=1' } },
    ],
  }));
  zip.file('personal_information/profile.json', JSON.stringify({ name: 'x' }));
  const r = await parseMetaExport(await zip.generateAsync({ type: 'arraybuffer' }));
  expect(r.inputs.map(i => [i.url, i.via])).toEqual([
    ['https://www.instagram.com/reel/AAA/', 'import_saved'],
    ['https://smartstore.naver.com/x?utm_source=ig', 'import_dm'],
  ]);
  expect(r.inputs[0].text).toBe('shop_kr');
  expect(r.inputs[1].text).toBe('자료입니다 https://smartstore.naver.com/x?utm_source=ig');
  expect(r.unrecognizedFiles).toBe(0);
  expect(r.isHtmlExport).toBe(false);
});

test('counts saved/messages files with no links as unrecognized', async () => {
  const zip = new JSZip();
  zip.file('your_facebook_activity/saved_items/your_saved_items.json', JSON.stringify({ saves_v2: [] }));
  const r = await parseMetaExport(await zip.generateAsync({ type: 'arraybuffer' }));
  expect(r.unrecognizedFiles).toBe(1);
});

test('flags HTML-format exports', async () => {
  const zip = new JSZip();
  zip.file('your_instagram_activity/saved/saved_posts.html', '<html></html>');
  const r = await parseMetaExport(await zip.generateAsync({ type: 'arraybuffer' }));
  expect(r.isHtmlExport).toBe(true);
  expect(r.inputs).toEqual([]);
});

test('message threads without links are normal, not unrecognized', async () => {
  const zip = new JSZip();
  zip.file('your_instagram_activity/messages/inbox/friend_2/message_1.json', JSON.stringify({ messages: [{ content: '안녕' }] }));
  zip.file('your_instagram_activity/messages/odd.json', JSON.stringify({ foo: 1 }));
  const r = await parseMetaExport(await zip.generateAsync({ type: 'arraybuffer' }));
  expect(r.unrecognizedFiles).toBe(1);
});
