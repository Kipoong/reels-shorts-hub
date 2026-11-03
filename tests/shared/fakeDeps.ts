import type { PipelineDeps } from '@shared/pipeline.ts';
import type { AiEntry, AiVerdict, CategoryRef, ItemDraft, PageMeta, SavedItem } from '@shared/types.ts';

export function fakeDeps(o: {
  categories: CategoryRef[];
  existing?: Record<string, { id: string; categoryId: string | null }>;
  ai?: (entries: AiEntry[], names: string[]) => Promise<Map<string, AiVerdict>>;
  meta?: (url: string) => Promise<PageMeta | null>;
}) {
  const state = {
    inserted: [] as SavedItem[],
    suggestions: [] as [string, string][],
    aiCalls: 0,
  };
  const deps: PipelineDeps = {
    loadCategories: async () => o.categories,
    findExisting: async (urls) =>
      new Map(urls.filter((u) => o.existing?.[u]).map((u) => [u, o.existing![u]])),
    insertItems: async (drafts: ItemDraft[]) => {
      const saved = drafts.map((d, i) => ({ ...d, id: `id${state.inserted.length + i}` }));
      state.inserted.push(...saved);
      return saved;
    },
    aiClassify: async (entries, names) => {
      state.aiCalls++;
      return o.ai ? o.ai(entries, names) : new Map();
    },
    fetchMeta: o.meta ?? (async () => null),
    addSuggestion: async (name, id) => {
      state.suggestions.push([name, id]);
    },
  };
  return Object.assign(state, deps);
}
