import JSZip from 'jszip';
import { extractUrls, normalizeUrl } from '@shared/urls.ts';
import type { RawInput } from '@shared/types.ts';
import { fixMetaEncoding } from './fixMetaEncoding';

export interface MetaExportResult { inputs: RawInput[]; unrecognizedFiles: number; isHtmlExport: boolean }

type Json = unknown;

function collectSaved(node: Json, title: string | undefined, out: RawInput[]): void {
  if (typeof node === 'string') {
    for (const url of extractUrls(node)) out.push({ url, via: 'import_saved', ...(title ? { text: title } : {}) });
  } else if (Array.isArray(node)) {
    for (const child of node) collectSaved(child, title, out);
  } else if (node && typeof node === 'object') {
    const obj = node as Record<string, Json>;
    const own = typeof obj.title === 'string' && obj.title.trim() ? fixMetaEncoding(obj.title) : title;
    for (const [key, value] of Object.entries(obj)) {
      if (key !== 'title') collectSaved(value, own, out);
    }
  }
}

function collectMessages(messages: Json[], out: RawInput[]): void {
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    const msg = m as { content?: unknown; share?: { link?: unknown } };
    const content = typeof msg.content === 'string' ? fixMetaEncoding(msg.content) : '';
    const link = typeof msg.share?.link === 'string' ? msg.share.link : '';
    for (const url of extractUrls(`${content} ${link}`)) {
      out.push({ url, via: 'import_dm', ...(content ? { text: content } : {}) });
    }
  }
}

export async function parseMetaExport(zipData: Blob | ArrayBuffer): Promise<MetaExportResult> {
  const zip = await JSZip.loadAsync(zipData);
  const paths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);
  const jsonPaths = paths.filter((p) => p.toLowerCase().endsWith('.json'));
  const isHtmlExport = jsonPaths.length === 0 && paths.some((p) => p.toLowerCase().endsWith('.html'));

  const found: RawInput[] = [];
  let unrecognizedFiles = 0;
  for (const path of jsonPaths) {
    const lower = path.toLowerCase();
    const isSaved = lower.includes('saved');
    const isMessages = lower.includes('messages');
    if (!isSaved && !isMessages) continue;
    let data: Json;
    try {
      data = JSON.parse(await zip.files[path].async('string'));
    } catch {
      unrecognizedFiles++;
      continue;
    }
    if (isSaved) {
      const before = found.length;
      collectSaved(data, undefined, found);
      if (found.length === before) unrecognizedFiles++;
    } else {
      // 링크 없는 대화방은 정상이므로, messages 배열이 없을 때만 인식 실패로 센다
      const messages = (data as { messages?: unknown }).messages;
      if (Array.isArray(messages)) collectMessages(messages, found);
      else unrecognizedFiles++;
    }
  }

  const seen = new Set<string>();
  const inputs = found.filter((i) => {
    const key = normalizeUrl(i.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { inputs, unrecognizedFiles, isHtmlExport };
}
