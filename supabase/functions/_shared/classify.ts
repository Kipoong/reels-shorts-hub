import type { CategoryRef } from './types.ts';

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, '');

export function classifyByKeywords(
  text: string,
  categories: CategoryRef[],
): { categoryId: string } | { ambiguous: true } {
  const haystack = squash(text);
  let best: string | null = null;
  let bestScore = 0;
  let tie = false;
  for (const cat of categories) {
    const score = cat.keywords.filter((k) => k.trim() && haystack.includes(squash(k))).length;
    if (score > bestScore) {
      best = cat.id;
      bestScore = score;
      tie = false;
    } else if (score === bestScore && score > 0) {
      tie = true;
    }
  }
  return best && !tie ? { categoryId: best } : { ambiguous: true };
}

export function buildClassifyText(parts: {
  url: string; text?: string | null; title?: string | null; description?: string | null;
}): string {
  return [parts.title, parts.text, parts.description, parts.url].filter((p) => p && p.trim()).join(' ');
}
