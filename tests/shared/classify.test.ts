import { classifyByKeywords, buildClassifyText } from '@shared/classify.ts';

const cats = [
  { id: 'v', name: '바이브코딩', keywords: ['클로드', 'ai코딩', 'cursor'] },
  { id: 'c', name: '차량용품', keywords: ['블랙박스', '차량용'] },
  { id: 'l', name: '생활용품', keywords: ['수납', '주방'] },
];
test('single top score wins, case and spaces ignored', () => {
  expect(classifyByKeywords('Cursor 로 AI 코딩 하는 법', cats)).toEqual({ categoryId: 'v' });
  expect(classifyByKeywords('차량용 블랙박스 추천', cats)).toEqual({ categoryId: 'c' });
});
test('zero score or tie is ambiguous', () => {
  expect(classifyByKeywords('오늘 날씨', cats)).toEqual({ ambiguous: true });
  expect(classifyByKeywords('차량용 수납함', cats)).toEqual({ ambiguous: true });
});
test('buildClassifyText joins non-empty parts', () => {
  expect(buildClassifyText({ url: 'https://a.com', text: '메시지', title: null, description: '설명' }))
    .toBe('메시지 설명 https://a.com');
});
