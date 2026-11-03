import type { AiEntry, AiVerdict } from './types.ts';

const CHUNK_SIZE = 20;
const MAX_TEXT = 500;

function buildPrompt(entries: AiEntry[], categoryNames: string[]): string {
  return [
    '너는 저장한 링크를 카테고리로 분류하는 도우미야.',
    `카테고리 목록: ${JSON.stringify(categoryNames)}`,
    '각 항목에 대해 목록에서 가장 맞는 카테고리 이름을 category에 그대로 적어.',
    '목록 어디에도 맞지 않으면 category는 null로 두고, 2~6글자 한국어 새 카테고리 이름을 suggestion에 적어.',
    '반드시 [{"key": string, "category": string|null, "suggestion": string|null}] 형식의 JSON 배열로만 답해.',
    `항목: ${JSON.stringify(entries.map((e) => ({ key: e.key, text: e.text.slice(0, MAX_TEXT) })))}`,
  ].join('\n');
}

async function classifyChunk(
  entries: AiEntry[],
  categoryNames: string[],
  opts: { apiKey: string; model: string; fetchFn: typeof fetch },
): Promise<Map<string, AiVerdict>> {
  const result = new Map<string, AiVerdict>();
  try {
    const res = await opts.fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${opts.model}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: buildPrompt(entries, categoryNames) }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      },
    );
    if (!res.ok) return result;
    const body = await res.json();
    const text: unknown = body?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== 'string') return result;
    const rows: unknown = JSON.parse(text);
    if (!Array.isArray(rows)) return result;
    const known = new Set(categoryNames);
    for (const row of rows) {
      if (!row || typeof row.key !== 'string') continue;
      if (typeof row.category === 'string' && known.has(row.category)) {
        result.set(row.key, { category: row.category });
      } else if (row.category == null && typeof row.suggestion === 'string' && row.suggestion.trim()) {
        result.set(row.key, { suggestion: row.suggestion.trim() });
      }
    }
  } catch {
    // 형식이 틀린 응답이나 네트워크 오류는 이 묶음을 미분류로 둔다
  }
  return result;
}

export async function geminiClassify(
  entries: AiEntry[],
  categoryNames: string[],
  opts: { apiKey: string; model: string; fetchFn?: typeof fetch },
): Promise<Map<string, AiVerdict>> {
  const merged = new Map<string, AiVerdict>();
  const fetchFn = opts.fetchFn ?? fetch;
  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = await classifyChunk(entries.slice(i, i + CHUNK_SIZE), categoryNames, { ...opts, fetchFn });
    chunk.forEach((v, k) => merged.set(k, v));
  }
  return merged;
}
