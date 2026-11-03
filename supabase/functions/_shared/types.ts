export type Source = 'instagram' | 'facebook' | 'threads' | 'youtube' | 'dm' | 'other';
export type Via = 'share' | 'shortcut' | 'paste' | 'import_saved' | 'import_dm' | 'copy';
export type ClassifiedBy = 'keyword' | 'ai' | 'manual' | 'none';
export type MetaStatus = 'pending' | 'done' | 'failed';

export interface CategoryRef { id: string; name: string; keywords: string[] }
export interface RawInput {
  url: string; text?: string; title?: string; via: Via;
  categoryId?: string | null; // 미리보기에서 사용자가 고른 값. undefined면 자동 분류
  copiedFrom?: string;
}
export interface PageMeta { title: string | null; description: string | null; thumbnailUrl: string | null }
export interface ItemDraft {
  url: string; normalizedUrl: string; source: Source; rawText: string | null;
  title: string | null; description: string | null; thumbnailUrl: string | null;
  categoryId: string | null; classifiedBy: ClassifiedBy; copiedFrom: string | null; metaStatus: MetaStatus;
}
export type SavedItem = ItemDraft & { id: string };
export type SaveResult =
  | { status: 'saved'; item: SavedItem }
  | { status: 'duplicate'; existingId: string; categoryId: string | null; normalizedUrl: string }
  | { status: 'preview'; item: ItemDraft; suggestion: string | null };
export interface AiEntry { key: string; text: string }
export type AiVerdict = { category: string } | { suggestion: string };
