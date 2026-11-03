import { processInputs } from '@shared/pipeline.ts';
import { fakeDeps } from './fakeDeps';

const cats = [{ id: 'e', name: '전자기기', keywords: ['충전기'] }, { id: 'l', name: '생활용품', keywords: ['수납'] }];
const live = { dryRun: false, fetchMetaInline: false };

test('dedupes within batch and against existing', async () => {
  const deps = fakeDeps({ categories: cats, existing: { 'https://instagram.com/reel/OLD': { id: 'x', categoryId: 'l' } } });
  const r = await processInputs([
    { url: 'https://instagram.com/reel/NEW?igsh=1', text: '충전기', via: 'paste' },
    { url: 'https://www.instagram.com/reel/NEW/', text: '충전기', via: 'paste' },
    { url: 'https://instagram.com/reel/OLD?igsh=2', via: 'paste' },
  ], deps, live);
  expect(r.map((x) => x.status)).toEqual(['saved', 'duplicate']);
  expect(r[1]).toMatchObject({ existingId: 'x', categoryId: 'l', normalizedUrl: 'https://instagram.com/reel/OLD' });
  expect(deps.inserted).toHaveLength(1);
  expect(deps.inserted[0]).toMatchObject({ categoryId: 'e', classifiedBy: 'keyword', metaStatus: 'pending', source: 'instagram' });
});

test('ambiguous goes to AI once; AI failure leaves unclassified', async () => {
  const deps = fakeDeps({ categories: cats, ai: async () => { throw new Error('quota'); } });
  const r = await processInputs([{ url: 'https://a.com/1', text: '?', via: 'share' }, { url: 'https://a.com/2', via: 'share' }], deps, live);
  expect(deps.aiCalls).toBe(1);
  expect(r.every((x) => x.status === 'saved' && x.item.categoryId === null && x.item.classifiedBy === 'none')).toBe(true);
});

test('AI category name maps to id', async () => {
  const deps = fakeDeps({ categories: cats, ai: async () => new Map([['https://a.com/1', { category: '생활용품' }]]) });
  await processInputs([{ url: 'https://a.com/1', via: 'share' }], deps, live);
  expect(deps.inserted[0]).toMatchObject({ categoryId: 'l', classifiedBy: 'ai' });
});

test('no AI call when keywords decide everything', async () => {
  const deps = fakeDeps({ categories: cats });
  await processInputs([{ url: 'https://a.com/1', text: '충전기', via: 'share' }], deps, live);
  expect(deps.aiCalls).toBe(0);
});

test('AI suggestion is stored after insert, not in dryRun', async () => {
  const ai = async () => new Map([['https://a.com/1', { suggestion: '반려동물' }]]);
  const liveDeps = fakeDeps({ categories: cats, ai });
  await processInputs([{ url: 'https://a.com/1', via: 'share' }], liveDeps, live);
  expect(liveDeps.suggestions).toEqual([['반려동물', liveDeps.inserted[0].id]]);
  const dry = fakeDeps({ categories: cats, ai });
  const r = await processInputs([{ url: 'https://a.com/1', via: 'share' }], dry, { dryRun: true, fetchMetaInline: false });
  expect(r[0]).toMatchObject({ status: 'preview', suggestion: '반려동물' });
  expect(dry.inserted).toHaveLength(0);
  expect(dry.suggestions).toHaveLength(0);
});

test('explicit categoryId from preview is respected', async () => {
  const deps = fakeDeps({ categories: cats });
  await processInputs([
    { url: 'https://a.com/3', text: '충전기', via: 'import_dm', categoryId: 'l' },
    { url: 'https://a.com/5', text: '충전기', via: 'import_dm', categoryId: null },
  ], deps, live);
  expect(deps.inserted[0]).toMatchObject({ categoryId: 'l', classifiedBy: 'manual', source: 'dm' });
  expect(deps.inserted[1]).toMatchObject({ categoryId: null, classifiedBy: 'none' });
  expect(deps.aiCalls).toBe(0);
});

test('inline meta feeds classification; failure marks failed', async () => {
  const deps = fakeDeps({ categories: cats, meta: async () => ({ title: '고속 충전기', description: null, thumbnailUrl: null }) });
  await processInputs([{ url: 'https://a.com/4', via: 'share' }], deps, { dryRun: false, fetchMetaInline: true });
  expect(deps.inserted[0]).toMatchObject({ categoryId: 'e', metaStatus: 'done', title: '고속 충전기' });
  const failing = fakeDeps({ categories: cats, meta: async () => null });
  await processInputs([{ url: 'https://a.com/6', via: 'share' }], failing, { dryRun: false, fetchMetaInline: true });
  expect(failing.inserted[0]).toMatchObject({ metaStatus: 'failed' });
});

test('copy keeps copiedFrom and title from input', async () => {
  const deps = fakeDeps({ categories: cats });
  await processInputs([{ url: 'https://a.com/7', title: '수납장', via: 'copy', copiedFrom: 'orig' }], deps, live);
  expect(deps.inserted[0]).toMatchObject({ copiedFrom: 'orig', title: '수납장', categoryId: 'l' });
});
