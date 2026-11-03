import { buildClassifyText, classifyByKeywords } from './classify.ts';
import type {
  AiEntry, AiVerdict, CategoryRef, ItemDraft, PageMeta, RawInput, SaveResult, SavedItem,
} from './types.ts';
import { detectSource, normalizeUrl } from './urls.ts';

export interface PipelineDeps {
  loadCategories(): Promise<CategoryRef[]>;
  findExisting(normalizedUrls: string[]): Promise<Map<string, { id: string; categoryId: string | null }>>;
  insertItems(drafts: ItemDraft[]): Promise<SavedItem[]>;
  aiClassify(entries: AiEntry[], categoryNames: string[]): Promise<Map<string, AiVerdict>>;
  fetchMeta(url: string): Promise<PageMeta | null>;
  addSuggestion(name: string, exampleItemId: string): Promise<void>;
}

type Slot =
  | { kind: 'duplicate'; result: SaveResult }
  | { kind: 'new'; draft: ItemDraft; auto: boolean; suggestion: string | null };

export async function processInputs(
  inputs: RawInput[],
  deps: PipelineDeps,
  opts: { dryRun: boolean; fetchMetaInline: boolean },
): Promise<SaveResult[]> {
  const seen = new Set<string>();
  const unique = inputs
    .map((input) => ({ input, normalizedUrl: normalizeUrl(input.url) }))
    .filter(({ normalizedUrl }) => !seen.has(normalizedUrl) && seen.add(normalizedUrl));
  if (unique.length === 0) return [];

  const [categories, existing] = await Promise.all([
    deps.loadCategories(),
    deps.findExisting(unique.map((u) => u.normalizedUrl)),
  ]);

  const slots: Slot[] = await Promise.all(unique.map(async ({ input, normalizedUrl }): Promise<Slot> => {
    const found = existing.get(normalizedUrl);
    if (found) {
      return { kind: 'duplicate', result: { status: 'duplicate', existingId: found.id, categoryId: found.categoryId, normalizedUrl } };
    }
    let meta: PageMeta | null = null;
    let metaStatus: ItemDraft['metaStatus'] = 'pending';
    if (opts.fetchMetaInline) {
      meta = await deps.fetchMeta(input.url);
      metaStatus = meta ? 'done' : 'failed';
    }
    const draft: ItemDraft = {
      url: input.url,
      normalizedUrl,
      source: detectSource(input.url, input.via),
      rawText: input.text?.trim() || null,
      title: meta?.title ?? input.title ?? null,
      description: meta?.description ?? null,
      thumbnailUrl: meta?.thumbnailUrl ?? null,
      categoryId: null,
      classifiedBy: 'none',
      copiedFrom: input.copiedFrom ?? null,
      metaStatus,
    };
    if (input.categoryId !== undefined) {
      draft.categoryId = input.categoryId;
      draft.classifiedBy = input.categoryId ? 'manual' : 'none';
    } else {
      const verdict = classifyByKeywords(
        buildClassifyText({ url: draft.url, text: draft.rawText, title: draft.title, description: draft.description }),
        categories,
      );
      if ('categoryId' in verdict) {
        draft.categoryId = verdict.categoryId;
        draft.classifiedBy = 'keyword';
      }
    }
    return { kind: 'new', draft, auto: input.categoryId === undefined, suggestion: null };
  }));

  const needAi = slots.filter(
    (s): s is Extract<Slot, { kind: 'new' }> =>
      s.kind === 'new' && s.auto && s.draft.classifiedBy === 'none',
  );
  if (needAi.length > 0) {
    let verdicts = new Map<string, AiVerdict>();
    try {
      verdicts = await deps.aiClassify(
        needAi.map((s) => ({
          key: s.draft.normalizedUrl,
          text: buildClassifyText({ url: s.draft.url, text: s.draft.rawText, title: s.draft.title, description: s.draft.description }),
        })),
        categories.map((c) => c.name),
      );
    } catch {
      // AI를 못 쓰면 미분류로 저장하고 나중에 다시 분류한다
    }
    for (const slot of needAi) {
      const v = verdicts.get(slot.draft.normalizedUrl);
      if (!v) continue;
      if ('category' in v) {
        const cat = categories.find((c) => c.name === v.category);
        if (cat) {
          slot.draft.categoryId = cat.id;
          slot.draft.classifiedBy = 'ai';
        }
      } else {
        slot.suggestion = v.suggestion;
      }
    }
  }

  if (opts.dryRun) {
    return slots.map((s) => (s.kind === 'duplicate' ? s.result : { status: 'preview', item: s.draft, suggestion: s.suggestion }));
  }

  const fresh = slots.filter((s): s is Extract<Slot, { kind: 'new' }> => s.kind === 'new');
  const saved = fresh.length ? await deps.insertItems(fresh.map((s) => s.draft)) : [];
  const byUrl = new Map(saved.map((item) => [item.normalizedUrl, item]));
  for (const slot of fresh) {
    const item = byUrl.get(slot.draft.normalizedUrl);
    if (item && slot.suggestion) await deps.addSuggestion(slot.suggestion, item.id);
  }
  return slots.flatMap((s): SaveResult[] => {
    if (s.kind === 'duplicate') return [s.result];
    const item = byUrl.get(s.draft.normalizedUrl);
    return item ? [{ status: 'saved', item }] : [];
  });
}
