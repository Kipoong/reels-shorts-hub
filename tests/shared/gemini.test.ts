import { geminiClassify } from '@shared/gemini.ts';

const reply = (text: string) => (async () =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }))) as unknown as typeof fetch;

test('maps verdicts and drops unknown categories', async () => {
  const fetchFn = reply(JSON.stringify([
    { key: 'a', category: '전자기기', suggestion: null },
    { key: 'b', category: null, suggestion: '반려동물' },
    { key: 'c', category: '없는카테고리', suggestion: null },
  ]));
  const m = await geminiClassify([{ key: 'a', text: '' }, { key: 'b', text: '' }, { key: 'c', text: '' }],
    ['전자기기', '생활용품'], { apiKey: 'k', model: 'm', fetchFn });
  expect(m.get('a')).toEqual({ category: '전자기기' });
  expect(m.get('b')).toEqual({ suggestion: '반려동물' });
  expect(m.has('c')).toBe(false);
});

test('sends the key in a header, never in the URL', async () => {
  let seenUrl = '';
  let seenKey: string | null = null;
  const fetchFn = (async (url: string, init: RequestInit) => {
    seenUrl = url;
    seenKey = new Headers(init.headers).get('x-goog-api-key');
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] } }] }));
  }) as unknown as typeof fetch;
  await geminiClassify([{ key: 'a', text: '' }], ['x'], { apiKey: 'AQ.secret', model: 'm', fetchFn });
  expect(seenUrl).not.toContain('AQ.secret');
  expect(seenKey).toBe('AQ.secret');
});

test('non-JSON reply yields empty map', async () => {
  const m = await geminiClassify([{ key: 'a', text: '' }], ['전자기기'], { apiKey: 'k', model: 'm', fetchFn: reply('죄송합니다') });
  expect(m.size).toBe(0);
});

test('HTTP error yields empty map', async () => {
  const fetchFn = (async () => new Response('quota', { status: 429 })) as unknown as typeof fetch;
  const m = await geminiClassify([{ key: 'a', text: '' }], ['전자기기'], { apiKey: 'k', model: 'm', fetchFn });
  expect(m.size).toBe(0);
});

test('splits into requests of at most 20', async () => {
  let calls = 0;
  const fetchFn = (async () => {
    calls++;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] } }] }));
  }) as unknown as typeof fetch;
  await geminiClassify(Array.from({ length: 45 }, (_, i) => ({ key: `${i}`, text: '' })), ['x'], { apiKey: 'k', model: 'm', fetchFn });
  expect(calls).toBe(3);
});
